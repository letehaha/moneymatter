<script setup lang="ts">
import { cn } from '@/lib/utils';

defineProps<{ edge: 'left' | 'right' | 'bottom'; label: string }>();
defineEmits<{ start: [event: PointerEvent]; reset: [] }>();

const EDGE_CLASSES = {
  left: 'inset-y-0 -left-1 w-2 cursor-col-resize',
  right: 'inset-y-0 -right-1 w-2 cursor-col-resize',
  bottom: 'inset-x-0 -bottom-1 h-2 cursor-row-resize',
} as const;
</script>

<template>
  <div
    role="separator"
    :aria-orientation="edge === 'bottom' ? 'horizontal' : 'vertical'"
    :aria-label="label"
    :class="
      cn(
        'hover:bg-primary/40 active:bg-primary/60 absolute z-10 touch-none rounded-full transition-colors',
        EDGE_CLASSES[edge],
      )
    "
    @pointerdown.left.prevent="$emit('start', $event)"
    @dblclick="$emit('reset')"
  />
</template>
