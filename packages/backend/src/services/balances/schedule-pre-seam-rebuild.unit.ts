import { ACCOUNT_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@models/accounts.model', () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock('@models/connection', () => ({
  __esModule: true,
  connection: { sequelize: { transaction: (fn: () => Promise<unknown>) => fn() } },
  namespace: { get: () => undefined },
}));
jest.mock('@models/users-currencies.model', () => ({ __esModule: true, default: {}, getBaseCurrency: jest.fn() }));
jest.mock('@services/accounts/lock-account-row', () => ({ __esModule: true, lockAccountRow: jest.fn() }));
jest.mock('@services/accounts/restamp-ref-initial-balance', () => ({
  __esModule: true,
  measureRefInitialBalanceAtBoundary: jest.fn(),
  restampRefInitialBalance: jest.fn(),
}));
jest.mock('@services/exchange-rates/build-daily-pair-rate-resolver', () => ({
  __esModule: true,
  buildDailyPairRateResolver: jest.fn(),
  MS_PER_DAY: 86_400_000,
  toDayKey: (date: Date) => date.toISOString().slice(0, 10),
}));
jest.mock('@services/user-exchange-rate/get-exchange-rate.service', () => ({
  __esModule: true,
  resolveCustomRate: jest.fn(),
}));
jest.mock('@services/user-exchange-rate/resolve-custom-pair-rate', () => ({
  __esModule: true,
  loadCustomCurrencyDailyQuote: jest.fn(),
}));
jest.mock('@services/currencies/custom-currency-codes', () => ({
  __esModule: true,
  includesCustomCurrencyCode: async () => false,
}));
jest.mock('@js/utils', () => ({
  __esModule: true,
  logger: { error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

/* eslint-disable import/first */
import Accounts from '@models/accounts.model';

import { runWithBalanceRevalueBatch, schedulePreSeamRebuild } from './revalue-balance-history.service';
/* eslint-enable import/first */

const SEAM_ACCOUNT = {
  type: ACCOUNT_TYPES.lunchflow,
  seamBalance: Money.fromDecimal(1200),
  externalData: {
    bankConnection: {
      linkedAt: '2026-11-10T15:30:00.000Z',
      linkingStrategy: 'forward-only' as const,
      balanceReconciliation: { systemBalance: 0, externalBalance: 0, difference: 0, adjustmentTransactionId: null },
    },
  },
};
const ACCOUNT_ID = 'account-1';

// The batch scope defers the rebuild, so a pre-seam time needs no DB.
const schedule = (params: Omit<Parameters<typeof schedulePreSeamRebuild>[0], 'accountId'>) =>
  runWithBalanceRevalueBatch(() => schedulePreSeamRebuild({ accountId: ACCOUNT_ID, ...params }));

describe('schedulePreSeamRebuild', () => {
  beforeEach(() => {
    jest.mocked(Accounts.findByPk).mockResolvedValue(SEAM_ACCOUNT as never);
  });

  it('reports a seam account as bank-owned for times on either side of the seam, and across it', async () => {
    const beforeSeam = new Date('2026-11-09T23:59:59.999Z');
    const seamDay = new Date('2026-11-10T00:00:00.000Z');
    for (const times of [[beforeSeam], [seamDay], [beforeSeam, seamDay], []]) {
      expect(await schedule({ times })).toBe(true);
    }
  });

  it('reports a bank account without a seam as bank-owned, and leaves a manual account to the hooks', async () => {
    const times = [new Date('2026-11-12T00:00:00.000Z')];
    jest.mocked(Accounts.findByPk).mockResolvedValue({ ...SEAM_ACCOUNT, seamBalance: null } as never);
    expect(await schedule({ times })).toBe(true);

    jest
      .mocked(Accounts.findByPk)
      .mockResolvedValue({ ...SEAM_ACCOUNT, type: ACCOUNT_TYPES.system, seamBalance: null } as never);
    expect(await schedule({ times })).toBe(false);
  });
});
