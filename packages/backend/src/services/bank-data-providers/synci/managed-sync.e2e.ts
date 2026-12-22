import {
  BANK_PROVIDER_TYPE,
  DEACTIVATION_REASON,
  FEATURES,
  MANAGED_SYNC_TRIAL_DAYS,
  NOTIFICATION_TYPES,
  PLANS,
} from '@bt/shared/types';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import FeatureUsages from '@models/feature-usages.model';
import * as helpers from '@tests/helpers';
import {
  SYNCI_MANAGED_BASE_URL,
  SYNCI_MANAGED_TEST_CONFIG,
  useSynciManagedMock,
} from '@tests/mocks/synci/managed-mock-api';
import {
  SYNCI_BASE_URL,
  SYNCI_CHECKING_ID,
  VALID_SYNCI_TOKEN,
  getMockedSynciAccounts,
  getMockedSynciTransactions,
  getSynciAccountsMock,
  getSynciTransactionsMock,
} from '@tests/mocks/synci/mock-api';
import { addDays, subDays } from 'date-fns';
import { HttpResponse, http } from 'msw';

import { encryptCredentials } from '../utils/credential-encryption';
import { runManagedSyncLifecycle } from './managed-lifecycle.service';

const { bankDataProviders } = helpers;
const CHECKING = String(SYNCI_CHECKING_ID);
const ENV_KEYS = ['SYNCI_MANAGED_CLIENT_ID', 'SYNCI_MANAGED_CLIENT_SECRET', 'PREMIUM_ENABLED'] as const;

const connect = ({ credentials = { managed: true } }: { credentials?: Record<string, unknown> } = {}) =>
  bankDataProviders.connectProvider({ providerType: BANK_PROVIDER_TYPE.SYNCI, credentials });

const getSystemNotifications = () => helpers.getNotifications({ type: NOTIFICATION_TYPES.system, raw: true });

const connectBank = async () => {
  const { connectionId } = await bankDataProviders.connectProvider({
    providerType: BANK_PROVIDER_TYPE.SYNCI,
    credentials: { managed: true },
    raw: true,
  });
  const { syncedAccounts } = await bankDataProviders.connectSelectedAccounts({
    connectionId,
    accountExternalIds: [CHECKING],
    raw: true,
  });
  return { connectionId, accountId: syncedAccounts[0]!.id };
};

const getOffer = async () => (await bankDataProviders.getSupportedBankProviders({ raw: true })).managedSync;
const getDetails = async ({ connectionId }: { connectionId: string }) =>
  (await bankDataProviders.getConnectionDetails({ connectionId, raw: true })).connection;
const listConnections = async () => (await bankDataProviders.listUserConnections({ raw: true })).connections;
const startAppTrial = () =>
  helpers.setUserBilling({ plan: null, lifetimePlan: null, trialEndsAt: addDays(new Date(), 30) });

const connectOwnToken = () =>
  bankDataProviders.connectProvider({
    providerType: BANK_PROVIDER_TYPE.SYNCI,
    credentials: { apiKey: VALID_SYNCI_TOKEN },
    raw: true,
  });

const failOnce = ({ method, path }: { method: 'post' | 'delete'; path: string }) =>
  global.mswMockServer.use(
    http[method](`${SYNCI_MANAGED_BASE_URL}${path}`, () => HttpResponse.json({}, { status: 503 }), { once: true }),
  );
const failNextUserDelete = () => failOnce({ method: 'delete', path: '/users/:userId' });

const daysUntil = (iso: string | null | undefined) => (new Date(iso!).getTime() - Date.now()) / 86_400_000;

const endBankTrial = () =>
  FeatureUsages.update(
    { trialStartedAt: subDays(new Date(), MANAGED_SYNC_TRIAL_DAYS + 1) },
    { where: { feature: FEATURES.managed_bank_sync } },
  );

/** No endpoint moves time, so an elapsed grace period is arranged in the DB. */
const backdateLapse = async ({ connectionId, days }: { connectionId: string; days: number }) => {
  const row = (await BankDataProviderConnections.findByPk(connectionId))!;
  await row.update({ metadata: { ...row.metadata, managedLapsedAt: subDays(new Date(), days).toISOString() } });
};

describe('Managed bank sync E2E', () => {
  beforeEach(() => {
    process.env.SYNCI_MANAGED_CLIENT_ID = SYNCI_MANAGED_TEST_CONFIG.clientId;
    process.env.SYNCI_MANAGED_CLIENT_SECRET = SYNCI_MANAGED_TEST_CONFIG.clientSecret;
    process.env.PREMIUM_ENABLED = 'true';
  });
  afterEach(() => {
    for (const key of ENV_KEYS) delete process.env[key];
    delete process.env.DISABLE_BANK_LINKING;
  });

  it('is offered by plan, only while it is configured and on sale', async () => {
    const synci = useSynciManagedMock();

    await helpers.setUserBilling({ plan: PLANS.plus });
    expect(await getOffer()).toEqual({ access: 'denied', trialEndsAt: null });
    expect((await connect()).status).toBe(ERROR_CODES.PaymentRequired);

    await startAppTrial();
    expect(await getOffer()).toEqual({ access: 'trial_available', trialEndsAt: null });
    // The generic endpoint would hand the trial to any plan.
    expect((await helpers.startFeatureTrial({ feature: FEATURES.managed_bank_sync })).statusCode).toBe(422);

    await helpers.setUserBilling({ plan: PLANS.premium });
    expect(await getOffer()).toEqual({ access: 'plan', trialEndsAt: null });

    for (const key of ENV_KEYS) {
      const value = process.env[key];
      delete process.env[key];
      expect(await getOffer()).toBeNull();
      expect((await connect()).status).toBe(ERROR_CODES.NotAllowed);
      process.env[key] = value;
    }
    process.env.DISABLE_BANK_LINKING = 'true';
    expect(await getOffer()).toBeNull();
    delete process.env.DISABLE_BANK_LINKING;

    expect((await connect({ credentials: { managed: true, managedUserId: 'someone-else' } })).status).toBe(
      ERROR_CODES.ValidationError,
    );
    expect((await connect({ credentials: { managed: 'yes' } })).status).toBe(ERROR_CODES.ValidationError);

    // A Synci user registered with another email, or an email held by another registration, may be someone else.
    const { id, email } = await helpers.getUserInfo({ raw: true });
    const registered = { user_id: 'x', external_user_id: String(id), email: email!, connection_limit: 2 };
    synci.users.push({ ...registered, email: 'other@test.local' });
    expect((await connect()).status).toBe(ERROR_CODES.ConflictError);
    synci.users[0] = { ...registered, external_user_id: 'another-user' };
    expect((await connect()).status).toBe(ERROR_CODES.ConflictError);

    synci.users.length = 0;
    global.mswMockServer.use(
      http.post(
        `${SYNCI_MANAGED_BASE_URL}/users`,
        () => HttpResponse.json({ error: 'testing_limit_reached' }, { status: 403 }),
        { once: true },
      ),
    );
    expect((await connect()).status).toBe(ERROR_CODES.ServiceUnavailable);
    expect(synci.users).toHaveLength(0);
    expect(await listConnections()).toHaveLength(0);

    // The user's own earlier registration is reused.
    synci.users.push({ ...registered, email: email!.toUpperCase() });
    expect((await connect()).status).toBe(200);
    expect(synci.users).toHaveLength(1);
  });

  it('connects a Premium user, syncs, reuses the one connection and deletes the Synci user on disconnect', async () => {
    const synci = useSynciManagedMock();
    await helpers.setUserBilling({ plan: PLANS.premium });

    const first = await connect();
    expect(first.status).toBe(200);
    const { connectionId, authUrl } = first.body.response as unknown as { connectionId: string; authUrl: string };
    expect(authUrl).toContain('https://app.synci.io/portal/session');
    const { id, email } = await helpers.getUserInfo({ raw: true });
    expect(synci.users).toEqual([expect.objectContaining({ email, external_user_id: String(id) })]);
    expect(synci.portalSessions).toEqual([
      expect.objectContaining({
        connection_limit: 2,
        return_url: `${process.env.AUTH_ORIGIN}/accounts/integrations/${connectionId}?connect=accounts`,
      }),
    ]);

    // Adding another bank opens the portal again for the same Synci user and connection.
    expect((await connect()).body.response).toMatchObject({ connectionId });
    expect((await bankDataProviders.reauthorizeConnection({ connectionId })).status).toBe(200);
    expect(synci.users).toHaveLength(1);
    expect(synci.portalSessions).toHaveLength(3);
    expect(await listConnections()).toHaveLength(1);

    const { syncedAccounts } = await bankDataProviders.connectSelectedAccounts({
      connectionId,
      accountExternalIds: [CHECKING],
      raw: true,
    });
    const accountId = syncedAccounts[0]!.id;
    expect(await helpers.getAccount({ id: accountId, raw: true })).toMatchObject({ currentBalance: 7628.99 });
    expect(await helpers.getTransactions({ raw: true })).toHaveLength(4);
    expect(await getDetails({ connectionId })).toMatchObject({
      isActive: true,
      managedSync: { access: 'plan', removesAt: null },
    });

    // The user has no token of their own to swap in.
    const patched = await bankDataProviders.updateConnectionDetails({
      connectionId,
      credentials: { apiKey: VALID_SYNCI_TOKEN },
    });
    expect(patched.status).toBe(ERROR_CODES.NotAllowed);

    // A connection made with the user's own token has no portal.
    const own = await connectOwnToken();
    expect((await bankDataProviders.reauthorizeConnection({ connectionId: own.connectionId })).status).toBe(
      ERROR_CODES.NotAllowed,
    );
    expect((await getDetails({ connectionId: own.connectionId })).managedSync).toBeNull();

    // A rejected token is ours to fix, so it never counts against the connection.
    const sync = () => bankDataProviders.syncTransactionsForAccount({ connectionId, accountId });
    global.mswMockServer.use(
      http.get(`${SYNCI_BASE_URL}/finance/accounts/:accountId`, () => HttpResponse.json({}, { status: 401 })),
    );
    expect((await sync()).status).toBe(ERROR_CODES.ServiceUnavailable);
    expect((await sync()).status).toBe(ERROR_CODES.ServiceUnavailable);
    expect((await getDetails({ connectionId })).isActive).toBe(true);
    // The user unticked the account in the portal.
    global.mswMockServer.use(...getSynciAccountsMock({ accounts: [] }));
    const unshared = await sync();
    expect(unshared.status).toBe(ERROR_CODES.NotFoundError);
    expect(unshared.body.response).toMatchObject({ message: expect.stringContaining('no longer shared') });

    // Synci lost the user: the connection asks to reconnect, and reconnecting registers them again.
    synci.users.length = 0;
    expect((await sync()).status).toBe(ERROR_CODES.Forbidden);
    expect(await getDetails({ connectionId })).toMatchObject({
      isActive: false,
      deactivationReason: DEACTIVATION_REASON.AUTH_FAILURE,
    });
    expect((await bankDataProviders.reauthorizeConnection({ connectionId })).status).toBe(200);
    expect(synci.users).toHaveLength(1);
    expect(await getDetails({ connectionId })).toMatchObject({
      isActive: true,
      deactivationReason: null,
      accounts: [],
    });

    // The new Synci user has new ids for the same bank account and its rows: it is linked again, not duplicated.
    const newId = SYNCI_CHECKING_ID + 1;
    const checking = getMockedSynciAccounts()[0]!;
    global.mswMockServer.use(
      ...getSynciAccountsMock({ accounts: [{ ...checking, id: newId }] }),
      getSynciTransactionsMock({
        transactions: getMockedSynciTransactions().map((tx, index) => ({
          ...tx,
          id: index + 1,
          financial_account_id: newId,
        })),
      }),
    );
    const relinked = await bankDataProviders.connectSelectedAccounts({
      connectionId,
      accountExternalIds: [String(newId)],
      raw: true,
    });
    expect(relinked.syncedAccounts.map((account) => account.id)).toEqual([accountId]);
    expect((await sync()).status).toBe(200);
    expect(await helpers.getAccount({ id: accountId, raw: true })).toMatchObject({ currentBalance: 7628.99 });
    expect(await helpers.getTransactions({ raw: true })).toHaveLength(4);

    // While Synci is down nothing is removed, so the bank is never left connected behind our back.
    failNextUserDelete();
    expect((await bankDataProviders.disconnectProvider({ connectionId })).status).toBe(ERROR_CODES.ServiceUnavailable);
    expect((await getDetails({ connectionId })).accounts).toHaveLength(1);

    expect((await bankDataProviders.disconnectProvider({ connectionId })).status).toBe(200);
    expect(synci.users).toHaveLength(0);
    expect(await helpers.getAccount({ id: accountId, raw: true })).toMatchObject({ type: 'system' });
  }, 60_000);

  it('stops at once when Premium ends, resumes when it returns, deletes the banks after 7 days, and before a wipe', async () => {
    const synci = useSynciManagedMock();
    // The bank trial came first, then Premium: its grace days must win over the trial's none.
    await startAppTrial();
    const { connectionId, accountId } = await connectBank();
    await helpers.setUserBilling({ plan: PLANS.premium });
    expect(await runManagedSyncLifecycle()).toMatchObject({ checked: 1, stopped: 0, resumed: 0 });
    await endBankTrial();

    // Never touched below: a connection with the user's own token, with metadata only an edited backup could hold.
    const own = await connectOwnToken();
    await BankDataProviderConnections.update({ metadata: { managed: 'x' } }, { where: { id: own.connectionId } });

    const sync = () => bankDataProviders.syncTransactionsForAccount({ connectionId, accountId });
    const reauthorize = () => bankDataProviders.reauthorizeConnection({ connectionId });

    // Taking managed sync off sale keeps existing connections working.
    delete process.env.PREMIUM_ENABLED;
    expect((await sync()).status).toBe(200);
    expect((await reauthorize()).status).toBe(200);
    expect(await runManagedSyncLifecycle()).toMatchObject({ checked: 1, stopped: 0 });
    process.env.PREMIUM_ENABLED = 'true';

    // Refused before the hourly job has noticed.
    await helpers.setUserBilling({ plan: PLANS.plus });
    const minted = synci.tokensMinted.length;
    expect((await sync()).status).toBe(ERROR_CODES.PaymentRequired);
    expect((await reauthorize()).status).toBe(ERROR_CODES.PaymentRequired);
    expect(synci.tokensMinted).toHaveLength(minted);

    // The hourly job, the portal and the connection page each bring it back.
    for (const resume of [runManagedSyncLifecycle, reauthorize, () => getDetails({ connectionId })]) {
      await helpers.setUserBilling({ plan: PLANS.plus });
      expect(await runManagedSyncLifecycle()).toMatchObject({ checked: 1, stopped: 1, removed: 0 });
      const lapsed = await getDetails({ connectionId });
      expect(lapsed).toMatchObject({ isActive: false, deactivationReason: DEACTIVATION_REASON.PLAN_ENDED });
      expect(daysUntil(lapsed.managedSync!.removesAt)).toBeGreaterThan(6.9);

      await helpers.setUserBilling({ plan: PLANS.premium });
      await resume();
      expect((await listConnections()).find(({ id }) => id === connectionId)).toMatchObject({ isActive: true });
      expect(await getDetails({ connectionId })).toMatchObject({
        isActive: true,
        deactivationReason: null,
        managedSync: { removesAt: null },
      });
    }
    expect((await sync()).status).toBe(200);

    await helpers.setUserBilling({ plan: PLANS.plus });
    await runManagedSyncLifecycle();
    await backdateLapse({ connectionId, days: 6 });
    expect(await runManagedSyncLifecycle()).toMatchObject({ removed: 0, failed: 0 });
    expect(synci.users).toHaveLength(1);

    await backdateLapse({ connectionId, days: 8 });
    failNextUserDelete();
    expect(await runManagedSyncLifecycle()).toMatchObject({ removed: 0, failed: 1 });
    expect(await listConnections()).toHaveLength(2);

    expect(await runManagedSyncLifecycle()).toMatchObject({ removed: 1 });
    expect(synci.users).toHaveLength(0);
    expect(await listConnections()).toEqual([expect.objectContaining({ id: own.connectionId, isActive: true })]);
    expect(await helpers.getAccount({ id: accountId, raw: true })).toMatchObject({ type: 'system' });
    expect(await helpers.getTransactions({ raw: true })).toHaveLength(4);
    expect(await getSystemNotifications()).toHaveLength(0);

    // Restored from a backup taken after a lapse: the credentials are blank and nothing is left to remove.
    await helpers.setUserBilling({ plan: PLANS.premium });
    const { connectionId: restoredId } = await connectBank();
    synci.users.length = 0;
    await BankDataProviderConnections.update(
      {
        isActive: false,
        credentials: encryptCredentials({}),
        metadata: {
          managed: true,
          deactivationReason: DEACTIVATION_REASON.RESTORED,
          managedLapsedAt: subDays(new Date(), 30).toISOString(),
        },
      },
      { where: { id: restoredId } },
    );
    expect(await runManagedSyncLifecycle()).toMatchObject({ checked: 0, removed: 0 });
    expect(await getDetails({ connectionId: restoredId })).toMatchObject({
      isActive: false,
      managedSync: { removesAt: null },
    });
    // The new Synci user is remembered even when its portal link fails, so it can still be deleted.
    failOnce({ method: 'post', path: '/users/:userId/portal-sessions' });
    expect((await connect()).status).toBe(ERROR_CODES.ServiceUnavailable);
    expect(synci.users).toHaveLength(1);
    expect((await connect()).body.response).toMatchObject({ connectionId: restoredId });
    expect((await getDetails({ connectionId: restoredId })).isActive).toBe(true);

    // Another user gets their own Synci user, which this user's wipe and deletion leave alone.
    const second = await helpers.signUpSecondUser();
    const secondConnection = await helpers.asUser({
      cookies: second.cookies,
      fn: () => helpers.withSelfHost(() => connect()),
    });
    expect(secondConnection.status).toBe(200);
    expect((secondConnection.body.response as unknown as { connectionId: string }).connectionId).not.toBe(restoredId);
    expect(synci.users).toHaveLength(2);

    // Not a 409: iOS reads that one as "your resources are shared".
    failNextUserDelete();
    expect((await helpers.wipeUserData()).statusCode).toBe(ERROR_CODES.ServiceUnavailable);
    expect(await listConnections()).toHaveLength(2);
    expect((await helpers.wipeUserData()).statusCode).toBe(200);
    expect(synci.users).toEqual([expect.objectContaining({ email: second.email })]);

    // Already gone at Synci: nothing stands in the way.
    expect((await connect()).status).toBe(200);
    synci.users.splice(1);
    expect((await helpers.wipeUserData()).statusCode).toBe(200);

    expect((await connect()).status).toBe(200);
    expect(synci.users).toHaveLength(2);
    expect((await helpers.deleteUserAccount()).statusCode).toBe(200);
    expect(synci.users).toEqual([expect.objectContaining({ email: second.email })]);
  }, 120_000);

  it('gives an app trial one bank for 14 days, once, and removes it on the run after it ends', async () => {
    const synci = useSynciManagedMock();
    await startAppTrial();
    // Without a portal link the one-time trial is not used up.
    failOnce({ method: 'post', path: '/users/:userId/portal-sessions' });
    expect((await connect()).status).toBe(ERROR_CODES.ServiceUnavailable);
    expect(await getOffer()).toEqual({ access: 'trial_available', trialEndsAt: null });

    const { connectionId } = await connectBank();
    expect(synci.portalSessions[0]).toMatchObject({ connection_limit: 1 });
    const { managedSync } = await getDetails({ connectionId });
    expect(managedSync!.access).toBe('trial');
    expect(Math.abs(daysUntil(managedSync!.trialEndsAt) - MANAGED_SYNC_TRIAL_DAYS)).toBeLessThan(0.01);
    expect(await runManagedSyncLifecycle()).toMatchObject({ checked: 1, stopped: 0 });

    // The app trial ends first, and bank sync with it.
    await helpers.setUserBilling({ trialEndsAt: addDays(new Date(), 5) });
    expect(Math.abs(daysUntil((await getOffer())!.trialEndsAt) - 5)).toBeLessThan(0.01);
    await helpers.setUserBilling({ trialEndsAt: subDays(new Date(), 1) });
    expect(await runManagedSyncLifecycle()).toMatchObject({ stopped: 1, removed: 0 });
    await startAppTrial();
    expect(await runManagedSyncLifecycle()).toMatchObject({ resumed: 1 });

    await endBankTrial();
    // Two runs, so a purchase that lands as the trial ends still saves the bank.
    expect(await runManagedSyncLifecycle()).toMatchObject({ stopped: 1, removed: 0 });
    expect(synci.users).toHaveLength(1);
    expect(await getSystemNotifications()).toHaveLength(0);
    expect(await runManagedSyncLifecycle()).toMatchObject({ removed: 1 });
    expect(synci.users).toHaveLength(0);
    expect(await getSystemNotifications()).toEqual([
      expect.objectContaining({
        title: 'Your bank sync trial has ended',
        message: expect.stringContaining('We removed the bank connection.'),
      }),
    ]);

    // Wiping the data doesn't hand out another trial.
    expect((await helpers.wipeUserData()).statusCode).toBe(200);
    expect(await getOffer()).toMatchObject({ access: 'denied' });
    expect((await connect()).status).toBe(ERROR_CODES.PaymentRequired);
  }, 60_000);
});
