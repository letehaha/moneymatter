import { loadTransactions } from '@/api/transactions';
import {
  SORT_DIRECTIONS,
  TRANSACTION_SORT_FIELD,
  TRANSACTION_TRANSFER_NATURE,
  type TransactionModel,
} from '@bt/shared/types';
import { describe, expect, it, vi } from 'vitest';

import { VALUATIONS_PAGE_SIZE, loadAllValuations } from './account-valuations';

vi.mock('@/api/transactions', () => ({ loadTransactions: vi.fn() }));

const mockLoadTransactions = vi.mocked(loadTransactions);

const row = ({ id, valueSetTo }: { id: string; valueSetTo: number | null }) => ({ id, valueSetTo }) as TransactionModel;

describe('loadAllValuations', () => {
  it('pages until a short page and keeps only the valuation rows', async () => {
    const fullPage = Array.from({ length: VALUATIONS_PAGE_SIZE }, (_, index) =>
      row({ id: `fixed-${index}`, valueSetTo: null }),
    );
    fullPage[0] = row({ id: 'first', valueSetTo: 100 });
    mockLoadTransactions.mockResolvedValueOnce(fullPage).mockResolvedValueOnce([row({ id: 'last', valueSetTo: 120 })]);

    const valuations = await loadAllValuations({ accountId: 'house' });

    expect(valuations.map(({ id }) => id)).toEqual(['first', 'last']);
    expect(mockLoadTransactions.mock.calls.map(([params]) => params.offset)).toEqual([0, VALUATIONS_PAGE_SIZE]);
    expect(mockLoadTransactions.mock.calls[0]![0]).toMatchObject({
      accountIds: ['house'],
      transferNatures: [TRANSACTION_TRANSFER_NATURE.transfer_out_wallet],
      sortBy: TRANSACTION_SORT_FIELD.time,
      order: SORT_DIRECTIONS.asc,
    });
  });
});
