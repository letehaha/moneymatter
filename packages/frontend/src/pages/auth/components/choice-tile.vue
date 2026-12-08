<script setup lang="ts">
import Button from '@/components/lib/ui/button/Button.vue';
import { cn } from '@/lib/utils';
import { CheckIcon } from '@lucide/vue';

import { TONES, type Tone } from './tones';

withDefaults(
  defineProps<{
    label: string;
    hint?: string;
    /** Why the option is preticked; shown only while it is selected. */
    reason?: string | null;
    /** Tints the icon; without it the icon slot renders as is. */
    tone?: Tone;
    selected: boolean;
    /** Checkbox for multi-select, radio for single-select. */
    kind: 'checkbox' | 'radio';
    /** Number key that toggles the option. */
    shortcut?: number;
  }>(),
  { hint: undefined, reason: null, shortcut: undefined, tone: undefined },
);
</script>

<template>
  <Button
    variant="outline"
    :role="kind"
    :aria-checked="selected"
    :class="
      cn(
        'relative h-full min-h-14 w-full justify-start gap-3 rounded-2xl border-2 px-3 py-2 text-left font-normal whitespace-normal md:min-h-16 md:py-3',
        selected && 'border-primary bg-primary/10 hover:bg-primary/10',
      )
    "
  >
    <span
      aria-hidden="true"
      :class="
        cn(
          'flex size-9 shrink-0 items-center justify-center rounded-xl md:size-10',
          tone && [TONES[tone].tint, TONES[tone].text],
        )
      "
    >
      <slot name="icon" />
    </span>
    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
      <span class="text-sm font-semibold">{{ label }}</span>
      <span v-if="hint" class="text-muted-foreground text-xs">{{ hint }}</span>
      <span v-if="reason && selected" data-slot="reason" class="text-primary-text text-xs font-semibold">{{
        reason
      }}</span>
    </span>
    <span v-if="shortcut" aria-hidden="true" class="text-muted-foreground hidden text-xs font-semibold lg:inline">
      {{ shortcut }}
    </span>
    <span
      aria-hidden="true"
      :class="
        cn(
          'flex size-5 shrink-0 items-center justify-center border-2 transition-colors duration-150',
          kind === 'checkbox' ? 'rounded-md' : 'rounded-full',
          selected ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground',
        )
      "
    >
      <CheckIcon
        :class="
          cn(
            'size-3 transition-[transform,opacity] duration-150 ease-out motion-reduce:transition-none',
            selected ? 'scale-100 opacity-100' : 'scale-50 opacity-0',
          )
        "
        :stroke-width="3.5"
      />
    </span>
    <slot name="badge" />
  </Button>
</template>
