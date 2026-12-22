/**
 * @jest-environment <rootDir>/src/services/budget-plans/periods/new-york-timezone-environment.ts
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@models/accounts.model', () => ({ __esModule: true, getAccountById: jest.fn() }));
jest.mock('@models/transactions.model', () => ({ __esModule: true, findWithFilters: jest.fn() }));
jest.mock('@common/lib/currency-precision', () => ({ __esModule: true, getCurrencyDecimals: jest.fn() }));

/* eslint-disable import/first */
import { getCurrencyDecimals } from '@common/lib/currency-precision';
import { getAccountById } from '@models/accounts.model';
import { findWithFilters } from '@models/transactions.model';

import { detectDuplicates } from './detect-duplicates.service';
/* eslint-enable import/first */

const findWithFiltersMock = jest.mocked(findWithFilters);

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getAccountById).mockResolvedValue({ userId: 1, currencyCode: 'USD', type: 'system' } as never);
  jest.mocked(getCurrencyDecimals).mockResolvedValue(2 as never);
  findWithFiltersMock.mockResolvedValue([] as never);
});

describe('detectDuplicates date window under America/New_York', () => {
  const transactions = [
    { date: '2026-03-06', amount: 10, type: 'expense' as const },
    { date: '2026-03-08 14:00:00', amount: 20, type: 'expense' as const },
  ];

  it('spans whole UTC days by default, whatever the server zone', async () => {
    await detectDuplicates({ userId: 1, accountId: 'acc', transactions });

    expect(findWithFiltersMock).toHaveBeenCalledWith(
      expect.objectContaining({ startDate: '2026-03-06T00:00:00.000Z', endDate: '2026-03-08T23:59:59.999Z' }),
    );
  });

  it('spans whole local days of the given zone across spring-forward', async () => {
    await detectDuplicates({ userId: 1, accountId: 'acc', transactions, timezone: 'America/New_York' });

    expect(findWithFiltersMock).toHaveBeenCalledWith(
      expect.objectContaining({ startDate: '2026-03-06T05:00:00.000Z', endDate: '2026-03-09T03:59:59.999Z' }),
    );
  });
});
