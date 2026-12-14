import { ValidationError } from '@js/errors';
import { Op, WhereOptions, literal } from 'sequelize';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StatsScopeFilters {
  accountId?: string;
  accountIds?: string[];
  payeeIds?: string[];
  excludedPayeeIds?: string[];
  tagIds?: string[];
  excludedTagIds?: string[];
}

/** Throws on non-UUID ids: they are interpolated into a literal that cannot bind parameters. */
const idList = ({ ids, field }: { ids: string[]; field: string }): string => {
  if (ids.some((id) => !UUID_PATTERN.test(id))) {
    throw new ValidationError({ message: `"${field}" must contain valid record ids` });
  }

  return ids.map((id) => `'${id}'`).join(', ');
};

/** Rows filed under one of `categoryIds` on the transaction itself or on any of its splits. Callers keep only the matching legs. */
export const legCategoryWhere = ({ categoryIds }: { categoryIds: string[] }) => {
  const ids = idList({ ids: categoryIds, field: 'categoryIds' });
  return literal(
    `("Transactions"."categoryId" IN (${ids}) OR EXISTS (SELECT 1 FROM "TransactionSplits" cs ` +
      `WHERE cs."transactionId" = "Transactions"."id" AND cs."categoryId" IN (${ids})))`,
  );
};

/**
 * `accountIds` wins over `accountId`. Include and exclude lists on one dimension are ANDed.
 * Tags use correlated subqueries: a join through TransactionTags repeats a row per tag and double-counts money.
 * Exclusions keep payee-less and untagged rows. Postgres NOT IN drops NULLs, hence the explicit IS NULL branch.
 * Tag filters select rows only: a tag include matches a tag on the transaction or on any of its splits, and a
 * tag exclusion drops rows tagged on the transaction itself. Callers keep only the matching legs of each row.
 */
export const buildStatsScopeWhere = ({
  accountId,
  accountIds,
  payeeIds,
  excludedPayeeIds,
  tagIds,
  excludedTagIds,
}: StatsScopeFilters): WhereOptions[] => {
  const fragments: WhereOptions[] = [];

  if (accountIds?.length) {
    fragments.push({ accountId: { [Op.in]: accountIds } });
  } else if (accountId) {
    fragments.push({ accountId });
  }

  if (payeeIds?.length) fragments.push({ payeeId: { [Op.in]: payeeIds } });

  if (excludedPayeeIds?.length) {
    fragments.push({ [Op.or]: [{ payeeId: null }, { payeeId: { [Op.notIn]: excludedPayeeIds } }] });
  }

  const junction = `SELECT 1 FROM "TransactionTags" tt WHERE tt."transactionId" = "Transactions"."id"`;

  if (tagIds?.length) {
    const ids = idList({ ids: tagIds, field: 'tagIds' });
    fragments.push(
      literal(
        `(EXISTS (${junction} AND tt."tagId" IN (${ids})) OR EXISTS (SELECT 1 FROM "TransactionSplits" s ` +
          `JOIN "TransactionSplitTags" st ON st."splitId" = s."id" ` +
          `WHERE s."transactionId" = "Transactions"."id" AND st."tagId" IN (${ids})))`,
      ),
    );
  }

  if (excludedTagIds?.length) {
    fragments.push(
      literal(
        `NOT EXISTS (${junction} AND tt."tagId" IN (${idList({ ids: excludedTagIds, field: 'excludedTagIds' })}))`,
      ),
    );
  }

  return fragments;
};

/** `buildStatsScopeWhere`'s account and payee rules, for a row held in memory. */
export const matchesStatsScope = ({
  row,
  accountId,
  accountIds,
  payeeIds,
  excludedPayeeIds,
}: Omit<StatsScopeFilters, 'tagIds' | 'excludedTagIds'> & {
  row: { accountId: string | null; payeeId: string | null };
}): boolean => {
  let scopedAccountIds = accountIds ?? [];
  if (!scopedAccountIds.length && accountId) scopedAccountIds = [accountId];

  const accountInScope =
    !scopedAccountIds.length || (row.accountId !== null && scopedAccountIds.includes(row.accountId));
  const payeeIncluded = !payeeIds?.length || (row.payeeId !== null && payeeIds.includes(row.payeeId));
  const payeeNotExcluded = row.payeeId === null || !excludedPayeeIds?.includes(row.payeeId);

  return accountInScope && payeeIncluded && payeeNotExcluded;
};
