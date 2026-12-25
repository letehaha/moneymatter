import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@i18n/index', () => ({
  __esModule: true,
  t: ({ key, variables }: { key: string; variables?: Record<string, unknown> }) =>
    variables ? `${key} ${JSON.stringify(variables)}` : key,
}));

/* eslint-disable import/first */
import { ACCOUNT_TYPES, asDecimal } from '@bt/shared/types';
import { Money } from '@common/types/money';

import {
  assertRowDeletableOnAccount,
  getBalanceHistoryRebuildBlocker,
  getConnectedDayStart,
  getSeam,
  isBeforeSeam,
  isUserRow,
} from './seam';
/* eslint-enable import/first */

const SEAM_ACCOUNT = {
  type: ACCOUNT_TYPES.lunchflow,
  seamBalance: Money.fromDecimal(1200),
  externalData: {
    bankConnection: {
      linkedAt: '2026-11-10T15:30:00.000Z',
      balanceReconciliation: {
        systemBalance: asDecimal(0),
        externalBalance: asDecimal(0),
        difference: asDecimal(0),
        adjustmentTransactionId: null,
      },
    },
  },
};
const MANUAL_ACCOUNT = { type: ACCOUNT_TYPES.system, seamBalance: null, externalData: null };
const NO_SEAM_ACCOUNT = { ...SEAM_ACCOUNT, seamBalance: null };
const BEFORE_SEAM = '2026-11-09T23:59:59.999Z';
const SEAM_START = '2026-11-10T00:00:00.000Z';
const manualRow = ({ time }: { time: string }) => ({ accountType: ACCOUNT_TYPES.system, time });
const adjustment = ({ time }: { time: string }) => ({
  ...manualRow({ time }),
  externalData: { balanceAdjustment: true },
});
const bankRow = { accountType: ACCOUNT_TYPES.lunchflow, time: BEFORE_SEAM };

describe('isUserRow', () => {
  it('takes planned and manual rows as the user’s at any date, and a bank row as the bank’s', () => {
    for (const account of [SEAM_ACCOUNT, NO_SEAM_ACCOUNT, MANUAL_ACCOUNT]) {
      for (const time of [BEFORE_SEAM, SEAM_START]) {
        expect(isUserRow({ account, transaction: manualRow({ time }) })).toBe(true);
      }
      expect(isUserRow({ account, transaction: { ...bankRow, isPlanned: true } })).toBe(true);
      expect(isUserRow({ account, transaction: bankRow })).toBe(false);
    }
  });

  it('locks a balance adjustment on a bank account unless it is dated before the seam', () => {
    expect(isUserRow({ account: SEAM_ACCOUNT, transaction: adjustment({ time: BEFORE_SEAM }) })).toBe(true);
    expect(isUserRow({ account: SEAM_ACCOUNT, transaction: adjustment({ time: SEAM_START }) })).toBe(false);
    expect(isUserRow({ account: NO_SEAM_ACCOUNT, transaction: adjustment({ time: BEFORE_SEAM }) })).toBe(false);
    for (const time of [BEFORE_SEAM, SEAM_START]) {
      expect(isUserRow({ account: MANUAL_ACCOUNT, transaction: adjustment({ time }) })).toBe(true);
    }
  });
});

describe('assertRowDeletableOnAccount', () => {
  it('lets a manual or planned row go at any date, on any account', () => {
    for (const account of [SEAM_ACCOUNT, NO_SEAM_ACCOUNT, MANUAL_ACCOUNT]) {
      for (const time of [BEFORE_SEAM, SEAM_START]) {
        expect(() => assertRowDeletableOnAccount({ account, transaction: manualRow({ time }) })).not.toThrow();
      }
    }
    expect(() =>
      assertRowDeletableOnAccount({ account: SEAM_ACCOUNT, transaction: { ...bankRow, isPlanned: true } }),
    ).not.toThrow();
  });

  it('refuses a bank row and a locked adjustment on a bank account, and opens both on a manual account', () => {
    for (const transaction of [bankRow, adjustment({ time: SEAM_START })]) {
      for (const account of [SEAM_ACCOUNT, NO_SEAM_ACCOUNT]) {
        expect(() => assertRowDeletableOnAccount({ account, transaction })).toThrow(
          'transactions.cannotDeleteExternal',
        );
      }
      expect(() => assertRowDeletableOnAccount({ account: MANUAL_ACCOUNT, transaction })).not.toThrow();
    }
    expect(() =>
      assertRowDeletableOnAccount({ account: SEAM_ACCOUNT, transaction: adjustment({ time: BEFORE_SEAM }) }),
    ).not.toThrow();
  });
});

describe('isBeforeSeam', () => {
  it('compares against UTC midnight of the link day, for Date and string times', () => {
    expect(isBeforeSeam({ account: SEAM_ACCOUNT, time: '2026-11-09T23:59:59.999Z' })).toBe(true);
    expect(isBeforeSeam({ account: SEAM_ACCOUNT, time: new Date('2026-11-10T00:00:00.000Z') })).toBe(false);
    expect(isBeforeSeam({ account: { ...SEAM_ACCOUNT, seamBalance: null }, time: '2026-11-01T00:00:00.000Z' })).toBe(
      false,
    );
  });
});

describe('getSeam and getBalanceHistoryRebuildBlocker', () => {
  const BANK_CREATED = {
    type: ACCOUNT_TYPES.monobank,
    bankDataProviderConnectionId: 'conn-1',
    seamBalance: Money.fromDecimal(1000),
    externalData: { balanceHistory: { startsOn: '2026-11-05', connectedAt: '2026-11-12T10:00:00.000Z' } },
  };

  it('starts a bank-created seam at `startsOn` but its connected day at `connectedAt`, and a link day wins over both', () => {
    expect(getConnectedDayStart(MANUAL_ACCOUNT)).toBeNull();
    expect(getConnectedDayStart(SEAM_ACCOUNT)?.toISOString()).toBe('2026-11-10T00:00:00.000Z');
    expect(getConnectedDayStart(BANK_CREATED)?.toISOString()).toBe('2026-11-12T00:00:00.000Z');
    expect(
      getConnectedDayStart({
        externalData: { ...BANK_CREATED.externalData, ...SEAM_ACCOUNT.externalData },
      })?.toISOString(),
    ).toBe('2026-11-10T00:00:00.000Z');
    expect(getSeam({ account: BANK_CREATED })?.seamStart.toISOString()).toBe('2026-11-05T00:00:00.000Z');
    expect(getSeam({ account: { ...BANK_CREATED, seamBalance: null } })).toBeNull();
    expect(
      getSeam({
        account: { ...BANK_CREATED, externalData: { ...BANK_CREATED.externalData, ...SEAM_ACCOUNT.externalData } },
      })?.seamStart.toISOString(),
    ).toBe('2026-11-10T00:00:00.000Z');
  });

  it('accepts only a bank account with no seam, link, pending stamp or earlier disconnect', () => {
    const blocker = (account: Record<string, unknown>) =>
      getBalanceHistoryRebuildBlocker({
        account: { ...BANK_CREATED, seamBalance: null, externalData: null, ...account } as never,
      });

    expect(blocker({})).toBeNull();
    expect(blocker({ type: ACCOUNT_TYPES.system, bankDataProviderConnectionId: undefined })).toBe('not-bank-account');
    expect(blocker({ seamBalance: Money.fromDecimal(1), externalData: BANK_CREATED.externalData })).toBe('has-seam');
    expect(blocker({ externalData: SEAM_ACCOUNT.externalData })).toBe('linked-by-user');
    expect(blocker({ externalData: { balanceHistory: { startsOn: null, connectedAt: '2026-11-12' } } })).toBe(
      'awaiting-first-sync',
    );
    expect(blocker({ externalData: { connectionHistory: {} } })).toBe('reconnected');
  });
});
