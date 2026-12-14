import type { BulkTransferScanItem, RecordId, TransactionModel } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { filterItemsByScore, getConfidenceColors, removeLinkedPairs } from './scan-items';

const tx = (id: string) => ({ id }) as TransactionModel;
const item = ({ expenseId, matches }: { expenseId: string; matches: [string, number][] }): BulkTransferScanItem => ({
  expense: tx(expenseId),
  matches: matches.map(([id, confidence]) => ({ transaction: tx(id), confidence })),
});
const ids = (items: BulkTransferScanItem[]) => items.map((i) => [i.expense.id, i.matches.map((m) => m.transaction.id)]);

describe('filterItemsByScore', () => {
  const items = [
    item({
      expenseId: 'e1',
      matches: [
        ['i1', 100],
        ['i2', 60],
      ],
    }),
    item({ expenseId: 'e2', matches: [['i3', 70]] }),
  ];

  it('keeps matches at or above the floor and drops expenses left with none', () => {
    expect(ids(filterItemsByScore({ items, minConfidence: 70 }))).toEqual([
      ['e1', ['i1']],
      ['e2', ['i3']],
    ]);
    expect(ids(filterItemsByScore({ items, minConfidence: 100 }))).toEqual([['e1', ['i1']]]);
  });

  it('keeps everything at the lowest floor', () => {
    expect(filterItemsByScore({ items, minConfidence: 50 })).toEqual(items);
  });
});

describe('removeLinkedPairs', () => {
  it('drops linked expenses and their incomes from other expenses', () => {
    const items = [
      item({ expenseId: 'e1', matches: [['i1', 100]] }),
      item({
        expenseId: 'e2',
        matches: [
          ['i1', 80],
          ['i2', 60],
        ],
      }),
      item({ expenseId: 'e3', matches: [['i1', 90]] }),
    ];

    const result = removeLinkedPairs({ items, pairs: [{ expenseId: 'e1' as RecordId, incomeId: 'i1' as RecordId }] });

    expect(ids(result)).toEqual([['e2', ['i2']]]);
  });
});

describe('getConfidenceColors', () => {
  it('goes from success to warning to destructive as the score falls', () => {
    expect(getConfidenceColors({ confidence: 75 }).text).toBe('text-success-text');
    expect(getConfidenceColors({ confidence: 74 }).text).toBe('text-warning-text');
    expect(getConfidenceColors({ confidence: 49 }).text).toBe('text-destructive-text');
  });
});
