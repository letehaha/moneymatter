<template>
  <section v-if="!folded" class="bg-card rounded-2xl border p-5 shadow-xs">
    <div class="mb-3 flex items-center justify-between gap-3">
      <h3 class="text-base font-semibold">{{ title }}</h3>
      <slot name="action" />
    </div>
    <slot />
  </section>

  <Collapsible v-else v-model:open="isOpen" class="border-t first:border-t-0">
    <div class="flex items-center gap-2 px-4">
      <CollapsibleTrigger class="flex min-w-0 flex-1 items-center gap-2 py-3.5 text-left">
        <span class="flex-1 font-semibold">{{ title }}</span>
        <span v-if="summary" class="text-muted-foreground truncate text-sm">{{ summary }}</span>
        <ChevronDownIcon
          :class="cn('text-muted-foreground size-4 shrink-0 transition-transform', isOpen && 'rotate-180')"
        />
      </CollapsibleTrigger>
      <slot v-if="isOpen" name="action" />
    </div>
    <CollapsibleContent class="px-4 pb-4">
      <slot />
    </CollapsibleContent>
  </Collapsible>
</template>

<script setup lang="ts">
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/lib/ui/collapsible';
import { cn } from '@/lib/utils';
import { ChevronDownIcon } from '@lucide/vue';
import { ref } from 'vue';

const props = defineProps<{
  title: string;
  /** Renders as a collapsible row inside a shared card instead of a card of its own. */
  folded?: boolean;
  /** Shown on the collapsed row. */
  summary?: string;
  defaultOpen?: boolean;
}>();

const isOpen = ref(props.defaultOpen ?? false);
</script>
