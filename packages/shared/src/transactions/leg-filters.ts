import { BLANK_FILTER_VALUE } from '../types/transactions/transactions';

/** The list filters that select legs (the primary part and each split) rather than whole transactions. */
export interface LegFilters {
  categoryIds?: string[];
  /** May hold `BLANK_FILTER_VALUE`: a leg with no tags. */
  tagIds?: string[];
  excludedTagIds?: string[];
}

export const hasLegFilters = ({ filters }: { filters: LegFilters }): boolean =>
  Boolean(filters.categoryIds?.length || filters.tagIds?.length || filters.excludedTagIds?.length);

/** Every active filter must hold on the leg itself. */
export const legMatchesFilters = ({
  leg,
  filters,
}: {
  leg: { categoryId: string | null; tagIds: string[] };
  filters: LegFilters;
}): boolean => {
  const { categoryIds, tagIds, excludedTagIds } = filters;
  if (categoryIds?.length && (leg.categoryId === null || !categoryIds.includes(leg.categoryId))) return false;
  if (excludedTagIds?.some((id) => leg.tagIds.includes(id))) return false;
  if (!tagIds?.length) return true;
  return (
    leg.tagIds.some((id) => tagIds.includes(id)) || (leg.tagIds.length === 0 && tagIds.includes(BLANK_FILTER_VALUE))
  );
};
