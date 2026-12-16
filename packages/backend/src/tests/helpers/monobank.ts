import { BANK_PROVIDER_TYPE, ExternalMonobankTransactionResponse, asCents } from '@bt/shared/types';
import { faker } from '@faker-js/faker';
import Accounts from '@models/accounts.model';
import Transactions from '@models/transactions.model';
import * as helpers from '@tests/helpers';
import { getMockedClientData } from '@tests/mocks/monobank/data';
import { VALID_MONOBANK_TOKEN, getMonobankTransactionsMock } from '@tests/mocks/monobank/mock-api';
import { subDays } from 'date-fns';

/**
 * Explicit payload for one mocked Monobank transaction. Money fields are plain numbers
 * (cents, negative for an expense) and `time` accepts a `Date` alongside Monobank's unix
 * seconds, so a test can pin an exact amount/date pair against a planned transaction.
 */
export interface MonobankTransactionOverride extends Partial<
  Omit<
    ExternalMonobankTransactionResponse,
    'time' | 'amount' | 'operationAmount' | 'commissionRate' | 'cashbackAmount' | 'balance'
  >
> {
  time?: number | Date;
  amount?: number;
  operationAmount?: number;
  commissionRate?: number;
  cashbackAmount?: number;
  balance?: number;
}

const buildMockedTransaction = ({
  time = new Date(),
  amount = -1000,
  operationAmount,
  commissionRate = 0,
  cashbackAmount = 0,
  balance = 0,
  ...rest
}: MonobankTransactionOverride = {}): ExternalMonobankTransactionResponse => ({
  id: faker.string.uuid(),
  description: '',
  mcc: 0,
  originalMcc: 0,
  hold: false,
  currencyCode: 980,
  comment: '',
  receiptId: '',
  invoiceId: '',
  counterEdrpou: '',
  counterIban: '',
  counterName: '',
  ...rest,
  time: Math.floor((time instanceof Date ? time.getTime() : time * 1000) / 1000),
  amount: asCents(amount),
  operationAmount: asCents(operationAmount ?? amount),
  commissionRate: asCents(commissionRate),
  cashbackAmount: asCents(cashbackAmount),
  balance: asCents(balance),
});

const getMockedTransactionData = (
  amount = 1,
  { initialBalance }: { initialBalance?: number } = {},
): ExternalMonobankTransactionResponse[] => {
  const currentDate = helpers.randomDate();
  // To make balance change realistic, we store initial one here and the sub below
  let initialAccountBalance = initialBalance ?? faker.number.int({ min: 10000, max: 9999999 });

  return Array.from({ length: amount }, (_, index) => {
    const txAmount = faker.number.int({ min: 1000, max: 99999 });
    // Make expenses and incomes
    const realisticAmount = index % 3 ? txAmount : txAmount * -1;
    const newBalance = (initialAccountBalance = initialAccountBalance + realisticAmount);

    return {
      id: faker.string.uuid(),
      time: Math.abs(subDays(currentDate, index).getTime() / 1000),
      description: '',
      mcc: faker.number.int(300),
      originalMcc: faker.number.int(300),
      hold: false,
      amount: asCents(realisticAmount),
      operationAmount: asCents(faker.number.int(10000)),
      currencyCode: faker.number.int({ min: 10, max: 999 }),
      commissionRate: asCents(0),
      cashbackAmount: asCents(0),
      balance: asCents(newBalance),
      comment: '',
      receiptId: '',
      invoiceId: '',
      counterEdrpou: '',
      counterIban: '',
      counterName: '',
      __mocked: true,
    };
  });
};

/**
 * Creates a Monobank connection WITHOUT connecting accounts or triggering sync.
 * This allows tests to set up mocks before any sync happens.
 * Use mockTransactions() after pair() to actually sync transactions with mocked data.
 */
const pairMonobankUser = async (token: string = VALID_MONOBANK_TOKEN) => {
  // Only create the connection - don't connect accounts yet
  // This avoids triggering auto-sync before tests can set up mocks
  const { connectionId } = await helpers.bankDataProviders.connectProvider({
    providerType: BANK_PROVIDER_TYPE.MONOBANK,
    credentials: { apiToken: token },
    raw: true,
  });

  return { connectionId };
};

const getTransactions = async () => {
  return helpers.extractResponse(
    await helpers.makeRequest({
      method: 'get',
      url: '/transactions',
    }),
  );
};

/**
 * `transactions` pins the exact payloads the bank returns; without it the mock invents
 * `amount` random rows, which can never line up with a planned transaction.
 */
const addTransactions = async ({
  amount = 10,
  transactions: explicitTransactions,
}: { amount?: number; transactions?: MonobankTransactionOverride[] } = {}): Promise<{
  account: Accounts;
  transactions: Transactions[];
}> => {
  // Generate mocked transactions data first (we'll use initial balance later if account exists)
  let mockedTransactions = explicitTransactions
    ? explicitTransactions.map((override) => buildMockedTransaction(override))
    : getMockedTransactionData(amount);

  // Check if there's already a connected Monobank connection
  const { connections } = await helpers.bankDataProviders.listUserConnections({ raw: true });
  const existingConnection = connections.find(
    (c: { providerType: string }) => c.providerType === BANK_PROVIDER_TYPE.MONOBANK,
  );

  let connectionId: string;
  let account: Accounts | null;

  if (existingConnection) {
    // Use existing connection
    connectionId = existingConnection.id;

    // Get existing accounts for this connection
    const { connection } = await helpers.bankDataProviders.getConnectionDetails({
      connectionId,
      raw: true,
    });

    if (connection.accounts.length > 0) {
      // Accounts already connected - just get the account and sync with mocked data
      // Connection details list accounts in no fixed order; the first created (lowest UUIDv7)
      // is the one the connect branches below returned.
      const [firstAccount] = connection.accounts.toSorted((a, b) => a.id.localeCompare(b.id));
      account = await Accounts.findByPk(firstAccount!.id);

      if (account && !explicitTransactions) {
        // Regenerate mocked transactions with correct initial balance
        mockedTransactions = getMockedTransactionData(amount, {
          initialBalance: account.initialBalance.toCents(),
        });
      }
    } else {
      // Connection exists but no accounts - set up mock BEFORE connecting
      // because connectSelectedAccounts triggers auto-sync
      global.mswMockServer.use(getMonobankTransactionsMock({ response: mockedTransactions }));

      const { accounts: externalAccounts } = await helpers.bankDataProviders.listExternalAccounts({
        connectionId,
        raw: true,
      });
      const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
        connectionId,
        accountExternalIds: externalAccounts.map((acc) => acc.externalId),
        raw: true,
      });
      account = await Accounts.findByPk(syncedAccounts[0]!.id);

      // Wait for auto-sync to complete via BullMQ
      await helpers.sleep(2000);

      const transactions = await getTransactions();
      return { account: account!, transactions };
    }
  } else {
    // No existing connection - create connection, set up mock, then connect accounts
    const { connectionId: newConnectionId } = await pairMonobankUser();
    connectionId = newConnectionId;

    // Set up mock BEFORE connecting accounts (auto-sync uses this mock)
    global.mswMockServer.use(getMonobankTransactionsMock({ response: mockedTransactions }));

    const { accounts: externalAccounts } = await helpers.bankDataProviders.listExternalAccounts({
      connectionId,
      raw: true,
    });
    const { syncedAccounts } = await helpers.bankDataProviders.connectSelectedAccounts({
      connectionId,
      accountExternalIds: externalAccounts.map((acc) => acc.externalId),
      raw: true,
    });
    account = await Accounts.findByPk(syncedAccounts[0]!.id);

    // Wait for auto-sync to complete via BullMQ
    await helpers.sleep(2000);

    const transactions = await getTransactions();
    return { account: account!, transactions };
  }

  if (!account) {
    throw new Error('Account not found after pairing');
  }

  // For existing accounts, set up mock and trigger sync explicitly
  global.mswMockServer.use(getMonobankTransactionsMock({ response: mockedTransactions }));

  // Trigger transaction sync
  await helpers.bankDataProviders.syncTransactionsForAccount({
    connectionId,
    accountId: account.id,
    raw: true,
  });

  // Let server some time to process transactions via queues
  await helpers.sleep(2000);

  const transactions = await getTransactions();

  return { account, transactions };
};

export default {
  pair: pairMonobankUser,
  getTransactions,
  mockTransactions: addTransactions,
  mockedClientData: getMockedClientData,
  mockedTransactionData: getMockedTransactionData,
  buildTransaction: buildMockedTransaction,
  mockedToken: VALID_MONOBANK_TOKEN,
};
