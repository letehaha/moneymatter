import { AMOUNT_FILTER_CURRENCY } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';

import { toServiceFilters, transactionFiltersSchema } from './transaction-filters';

describe('toServiceFilters', () => {
  it('maps the amount bounds onto the transaction amount by default', () => {
    const filters = toServiceFilters({ amountGte: 10, amountLte: 20 });

    expect(filters.amountGte!.toNumber()).toBe(10);
    expect(filters.amountLte!.toNumber()).toBe(20);
    expect(filters.refAmountGte).toBeUndefined();
    expect(filters.refAmountLte).toBeUndefined();
    expect(filters).not.toHaveProperty('amountCurrency');
  });

  it('maps the amount bounds onto the base-currency amount when asked', () => {
    const filters = toServiceFilters({
      amountGte: 10,
      amountLte: 20,
      amountCurrency: AMOUNT_FILTER_CURRENCY.base,
    });

    expect(filters.refAmountGte!.toNumber()).toBe(10);
    expect(filters.refAmountLte!.toNumber()).toBe(20);
    expect(filters.amountGte).toBeUndefined();
    expect(filters.amountLte).toBeUndefined();
    expect(filters).not.toHaveProperty('amountCurrency');
  });

  it('renames the date range and passes the remaining filters through', () => {
    const filters = toServiceFilters({
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-02-01T00:00:00.000Z',
      accountIds: ['account-1'],
      isPlanned: true,
    });

    expect(filters).toMatchObject({
      startDate: '2026-01-01T00:00:00.000Z',
      endDate: '2026-02-01T00:00:00.000Z',
      accountIds: ['account-1'],
      isPlanned: true,
    });
    expect(filters).not.toHaveProperty('from');
    expect(filters).not.toHaveProperty('to');
  });

  it('passes excludedCategoryIds through', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const filters = toServiceFilters(transactionFiltersSchema.parse({ excludedCategoryIds: id }));

    expect(filters.excludedCategoryIds).toEqual([id]);
  });
});

describe('transactionFiltersSchema', () => {
  it('parses comma-separated excludedCategoryIds and rejects non-UUIDs', () => {
    const id1 = '11111111-1111-4111-8111-111111111111';
    const id2 = '22222222-2222-4222-8222-222222222222';

    expect(transactionFiltersSchema.parse({ excludedCategoryIds: `${id1},${id2}` }).excludedCategoryIds).toEqual([
      id1,
      id2,
    ]);
    expect(transactionFiltersSchema.safeParse({ excludedCategoryIds: 'not-a-uuid' }).success).toBe(false);
  });
});
