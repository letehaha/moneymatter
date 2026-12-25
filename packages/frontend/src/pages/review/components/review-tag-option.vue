<script setup lang="ts">
import TagIcon from '@/components/common/icons/tag-icon.vue';
import type { TagModel } from '@bt/shared/types';

defineProps<{ tag: TagModel }>();
</script>

<template>
  <span class="flex min-w-0 items-center gap-2">
    <span class="flex size-5 shrink-0 items-center justify-center rounded-full" :style="{ backgroundColor: tag.color }">
      <TagIcon v-if="tag.icon" :name="tag.icon" class="size-3 text-white" />
    </span>
    <span class="truncate">{{ tag.name }}</span>
  </span>
</template>
