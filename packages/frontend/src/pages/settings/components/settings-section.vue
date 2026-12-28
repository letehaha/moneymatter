<template>
  <section class="flex flex-col gap-2">
    <div v-if="title || $slots.actions" class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div class="min-w-0">
        <div v-if="title" class="flex items-center gap-2">
          <h3 class="text-sm font-semibold">{{ title }}</h3>
          <slot name="title-after" />
        </div>
        <p v-if="description || $slots.description" class="text-muted-foreground mt-0.5 text-xs leading-relaxed">
          <slot name="description">{{ description }}</slot>
        </p>
      </div>
      <slot name="actions" />
    </div>
    <Card :data-setting-id="settingId" :class="cn('divide-y overflow-hidden', contentClass)">
      <slot />
    </Card>
  </section>
</template>

<script setup lang="ts">
import { Card } from '@/components/lib/ui/card';
import { cn } from '@/lib/utils';

defineProps<{
  title?: string;
  description?: string;
  contentClass?: string;
  /** Target for settings search when the whole section is one result. */
  settingId?: string;
}>();
</script>
