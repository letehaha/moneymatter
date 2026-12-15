import { api } from '@/api/_api';
import { loadTransactions } from '@/api/transactions';
import { AMOUNT_FILTER_CURRENCY, FILTER_OPERATION, TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_FILTERS, FiltersStruct, SELECTABLE_TRANSFER_NATURES } from './const';
import {
  buildFilterParams,
  buildTriStateParam,
  buildTransferNaturesParam,
  parseStoredFilters,
} from './transactions-with-filters';

vi.mock('@/api/_api', () => ({
  api: { get: vi.fn(() => Promise.resolve([])) },
}));

const apiGet = vi.mocked(api.get);

const makeFilters = (overrides: Partial<FiltersStruct> = {}): FiltersStruct => ({
  ...DEFAULT_FILTERS,
  ...overrides,
});

describe('buildTransferNaturesParam', () => {
  it('returns undefined when all natures are selected (no narrowing)', () => {
    expect(buildTransferNaturesParam(makeFilters())).toBeUndefined();
  });

  it('returns undefined when transfers are excluded entirely', () => {
    expect(
      buildTransferNaturesParam(
        makeFilters({
          transferFilter: FILTER_OPERATION.exclude,
          transferNatures: [TRANSACTION_TRANSFER_NATURE.common_transfer],
        }),
      ),
    ).toBeUndefined();
  });

  it('includes not_transfer alongside the selection when transfers are not "only"', () => {
    const result = buildTransferNaturesParam(
      makeFilters({
        transferNatures: [TRANSACTION_TRANSFER_NATURE.transfer_to_portfolio],
      }),
    );

    expect(result).toEqual([
      TRANSACTION_TRANSFER_NATURE.not_transfer,
      TRANSACTION_TRANSFER_NATURE.transfer_to_portfolio,
    ]);
  });

  it('omits not_transfer when the transfers toggle is "only"', () => {
    const result = buildTransferNaturesParam(
      makeFilters({
        transferFilter: FILTER_OPERATION.only,
        transferNatures: [TRANSACTION_TRANSFER_NATURE.common_transfer, TRANSACTION_TRANSFER_NATURE.transfer_out_wallet],
      }),
    );

    expect(result).toEqual([
      TRANSACTION_TRANSFER_NATURE.common_transfer,
      TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
    ]);
  });

  it('returns only not_transfer when no natures are selected and transfers are "all"', () => {
    const result = buildTransferNaturesParam(makeFilters({ transferNatures: [] }));

    expect(result).toEqual([TRANSACTION_TRANSFER_NATURE.not_transfer]);
  });

  it('treats a full manual selection the same as the default (no narrowing)', () => {
    const result = buildTransferNaturesParam(makeFilters({ transferNatures: [...SELECTABLE_TRANSFER_NATURES] }));

    expect(result).toBeUndefined();
  });
});

describe('buildTriStateParam', () => {
  it('returns undefined for "all" so both planned and real rows come back', () => {
    expect(buildTriStateParam({ value: FILTER_OPERATION.all })).toBeUndefined();
  });

  it('returns true for "only"', () => {
    expect(buildTriStateParam({ value: FILTER_OPERATION.only })).toBe(true);
  });

  it('returns false for "exclude"', () => {
    expect(buildTriStateParam({ value: FILTER_OPERATION.exclude })).toBe(false);
  });
});

describe('loadTransactions isPlanned query param', () => {
  beforeEach(() => {
    apiGet.mockClear();
  });

  const queryOf = (call: number = 0) => apiGet.mock.calls[call]![1] as Record<string, unknown>;

  // `false` is falsy and the api client strips falsy query values, so the
  // "exclude planned" filter only survives the trip as a string.
  it('sends "false" so the exclude-planned filter is not stripped', async () => {
    await loadTransactions({ isPlanned: buildTriStateParam({ value: FILTER_OPERATION.exclude }) });

    expect(queryOf()).toHaveProperty('isPlanned', 'false');
  });

  it('sends "true" for the only-planned filter', async () => {
    await loadTransactions({ isPlanned: buildTriStateParam({ value: FILTER_OPERATION.only }) });

    expect(queryOf()).toHaveProperty('isPlanned', 'true');
  });

  it('leaves isPlanned absent when the filter is not narrowing', async () => {
    await loadTransactions({ isPlanned: buildTriStateParam({ value: FILTER_OPERATION.all }) });

    expect(queryOf().isPlanned).toBeUndefined();
  });

  it('sends hasAttachment as "false" so the without-attachments filter is not stripped', async () => {
    await loadTransactions({ hasAttachment: buildTriStateParam({ value: FILTER_OPERATION.exclude }) });

    expect(queryOf()).toHaveProperty('hasAttachment', 'false');
  });
});

describe('parseStoredFilters', () => {
  it('revives start/end dates and keeps sorting', () => {
    const raw = JSON.stringify({
      filters: { start: new Date('2026-01-01T00:00:00Z'), end: undefined, accountIds: ['a'] },
      sorting: { sortBy: 'time', order: 'ASC' },
    });
    const parsed = parseStoredFilters({ raw });
    expect(parsed?.filters.start).toBeInstanceOf(Date);
    expect(parsed?.filters.start?.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(parsed?.filters.accountIds).toEqual(['a']);
    expect(parsed?.sorting).toEqual({ sortBy: 'time', order: 'ASC' });
  });

  it('returns null for missing, malformed, or shapeless input', () => {
    expect(parseStoredFilters({ raw: null })).toBeNull();
    expect(parseStoredFilters({ raw: '{not json' })).toBeNull();
    expect(parseStoredFilters({ raw: '{"foo":1}' })).toBeNull();
  });
});

describe('buildFilterParams', () => {
  it('maps the filter state to query params and drops everything that narrows nothing', () => {
    const start = new Date('2026-08-01T00:00:00.000Z');
    const params = buildFilterParams({
      filter: {
        ...DEFAULT_FILTERS,
        start,
        accountIds: ['account-1'],
        tagIds: [],
        amountGte: 0,
        amountLte: 50,
        plannedFilter: FILTER_OPERATION.exclude,
        attachmentFilter: FILTER_OPERATION.only,
      } as FiltersStruct,
    });

    expect(params).toMatchObject({
      from: start.toISOString(),
      accountIds: ['account-1'],
      amountLte: 50,
      isPlanned: false,
      hasAttachment: true,
    });
    expect(params).not.toHaveProperty('tagIds');
    expect(params).not.toHaveProperty('excludedTagIds');
    expect(params).not.toHaveProperty('amountGte');
    expect(params).not.toHaveProperty('to');
  });

  it('passes tagIds and excludedTagIds together when both are present', () => {
    const params = buildFilterParams({
      filter: makeFilters({ tagIds: ['tag-include'], excludedTagIds: ['tag-exclude'] }),
    });

    expect(params.tagIds).toEqual(['tag-include']);
    expect(params.excludedTagIds).toEqual(['tag-exclude']);
  });
});

describe('buildFilterParams search', () => {
  it('sends the trimmed search text', () => {
    expect(buildFilterParams({ filter: makeFilters({ search: '  coffee shop ' }) }).search).toBe('coffee shop');
  });

  it('omits search when it is empty or only whitespace', () => {
    expect(buildFilterParams({ filter: makeFilters({ search: '   ' }) })).not.toHaveProperty('search');
    expect(buildFilterParams({ filter: makeFilters() })).not.toHaveProperty('search');
  });
});

describe('buildFilterParams amount currency', () => {
  it('omits amountCurrency when the bounds compare the original amount', () => {
    const params = buildFilterParams({ filter: makeFilters({ amountGte: 10 }) });

    expect(params.amountGte).toBe(10);
    expect(params).not.toHaveProperty('amountCurrency');
  });

  it('sends amountCurrency=base when the bounds compare the base-currency amount', () => {
    const params = buildFilterParams({
      filter: makeFilters({ amountGte: 10, amountCurrency: AMOUNT_FILTER_CURRENCY.base }),
    });

    expect(params.amountCurrency).toBe(AMOUNT_FILTER_CURRENCY.base);
  });

  it('omits amountCurrency when no amount bound is set', () => {
    const params = buildFilterParams({ filter: makeFilters({ amountCurrency: AMOUNT_FILTER_CURRENCY.base }) });

    expect(params).not.toHaveProperty('amountCurrency');
  });
});

describe('parseStoredFilters legacy noteIncludes', () => {
  const parse = (filters: object) => parseStoredFilters({ raw: JSON.stringify({ filters }) })?.filters;

  it('maps noteIncludes onto search and drops the old key', () => {
    expect(parse({ noteIncludes: 'amazon, nike' })).toEqual({ search: 'amazon  nike' });
  });

  it('keeps an existing search', () => {
    expect(parse({ noteIncludes: 'lidl', search: 'coffee' })).toEqual({ search: 'coffee' });
  });
});
