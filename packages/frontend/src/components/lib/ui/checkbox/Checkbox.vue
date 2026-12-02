<script setup lang="ts">
import { cn } from '@/lib/utils';
import { CheckIcon, MinusIcon } from '@lucide/vue';
import type { CheckboxRootProps } from 'reka-ui';
import { CheckboxIndicator, CheckboxRoot } from 'reka-ui';
import { type HTMLAttributes, computed } from 'vue';
import type { CheckedState } from './types';

const props = defineProps<CheckboxRootProps & { class?: HTMLAttributes['class'] }>();
const emits = defineEmits<{ 'update:modelValue': [value: CheckedState] }>();

const model = computed({
  get: () => props.modelValue,
  set: (val: CheckedState) => emits('update:modelValue', val),
});
</script>

<template>
  <CheckboxRoot
    v-model="model"
    :disabled="props.disabled"
    :name="props.name"
    :value="props.value"
    :id="props.id"
    :class="
      cn(
        'border-muted-foreground/30 bg-muted-foreground/5 data-[state=unchecked]:hover:border-muted-foreground/55 data-[state=checked]:border-primary data-[state=indeterminate]:border-primary ring-offset-background focus-visible:ring-ring data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground peer size-4 shrink-0 rounded-[3px] border transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-hidden disabled:cursor-not-allowed disabled:opacity-50',
        props.class,
      )
    "
  >
    <CheckboxIndicator class="flex h-full w-full items-center justify-center text-current">
      <slot>
        <MinusIcon v-if="model === 'indeterminate'" class="size-4" />
        <CheckIcon v-else class="size-4" />
      </slot>
    </CheckboxIndicator>
  </CheckboxRoot>
</template>
