<template>
  <div class="relative flex min-h-64 flex-col items-center justify-center px-2 py-8 text-center">
    <div v-if="ghost" class="pointer-events-none absolute inset-0 flex flex-col gap-3 opacity-50" aria-hidden="true">
      <div class="flex gap-3">
        <span class="bg-muted h-2 w-14 rounded" />
        <span class="bg-muted h-2 w-12 rounded" />
        <span class="bg-muted h-2 w-10 rounded" />
      </div>
      <div class="flex flex-1 items-end gap-1 @lg/history:gap-2">
        <div
          v-for="(height, index) in GHOST_BARS"
          :key="index"
          class="bg-muted flex-1 rounded-t"
          :style="{ height: `${height}%` }"
        />
      </div>
      <div class="bg-muted h-2 w-2/3 rounded" />
    </div>
    <div
      v-if="ghost"
      class="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,var(--color-card)_35%,transparent_80%)]"
      aria-hidden="true"
    />

    <div class="relative flex flex-col items-center">
      <div class="bg-muted mb-4 flex size-12 items-center justify-center rounded-full">
        <ChartColumnIcon class="text-muted-foreground size-6" />
      </div>
      <h3 :class="cn('text-lg font-semibold', description ? 'mb-2' : 'mb-4')">{{ title }}</h3>
      <p v-if="description" class="text-muted-foreground mb-4 max-w-md text-sm">{{ description }}</p>
      <div class="flex flex-wrap justify-center gap-2">
        <slot />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { cn } from '@/lib/utils';
import { ChartColumnIcon } from '@lucide/vue';

const GHOST_BARS = [44, 52, 48, 60, 56, 64, 58, 70, 66, 74, 72, 80];

defineProps<{ title: string; description?: string; ghost?: boolean }>();
</script>
