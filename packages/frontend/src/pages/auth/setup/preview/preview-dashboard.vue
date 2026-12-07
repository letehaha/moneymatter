<script setup lang="ts">
import { WIDGET_REGISTRY } from '@/components/widgets/widget-registry';
import { cn } from '@/lib/utils';
import type { SetupCatalog, SetupTagSet } from '@bt/shared/types';
import { computed } from 'vue';

import type { PreviewFocus, PreviewState } from './build-preview';
import PreviewAmount from './preview-amount.vue';
import PreviewWidget from './preview-widget.vue';

const props = defineProps<{
  shown: PreviewState;
  committed: PreviewState;
  focus: PreviewFocus;
  /** Empty slots mark widgets still to come; the final step hides them. */
  showSlots: boolean;
  catalog: SetupCatalog | undefined;
  format: (params: { amount: number }) => string;
}>();

// The scene has room for this many widgets besides balance trend and latest records.
const WIDGET_SLOTS = 11;

const allTags = computed(() => Object.values(props.catalog?.tagSets ?? {}).flat());
const tagKeysOf = ({ state }: { state: PreviewState }) =>
  state.tagSets.flatMap((set) => props.catalog?.tagSets[set]?.map((tag) => tag.key) ?? []);
const shownTagKeys = computed(() => tagKeysOf({ state: props.shown }));
const committedTagKeys = computed(() => tagKeysOf({ state: props.committed }));
const tagColorsOf = ({ sets = [] }: { sets?: SetupTagSet[] }) =>
  sets.flatMap((set) => props.catalog?.tagSets[set]?.map((tag) => tag.color) ?? []);

const categoryColors = computed(() =>
  (props.catalog?.categories ?? []).filter((category) => category.key !== 'business').map((category) => category.color),
);

const TOP_ROW = ['balance-trend', 'latest-records'];

const cells = computed(() => {
  const widgets = props.shown.widgets
    .filter((widget) => !TOP_ROW.includes(widget.widgetId))
    .map((widget) => ({
      key: widget.key,
      widgetId: widget.widgetId,
      filled: true as const,
      ghost: !props.committed.widgets.some((w) => w.key === widget.key),
      title: WIDGET_REGISTRY[widget.widgetId]?.name ?? '',
      tagColors: tagColorsOf({ sets: widget.tagSets }),
      lit: props.focus !== 'tags' || widget.widgetId === 'tag-analysis',
    }));
  const slots = props.showSlots ? Math.max(0, WIDGET_SLOTS - widgets.length) : 0;
  return [
    ...widgets,
    ...Array.from({ length: slots }, (_, index) => ({ key: `slot-${index}`, filled: false as const })),
  ];
});

const SAMPLE_RECORDS = [
  { id: 'groceries', amount: -54, category: 'food', tag: 'need' },
  { id: 'cinema', amount: -18, category: 'life', tag: 'want' },
  { id: 'rent', amount: -950, category: 'housing', tag: 'must' },
  { id: 'flight', amount: -210, category: 'transportation', tag: 'travel' },
  { id: 'tiles', amount: -340, category: 'housing', tag: 'project' },
  { id: 'laptopStand', amount: -79, category: 'shopping', tag: 'business', business: true },
];

const records = computed(() =>
  SAMPLE_RECORDS.map((record) => {
    const isBusiness = !!record.business && props.shown.hasBusinessCategory;
    const category = props.catalog?.categories.find((c) => c.key === (isBusiness ? 'business' : record.category));
    const tag = shownTagKeys.value.includes(record.tag)
      ? allTags.value.find((item) => item.key === record.tag)
      : undefined;
    return {
      ...record,
      category,
      categoryGhost: isBusiness && !props.committed.hasBusinessCategory,
      tag,
      tagGhost: !committedTagKeys.value.includes(record.tag),
    };
  }),
);

const dimmed = computed(() => props.focus === 'tags');
</script>

<template>
  <div class="grid flex-1 grid-flow-dense auto-rows-[140px] grid-cols-3 gap-3.5">
    <div
      :class="
        cn(
          'bg-card col-span-2 flex flex-col gap-0.5 rounded-2xl border px-4 py-3.5 transition-opacity duration-200',
          dimmed && 'opacity-45',
        )
      "
    >
      <span class="text-muted-foreground text-[13px] font-semibold">{{
        $t(WIDGET_REGISTRY['balance-trend']!.name)
      }}</span>
      <PreviewWidget widget-id="balance-trend" :format="format" :category-colors="categoryColors" :tag-colors="[]" />
    </div>

    <div
      :class="
        cn(
          'bg-card row-span-2 flex flex-col gap-1.5 overflow-hidden rounded-2xl border px-4 py-3',
          dimmed && 'ring-primary ring-2',
        )
      "
    >
      <span class="text-muted-foreground text-[13px] leading-4 font-semibold">
        {{ $t(WIDGET_REGISTRY['latest-records']!.name) }}
      </span>
      <div v-for="record in records" :key="record.id" class="flex flex-col gap-0.5">
        <div class="flex items-center gap-2 text-[13px] leading-4 font-semibold">
          <span class="size-2 shrink-0 rounded-full" :style="{ backgroundColor: record.category?.color }" />
          <span class="flex-1 truncate">{{ $t(`auth.welcome.preview.records.${record.id}`) }}</span>
          <PreviewAmount :text="format({ amount: record.amount })" />
        </div>
        <div class="flex min-w-0 items-center gap-1.5 pl-4 text-xs leading-4">
          <span
            :class="cn('text-muted-foreground truncate', record.categoryGhost && 'text-primary-text font-semibold')"
          >
            {{ record.category?.name }}
          </span>
          <Transition name="preview-pop">
            <span
              v-if="record.tag"
              :key="record.tagGhost ? 'ghost' : 'on'"
              :class="
                cn('shrink-0 rounded-full border px-1.5 leading-3.5 font-semibold', record.tagGhost && 'border-dashed')
              "
              :style="{
                color: record.tag.color,
                borderColor: record.tagGhost ? record.tag.color : 'transparent',
                backgroundColor: record.tagGhost ? 'transparent' : `${record.tag.color}26`,
              }"
            >
              {{ record.tag.name }}
            </span>
          </Transition>
        </div>
      </div>
    </div>

    <div
      v-for="cell in cells"
      :key="cell.key"
      :data-preview-key="cell.key"
      :data-preview-widget="cell.filled ? cell.widgetId : undefined"
      class="relative"
    >
      <Transition name="preview-pop">
        <div
          v-if="cell.filled"
          :key="cell.ghost ? 'ghost' : 'on'"
          :class="
            cn(
              'bg-card absolute inset-0 flex flex-col gap-1 overflow-hidden rounded-2xl border px-4 py-3.5 transition-opacity duration-200',
              cell.ghost && 'border-primary border-dashed bg-transparent opacity-60',
              !cell.ghost && !cell.lit && 'opacity-45',
              !cell.ghost && dimmed && cell.lit && 'ring-primary ring-2',
            )
          "
        >
          <span class="text-muted-foreground truncate text-[13px] font-semibold">{{ $t(cell.title) }}</span>
          <PreviewWidget
            :widget-id="cell.widgetId"
            :format="format"
            :category-colors="categoryColors"
            :tag-colors="cell.tagColors"
          />
        </div>
        <div v-else :class="cn('absolute inset-0 rounded-2xl border border-dashed', dimmed && 'opacity-45')" />
      </Transition>
    </div>
  </div>
</template>
