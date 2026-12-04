import { ACCOUNT_CATEGORIES, isDedicatedFlowAccountCategory } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { ACCOUNT_CATEGORY_SECTIONS } from './account-category-sections';

describe('ACCOUNT_CATEGORY_SECTIONS', () => {
  it('offers every category the generic create flow accepts, once, and no dedicated-flow one', () => {
    const offered = ACCOUNT_CATEGORY_SECTIONS.flatMap((section) => section.categories);
    const creatable = Object.values(ACCOUNT_CATEGORIES).filter((category) => !isDedicatedFlowAccountCategory(category));

    expect([...offered].sort()).toEqual([...creatable].sort());
  });

  it('keeps the asset category in a section of its own', () => {
    const owned = ACCOUNT_CATEGORY_SECTIONS.find((section) => section.id === 'owned');

    expect(owned?.categories).toEqual([ACCOUNT_CATEGORIES.asset]);
  });

  it('has no empty section', () => {
    expect(ACCOUNT_CATEGORY_SECTIONS.every((section) => section.categories.length > 0)).toBe(true);
  });
});
