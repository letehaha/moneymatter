<template>
  <div class="w-full">
    <DefineTriggerContent>
      <MultiSelectTriggerContent
        :active="active"
        :label="label"
        :selected-label="selectedLabel"
        :hide-clear-button="hideClearButton"
        @clear="emit('clear')"
      >
        <template v-if="$slots.leading" #leading>
          <slot name="leading" />
        </template>
      </MultiSelectTriggerContent>
    </DefineTriggerContent>

    <DefineListbox>
      <ListboxRoot ref="listboxRef" multiple :model-value="selected" highlight-on-hover>
        <div v-if="searchable" class="flex items-center gap-2 p-2 pb-0">
          <div
            class="border-input bg-input-background flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border px-3 text-sm"
          >
            <SearchIcon class="text-muted-foreground size-4 shrink-0" />
            <ListboxFilter
              v-model="searchTerm"
              class="min-w-0 flex-1 bg-transparent outline-none"
              :placeholder="searchPlaceholder"
            />
          </div>
          <Button v-if="active" variant="ghost" size="sm" class="shrink-0" @click="emit('clear')">
            {{ $t('common.actions.clear') }}
          </Button>
        </div>

        <slot :search-term="searchTerm" :is-open="isOpen" />
      </ListboxRoot>
    </DefineListbox>

    <FieldLabel :label="fieldLabel" only-template>
      <Drawer.Drawer v-if="mobileDrawerTitle && isMobile" v-model:open="isOpen">
        <Drawer.DrawerTrigger :disabled="disabled" :class="triggerClasses">
          <slot name="trigger"><TriggerContent /></slot>
        </Drawer.DrawerTrigger>
        <Drawer.DrawerContent class="px-2 pb-4">
          <Drawer.DrawerTitle class="px-2 pt-3 text-base font-semibold">{{ mobileDrawerTitle }}</Drawer.DrawerTitle>
          <Listbox />
        </Drawer.DrawerContent>
      </Drawer.Drawer>

      <Popover v-else v-model:open="isOpen">
        <PopoverTrigger :disabled="disabled" :class="triggerClasses">
          <slot name="trigger"><TriggerContent /></slot>
        </PopoverTrigger>

        <PopoverContent
          :class="cn('w-(--reka-popover-trigger-width) min-w-72 rounded-md p-0', contentClass)"
          :side-offset="4"
          align="start"
        >
          <Listbox />
        </PopoverContent>
      </Popover>
    </FieldLabel>
    <FieldError :error-message="errorMessage" />
  </div>
</template>

<script setup lang="ts">
import FieldError from '@/components/fields/components/field-error.vue';
import FieldLabel from '@/components/fields/components/field-label.vue';
import MultiSelectTriggerContent from '@/components/fields/multi-select-trigger-content.vue';
import { Button } from '@/components/lib/ui/button';
import * as Drawer from '@/components/lib/ui/drawer';
import { type ControlSize, controlHeight } from '@/components/lib/ui/control-size';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/lib/ui/popover';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { cn } from '@/lib/utils';
import { SearchIcon } from '@lucide/vue';
import { createReusableTemplate } from '@vueuse/core';
import { ListboxFilter, ListboxRoot } from 'reka-ui';
import { computed, ref, watch } from 'vue';

/**
 * Popover shell shared by the multi-select filter fields (categories / payees /
 * accounts). It owns everything that reads identically across them — the trigger
 * chrome, the searchable dropdown header, open state, and clearing —
 * and leaves only the entity-specific list body to the default slot. Each host
 * still owns its own data source and selection logic; this component takes no
 * opinion on how the list renders or how items are picked.
 *
 * The `#default` slot receives `{ searchTerm, isOpen }` and renders the list body
 * (including its own scroll container and empty state) as a reka `ListboxContent`
 * of `MultiSelectItem` rows, so the search input's arrow keys and Enter drive it. The `#leading` slot is
 * forwarded into the trigger for per-entity chrome (e.g. a payee brand logo).
 */
const props = withDefaults(
  defineProps<{
    /** True when a narrowing selection is active (vs. the wide-open default). Drives
     * the trigger's clear-vs-chevron affordance and the header clear button. */
    active: boolean;
    /** Label shown at the wide-open default, e.g. "All accounts". */
    label: string;
    /** Label shown while a selection is active, e.g. "3 selected". */
    selectedLabel: string;
    /** Placeholder for the in-dropdown search input. */
    searchPlaceholder?: string;
    /** Render the search header. Defaults on; disable for lists with no search. */
    searchable?: boolean;
    /** Suppress the in-trigger clear button for hosts that render their own remove
     * control next to the trigger (e.g. the Records filter toolbar chips). */
    hideClearButton?: boolean;
    /** Extra classes merged onto the trigger so a host can reshape it (e.g. the
     * Pivot Report renders it as a compact rounded filter pill). */
    triggerClass?: string;
    /** Extra classes merged onto the dropdown content, mainly to size its width. */
    contentClass?: string;
    disabled?: boolean;
    /** Optional form-field label rendered above the trigger. */
    fieldLabel?: string;
    /** Optional validation error rendered below the trigger. */
    errorMessage?: string;
    /** Values of the checked rows. */
    selected?: string[];
    size?: ControlSize;
    /** Opens the list in a bottom drawer with this heading on mobile, instead of a popover. */
    mobileDrawerTitle?: string;
  }>(),
  {
    searchPlaceholder: undefined,
    searchable: true,
    hideClearButton: false,
    triggerClass: undefined,
    contentClass: undefined,
    disabled: false,
    fieldLabel: undefined,
    errorMessage: undefined,
    selected: () => [],
    size: 'default',
    mobileDrawerTitle: undefined,
  },
);

const [DefineTriggerContent, TriggerContent] = createReusableTemplate();
const [DefineListbox, Listbox] = createReusableTemplate();
const isMobile = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);

const triggerClasses = computed(() =>
  cn(
    'border-input bg-input-background focus-visible:ring-ring/25 flex w-full items-center gap-2 overflow-hidden rounded-md border px-3 text-sm focus-visible:ring-[3px] focus-visible:outline-none',
    controlHeight[props.size],
    props.disabled && 'cursor-not-allowed opacity-50',
    props.triggerClass,
  ),
);

const emit = defineEmits<{ clear: [] }>();

const isOpen = defineModel<boolean>('open', { default: false });
const searchTerm = defineModel<string>('searchTerm', { default: '' });

const listboxRef = ref<{ highlightFirstItem: () => void } | null>(null);
defineExpose({ highlightFirstItem: () => listboxRef.value?.highlightFirstItem() });

// Reopen clean: drop the previous query when the panel closes.
watch(isOpen, (open) => {
  if (!open) searchTerm.value = '';
});
</script>
