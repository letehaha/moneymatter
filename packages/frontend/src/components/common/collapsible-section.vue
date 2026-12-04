<script setup lang="ts">
import * as Collapsible from '@/components/lib/ui/collapsible';
import { ChevronDownIcon } from '@lucide/vue';

const open = defineModel<boolean>('open', { default: false });

defineProps<{ title?: string; description?: string }>();
</script>

<template>
  <Collapsible.Collapsible v-model:open="open" class="border-border bg-muted/30 fields-plain min-w-0 rounded-xl border">
    <Collapsible.CollapsibleTrigger
      class="hover:bg-hover focus-visible:ring-ring/25 flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-start transition-colors focus-visible:ring-[3px] focus-visible:outline-hidden"
    >
      <span
        v-if="$slots.icon"
        class="bg-primary/15 text-primary-text flex size-9 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4.5"
      >
        <slot name="icon" />
      </span>
      <span class="min-w-0 flex-1">
        <span class="block text-sm font-medium">
          <slot name="title">{{ title }}</slot>
        </span>
        <span
          v-if="$slots.description || description"
          class="text-muted-foreground mt-0.5 block truncate text-[13px] tabular-nums"
        >
          <slot name="description">{{ description }}</slot>
        </span>
      </span>
      <ChevronDownIcon :class="['text-muted-foreground size-4 shrink-0 transition-transform', open && 'rotate-180']" />
    </Collapsible.CollapsibleTrigger>
    <Collapsible.CollapsibleContent>
      <div class="border-border border-t px-3.5 py-4">
        <slot />
      </div>
    </Collapsible.CollapsibleContent>
  </Collapsible.Collapsible>
</template>
