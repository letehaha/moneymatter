import { BANK_PROVIDER_TYPE, type SyncStatusChangedPayload } from '@bt/shared/types';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { logger } from '@js/utils/logger';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import Payees from '@models/payees.model';
import { SSE_EVENT_TYPES, sseManager } from '@services/common/sse';
import * as helpers from '@tests/helpers';
import {
  SYNCI_CARD_ID,
  SYNCI_CHECKING_ID,
  VALID_SYNCI_TOKEN,
  getSynciTransactionsMock,
  synciTransaction,
} from '@tests/mocks/synci/mock-api';
import { DatabaseError } from 'sequelize';

import { SyncStatus } from '../sync/sync-status-tracker';

const makeDeadlock = () => new DatabaseError(Object.assign(new Error('deadlock detected'), { code: '40P01', sql: '' }));

// The second row of a merchant promotes it to a payee, which is the insert the deadlock is injected into.
const sharedPayeeRows = [SYNCI_CHECKING_ID, SYNCI_CARD_ID].flatMap((accountId, index) => [
  synciTransaction({ id: 9000 + index * 10, amount: '-4.50', daysAgo: 3, payee: 'Shared Cafe', accountId }),
  synciTransaction({ id: 9001 + index * 10, amount: '-6.20', daysAgo: 2, payee: 'Shared Cafe', accountId }),
]);

const doomedRows = [
  synciTransaction({ id: 9100, amount: '-3.00', daysAgo: 1, payee: 'Doomed Bakery' }),
  synciTransaction({ id: 9101, amount: '-3.50', daysAgo: 1, payee: 'Doomed Bakery' }),
];

const syncStatuses = async () => {
  const { accounts } = await helpers.bankDataProviders.getAccountsSyncStatus({ raw: true });
  return Object.fromEntries(accounts.map((a) => [a.accountId, a.status]));
};

describe('Bank sync deadlock retry', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps a retried deadlock out of the sync statuses and reports FAILED only when the retry fails', async () => {
    // Status events are emitted only to users with an open SSE connection.
    jest.spyOn(sseManager, 'hasConnections').mockReturnValue(true);
    const failedEvents: string[] = [];
    jest.spyOn(sseManager, 'sendToUser').mockImplementation(({ event, data }) => {
      if (event !== SSE_EVENT_TYPES.SYNC_STATUS_CHANGED) return;
      for (const account of (data as SyncStatusChangedPayload).accounts) {
        if (account.status === SyncStatus.FAILED) failedEvents.push(account.accountId);
      }
    });
    const logError = jest.spyOn(logger, 'error');
    const syncErrorLogs = () =>
      logError.mock.calls.filter(([entry]) => (entry as { message?: string }).message === '[Synci] Sync error:').length;

    global.mswMockServer.use(getSynciTransactionsMock({ transactions: sharedPayeeRows }));
    const { connectionId } = await helpers.bankDataProviders.connectProvider({
      providerType: BANK_PROVIDER_TYPE.SYNCI,
      credentials: { apiKey: VALID_SYNCI_TOKEN },
      raw: true,
    });

    // A real deadlock between the two concurrent syncs depends on timing, so one is injected.
    const createPayee = jest.spyOn(Payees, 'create').mockRejectedValueOnce(makeDeadlock());
    const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
      connectionId,
      accountExternalIds: [String(SYNCI_CHECKING_ID), String(SYNCI_CARD_ID)],
      raw: true,
    });
    const checkingId = syncedAccounts.find((a) => a.externalId === String(SYNCI_CHECKING_ID))!.id;
    const cardId = syncedAccounts.find((a) => a.externalId === String(SYNCI_CARD_ID))!.id;

    expect(createPayee).toHaveBeenCalled();
    expect(failedEvents).toEqual([]);
    expect(syncErrorLogs()).toBe(0);
    expect(await syncStatuses()).toEqual({ [checkingId]: SyncStatus.COMPLETED, [cardId]: SyncStatus.COMPLETED });
    expect(await helpers.getTransactions({ accountIds: [checkingId], raw: true })).toHaveLength(2);
    expect(await helpers.getTransactions({ accountIds: [cardId], raw: true })).toHaveLength(2);

    // The retry deadlocks too: the account must end FAILED, not stay SYNCING.
    createPayee.mockClear();
    createPayee.mockRejectedValue(makeDeadlock());
    global.mswMockServer.use(getSynciTransactionsMock({ transactions: [...sharedPayeeRows, ...doomedRows] }));
    const sync = () => helpers.bankDataProviders.syncTransactionsForAccount({ connectionId, accountId: checkingId });
    expect((await sync()).status).toBe(500);
    expect(createPayee).toHaveBeenCalledTimes(2);
    expect(syncErrorLogs()).toBe(1);
    expect(failedEvents).toEqual([checkingId]);
    expect(await syncStatuses()).toEqual({ [checkingId]: SyncStatus.FAILED, [cardId]: SyncStatus.COMPLETED });

    // The retry fails before the provider runs, where no other code writes a status.
    createPayee.mockImplementationOnce(async () => {
      jest.spyOn(BankDataProviderConnections, 'findOne').mockResolvedValueOnce(null);
      throw makeDeadlock();
    });
    expect((await sync()).status).toBe(404);
    expect(await syncStatuses()).toEqual({ [checkingId]: SyncStatus.FAILED, [cardId]: SyncStatus.COMPLETED });
    expect(await helpers.getTransactions({ accountIds: [checkingId], raw: true })).toHaveLength(2);
  });
});
