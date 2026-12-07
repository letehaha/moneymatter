import { buildSetupPlan, type SetupPlan } from '@bt/shared/onboarding-setup/build-setup-plan';
import type { RecordId, SetupAnswers } from '@bt/shared/types';
import { getTranslatedBusinessCategory } from '@common/const/default-categories';
import { getTranslatedSetupTagSet, isSeededDefaultTag } from '@common/const/default-tags';
import { requestContext } from '@common/request-context';
import { t } from '@i18n/index';
import { ConflictError } from '@js/errors';
import Categories from '@models/categories.model';
import Tags from '@models/tags.model';
import TransactionTags from '@models/transaction-tags.model';
import * as categoriesService from '@services/categories.service';
import { countCategoryTransactions } from '@services/categories/count-category-transactions';
import { deleteCategory } from '@services/categories/delete-category';
import { withTransaction } from '@services/common/with-transaction';
import * as tagsService from '@services/tags';
import { getOrCreateUserSettings } from '@services/user-settings/get-or-create-user-settings';
import { updateOnboardingState } from '@services/user-settings/onboarding';
import { patchUserSettings } from '@services/user-settings/patch-settings';

type CategoryRow = Pick<Categories, 'id' | 'key' | 'parentId'>;
type TagRow = Pick<Tags, 'id' | 'name' | 'color' | 'icon'>;

/** Children come before their parent, so a removed main category is empty by the time it goes. */
const findCategoriesToRemove = ({ categories, plan }: { categories: CategoryRow[]; plan: SetupPlan }) => {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const parentKeyOf = (category: CategoryRow) =>
    category.parentId ? (byId.get(category.parentId)?.key ?? null) : null;

  const targets = categories.filter((category) =>
    plan.removeCategories.some((item) => item.key === category.key && item.parentKey === parentKeyOf(category)),
  );
  const targetIds = new Set(targets.map((category) => category.id));
  const children = categories.filter((category) => category.parentId && targetIds.has(category.parentId));

  return [...children.filter((child) => !targetIds.has(child.id)), ...targets];
};

const findTagsToRemove = ({ tags, plan }: { tags: TagRow[]; plan: SetupPlan }) =>
  plan.tagSets && !plan.tagSets.includes('priority') ? tags.filter(isSeededDefaultTag) : [];

const tagsToCreate = ({ plan, locale, tags }: { plan: SetupPlan; locale: string; tags: TagRow[] }) => {
  const existingNames = new Set(tags.map((tag) => tag.name));
  return (plan.tagSets ?? [])
    .filter((set) => set !== 'priority')
    .flatMap((set) => getTranslatedSetupTagSet({ set, locale }))
    .filter((tag) => !existingNames.has(tag.name));
};

const loadCategories = ({ userId }: { userId: number }): Promise<CategoryRow[]> =>
  Categories.findAll({
    where: { userId },
    attributes: ['id', 'key', 'parentId'],
    order: [['id', 'ASC']],
  });

const loadTags = ({ userId }: { userId: number }): Promise<TagRow[]> =>
  Tags.findAll({ where: { userId }, attributes: ['id', 'name', 'color', 'icon'], order: [['id', 'ASC']] });

const createBusinessCategory = async ({ userId, locale }: { userId: number; locale: string }) => {
  const { main, subcategories } = getTranslatedBusinessCategory({ locale });
  const [created] = await categoriesService.bulkCreate(
    { data: [{ name: main.name, type: main.type, color: main.color, icon: main.icon, key: main.key, userId }] },
    { returning: true },
  );
  if (!created) return;

  await categoriesService.bulkCreate({
    data: subcategories.map((sub) => ({
      name: sub.name,
      type: sub.type,
      icon: sub.icon,
      key: sub.key,
      color: main.color,
      parentId: created.id,
      userId,
    })),
  });
};

const applyPlan = async ({ userId, plan, locale }: { userId: number; plan: SetupPlan; locale: string }) => {
  const categories = await loadCategories({ userId });
  const removed = new Set<RecordId>();

  // Anything the user already filled stays: a category with records or a remaining child is skipped.
  for (const category of findCategoriesToRemove({ categories, plan })) {
    const hasChildLeft = categories.some((child) => child.parentId === category.id && !removed.has(child.id));
    if (hasChildLeft) continue;
    if ((await countCategoryTransactions({ categoryId: category.id, userId })) > 0) continue;

    await deleteCategory({ categoryId: category.id, userId });
    removed.add(category.id);
  }

  const hasBusiness = categories.some((category) => !category.parentId && category.key === 'business');
  if (plan.addBusinessCategory && !hasBusiness) await createBusinessCategory({ userId, locale });

  const tags = await loadTags({ userId });
  for (const tag of findTagsToRemove({ tags, plan })) {
    if (await TransactionTags.count({ where: { tagId: tag.id } })) continue;
    await tagsService.deleteTag({ id: tag.id, userId });
  }

  const newTags = tagsToCreate({ plan, locale, tags });
  if (newTags.length) await tagsService.bulkCreateTags({ userId, tags: newTags });

  const { sidebar, widgets } = plan;
  await patchUserSettings({
    userId,
    patch: {
      ...(sidebar && {
        sidebarSections: {
          portfolios: sidebar.investments,
          ventures: sidebar.venture,
          vehicles: sidebar.vehicles,
          loans: sidebar.loans,
          assets: sidebar.assets,
        },
        sidebarNav: { loans: sidebar.loans, investments: sidebar.investments, venture: sidebar.venture },
      }),
      ...(widgets && { dashboard: { widgets } }),
    },
  });
};

/** Turns the setup answers into categories, tags, sidebar sections and dashboard widgets, once per user. */
export const applySetupAnswers = withTransaction(
  async ({ userId, answers }: { userId: number; answers: SetupAnswers }) => {
    // The row lock makes a concurrent second apply wait here and then see `setup`.
    const [settingsRow] = await getOrCreateUserSettings({ userId });
    if (settingsRow.settings.onboarding?.setup)
      throw new ConflictError({ message: t({ key: 'onboardingSetup.alreadyCompleted' }) });

    await applyPlan({ userId, plan: buildSetupPlan({ answers }), locale: requestContext.getLocale() });

    const completed = { answers, completedAt: new Date().toISOString() };
    await updateOnboardingState({ userId, onboardingState: { setup: completed } });

    return completed;
  },
);
