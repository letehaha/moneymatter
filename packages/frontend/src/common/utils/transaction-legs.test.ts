import { legMatchesFilters } from '@bt/shared/transactions/leg-filters';
import { BLANK_FILTER_VALUE, type RecordId, type TransactionModel, type TransactionSplitModel } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { type TransactionLeg, getMatchedNote, getTransactionLegs, getTransactionTags } from './transaction-legs';

const tag = (id: string) => ({ id: id as RecordId, name: id, color: '#000', icon: null });

const split = (overrides: Record<string, unknown>) =>
  ({
    id: 's1',
    categoryId: 'home',
    amount: 30,
    refAmount: 60,
    note: null,
    tags: [],
    ...overrides,
  }) as unknown as TransactionSplitModel;

const buildTx = (overrides: Record<string, unknown> = {}) =>
  ({
    amount: 100,
    refAmount: 200,
    categoryId: 'food',
    tags: [tag('trip')],
    splits: [],
    ...overrides,
  }) as unknown as TransactionModel;

describe('getTransactionTags', () => {
  it('merges transaction and split tags, each once', () => {
    const tx = buildTx({
      splits: [split({ tags: [tag('trip'), tag('gift')] }), split({ id: 's2', tags: [tag('work')] })],
    });

    expect(getTransactionTags({ transaction: tx }).map((item) => item.id)).toEqual(['trip', 'gift', 'work']);
  });

  it('returns an empty list for an untagged transaction', () => {
    expect(getTransactionTags({ transaction: buildTx({ tags: undefined, splits: undefined }) })).toEqual([]);
  });
});

describe('getTransactionLegs', () => {
  it('gives the main category the remainder and each split the transaction tags plus its own', () => {
    const legs = getTransactionLegs({ transaction: buildTx({ splits: [split({ tags: [tag('gift')] })] }) });

    expect(legs).toEqual([
      { key: 'primary', categoryId: 'food', amount: 70, refAmount: 140, tags: [tag('trip')], note: null },
      { key: 's1', categoryId: 'home', amount: 30, refAmount: 60, tags: [tag('trip'), tag('gift')], note: null },
    ]);
  });

  it('drops the main part when the splits cover the whole amount, despite float noise', () => {
    const legs = getTransactionLegs({
      transaction: buildTx({
        amount: 0.3,
        refAmount: 0.3,
        splits: [split({ amount: 0.1, refAmount: 0.1 }), split({ id: 's2', amount: 0.2, refAmount: 0.2 })],
      }),
    });

    expect(legs.map((leg) => leg.key)).toEqual(['s1', 's2']);
  });

  it('lets a split share the main category', () => {
    const legs = getTransactionLegs({ transaction: buildTx({ splits: [split({ categoryId: 'food' })] }) });

    expect(legs.map((leg) => [leg.key, leg.categoryId])).toEqual([
      ['primary', 'food'],
      ['s1', 'food'],
    ]);
  });
});

describe('legMatchesFilters on transaction legs', () => {
  const [primaryLeg, splitTxLeg] = getTransactionLegs({
    transaction: buildTx({ tags: [], splits: [split({ tags: [tag('gift')] })] }),
  });
  const toFilterLeg = (leg: TransactionLeg) => ({
    categoryId: leg.categoryId,
    tagIds: leg.tags.map((item) => item.id),
  });
  const primary = toFilterLeg(primaryLeg!);
  const splitLeg = toFilterLeg(splitTxLeg!);

  it('matches every part with no filters', () => {
    expect(legMatchesFilters({ leg: primary, filters: {} })).toBe(true);
  });

  it('matches only the parts carrying an included tag', () => {
    const filters = { tagIds: ['gift'] };
    expect(legMatchesFilters({ leg: primary, filters })).toBe(false);
    expect(legMatchesFilters({ leg: splitLeg, filters })).toBe(true);
  });

  it('matches untagged parts with the blank tag filter', () => {
    const filters = { tagIds: [BLANK_FILTER_VALUE] };
    expect(legMatchesFilters({ leg: primary, filters })).toBe(true);
    expect(legMatchesFilters({ leg: splitLeg, filters })).toBe(false);
  });

  it('drops a part carrying an excluded tag', () => {
    expect(legMatchesFilters({ leg: splitLeg, filters: { excludedTagIds: ['gift'] } })).toBe(false);
    expect(legMatchesFilters({ leg: primary, filters: { excludedTagIds: ['gift'] } })).toBe(true);
  });

  it('requires the category and the tag filter on the same part', () => {
    expect(legMatchesFilters({ leg: primary, filters: { categoryIds: ['food'], tagIds: ['gift'] } })).toBe(false);
    expect(legMatchesFilters({ leg: splitLeg, filters: { categoryIds: ['home'], tagIds: ['gift'] } })).toBe(true);
  });
});

describe('getMatchedNote', () => {
  const tx = buildTx({
    tags: [],
    note: 'weekly shop',
    matchedAmount: 30,
    splits: [split({ note: 'hand soap', tags: [tag('shared')] })],
  });
  const own = { text: 'weekly shop', hasSplitNote: false };

  it('shows the notes of the matched parts once a split among them has one', () => {
    expect(getMatchedNote({ transaction: tx, filters: { tagIds: ['shared'] } })).toEqual({
      text: 'hand soap',
      hasSplitNote: true,
    });
    expect(getMatchedNote({ transaction: tx, filters: { categoryIds: ['food', 'home'] } })).toEqual({
      text: 'weekly shop · hand soap',
      hasSplitNote: true,
    });
    const sameNotes = { ...tx, splits: [split({ note: 'weekly shop', tags: [tag('shared')] })] };
    expect(getMatchedNote({ transaction: sameNotes, filters: { categoryIds: ['food', 'home'] } })).toEqual({
      text: 'weekly shop',
      hasSplitNote: true,
    });
  });

  it('keeps the transaction note when unfiltered, only the main part matches, or matched splits have no note', () => {
    expect(getMatchedNote({ transaction: { ...tx, matchedAmount: null }, filters: { tagIds: ['shared'] } })).toEqual(
      own,
    );
    expect(getMatchedNote({ transaction: tx, filters: undefined })).toEqual(own);
    expect(getMatchedNote({ transaction: tx, filters: { categoryIds: ['food'] } })).toEqual(own);
    const noSplitNote = { ...tx, splits: [split({ tags: [tag('shared')] })] };
    expect(getMatchedNote({ transaction: noSplitNote, filters: { tagIds: ['shared'] } })).toEqual(own);
  });
});
