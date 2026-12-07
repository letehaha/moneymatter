import { SETUP_TAG_SETS, type SetupCatalog } from '@bt/shared/types';
import { getTranslatedBusinessCategory, getTranslatedCategories } from '@common/const/default-categories';
import { getTranslatedSetupTagSet } from '@common/const/default-tags';

export const getSetupCatalog = ({ locale }: { locale: string }): SetupCatalog => {
  const business = getTranslatedBusinessCategory({ locale }).main;

  return {
    categories: [...getTranslatedCategories({ locale }).main, business].map(({ key, name, color }) => ({
      key,
      name,
      color,
    })),
    tagSets: Object.fromEntries(
      SETUP_TAG_SETS.map((set) => [
        set,
        getTranslatedSetupTagSet({ set, locale }).map(({ key, name, color, icon }) => ({ key, name, color, icon })),
      ]),
    ) as SetupCatalog['tagSets'],
  };
};
