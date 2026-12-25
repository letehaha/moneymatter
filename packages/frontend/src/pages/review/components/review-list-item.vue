<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import { Checkbox } from '@/components/lib/ui/checkbox';
import { cn } from '@/lib/utils';
import type { ReviewEntry } from '@bt/shared/types';

import ReviewEntryRecord from './review-entry-record.vue';

defineProps<{
  entry: ReviewEntry;
  isActive: boolean;
  isSelecting: boolean;
  isSelected: boolean;
}>();

const emit = defineEmits<{ open: []; select: [value: boolean] }>();
</script>

<template>
  <component
    :is="isSelecting ? 'label' : Button"
    v-bind="isSelecting ? {} : { variant: 'ghost', type: 'button', 'aria-current': isActive || undefined }"
    :class="
      cn(
        'hover:bg-hover flex h-14 w-full min-w-0 cursor-pointer items-center rounded-md px-3 py-0 whitespace-normal transition-colors select-none',
        (isActive || isSelected) && 'bg-primary/10 hover:bg-primary/10',
      )
    "
    @click="!isSelecting && emit('open')"
  >
    <ReviewEntryRecord :entry="entry" with-types>
      <template v-if="isSelecting" #icon>
        <Checkbox :model-value="isSelected" @update:model-value="(value) => emit('select', value === true)" />
      </template>
    </ReviewEntryRecord>
  </component>
</template>
