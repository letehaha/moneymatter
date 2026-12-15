<template>
  <Combobox.Combobox
    :model-value="undefined"
    v-model:searchTerm="searchTerm"
    v-model:open="isOpen"
    :multiple="true"
    class="w-full"
  >
    <Combobox.ComboboxAnchor>
      <Combobox.ComboboxTrigger
        :class="
          cn(
            'border-input bg-input-background focus-visible:ring-ring/25 flex w-full items-center justify-between rounded-md border px-3 text-sm focus-visible:ring-[3px] focus-visible:outline-none',
            controlHeight[size],
          )
        "
      >
        <div class="flex min-w-0 flex-1 items-center gap-2">
          <span
            class="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full border px-2 text-sm font-medium"
          >
            {{ isAllSelected ? tagsCount : totalSelectedCount }}
          </span>
          <span class="min-w-0 flex-1 truncate text-left font-medium">
            {{ triggerLabel }}
          </span>
        </div>

        <template v-if="!isAllSelected && totalSelectedCount > 0 && !hideClearButton">
          <Button variant="ghost" size="icon" class="size-6 shrink-0" @click.stop="clearSelection">
            <XIcon class="text-muted-foreground size-4" />
          </Button>
        </template>
        <template v-else>
          <div class="size-6 shrink-0 p-1">
            <ChevronDown class="text-muted-foreground size-4" />
          </div>
        </template>
      </Combobox.ComboboxTrigger>
    </Combobox.ComboboxAnchor>

    <Combobox.ComboboxList class="max-h-100 w-(--reka-combobox-trigger-width) lg:max-h-75">
      <div class="relative w-full items-center p-2 pb-0">
        <Combobox.ComboboxInput
          class="border-input bg-input-background dark:border-border h-9 w-full rounded-md border pl-9 focus-visible:ring-0 dark:bg-transparent"
          :placeholder="$t('transactions.filters.tags.searchPlaceholder')"
        />
        <SearchIcon class="text-muted-foreground absolute top-[60%] left-4 size-5 -translate-y-1/2" />
      </div>
      <div class="max-h-85 overflow-y-auto p-1.25 lg:max-h-60">
        <Combobox.ComboboxEmpty class="text-mauve8 py-2 text-center text-xs font-medium" />

        <Combobox.ComboboxGroup>
          <template v-if="allowBlank && !searchTerm.trim()">
            <Combobox.ComboboxItem
              :value="BLANK_FILTER_VALUE"
              class="hover:bg-hover hover:text-accent-foreground text-muted-foreground flex-start mb-1 flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1"
              @select.prevent="toggleTagId({ tagId: BLANK_FILTER_VALUE })"
            >
              <div class="flex min-w-0 items-center gap-2">
                <CircleDashedIcon class="size-4 shrink-0" />
                <span class="truncate">{{ $t('transactions.filters.tags.blankOption') }}</span>
              </div>
              <CheckIcon v-if="isTagSelected({ tagId: BLANK_FILTER_VALUE })" class="size-4 shrink-0" />
            </Combobox.ComboboxItem>
            <div class="bg-border mb-1 h-px" />
          </template>
          <Combobox.ComboboxItem
            v-for="tag in displayedTags"
            :key="tag.id"
            :value="tag"
            class="hover:bg-hover hover:text-accent-foreground flex-start flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1"
            @select.prevent="toggleTagId({ tagId: tag.id })"
          >
            <div class="flex min-w-0 items-center gap-2">
              <div class="size-3 shrink-0 rounded-full" :style="{ backgroundColor: tag.color }" />
              <TagIcon v-if="tag.icon" :name="tag.icon" class="text-muted-foreground size-4 shrink-0" />
              <span :class="cn('truncate', isTagExcluded({ tagId: tag.id }) && 'text-muted-foreground line-through')">
                {{ tag.name }}
              </span>
            </div>
            <template v-if="isTagSelected({ tagId: tag.id })">
              <CheckIcon class="size-4 shrink-0" aria-hidden="true" />
              <span class="sr-only">{{ $t('transactions.filters.tags.selected') }}</span>
            </template>
            <template v-else-if="isTagExcluded({ tagId: tag.id })">
              <XIcon class="text-destructive-text size-4 shrink-0" aria-hidden="true" />
              <span class="sr-only">{{ $t('transactions.filters.tags.excluded') }}</span>
            </template>
          </Combobox.ComboboxItem>
        </Combobox.ComboboxGroup>
      </div>
    </Combobox.ComboboxList>
  </Combobox.Combobox>
</template>

<script setup lang="ts">
import TagIcon from '@/components/common/icons/tag-icon.vue';
import Button from '@/components/lib/ui/button/Button.vue';
import * as Combobox from '@/components/lib/ui/combobox';
import { type ControlSize, controlHeight } from '@/components/lib/ui/control-size';
import { cn } from '@/lib/utils';
import { useTagsStore } from '@/stores';
import { BLANK_FILTER_VALUE, type RecordId } from '@bt/shared/types';
import { isEqual } from 'lodash-es';
import { CheckIcon, ChevronDown, CircleDashedIcon, SearchIcon, XIcon } from '@lucide/vue';
import { storeToRefs } from 'pinia';
import { useI18n } from 'vue-i18n';
import { computed, ref, watch } from 'vue';

const { t } = useI18n();

const props = withDefaults(
  defineProps<{
    tagIds: string[];
    excludedTagIds?: string[];
    /** Allow tri-state selection: unselected -> include -> exclude -> unselected. */
    allowExclude?: boolean;
    /** Hide the in-trigger clear button — for hosts (like the filter bar chips)
     * that render their own remove control next to the trigger. */
    hideClearButton?: boolean;
    /** Offer a "Blank" pseudo-option (`BLANK_FILTER_VALUE`) matching untagged transactions. */
    allowBlank?: boolean;
    size?: ControlSize;
  }>(),
  { size: 'default', excludedTagIds: () => [] },
);

const emit = defineEmits<{
  'update:tagIds': [value: string[]];
  'update:selection': [value: { tagIds: string[]; excludedTagIds: string[] }];
}>();

const searchTerm = ref('');
const isOpen = ref(false);

const { tags } = storeToRefs(useTagsStore());

const tagsCount = computed(() => tags.value.length);

const selectedTagIds = ref<string[]>([]);
const excludedIds = ref<string[]>([]);

// Sync internal state when props change (and differ from current state)
watch(
  () => props.tagIds,
  (newIds) => {
    // Only sync if values actually differ (prevents loops)
    if (isEqual([...newIds].sort(), [...selectedTagIds.value].sort())) return;

    selectedTagIds.value = [...newIds];
  },
  { immediate: true },
);

watch(
  () => props.excludedTagIds,
  (newIds) => {
    if (isEqual([...newIds].sort(), [...excludedIds.value].sort())) return;

    excludedIds.value = [...newIds];
  },
  { immediate: true },
);

const totalSelectedCount = computed(() => selectedTagIds.value.length + excludedIds.value.length);
const isAllSelected = computed(() => totalSelectedCount.value === 0);

const tagNoun = ({ count }: { count: number }) =>
  count === 1 ? t('transactions.filters.tags.tagSingular') : t('transactions.filters.tags.tagPlural');

const triggerLabel = computed(() => {
  if (isAllSelected.value) return t('transactions.filters.tags.allTags');
  if (
    selectedTagIds.value.length === 1 &&
    selectedTagIds.value[0] === BLANK_FILTER_VALUE &&
    excludedIds.value.length === 0
  ) {
    return t('transactions.filters.tags.blankOption');
  }
  if (selectedTagIds.value.length === 0 && excludedIds.value.length > 0) {
    return `${tagNoun({ count: excludedIds.value.length })} ${t('transactions.filters.tags.excluded')}`;
  }
  return `${tagNoun({ count: totalSelectedCount.value })} ${t('transactions.filters.tags.selected')}`;
});

const baseSortedTags = computed(() => {
  return [...tags.value].sort((a, b) => a.name.localeCompare(b.name));
});

const sessionOrder = ref<string[]>([]);

watch(isOpen, (open) => {
  if (open) {
    const activeIds = new Set([...selectedTagIds.value, ...excludedIds.value]);
    const selectedFirst = baseSortedTags.value.filter((tag) => activeIds.has(tag.id));
    const others = baseSortedTags.value.filter((tag) => !activeIds.has(tag.id));
    sessionOrder.value = [...selectedFirst, ...others].map((tag) => tag.id);
  }
});

const orderedTags = computed(() => {
  if (isOpen.value && sessionOrder.value.length) {
    const byId = new Map(baseSortedTags.value.map((tag) => [tag.id, tag] as const));
    return sessionOrder.value.map((id) => byId.get(id as RecordId)!).filter(Boolean);
  }
  return baseSortedTags.value;
});

const displayedTags = computed(() => {
  const term = searchTerm.value.trim().toLowerCase();
  if (!term) return orderedTags.value;
  return orderedTags.value.filter((tag) => tag.name.toLowerCase().includes(term));
});

const isTagSelected = ({ tagId }: { tagId: string }) => selectedTagIds.value.includes(tagId);
const isTagExcluded = ({ tagId }: { tagId: string }) => excludedIds.value.includes(tagId);

const emitSelection = () => {
  if (props.allowExclude) {
    emit('update:selection', { tagIds: selectedTagIds.value, excludedTagIds: excludedIds.value });
  } else {
    emit('update:tagIds', selectedTagIds.value);
  }
};

const toggleTagId = ({ tagId }: { tagId: string }) => {
  if (isTagSelected({ tagId })) {
    selectedTagIds.value = selectedTagIds.value.filter((id) => id !== tagId);
    if (props.allowExclude && tagId !== BLANK_FILTER_VALUE) excludedIds.value = [...excludedIds.value, tagId];
  } else if (isTagExcluded({ tagId })) {
    excludedIds.value = excludedIds.value.filter((id) => id !== tagId);
  } else if (tagId === BLANK_FILTER_VALUE) {
    selectedTagIds.value = [BLANK_FILTER_VALUE, ...selectedTagIds.value];
  } else {
    selectedTagIds.value = [...selectedTagIds.value, tagId];
  }
  emitSelection();
};

const clearSelection = () => {
  selectedTagIds.value = [];
  excludedIds.value = [];
  emitSelection();
};
</script>
