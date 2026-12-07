import type { SetupAnswers } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { buildPreview, fitCamera } from './build-preview';

const EMPTY: SetupAnswers = { goals: [], holdings: [], tagSets: [] };
const UNSETTLED = { holdings: false, tagSets: false };
const SETTLED = { holdings: true, tagSets: true };

describe('buildPreview', () => {
  it('starts from the seeded dashboard with no optional sidebar sections or tags', () => {
    const preview = buildPreview({ answers: EMPTY, settled: UNSETTLED });

    expect(preview.widgets.map((w) => w.widgetId)).toEqual([
      'balance-trend',
      'latest-records',
      'subscriptions-overview',
      'spending-categories',
    ]);
    expect(preview.widgets[0]).toEqual({ key: 'balance-trend', widgetId: 'balance-trend', colSpan: 2, rowSpan: 1 });
    expect(preview.sections).toEqual([]);
    expect(preview.tagSets).toEqual([]);
  });

  it('shows what a skipped question keeps once the user is past it', () => {
    const preview = buildPreview({ answers: EMPTY, settled: SETTLED });

    expect(preview.sections).toEqual(['portfolios', 'ventures', 'vehicles', 'assets', 'loans']);
    expect(preview.navLinks).toEqual(['loans', 'investments', 'venture']);
    expect(preview.tagSets).toEqual(['priority']);
  });

  it('follows the setup plan for answered questions', () => {
    const preview = buildPreview({
      answers: { goals: ['debt'], holdings: ['bank', 'credit', 'loans', 'business'], tagSets: ['travel'] },
      settled: SETTLED,
    });

    expect(preview.sections).toEqual(['loans']);
    expect(preview.navLinks).toEqual(['loans']);
    expect(preview.tagSets).toEqual(['travel']);
    expect(preview.hasBusinessCategory).toBe(true);
    expect(preview.hasCreditCard).toBe(true);
    expect(preview.widgets.map((w) => w.widgetId).slice(4)).toEqual([
      'net-worth',
      'assets-liabilities',
      'credit-utilization',
      'tag-analysis',
    ]);
    expect(preview.widgets.at(-1)).toMatchObject({ key: 'tag-analysis-more', tagSets: ['travel'] });
  });

  it('gives need/want/must a tag analysis of its own, and the other sets a shared second one', () => {
    const preview = buildPreview({
      answers: { goals: [], holdings: [], tagSets: ['priority', 'travel', 'business'] },
      settled: SETTLED,
    });

    expect(preview.widgets.filter((w) => w.widgetId === 'tag-analysis')).toEqual([
      { key: 'tag-analysis', widgetId: 'tag-analysis', colSpan: 1, rowSpan: 1, tagSets: ['priority'] },
      { key: 'tag-analysis-more', widgetId: 'tag-analysis', colSpan: 1, rowSpan: 1, tagSets: ['travel', 'business'] },
    ]);
  });
});

describe('fitCamera', () => {
  it('fits and centres a region, capped at the max scale', () => {
    expect(
      fitCamera({ region: { x: 100, y: 0, w: 200, h: 100 }, viewport: { width: 400, height: 400 }, maxScale: 3 }),
    ).toEqual({ scale: 2, x: -200, y: 100 });
    expect(
      fitCamera({ region: { x: 0, y: 0, w: 100, h: 100 }, viewport: { width: 400, height: 400 }, maxScale: 1.5 }).scale,
    ).toBe(1.5);
  });
});
