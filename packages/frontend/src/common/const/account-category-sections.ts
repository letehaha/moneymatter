import { ACCOUNT_CATEGORIES } from '@bt/shared/types';

type AccountCategorySectionId = 'everyday' | 'credit' | 'other' | 'owned';

/** `null`: the category has its own creation flow; the picker offers vehicle only on request (`includeVehicle`). */
const ACCOUNT_CATEGORY_SECTION: Record<ACCOUNT_CATEGORIES, AccountCategorySectionId | null> = {
  [ACCOUNT_CATEGORIES.general]: 'everyday',
  [ACCOUNT_CATEGORIES.cash]: 'everyday',
  [ACCOUNT_CATEGORIES.currentAccount]: 'everyday',
  [ACCOUNT_CATEGORIES.saving]: 'everyday',
  [ACCOUNT_CATEGORIES.creditCard]: 'credit',
  [ACCOUNT_CATEGORIES.overdraft]: 'credit',
  [ACCOUNT_CATEGORIES.bonus]: 'other',
  [ACCOUNT_CATEGORIES.insurance]: 'other',
  [ACCOUNT_CATEGORIES.investment]: 'other',
  [ACCOUNT_CATEGORIES.crypto]: 'other',
  [ACCOUNT_CATEGORIES.asset]: 'owned',
  [ACCOUNT_CATEGORIES.loan]: null,
  [ACCOUNT_CATEGORIES.vehicle]: null,
};

const SECTION_COPY: Record<AccountCategorySectionId, { titleKey: string; descriptionKey: string }> = {
  everyday: {
    titleKey: 'common.accountCategorySections.everyday.title',
    descriptionKey: 'common.accountCategorySections.everyday.description',
  },
  credit: {
    titleKey: 'common.accountCategorySections.credit.title',
    descriptionKey: 'common.accountCategorySections.credit.description',
  },
  other: {
    titleKey: 'common.accountCategorySections.other.title',
    descriptionKey: 'common.accountCategorySections.other.description',
  },
  owned: {
    titleKey: 'common.accountCategorySections.owned.title',
    descriptionKey: 'common.accountCategorySections.owned.description',
  },
};

export const ACCOUNT_CATEGORY_SECTIONS = (Object.keys(SECTION_COPY) as AccountCategorySectionId[]).map((id) => ({
  id,
  ...SECTION_COPY[id],
  categories: Object.values(ACCOUNT_CATEGORIES).filter((category) => ACCOUNT_CATEGORY_SECTION[category] === id),
}));
