import { REVIEW_ITEM_TYPE, type ReviewEntry, type ReviewItemType } from '@bt/shared/types';
import { ArrowLeftRightIcon, EyeIcon, HandCoinsIcon, ShapesIcon, StoreIcon, TagIcon } from '@lucide/vue';
import type { Component } from 'vue';

export const REVIEW_TYPE_META: Record<ReviewItemType, { labelKey: string; icon: Component; colorClass: string }> = {
  [REVIEW_ITEM_TYPE.transferMatch]: {
    labelKey: 'review.tabs.transfers',
    icon: ArrowLeftRightIcon,
    colorClass: 'bg-review-transfer',
  },
  [REVIEW_ITEM_TYPE.assetPayment]: {
    labelKey: 'review.tabs.payments',
    icon: HandCoinsIcon,
    colorClass: 'bg-review-payment',
  },
  [REVIEW_ITEM_TYPE.uncategorized]: {
    labelKey: 'review.tabs.uncategorized',
    icon: ShapesIcon,
    colorClass: 'bg-review-category',
  },
  [REVIEW_ITEM_TYPE.missingTags]: {
    labelKey: 'review.tabs.missingTags',
    icon: TagIcon,
    colorClass: 'bg-review-tag',
  },
  [REVIEW_ITEM_TYPE.newPayee]: {
    labelKey: 'review.tabs.newPayees',
    icon: StoreIcon,
    colorClass: 'bg-review-payee',
  },
  [REVIEW_ITEM_TYPE.syncedTransaction]: {
    labelKey: 'review.tabs.synced',
    icon: EyeIcon,
    colorClass: 'bg-review-synced',
  },
};

/** In the order the tabs and the icons are shown. */
export const REVIEW_TYPES = Object.keys(REVIEW_TYPE_META) as ReviewItemType[];

export const getReviewTypes = ({ items }: Pick<ReviewEntry, 'items'>) =>
  REVIEW_TYPES.filter((type) => items.some((item) => item.type === type));
