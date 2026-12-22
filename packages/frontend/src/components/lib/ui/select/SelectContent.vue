<script setup lang="ts">
import { cn } from '@/lib/utils';
import {
  SelectContent,
  type SelectContentEmits,
  type SelectContentProps,
  SelectPortal,
  SelectViewport,
  useForwardPropsEmits,
} from 'reka-ui';
import { type HTMLAttributes, computed } from 'vue';

import { SelectScrollDownButton, SelectScrollUpButton } from '../select';

defineOptions({
  inheritAttrs: false,
});

const props = withDefaults(
  // eslint-disable-next-line vue/require-default-prop
  defineProps<
    SelectContentProps & {
      class?: HTMLAttributes['class'];
      /**
       * Swaps the arrow buttons for a native scrollbar. reka's scroll button reruns an effect for every
       * item that mounts, so a long list re-filtered in one update exceeds Vue's recursive update limit.
       */
      nativeScroll?: boolean;
    }
  >(),
  {
    position: 'popper',
    nativeScroll: false,
  },
);
const emits = defineEmits<SelectContentEmits>();

const delegatedProps = computed(() => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { class: _, nativeScroll, ...delegated } = props;

  return delegated;
});

const forwarded = useForwardPropsEmits(delegatedProps, emits);
</script>

<template>
  <SelectPortal>
    <SelectContent
      v-bind="{ ...forwarded, ...$attrs }"
      :class="
        cn(
          'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 relative z-(--z-dialog) max-h-96 min-w-32 overflow-hidden rounded-md border shadow-md',
          position === 'popper' &&
            'data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1',
          props.class,
        )
      "
    >
      <slot name="header" />
      <SelectScrollUpButton v-if="!nativeScroll" />
      <SelectViewport
        :class="
          cn(
            'p-1',
            position === 'popper' && 'h-(--reka-select-trigger-height) w-full min-w-(--reka-select-trigger-width)',
            nativeScroll && '[scrollbar-width:thin]!',
          )
        "
      >
        <slot />
      </SelectViewport>
      <SelectScrollDownButton v-if="!nativeScroll" />
      <slot name="footer" />
    </SelectContent>
  </SelectPortal>
</template>
