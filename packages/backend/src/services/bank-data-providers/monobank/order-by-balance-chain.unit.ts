import { describe, expect, it } from '@jest/globals';

import { orderByBalanceChain } from './order-by-balance-chain';

const income = { amount: 100, balance: 600 };
const expense = { amount: -100, balance: 500 };

describe('orderByBalanceChain', () => {
  it('orders a zero-sum pair from the anchor, in either input order', () => {
    expect(orderByBalanceChain({ rows: [expense, income], anchorBalance: 500 })).toEqual([income, expense]);
    expect(orderByBalanceChain({ rows: [income, expense], anchorBalance: 600 })).toEqual([expense, income]);
  });

  it('cannot order a zero-sum pair without an anchor', () => {
    expect(orderByBalanceChain({ rows: [expense, income] })).toBeNull();
    expect(orderByBalanceChain({ rows: [expense, income], anchorBalance: 1 })).toBeNull();
  });

  it('orders an open chain without an anchor', () => {
    const second = { amount: -30, balance: 570 };
    expect(orderByBalanceChain({ rows: [second, income] })).toEqual([income, second]);
    expect(orderByBalanceChain({ rows: [second, income], anchorBalance: 1 })).toEqual([income, second]);
  });

  it('returns null for rows that form no chain and leaves single rows alone', () => {
    expect(orderByBalanceChain({ rows: [income, { amount: 5, balance: 9 }] })).toBeNull();
    expect(orderByBalanceChain({ rows: [income] })).toEqual([income]);
  });
});
