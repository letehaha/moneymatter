<!-- eslint-disable vuejs-accessibility/aria-role -->
<template>
  <!-- Reusable category list template -->
  <CategoryListTemplate>
    <ListboxContent class="p-1">
      <!-- ListboxItem memoizes its attrs, so rows remount when search toggles to update the indent. -->
      <template v-for="(item, index) in filteredItems" :key="`${item.id}:${isSearching}`">
        <!-- Group separator (shown only when searching) -->
        <div
          v-if="shouldShowSeparator({ item, index })"
          class="text-muted-foreground flex items-center gap-2 px-2 pt-3 pb-1 text-xs font-medium"
          :class="{ 'pt-1': index === 0 }"
        >
          <span class="shrink-0">{{ groupOf({ item }).name }}</span>
          <div class="bg-border h-px flex-1" />
        </div>

        <ListboxItem
          :value="item"
          class="text-popover-foreground data-highlighted:bg-hover relative flex w-full cursor-pointer items-center gap-2 rounded-sm p-2 text-left text-sm leading-tight data-[state=checked]:font-medium"
          :style="{ paddingLeft: `${8 + (isSearching ? 0 : item.depth) * 12}px` }"
          @mousedown.prevent
          @select.prevent="selectItem(item)"
        >
          <CategoryCircle :category="item" :categories-map="categoriesMap" class="shrink-0" />
          <DesktopOnlyTooltip :content="item.name" only-when-truncated>
            <span class="min-w-0 grow truncate" :class="{ 'text-muted-foreground': item.isInArchive }">{{
              item.name
            }}</span>
          </DesktopOnlyTooltip>
          <span
            v-if="item.isInArchive"
            :class="
              isSearching
                ? 'sr-only'
                : 'text-muted-foreground bg-muted shrink-0 rounded px-1.5 py-0.5 text-xs font-normal'
            "
          >
            {{ $t('common.labels.archived') }}
          </span>
          <ListboxItemIndicator class="shrink-0">
            <CheckIcon class="text-primary-text size-4" />
          </ListboxItemIndicator>
        </ListboxItem>
      </template>

      <div v-if="filteredItems.length === 0" class="text-muted-foreground p-4 text-center text-sm">
        {{ $t('fields.categorySelect.noCategoriesFound') }}
      </div>
    </ListboxContent>
  </CategoryListTemplate>

  <div
    :class="{
      'category-select-field--disabled': disabled,
      'category-select-field--active': isOpen,
    }"
    class="relative w-full flex-1"
    data-test="category-select-field"
    role="select"
  >
    <FieldLabel :label="label" only-template>
      <template v-if="$slots['label-right']" #label-right>
        <slot name="label-right" />
      </template>

      <!-- PopoverRoot renders no DOM element, so with `field-right` content the trigger button
           and the addon become direct flex children and share one joined outline. -->
      <div :class="cn($slots['field-right'] && 'flex items-stretch')">
        <!-- Desktop: Popover -->
        <template v-if="!isMobile">
          <Popover.Popover :open="isOpen" @update:open="(open: boolean) => (isOpen = open)">
            <Popover.PopoverTrigger as-child>
              <button
                ref="triggerRef"
                type="button"
                :disabled="disabled"
                :class="
                  cn(
                    'border-input bg-input-background flex w-full items-center gap-2 rounded-md border px-3 py-2 text-sm',
                    'focus-visible:ring-ring/25 focus-visible:ring-[3px] focus-visible:outline-hidden',
                    disabled && 'cursor-not-allowed opacity-50',
                    $slots['field-right'] && 'min-w-0 flex-1 rounded-r-none border-r-0',
                    controlHeight[size],
                    $attrs.class ?? '',
                  )
                "
                :aria-label="$t('fields.categorySelect.selectCategoryLabel')"
                :title="selectedValue?.name || $t('fields.categorySelect.selectCategoryLabel')"
              >
                <CategoryCircle
                  v-if="selectedValue"
                  :category="selectedValue"
                  :categories-map="categoriesMap"
                  class="shrink-0"
                />
                <span
                  class="min-w-0 flex-1 truncate text-left"
                  :class="selectedValue ? 'text-foreground' : 'text-muted-foreground'"
                >
                  {{ selectedValue?.name || placeholder }}
                </span>
                <span
                  v-if="selectedValue && !disabled && clearable"
                  role="button"
                  tabindex="0"
                  class="text-muted-foreground hover:text-foreground shrink-0 cursor-pointer"
                  :aria-label="$t('fields.categorySelect.clearSelectionLabel')"
                  @click="clearSelection"
                  @keydown.enter.prevent="clearSelection"
                >
                  <XIcon class="size-4" />
                </span>
                <ChevronDownIcon
                  class="text-popover-foreground size-5 shrink-0 transition-transform duration-150 ease-out"
                  :class="{ 'rotate-180': isOpen }"
                />
              </button>
            </Popover.PopoverTrigger>
            <Popover.PopoverContent
              align="start"
              :class="
                cn(
                  'w-(--reka-popover-trigger-width) max-w-(--reka-popover-trigger-width) min-w-(--reka-popover-trigger-width) p-0',
                  popoverClassName,
                )
              "
              @open-auto-focus.prevent
            >
              <div
                v-if="sharedOwnerHandle"
                class="bg-muted/40 text-foreground flex items-center gap-2 border-b px-3 py-2 text-xs"
                role="note"
              >
                <span>{{ $t('fields.categorySelect.sharedOwnerNotice', { owner: sharedOwnerHandle }) }}</span>
                <ResponsiveTooltip
                  :content="$t('fields.categorySelect.sharedOwnerNoticeTooltip', { owner: sharedOwnerHandle })"
                  content-class-name="max-w-64"
                  :delay-duration="100"
                >
                  <InfoIcon class="text-muted-foreground size-3.5 shrink-0 cursor-help" />
                </ResponsiveTooltip>
              </div>
              <div v-if="unlistedIds" class="text-muted-foreground border-b px-3 py-2 text-xs" role="note">
                {{ $t('fields.categorySelect.unlistedNotice') }}
              </div>
              <ListboxRoot :model-value="selectedValue" by="id" highlight-on-hover>
                <ListboxFilter
                  v-model="searchQuery"
                  auto-focus
                  class="w-full border-b bg-transparent px-3 py-2 text-sm outline-none"
                  :placeholder="$t('fields.categorySelect.searchPlaceholder')"
                  :aria-label="$t('fields.categorySelect.searchCategoryLabel')"
                />
                <div class="max-h-87.5 overflow-auto">
                  <CategoryListContent />
                </div>
              </ListboxRoot>
            </Popover.PopoverContent>
          </Popover.Popover>
        </template>

        <!-- Mobile: Button + Drawer -->
        <template v-else>
          <button
            ref="triggerRef"
            type="button"
            :disabled="disabled"
            :class="
              cn(
                'border-input bg-input-background flex w-full items-center gap-2 rounded-md border px-3 py-2 text-sm',
                'focus-visible:ring-ring/25 focus-visible:ring-[3px] focus-visible:outline-hidden',
                disabled && 'cursor-not-allowed opacity-50',
                $slots['field-right'] && 'min-w-0 flex-1 rounded-r-none border-r-0',
                controlHeight[size],
                $attrs.class ?? '',
              )
            "
            :aria-label="$t('fields.categorySelect.selectCategoryLabel')"
            :title="selectedValue?.name || $t('fields.categorySelect.selectCategoryLabel')"
            @click="openDropdown"
          >
            <CategoryCircle
              v-if="selectedValue"
              :category="selectedValue"
              :categories-map="categoriesMap"
              class="shrink-0"
            />
            <span
              class="min-w-0 flex-1 truncate text-left"
              :class="selectedValue ? 'text-foreground' : 'text-muted-foreground'"
            >
              {{ selectedValue?.name || placeholder }}
            </span>
            <button
              v-if="selectedValue && !disabled && clearable"
              type="button"
              class="text-muted-foreground hover:text-foreground shrink-0"
              :aria-label="$t('fields.categorySelect.clearSelectionLabel')"
              @click="clearSelection"
            >
              <XIcon class="size-4" />
            </button>
            <ChevronDownIcon
              class="text-popover-foreground size-5 shrink-0 transition-transform duration-150 ease-out"
              :class="{ 'rotate-180': isOpen }"
            />
          </button>
        </template>

        <slot name="field-right" />
      </div>
    </FieldLabel>

    <FieldError :error-message="errorMessage" />

    <!-- Mobile: Drawer -->
    <Drawer.Drawer v-if="isMobile" :open="isOpen" @update:open="handleDrawerOpenChange">
      <Drawer.DrawerContent class="px-4 pb-4">
        <Drawer.DrawerHeader class="px-0 pb-2">
          <Drawer.DrawerTitle>{{ $t('fields.categorySelect.selectCategoryLabel') }}</Drawer.DrawerTitle>
        </Drawer.DrawerHeader>

        <div
          v-if="sharedOwnerHandle"
          class="bg-muted/40 text-foreground mb-3 flex items-center justify-between gap-2 rounded-md px-3 py-2 text-xs"
          role="note"
        >
          <span>{{ $t('fields.categorySelect.sharedOwnerNotice', { owner: sharedOwnerHandle }) }}</span>
          <ResponsiveTooltip
            :content="$t('fields.categorySelect.sharedOwnerNoticeTooltip', { owner: sharedOwnerHandle })"
            content-class-name="max-w-64"
            :delay-duration="100"
          >
            <InfoIcon class="text-muted-foreground size-3.5 shrink-0 cursor-help" />
          </ResponsiveTooltip>
        </div>

        <div v-if="unlistedIds" class="text-muted-foreground mb-3 text-xs" role="note">
          {{ $t('fields.categorySelect.unlistedNotice') }}
        </div>

        <ListboxRoot :model-value="selectedValue" by="id" highlight-on-hover>
          <div
            class="border-input bg-input-background mb-3 flex h-9 w-full items-center gap-2 rounded-md border px-3 py-2 text-sm"
          >
            <ListboxFilter
              v-model="searchQuery"
              class="min-w-0 flex-1 bg-transparent outline-none"
              :placeholder="selectedValue?.name || $t('fields.categorySelect.searchPlaceholder')"
              :aria-label="$t('fields.categorySelect.searchCategoryLabel')"
            />

            <button
              v-if="searchQuery.length"
              type="button"
              class="text-muted-foreground hover:text-foreground shrink-0"
              :aria-label="$t('fields.categorySelect.clearSearchLabel')"
              @mousedown.prevent
              @click="searchQuery = ''"
            >
              <XIcon class="size-4" />
            </button>
          </div>

          <div class="h-[50vh] overflow-auto">
            <CategoryListContent />
          </div>
        </ListboxRoot>
      </Drawer.DrawerContent>
    </Drawer.Drawer>
  </div>
</template>

<script setup lang="ts">
import { type FormattedCategory } from '@/common/types';
import { truncateOwnerUsername } from '@/common/utils/account-display';
import CategoryCircle from '@/components/common/category-circle.vue';
import {
  type FlatCategory as BaseFlatCategory,
  flattenCategories,
  sortInternalLast,
} from '@/components/common/combobox-categories.helpers';
import ResponsiveTooltip from '@/components/common/responsive-tooltip.vue';
import FieldError from '@/components/fields/components/field-error.vue';
import FieldLabel from '@/components/fields/components/field-label.vue';
import { type ControlSize, controlHeight } from '@/components/lib/ui/control-size';
import * as Drawer from '@/components/lib/ui/drawer';
import * as Popover from '@/components/lib/ui/popover';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { cn } from '@/lib/utils';
import { getArchivedCategoryIds } from '@/stores/categories/helpers';
import { type CategoryModel } from '@bt/shared/types';
import { createReusableTemplate } from '@vueuse/core';
import { sortBy } from 'lodash-es';
import { CheckIcon, ChevronDownIcon, InfoIcon, XIcon } from '@lucide/vue';
import { ListboxContent, ListboxFilter, ListboxItem, ListboxItemIndicator, ListboxRoot } from 'reka-ui';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

defineOptions({ inheritAttrs: false });

const { t } = useI18n();

const [CategoryListTemplate, CategoryListContent] = createReusableTemplate();

interface FlatCategory extends BaseFlatCategory {
  /** Archived itself or nested under an archived category. */
  isInArchive: boolean;
}

const props = withDefaults(
  defineProps<{
    label?: string;
    modelValue?: FormattedCategory | null;
    labelKey?: string | ((value: FormattedCategory) => string);
    values: FormattedCategory[];
    placeholder?: string;
    errorMessage?: string;
    disabled?: boolean;
    /** Forwarded to inner CategoryCircle so icon inheritance walks the right tree. */
    categoriesMap?: Record<string, CategoryModel>;
    /**
     * When set, surfaces a "Showing @{owner}'s categories" notice atop the dropdown so
     * recipients on a shared account aren't confused by suddenly seeing a different
     * category set than the global Pinia store would render.
     */
    sharedOwnerUsername?: string;
    popoverClassName?: string;
    /** Left out of the default list, still found by search. */
    unlistedIds?: Set<string>;
    size?: ControlSize;
    clearable?: boolean;
  }>(),
  {
    label: undefined,
    modelValue: undefined,
    placeholder: undefined,
    errorMessage: undefined,
    labelKey: 'label',
    categoriesMap: undefined,
    sharedOwnerUsername: undefined,
    popoverClassName: undefined,
    unlistedIds: undefined,
    size: 'default',
    clearable: true,
  },
);

const sharedOwnerHandle = computed(() =>
  props.sharedOwnerUsername ? `@${truncateOwnerUsername(props.sharedOwnerUsername)}` : null,
);

const emit = defineEmits<{
  'update:model-value': [value: FormattedCategory | null];
}>();

const isMobile = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);

const selectedValue = ref<FormattedCategory | null>(props.modelValue ?? null);
const triggerRef = ref<HTMLButtonElement | null>(null);
const searchQuery = ref('');
const isOpen = ref(false);

watch(
  () => props.modelValue,
  (value) => {
    if (value === null) {
      selectedValue.value = null;
    } else if (value && value.id !== selectedValue.value?.id) {
      selectedValue.value = value;
    }
  },
  { deep: true },
);

const archivedIds = computed(() => getArchivedCategoryIds({ categories: props.values }));

const allFlatCategories = computed<FlatCategory[]>(() =>
  flattenCategories({ categories: sortInternalLast({ roots: props.values }) }).map((category) => ({
    ...category,
    isInArchive: archivedIds.value.has(category.id),
  })),
);

const isSearching = computed(() => searchQuery.value.length > 0);

const filteredItems = computed(() => {
  if (!searchQuery.value) {
    return allFlatCategories.value.filter(
      (category) =>
        category.id === selectedValue.value?.id || (!props.unlistedIds?.has(category.id) && !category.isInArchive),
    );
  }

  const query = searchQuery.value.toLowerCase();
  const matches = allFlatCategories.value.filter(
    (category) => category.name.toLowerCase().includes(query) || category.rootParentName.toLowerCase().includes(query),
  );
  return sortBy(matches, 'isInArchive');
});

/** Search results end with one group holding every archived match. */
const groupOf = ({ item }: { item: FlatCategory }) =>
  isSearching.value && item.isInArchive
    ? { id: 'archived', name: t('fields.categorySelect.archivedGroup') }
    : { id: item.rootParentId, name: item.rootParentName };

const shouldShowSeparator = ({ item, index }: { item: FlatCategory; index: number }): boolean => {
  if (index === 0) return true;

  const prevItem = filteredItems.value[index - 1];
  return groupOf({ item: prevItem! }).id !== groupOf({ item }).id;
};

const openDropdown = () => {
  isOpen.value = true;
  searchQuery.value = '';
};

const handleDrawerOpenChange = (open: boolean) => {
  isOpen.value = open;
  if (!open) {
    searchQuery.value = '';
  }
};

const selectItem = (item: FlatCategory) => {
  selectedValue.value = item;
  emit('update:model-value', item);
  isOpen.value = false;
  searchQuery.value = '';
};

const clearSelection = (event: Event) => {
  event.stopPropagation();
  selectedValue.value = null;
  emit('update:model-value', null);
};

// Clear search query when popover closes
watch(isOpen, (value) => {
  if (!value) {
    searchQuery.value = '';
  }
});

defineExpose({
  focus: () => triggerRef.value?.focus(),
  open: openDropdown,
});
</script>
