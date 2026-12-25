<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import { SLIDING_PILL_SURFACE } from '@/composable/use-sliding-indicator';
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
    class="border-border/50 bg-muted dark:border-input dark:bg-background flex h-8 w-fit items-center gap-0.5 rounded-md border p-0.5"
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
          'h-full rounded-sm border border-transparent',
          verdict && 'text-muted-foreground',
          verdict === option.value && [SLIDING_PILL_SURFACE, 'text-foreground'],
        )
      "
      @click="verdict = verdict === option.value ? undefined : option.value"
    >
      {{ $t(option.labelKey) }}
    </Button>
  </div>
</template>
