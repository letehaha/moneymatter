import { AMOUNT_FILTER_CURRENCY } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';

import { toServiceFilters } from './transaction-filters';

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
});

describe('toServiceFilters reviewed', () => {
  it('passes the reviewed flag through to the service filters', () => {
    expect(toServiceFilters({ reviewed: true }).reviewed).toBe(true);
    expect(toServiceFilters({ reviewed: false }).reviewed).toBe(false);
  });
});
