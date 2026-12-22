import type { RecordId } from '@bt/shared/types';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import Categories, { getCategories } from '@models/categories.model';
import { getUserDefaultCategory } from '@models/users.model';

import { isInArchive } from './category-hierarchy';

export const assertCategoryOwnedByUser = async ({ userId, categoryId }: { userId: number; categoryId: string }) => {
  const category = await Categories.findOne({ where: { id: categoryId, userId }, attributes: ['id'] });
  if (!category) {
    throw new ValidationError({ message: t({ key: 'payees.defaultCategoryNotOwned' }) });
  }
};

/** The user's default category, or null when it is not one of their categories. */
export const getOwnedUserDefaultCategoryId = async ({ userId }: { userId: number }): Promise<RecordId | null> => {
  const id = await getUserDefaultCategory({ id: userId });
  if (!id) return null;
  return (await Categories.findOne({ where: { id, userId }, attributes: ['id'] }))?.id ?? null;
};

/** Run after a write that could archive the default category, inside its transaction so the throw rolls it back. */
export const assertDefaultCategoryNotArchived = async ({ userId }: { userId: number }) => {
  const [defaultCategoryId, categories] = await Promise.all([
    getUserDefaultCategory({ id: userId }),
    getCategories({ userId }),
  ]);
  const byId = new Map<string, Categories>(categories.map((category) => [category.id, category]));

  if (defaultCategoryId && isInArchive({ categoryId: defaultCategoryId, byId })) {
    throw new ValidationError({ message: t({ key: 'categories.defaultCannotBeArchived' }) });
  }
};

/** Category to write onto a row: undefined keeps a set `categoryId`, else the owner's default when there is one. */
export const categoryIdOrOwnerDefault = async ({
  categoryId,
  ownerUserId,
}: {
  categoryId: RecordId | null | undefined;
  ownerUserId: number;
}): Promise<RecordId | undefined> =>
  categoryId ? undefined : ((await getOwnedUserDefaultCategoryId({ userId: ownerUserId })) ?? undefined);
