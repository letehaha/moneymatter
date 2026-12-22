import en from '@/i18n/locales/chunks/en/feature-tour.json';
import type { SetupAnswers } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { FEATURE_SLIDES, buildTourSlides, isSidebarAreaHidden, sidebarAreaPatch, slideDescriptionKey } from './slides';

const EMPTY: SetupAnswers = { goals: [], holdings: [], tagSets: [] };
const ids = (slides: { id: string }[]) => slides.map((slide) => slide.id);
const netWorthArea = FEATURE_SLIDES.find((slide) => slide.id === 'net-worth')!.sidebar!;

describe('FEATURE_SLIDES', () => {
  it('has a label, title and description for every slide', () => {
    const copy = en.featureTour.slides as Record<string, Record<string, string>>;
    for (const { id, mentionsBankLinking } of FEATURE_SLIDES) {
      const keys = ['description', 'label', 'title', ...(mentionsBankLinking ? ['descriptionWithoutBanks'] : [])];
      expect(Object.keys(copy[id] ?? {}).sort()).toEqual(keys.sort());
    }
  });
});

describe('buildTourSlides', () => {
  it('keeps the default order without answers', () => {
    expect(ids(buildTourSlides({ answers: null }))).toEqual(ids(FEATURE_SLIDES));
  });

  it('moves slides matching the answers right after the core ones', () => {
    const slides = buildTourSlides({ answers: { ...EMPTY, goals: ['debt'], holdings: ['vehicle'] } });

    expect(ids(slides).slice(0, 5)).toEqual(['dashboard', 'transactions', 'organize', 'loans', 'net-worth']);
    expect(slides).toHaveLength(FEATURE_SLIDES.length);
  });
});

describe('slideDescriptionKey', () => {
  const transactions = FEATURE_SLIDES.find((slide) => slide.id === 'transactions')!;
  const dashboard = FEATURE_SLIDES.find((slide) => slide.id === 'dashboard')!;

  it('uses the bank-free copy only for slides that mention bank linking', () => {
    expect(slideDescriptionKey({ slide: transactions, hideBankLinking: true })).toBe(
      'featureTour.slides.transactions.descriptionWithoutBanks',
    );
    expect(slideDescriptionKey({ slide: transactions, hideBankLinking: false })).toBe(
      'featureTour.slides.transactions.description',
    );
    expect(slideDescriptionKey({ slide: dashboard, hideBankLinking: true })).toBe(
      'featureTour.slides.dashboard.description',
    );
  });
});

describe('isSidebarAreaHidden', () => {
  it('is hidden only when every entry of the area is off', () => {
    const allOff = {
      sidebarNav: { venture: false },
      sidebarSections: { assets: false, vehicles: false, ventures: false, portfolios: true, loans: true },
    };

    expect(isSidebarAreaHidden({ area: netWorthArea, settings: allOff })).toBe(true);
    expect(
      isSidebarAreaHidden({
        area: netWorthArea,
        settings: { ...allOff, sidebarSections: { ...allOff.sidebarSections, assets: true } },
      }),
    ).toBe(false);
  });

  it('treats unset entries as shown', () => {
    expect(isSidebarAreaHidden({ area: netWorthArea, settings: {} })).toBe(false);
    expect(isSidebarAreaHidden({ area: netWorthArea, settings: undefined })).toBe(false);
  });
});

describe('sidebarAreaPatch', () => {
  it('sets every entry of the area to the same visibility', () => {
    expect(sidebarAreaPatch({ area: netWorthArea, visible: true })).toEqual({
      sidebarNav: { venture: true },
      sidebarSections: { assets: true, vehicles: true, ventures: true },
    });
    expect(sidebarAreaPatch({ area: netWorthArea, visible: false })).toEqual({
      sidebarNav: { venture: false },
      sidebarSections: { assets: false, vehicles: false, ventures: false },
    });
  });
});
