import { clampPage, getSelectableMonths, getSelectableYears } from './calendar-navigation';

const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

describe('getSelectableYears', () => {
  it('offers past and future years, newest first, when there are no limits', () => {
    const years = getSelectableYears({ currentYear: 2026 });

    expect(years[0]).toBe(2076);
    expect(years.at(-1)).toBe(1900);
  });

  it('stops at the limits, each side on its own', () => {
    const minPage = { year: 2024, month: 5 };
    const maxPage = { year: 2026, month: 12 };

    expect(getSelectableYears({ minPage, maxPage, currentYear: 2026 })).toEqual([2026, 2025, 2024]);
    expect(getSelectableYears({ minPage, currentYear: 2026 }).at(-1)).toBe(2024);
    expect(getSelectableYears({ maxPage, currentYear: 2026 })[0]).toBe(2026);
  });
});

describe('getSelectableMonths', () => {
  it('trims months only in the years that hold a limit', () => {
    const minPage = { year: 2024, month: 11 };
    const maxPage = { year: 2026, month: 2 };

    expect(getSelectableMonths({ year: 2024, minPage, maxPage })).toEqual([11, 12]);
    expect(getSelectableMonths({ year: 2025, minPage, maxPage })).toEqual(ALL_MONTHS);
    expect(getSelectableMonths({ year: 2026, minPage, maxPage })).toEqual([1, 2]);
    expect(getSelectableMonths({ year: 2026 })).toEqual(ALL_MONTHS);
  });

  it('trims both ends when the limits share a year', () => {
    expect(
      getSelectableMonths({ year: 2026, minPage: { year: 2026, month: 3 }, maxPage: { year: 2026, month: 5 } }),
    ).toEqual([3, 4, 5]);
  });
});

describe('clampPage', () => {
  const minPage = { year: 2024, month: 11 };
  const maxPage = { year: 2026, month: 2 };

  it('moves an out-of-range page to the nearest limit and keeps the rest', () => {
    expect(clampPage({ page: { year: 2024, month: 6 }, minPage, maxPage })).toEqual(minPage);
    expect(clampPage({ page: { year: 2026, month: 6 }, minPage, maxPage })).toEqual(maxPage);
    expect(clampPage({ page: { year: 2025, month: 6 }, minPage, maxPage })).toEqual({ year: 2025, month: 6 });
    expect(clampPage({ page: { year: 1950, month: 6 } })).toEqual({ year: 1950, month: 6 });
  });
});
