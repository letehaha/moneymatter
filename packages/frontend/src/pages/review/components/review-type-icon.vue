<script setup lang="ts">
import { cn } from '@/lib/utils';
import type { ReviewItemType } from '@bt/shared/types';

import { REVIEW_TYPE_META } from '../review-types';

defineProps<{ type: ReviewItemType; isLarge?: boolean }>();
</script>

<template>
  <component
    :is="REVIEW_TYPE_META[type].icon"
    role="img"
    :aria-label="$t(REVIEW_TYPE_META[type].labelKey)"
    :class="
      cn('shrink-0 rounded-full text-white', isLarge ? 'size-7 p-1.5' : 'size-5 p-1', REVIEW_TYPE_META[type].colorClass)
    "
  />
</template>
