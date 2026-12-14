import type { SetupAnswers } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { suggestAnswers, suggestionReasonKey } from './questions';

const EMPTY: SetupAnswers = { goals: [], holdings: [], tagSets: [] };

describe('suggestAnswers', () => {
  it('suggests a bank account for holdings whatever the goals', () => {
    expect(suggestAnswers({ question: 'holdings', answers: EMPTY })).toEqual({ holdings: ['bank'] });
  });

  it('suggests loans only with the debt goal, and investments with the invest goal', () => {
    expect(suggestAnswers({ question: 'holdings', answers: { ...EMPTY, goals: ['debt', 'invest'] } })).toEqual({
      holdings: ['bank', 'loans', 'invest'],
    });
    expect(suggestAnswers({ question: 'holdings', answers: { ...EMPTY, goals: ['save'] } })).toEqual({
      holdings: ['bank'],
    });
  });

  it('suggests priority tags, plus business tags with the business holding', () => {
    expect(suggestAnswers({ question: 'tagSets', answers: EMPTY })).toEqual({ tagSets: ['priority'] });
    expect(suggestAnswers({ question: 'tagSets', answers: { ...EMPTY, holdings: ['business'] } })).toEqual({
      tagSets: ['priority', 'business'],
    });
  });

  it('suggests nothing for goals', () => {
    expect(suggestAnswers({ question: 'goals', answers: EMPTY })).toEqual({});
  });
});

describe('suggestionReasonKey', () => {
  it('returns the reason of a suggested option', () => {
    expect(suggestionReasonKey({ question: 'holdings', value: 'bank', answers: EMPTY })).toBe(
      'auth.welcome.reasons.bank',
    );
    expect(suggestionReasonKey({ question: 'holdings', value: 'loans', answers: { ...EMPTY, goals: ['debt'] } })).toBe(
      'auth.welcome.reasons.debt',
    );
  });

  it('returns null when the rule does not apply', () => {
    expect(suggestionReasonKey({ question: 'holdings', value: 'loans', answers: EMPTY })).toBeNull();
    expect(suggestionReasonKey({ question: 'tagSets', value: 'business', answers: EMPTY })).toBeNull();
    expect(suggestionReasonKey({ question: 'holdings', value: 'credit', answers: EMPTY })).toBeNull();
  });
});
