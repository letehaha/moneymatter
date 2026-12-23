import { BANK_PROVIDER_TYPE, DEACTIVATION_REASON, TRANSACTION_TYPES } from '@bt/shared/types';
import { toZonedDateString } from '@common/utils/date';
import { describe, expect, it, jest } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as posthog from '@js/utils/posthog';
import * as helpers from '@tests/helpers';
import {
  INVALID_SYNCI_TOKEN,
  SYNCI_BASE_URL,
  SYNCI_CARD_ID,
  SYNCI_CHECKING_ID,
  SYNCI_CONNECTION_ID,
  SYNCI_NO_CURRENCY_ID,
  VALID_SYNCI_TOKEN,
  getMockedSynciAccounts,
  getMockedSynciConnections,
  getMockedSynciTransactions,
  getSynciAccountsMock,
  getSynciConnectionsMock,
  getSynciTransactionsMock,
  synciHandlers,
  synciTransaction,
} from '@tests/mocks/synci/mock-api';
import { addDays, format, subDays } from 'date-fns';
import { HttpResponse, http } from 'msw';

const CHECKING = String(SYNCI_CHECKING_ID);
const CARD = String(SYNCI_CARD_ID);

const connectWith = (credentials: Record<string, unknown>) =>
  helpers.makeRequest({
    method: 'post',
    url: `/bank-data-providers/${BANK_PROVIDER_TYPE.SYNCI}/connect`,
    payload: { credentials },
  });

const synciConnectionsExpiringIn = ({ linkedDays }: { linkedDays: number }) =>
  getSynciConnectionsMock({
    connections: [
      { ...getMockedSynciConnections()[0]!, consent_expires_at: addDays(new Date(), linkedDays).toISOString() },
      // No linked account draws on this bank, so its earlier expiry is ignored.
      {
        id: SYNCI_CONNECTION_ID + 1,
        status: 'CONNECTED',
        consent_expires_at: addDays(new Date(), 1).toISOString(),
        institution: { name: 'Unlinked Bank', logo: null },
      },
    ],
  });

const synciConnectionsExpiring = ({ days }: { days: [number | null, number | null] }) =>
  getSynciConnectionsMock({
    connections: days.map((d, i) => ({
      ...getMockedSynciConnections()[0]!,
      id: SYNCI_CONNECTION_ID + i,
      consent_expires_at: d === null ? null : addDays(new Date(), d).toISOString(),
    })),
  });

const consentState = async ({ connectionId }: { connectionId: string }) => {
  const { connection } = await helpers.bankDataProviders.getConnectionDetails({ connectionId, raw: true });
  const { connectionStatuses } = await helpers.bankDataProviders.getAccountsSyncStatus({ raw: true });
  return { consent: connection.consent, status: connectionStatuses.find((c) => c.connectionId === connectionId) };
};

const accountTransactions = async ({ accountId }: { accountId: string }) =>
  (await helpers.getTransactions({ raw: true })).filter((tx) => tx.accountId === accountId);

const accountsWith = (history: { transactions_backfill_cursor: string | null }) =>
  getSynciAccountsMock({
    accounts: getMockedSynciAccounts().map((a) => ({
      ...a,
      ...history,
      transactions_last_synced_at: '2026-12-22T01:04:12.000000Z',
    })),
  });

describe('Synci Data Provider E2E', () => {
  it('connects, imports booked rows, re-syncs, tracks bank consent, survives throttling and recovers from auth failures', async () => {
    const { providers } = await helpers.bankDataProviders.getSupportedBankProviders({ raw: true });
    expect(providers.find((p: { type: string }) => p.type === BANK_PROVIDER_TYPE.SYNCI)).toMatchObject({
      name: 'Synci',
      features: { supportsAutoSync: true },
    });

    expect((await connectWith({ apiKey: INVALID_SYNCI_TOKEN })).status).toBe(ERROR_CODES.Forbidden);
    expect((await connectWith({})).status).toBe(ERROR_CODES.ValidationError);

    global.mswMockServer.use(http.get(`${SYNCI_BASE_URL}/user`, () => HttpResponse.json({}, { status: 503 })));
    expect((await connectWith({ apiKey: VALID_SYNCI_TOKEN })).status).toBe(ERROR_CODES.ServiceUnavailable);
    expect((await helpers.bankDataProviders.listUserConnections({ raw: true })).connections).toHaveLength(0);
    global.mswMockServer.use(...synciHandlers);

    // A pasted token often carries surrounding whitespace.
    const { connectionId } = await helpers.bankDataProviders.connectProvider({
      providerType: BANK_PROVIDER_TYPE.SYNCI,
      credentials: { apiKey: `  ${VALID_SYNCI_TOKEN}\n` },
      raw: true,
    });
    const { connections } = await helpers.bankDataProviders.listUserConnections({ raw: true });
    expect(connections.find((c: { id: string }) => c.id === connectionId)).toMatchObject({
      providerType: BANK_PROVIDER_TYPE.SYNCI,
      providerName: 'Synci',
      isActive: true,
    });

    // The currency-less account is neither listed nor importable.
    const { accounts } = await helpers.bankDataProviders.listExternalAccounts({ connectionId, raw: true });
    expect(accounts.map((a) => a.externalId).toSorted()).toEqual([CARD, CHECKING].toSorted());
    expect(accounts.find((a) => a.externalId === CHECKING)).toMatchObject({
      name: 'Business Account',
      balance: 7628.99,
      creditLimit: 0,
      currency: 'EUR',
      metadata: {
        institutionName: 'Synci Demo Bank',
        iban: 'NL59DEMO4442567186',
        mask: '7186',
        cashAccountType: 'CACC',
      },
    });
    expect(accounts.find((a) => a.externalId === CARD)).toMatchObject({ balance: -1112.25, creditLimit: 3000 });
    const noCurrency = await helpers.bankDataProviders.connectSelectedAccounts({
      connectionId,
      accountExternalIds: [String(SYNCI_NO_CURRENCY_ID)],
    });
    expect(noCurrency.status).toBe(ERROR_CODES.BadRequest);

    // A page size of 2 spreads the checking rows over several pages.
    const sorts: (string | null)[] = [];
    global.mswMockServer.use(
      getSynciTransactionsMock({ pageSize: 2, onRequest: (params) => sorts.push(params.get('sort')) }),
    );
    const bankEvents: unknown[] = [];
    const trackSpy = jest.spyOn(posthog, 'trackEvent').mockImplementation(({ event, properties }) => {
      if (event.startsWith('bank_')) bankEvents.push([event, properties?.provider]);
    });
    const { syncedAccounts } = await helpers.bankDataProviders
      .connectSelectedAccounts({ connectionId, accountExternalIds: [CHECKING, CARD], raw: true })
      .finally(() => trackSpy.mockRestore());
    // One first sync per account.
    expect(bankEvents).toEqual([
      ['bank_connected', 'synci'],
      ['bank_first_sync_completed', 'synci'],
      ['bank_first_sync_completed', 'synci'],
    ]);
    expect(new Set(sorts)).toEqual(new Set(['-booking_date,-id']));
    const checkingId = syncedAccounts.find((a) => a.externalId === CHECKING)!.id;
    const cardId = syncedAccounts.find((a) => a.externalId === CARD)!.id;

    expect(await helpers.getAccount({ id: checkingId, raw: true })).toMatchObject({
      type: 'synci',
      currentBalance: 7628.99,
      currencyCode: 'EUR',
    });
    expect(await helpers.getAccount({ id: cardId, raw: true })).toMatchObject({
      currentBalance: -1112.25,
      creditLimit: 3000,
    });

    // Pending, non-provider and foreign-currency (USD) rows are skipped.
    const rows = await accountTransactions({ accountId: checkingId });
    const byId = Object.fromEntries(rows.map((tx) => [tx.originalId, tx]));
    expect(Object.keys(byId).toSorted()).toEqual([
      '997265630253273',
      '997265630253274',
      '997265630253275',
      '997265630253276',
    ]);
    expect(byId['997265630253275']).toMatchObject({
      transactionType: TRANSACTION_TYPES.expense,
      amount: 295.79,
      note: 'KLM ROYAL DUTCH AIRLINES',
      externalReference: null,
    });
    // The second KLM row promotes the payee and backfills the first.
    expect(byId['997265630253275']!.payeeId).not.toBeNull();
    expect(byId['997265630253276']!.payeeId).toBe(byId['997265630253275']!.payeeId);
    expect(byId['997265630253274']).toMatchObject({
      transactionType: TRANSACTION_TYPES.income,
      amount: 1500,
      note: 'INVOICE 42',
    });
    expect(byId['997265630253273']).toMatchObject({ note: 'REMITTANCE 997265630253273', amount: 61.9 });

    const bookedAfter: (string | null)[] = [];
    global.mswMockServer.use(
      getSynciTransactionsMock({
        transactions: [
          ...getMockedSynciTransactions(),
          synciTransaction({ id: 997265630253300, amount: '-5.50', daysAgo: 1, description: 'COFFEE' }),
        ],
        onRequest: (params) => bookedAfter.push(params.get('filter[booking_date_after]')),
      }),
      synciConnectionsExpiringIn({ linkedDays: 3 }),
    );
    const sync = ({ accountId = checkingId }: { accountId?: string } = {}) =>
      helpers.bankDataProviders.syncTransactionsForAccount({ connectionId, accountId });
    expect((await sync()).status).toBe(200);

    const resynced = await accountTransactions({ accountId: checkingId });
    expect(resynced).toHaveLength(5);
    expect(resynced.find((tx) => tx.originalId === '997265630253300')).toMatchObject({ note: 'COFFEE', amount: 5.5 });
    // The newest imported row is a day old, so the window opens 14 days before it.
    expect(bookedAfter).toEqual([format(subDays(new Date(), 15), 'yyyy-MM-dd')]);

    const expiring = await consentState({ connectionId });
    expect(expiring.consent).toMatchObject({ isExpired: false, isExpiringSoon: true });
    expect([2, 3]).toContain(expiring.consent!.daysRemaining);
    expect(expiring.status).toMatchObject({ consentExpiringSoon: true });

    // A throttle is not an auth failure.
    global.mswMockServer.use(
      http.get(`${SYNCI_BASE_URL}/finance/transactions`, () => HttpResponse.json({}, { status: 429 })),
    );
    await sync();
    await sync();
    expect(
      (await helpers.bankDataProviders.getConnectionDetails({ connectionId, raw: true })).connection,
    ).toMatchObject({
      isActive: true,
    });

    global.mswMockServer.use(
      http.all(new RegExp(`${SYNCI_BASE_URL}/.*`), () => HttpResponse.json({}, { status: 401 })),
    );
    await sync();
    await sync();
    const { connection: deactivated } = await helpers.bankDataProviders.getConnectionDetails({
      connectionId,
      raw: true,
    });
    expect(deactivated).toMatchObject({ isActive: false, deactivationReason: DEACTIVATION_REASON.AUTH_FAILURE });
    // A failed sync keeps the stored expiry.
    expect((await consentState({ connectionId })).consent).toMatchObject({ isExpiringSoon: true });

    global.mswMockServer.use(...synciHandlers);
    const rejected = await helpers.bankDataProviders.updateConnectionDetails({
      connectionId,
      credentials: { apiKey: INVALID_SYNCI_TOKEN },
    });
    expect(rejected.status).toBe(ERROR_CODES.Forbidden);
    expect(
      (await helpers.bankDataProviders.getConnectionDetails({ connectionId, raw: true })).connection,
    ).toMatchObject({
      isActive: false,
    });

    await helpers.bankDataProviders.updateConnectionDetails({
      connectionId,
      credentials: { apiKey: VALID_SYNCI_TOKEN },
      raw: true,
    });
    const { connection: reactivated } = await helpers.bankDataProviders.getConnectionDetails({
      connectionId,
      raw: true,
    });
    expect(reactivated).toMatchObject({ isActive: true, deactivationReason: null });

    global.mswMockServer.use(synciConnectionsExpiringIn({ linkedDays: 90 }));
    expect((await sync()).status).toBe(200);
    const renewed = await consentState({ connectionId });
    expect(renewed.consent).toMatchObject({ isExpired: false, isExpiringSoon: false });
    expect(renewed.status).toMatchObject({ consentExpiringSoon: false });

    // The card moves to a second bank connection upstream; its sync picks that up, and the earliest consent wins.
    global.mswMockServer.use(
      ...getSynciAccountsMock({
        accounts: getMockedSynciAccounts().map((a) =>
          a.id === SYNCI_CARD_ID ? { ...a, financial_connection_id: SYNCI_CONNECTION_ID + 1 } : a,
        ),
      }),
      synciConnectionsExpiring({ days: [40, 10] }),
    );
    expect((await sync({ accountId: cardId })).status).toBe(200);
    expect([9, 10]).toContain((await consentState({ connectionId })).consent!.daysRemaining);

    // No linked bank found upstream: the stored expiry stays.
    global.mswMockServer.use(
      getSynciConnectionsMock({ connections: [{ ...getMockedSynciConnections()[0]!, id: SYNCI_CONNECTION_ID + 5 }] }),
    );
    expect((await sync({ accountId: cardId })).status).toBe(200);
    expect([9, 10]).toContain((await consentState({ connectionId })).consent!.daysRemaining);

    // Checking's sync reads the card's stored connection id, so this proves the card sync saved it.
    global.mswMockServer.use(synciConnectionsExpiring({ days: [40, -1] }));
    expect((await sync()).status).toBe(200);
    expect((await consentState({ connectionId })).consent).toMatchObject({ isExpired: true });

    global.mswMockServer.use(synciConnectionsExpiring({ days: [null, null] }));
    expect((await sync({ accountId: cardId })).status).toBe(200);
    expect((await consentState({ connectionId })).consent).toBeUndefined();

    // Synci answers 404 for an account the token no longer grants: that account fails, the connection stays active.
    global.mswMockServer.use(
      ...getSynciAccountsMock({ accounts: getMockedSynciAccounts().filter((a) => a.id !== SYNCI_CARD_ID) }),
    );
    const ungranted = await sync({ accountId: cardId });
    expect(ungranted.status).toBe(ERROR_CODES.NotFoundError);
    expect((ungranted.body.response as unknown as { message: string }).message).toMatch(/Synci account not found/);
    expect(
      (await helpers.bankDataProviders.getConnectionDetails({ connectionId, raw: true })).connection,
    ).toMatchObject({ isActive: true });
    global.mswMockServer.use(...synciHandlers);

    // A row with only `booking_date` lands on that day in the owner's timezone.
    const timezone = 'America/Los_Angeles';
    await helpers.patchUserSettings({ raw: true, patch: { timezone } });
    const dateOnly = synciTransaction({ id: 997265630253301, amount: '-7.00', daysAgo: 5, dateOnly: true });
    global.mswMockServer.use(getSynciTransactionsMock({ transactions: [...getMockedSynciTransactions(), dateOnly] }));
    expect((await sync()).status).toBe(200);
    const imported = (await accountTransactions({ accountId: checkingId })).find(
      (tx) => tx.originalId === '997265630253301',
    );
    expect(toZonedDateString({ date: new Date(imported!.time), timezone })).toBe(dateOnly.booking_date);
  }, 60_000);

  it('keeps fetching the whole feed until Synci has loaded the full history', async () => {
    const bookedAfter: (string | null)[] = [];
    const feed = ({ older }: { older: number[] }) =>
      getSynciTransactionsMock({
        transactions: [
          ...getMockedSynciTransactions(),
          ...older.map((daysAgo) => synciTransaction({ id: 900 + daysAgo, amount: '-3.00', daysAgo })),
        ],
        onRequest: (params) => bookedAfter.push(params.get('filter[booking_date_after]')),
      });

    global.mswMockServer.use(...accountsWith({ transactions_backfill_cursor: '2026-10-01' }), feed({ older: [] }));
    const { connectionId } = await helpers.bankDataProviders.connectProvider({
      providerType: BANK_PROVIDER_TYPE.SYNCI,
      credentials: { apiKey: VALID_SYNCI_TOKEN },
      raw: true,
    });
    const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
      connectionId,
      accountExternalIds: [CHECKING],
      raw: true,
    });
    const accountId = syncedAccounts[0]!.id;
    const sync = async () => {
      expect((await helpers.bankDataProviders.syncTransactionsForAccount({ connectionId, accountId })).status).toBe(
        200,
      );
      return accountTransactions({ accountId });
    };
    expect(await accountTransactions({ accountId })).toHaveLength(4);

    // An older window arrives while another is still loading.
    global.mswMockServer.use(feed({ older: [120] }));
    expect(await sync()).toHaveLength(5);

    // The last window lands together with the cursor clearing, so this sync still needs the whole feed.
    global.mswMockServer.use(...accountsWith({ transactions_backfill_cursor: null }), feed({ older: [120, 200] }));
    expect(await sync()).toHaveLength(6);

    expect(await sync()).toHaveLength(6);
    expect(bookedAfter).toEqual([null, null, null, format(subDays(new Date(), 15), 'yyyy-MM-dd')]);
    expect(await helpers.getAccount({ id: accountId, raw: true })).toMatchObject({ currentBalance: 7628.99 });

    // The balance before a late row is worked back from the bank's figure, so it includes that spending.
    const rows = await helpers.getBalanceHistory({ accountId, raw: true });
    const balanceOn = (daysAgo: number) => helpers.balanceOn({ rows, date: subDays(new Date(), daysAgo) });
    const lateRow = (await accountTransactions({ accountId })).find((tx) => tx.originalId === '1020')!;
    expect(balanceOn(121) - balanceOn(119)).toBeCloseTo(Number(lateRow.refAmount), 2);
  }, 60_000);
});
