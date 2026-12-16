import { ACCOUNT_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@i18n/index', () => ({ __esModule: true, t: ({ key }: { key: string }) => key }));
jest.mock('@services/accounts/lock-account-row', () => ({ __esModule: true, lockAccountRow: jest.fn() }));
jest.mock('@services/common/with-transaction', () => ({
  __esModule: true,
  withTransaction: <T extends unknown[], R>(fn: (...args: T) => Promise<R>) => fn,
}));

/* eslint-disable import/first */
import { ValidationError } from '@js/errors';
import { lockAccountRow } from '@services/accounts/lock-account-row';

import { lockImportTargets, mayConfirmPlan } from './assert-import-target-sync-settled';
/* eslint-enable import/first */

const USER_ID = 1;
const LINK_DAY = new Date('2025-11-08T00:00:00.000Z');

const linkedAccount = ({
  id,
  seamBalance = Money.fromDecimal(1000),
  pendingAbsorb = false,
}: {
  id: string;
  seamBalance?: Money | null;
  pendingAbsorb?: boolean;
}) => ({
  id,
  name: `Account ${id}`,
  type: ACCOUNT_TYPES.lunchflow,
  seamBalance,
  externalData: {
    bankConnection: {
      linkedAt: '2025-11-08T09:00:00.000Z',
      linkingStrategy: 'forward-only',
      balanceReconciliation: { pendingAbsorb },
    },
  },
});

const mockLockedAccounts = ({ accounts }: { accounts: Record<string, unknown> }) =>
  jest
    .mocked(lockAccountRow)
    .mockImplementation((async ({ accountId }: { accountId: string }) => accounts[accountId] ?? null) as never);

describe('lockImportTargets', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('locks each target once in id order and returns the seam of each one that has it', async () => {
    mockLockedAccounts({
      accounts: {
        b: linkedAccount({ id: 'b' }),
        a: { id: 'a', name: 'Cash', type: ACCOUNT_TYPES.system, seamBalance: null, externalData: null },
        c: linkedAccount({ id: 'c', seamBalance: null }),
      },
    });

    const seamStartByAccountId = await lockImportTargets({ userId: USER_ID, accountIds: ['c', 'b', 'a', 'b', 'gone'] });

    expect(seamStartByAccountId).toEqual(new Map([['b', LINK_DAY]]));
    expect(jest.mocked(lockAccountRow).mock.calls.map(([params]) => params.accountId)).toEqual(['a', 'b', 'c', 'gone']);
  });

  it('refuses a linked account whose first sync has not stamped its seam, and only that one', async () => {
    mockLockedAccounts({ accounts: { a: linkedAccount({ id: 'a', seamBalance: null, pendingAbsorb: true }) } });
    await expect(lockImportTargets({ userId: USER_ID, accountIds: ['a'] })).rejects.toBeInstanceOf(ValidationError);

    mockLockedAccounts({ accounts: { a: linkedAccount({ id: 'a', pendingAbsorb: true }) } });
    await expect(lockImportTargets({ userId: USER_ID, accountIds: ['a'] })).resolves.toEqual(
      new Map([['a', LINK_DAY]]),
    );
  });
});

describe('mayConfirmPlan', () => {
  it('lets every row confirm a plan except one dated before a seam', () => {
    const seamStartByAccountId = new Map([['a', LINK_DAY]]);
    const cases = [
      { accountId: 'a', time: '2025-11-07T23:59:59.999Z', expected: false },
      { accountId: 'a', time: '2025-11-08T00:00:00.000Z', expected: true },
      { accountId: 'b', time: '2025-01-01T00:00:00.000Z', expected: true },
    ];
    expect(cases.map(({ accountId, time }) => mayConfirmPlan({ seamStartByAccountId, accountId, time }))).toEqual(
      cases.map(({ expected }) => expected),
    );
  });
});
