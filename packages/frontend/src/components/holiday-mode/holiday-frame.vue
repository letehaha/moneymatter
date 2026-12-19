<template>
  <div class="relative mx-1">
    <svg class="pointer-events-none absolute inset-0 size-full overflow-visible" fill="none" aria-hidden="true">
      <rect v-bind="garlandRect" :fill="NEEDLE_TONES[0]" :stroke="NEEDLE_TONES[0]" stroke-width="4" />
      <path
        v-for="(path, index) in needlePaths"
        :key="index"
        :d="path"
        :stroke="NEEDLE_TONES[index]"
        stroke-width="1.5"
        stroke-linecap="round"
      />
    </svg>

    <div class="relative flex items-center gap-px">
      <slot />
    </div>

    <svg class="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden="true">
      <circle
        v-for="({ x, y }, index) in bulbs"
        :key="index"
        :cx="x"
        :cy="y"
        r="1.9"
        fill="currentColor"
        :class="
          lit
            ? cn(
                LIT_COLOR_CLASSES[index % LIT_COLOR_CLASSES.length],
                'drop-shadow-[0_0_2px_currentColor] motion-safe:animate-pulse',
              )
            : 'text-holiday-berry'
        "
        :style="{ animationDelay: `${(index % LIT_COLOR_CLASSES.length) * -0.5}s` }"
      />
    </svg>

    <svg
      class="fill-holiday-ribbon pointer-events-none absolute top-full left-1/2 -mt-1.5 -translate-x-1/2"
      width="21"
      height="14"
      viewBox="59 28 30 20"
      stroke="color-mix(in srgb, var(--holiday-ribbon) 55%, black)"
      stroke-width="1.1"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M73.2 37 69.4 44.6 71.8 43.7 72.9 45.6 75 37.4Z" />
      <path d="M74.8 37 78.6 44.6 76.2 43.7 75.1 45.6 73 37.4Z" />
      <path d="M74 36C68 29.5 62.6 31.6 64.2 36.6 65.3 39.8 70 38.6 74 36Z" />
      <path d="M74 36C80 29.5 85.4 31.6 83.8 36.6 82.7 39.8 78 38.6 74 36Z" />
      <circle cx="74" cy="36.3" r="2.1" />
    </svg>
  </div>
</template>

<script setup lang="ts">
import { cn } from '@/lib/utils';
import { computed } from 'vue';

import { getGarlandBulbs, getGarlandNeedles } from './get-garland';

const props = defineProps<{
  /** Size of the framed buttons in px. */
  contentWidth: number;
  contentHeight: number;
  /** Colored glowing bulbs instead of red berries. */
  lit: boolean;
}>();

const LIT_COLOR_CLASSES = ['text-tile-red', 'text-tile-yellow', 'text-tile-green', 'text-tile-blue'];
const NEEDLE_TONES = [
  'color-mix(in srgb, var(--holiday-tree) 45%, black)',
  'color-mix(in srgb, var(--holiday-tree) 75%, black)',
  'color-mix(in srgb, var(--holiday-tree) 82%, white)',
];

// 1px outside the buttons on every side.
const garlandRect = computed(() => ({
  x: -1,
  y: -1,
  width: props.contentWidth + 2,
  height: props.contentHeight + 2,
  rx: 8,
}));
const needlePaths = computed(() => getGarlandNeedles({ rect: garlandRect.value, toneCount: NEEDLE_TONES.length }));
const bulbs = computed(() => getGarlandBulbs({ rect: garlandRect.value, colorCount: LIT_COLOR_CLASSES.length }));
</script>
