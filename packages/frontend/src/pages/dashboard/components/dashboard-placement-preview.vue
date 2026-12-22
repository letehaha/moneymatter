<script lang="ts" setup>
import { cn } from '@/lib/utils';
import { computed } from 'vue';

const props = defineProps<{
  mode: 'stack' | 'free';
}>();

interface Tile {
  x: number;
  y: number;
  w?: number;
  class: string;
}

const TILES: Record<'stack' | 'free', Tile[]> = {
  stack: [
    { x: 0, y: 0, class: 'bg-tile-teal' },
    { x: 0, y: 1, class: 'bg-tile-teal' },
    { x: 0, y: 2, class: 'bg-tile-teal' },
    { x: 1, y: 0, class: 'bg-tile-blue tile-stack-far' },
    { x: 2, y: 0, class: 'bg-tile-red tile-stack-near' },
  ],
  free: [
    { x: 0, y: 0, w: 2, class: 'bg-tile-blue' },
    { x: 1, y: 1, class: 'bg-tile-red tile-free-diagonal' },
    { x: 2, y: 1, class: 'bg-tile-teal tile-free-down' },
  ],
};

const tiles = computed(() =>
  TILES[props.mode].map((tile) => ({
    class: tile.class,
    style: { gridColumn: `${tile.x + 1} / span ${tile.w ?? 1}`, gridRow: `${tile.y + 1}` },
  })),
);
</script>

<template>
  <!-- Tiles share the cells' grid; the animations move them in whole 16px steps (cell + gap). -->
  <div aria-hidden="true" class="bg-card relative size-13.5 shrink-0 rounded-md border">
    <div class="absolute inset-0.75 grid grid-cols-[repeat(3,14px)] grid-rows-[repeat(3,14px)] gap-0.5">
      <span v-for="n in 9" :key="n" class="bg-muted rounded-[3px]" />
    </div>
    <div class="absolute inset-0.75 grid grid-cols-[repeat(3,14px)] grid-rows-[repeat(3,14px)] gap-0.5">
      <span
        v-for="(tile, index) in tiles"
        :key="`${mode}-${index}`"
        :class="cn('rounded-[3px]', tile.class)"
        :style="tile.style"
      />
    </div>
  </div>
</template>

<style scoped>
.tile-stack-far,
.tile-stack-near,
.tile-free-diagonal,
.tile-free-down {
  animation-duration: 2.6s;
  animation-iteration-count: infinite;
}
.tile-stack-far {
  animation-name: stack-far;
}
.tile-stack-near {
  animation-name: stack-near;
}
.tile-free-diagonal {
  animation-name: free-diagonal;
}
.tile-free-down {
  animation-name: free-down;
}

@media (prefers-reduced-motion: reduce) {
  .tile-stack-far,
  .tile-stack-near,
  .tile-free-diagonal,
  .tile-free-down {
    animation: none;
  }
}

@keyframes stack-far {
  0%,
  8% {
    transform: translateY(0);
    animation-timing-function: ease-in-out;
  }
  28%,
  40% {
    transform: translateY(32px);
    animation-timing-function: cubic-bezier(0.3, 0, 0.2, 1);
  }
  58%,
  100% {
    transform: translateY(0);
  }
}
@keyframes stack-near {
  0%,
  8% {
    transform: translateY(0);
    animation-timing-function: ease-in-out;
  }
  28%,
  40% {
    transform: translateY(16px);
    animation-timing-function: cubic-bezier(0.3, 0, 0.2, 1);
  }
  58%,
  100% {
    transform: translateY(0);
  }
}

/* Free-form: move, stay put, then fade back so the reset does not read as a snap. */
@keyframes free-diagonal {
  0% {
    transform: translate(0, 0);
    animation-timing-function: linear;
  }
  40%,
  86% {
    transform: translate(-16px, 16px);
    opacity: 1;
  }
  92% {
    transform: translate(-16px, 16px);
    opacity: 0;
  }
  93% {
    transform: translate(0, 0);
    opacity: 0;
  }
  100% {
    transform: translate(0, 0);
    opacity: 1;
  }
}
@keyframes free-down {
  0% {
    transform: translate(0, 0);
    animation-timing-function: linear;
  }
  40%,
  86% {
    transform: translate(0, 16px);
    opacity: 1;
  }
  92% {
    transform: translate(0, 16px);
    opacity: 0;
  }
  93% {
    transform: translate(0, 0);
    opacity: 0;
  }
  100% {
    transform: translate(0, 0);
    opacity: 1;
  }
}
</style>
