<script setup lang="ts">
import ResponsiveTooltip from '@/components/common/responsive-tooltip.vue';
import { cn } from '@/lib/utils';
import { InfoIcon } from '@lucide/vue';

defineProps<{
  /** Read by screen readers, and shown when the default slot is empty. */
  content: string;
  /** `sm` matches a field label's text size. */
  size?: 'sm';
}>();

const HINT_CONTENT_CLASS = 'w-fit max-w-[min(450px,calc(100vw-2rem))] text-pretty';
</script>

<template>
  <ResponsiveTooltip :delay-duration="100" :content="content" :content-class-name="HINT_CONTENT_CLASS">
    <template v-if="$slots.default" #content><slot /></template>
    <InfoIcon
      tabindex="0"
      role="img"
      :aria-label="content"
      :class="
        cn(
          'text-muted-foreground focus-visible:ring-ring/25 cursor-help rounded-full focus:outline-none focus-visible:ring-[3px]',
          size === 'sm' ? 'size-3.5' : 'size-5',
        )
      "
      @click.prevent.stop
    />
  </ResponsiveTooltip>
</template>
