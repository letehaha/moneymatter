<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import { cn } from '@/lib/utils';
import type { ReviewVerdict } from '@bt/shared/types';

defineProps<{ label: string; disabled: boolean }>();

const verdict = defineModel<ReviewVerdict | undefined>({ required: true });

const OPTIONS = [
  { value: 'reject', labelKey: 'review.reject' },
  { value: 'confirm', labelKey: 'common.actions.confirm' },
] as const;
</script>

<template>
  <div
    role="group"
    :aria-label="label"
    class="border-input bg-input-background relative flex h-10 items-center gap-0.5 rounded-md border px-0.75"
  >
    <Button
      v-for="option in OPTIONS"
      :key="option.value"
      type="button"
      variant="ghost"
      size="xs"
      :disabled="disabled"
      :aria-pressed="verdict === option.value"
      :class="
        cn(
          'flex-1 rounded-sm',
          verdict === option.value && 'bg-primary/15 text-primary-text hover:bg-primary/15 hover:text-primary-text',
        )
      "
      @click="verdict = verdict === option.value ? undefined : option.value"
    >
      {{ $t(option.labelKey) }}
    </Button>
    <span v-if="!verdict" class="bg-input absolute inset-y-2 left-1/2 w-px" aria-hidden="true" />
  </div>
</template>
