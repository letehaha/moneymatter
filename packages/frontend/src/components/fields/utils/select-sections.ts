export interface SelectPinnedGroup<T> {
  isPinned: (item: T) => boolean;
  pinnedLabel: string;
  restLabel: string;
  /** Listed first in an unlabelled section of their own, e.g. a "None" entry. */
  isLeading?: (item: T) => boolean;
}

interface SelectSection<T> {
  /** Null for a plain, ungrouped list. */
  label: string | null;
  items: T[];
}

/** Every item lands in exactly one section; a list that is all pinned or all unpinned stays ungrouped. */
export const buildSelectSections = <T>({
  items,
  pinnedGroup,
}: {
  items: T[];
  pinnedGroup?: SelectPinnedGroup<T>;
}): SelectSection<T>[] => {
  if (!pinnedGroup) return [{ label: null, items }];

  const { isLeading } = pinnedGroup;
  const leading = isLeading ? items.filter((item) => isLeading(item)) : [];
  const rest = isLeading ? items.filter((item) => !isLeading(item)) : items;
  const pinned = rest.filter((item) => pinnedGroup.isPinned(item));
  const grouped =
    pinned.length === 0 || pinned.length === rest.length
      ? [{ label: null, items: rest }]
      : [
          { label: pinnedGroup.pinnedLabel, items: pinned },
          { label: pinnedGroup.restLabel, items: rest.filter((item) => !pinnedGroup.isPinned(item)) },
        ];

  return leading.length ? [{ label: null, items: leading }, ...grouped] : grouped;
};
