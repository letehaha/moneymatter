<template>
  <TooltipProvider :delay-duration="300">
    <div :class="cn('flex flex-col gap-2', isGrid && 'min-h-0 flex-1')">
      <input
        ref="searchInputRef"
        v-model="search"
        type="text"
        :placeholder="$t('common.iconPicker.searchPlaceholder')"
        class="border-input bg-input-background placeholder:text-muted-foreground focus-visible:ring-ring/25 h-9 w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-[3px] focus-visible:outline-hidden"
        @input="resetScroll"
      />

      <ScrollArea
        ref="scrollAreaRef"
        :class="cn(isGrid ? 'min-h-0 flex-1' : 'rounded-md border')"
        :viewport-class="isGrid ? 'pr-3' : 'max-h-60'"
      >
        <div :style="{ height: `${totalSize}px`, width: '100%', position: 'relative' }">
          <div
            v-for="row in virtualRows"
            :key="row.index"
            :style="{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              height: `${row.size}px`,
              transform: `translateY(${row.start}px)`,
            }"
          >
            <div
              :class="cn('grid gap-1 p-1', isGrid && 'gap-1.5 px-0 py-0.75')"
              :style="{ gridTemplateColumns: `repeat(${layoutConfig.columns}, minmax(0, 1fr))` }"
            >
              <template v-for="iconName in getIconsForRow(row.index)" :key="iconName" :delay-duration="0">
                <Button
                  :size="isGrid ? 'icon-sm' : 'icon'"
                  variant="ghost"
                  :title="iconName"
                  :aria-pressed="isGrid ? iconName === modelValue : undefined"
                  :class="
                    cn(
                      isGrid && 'w-full rounded-lg border',
                      isGrid && iconName === modelValue && 'border-foreground bg-accent hover:bg-accent',
                    )
                  "
                  @click="selectIcon(iconName)"
                >
                  <Icon :icon="`fluent:${iconName}`" :class="isGrid ? 'size-5' : 'size-8'" />
                </Button>
              </template>
            </div>
          </div>
        </div>
      </ScrollArea>

      <Button v-if="modelValue && !isGrid" variant="ghost-destructive" size="sm" @click="clearIcon">
        {{ $t('common.iconPicker.clear') }}
      </Button>
    </div>
  </TooltipProvider>
</template>

<script setup lang="ts">
import Button from '@/components/lib/ui/button/Button.vue';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { TooltipProvider } from '@/components/lib/ui/tooltip';
import fluentFilledIcons from '@/data/fluent-filled-icons.json';
import { cn } from '@/lib/utils';
import { Icon } from '@iconify/vue';
import { useVirtualizer } from '@tanstack/vue-virtual';
import { computed, nextTick, onMounted, ref } from 'vue';

// `rowHeight` must equal the rendered row (cell height + vertical padding), or the virtualizer misplaces rows.
const LAYOUTS = {
  dropdown: { columns: 7, rowHeight: 48 },
  grid: { columns: 8, rowHeight: 38 },
} as const;

const props = withDefaults(
  defineProps<{
    modelValue?: string;
    /** `grid` is the inline picker: fills its flex parent, smaller bordered cells, selected highlight, no clear button or autofocus. */
    layout?: keyof typeof LAYOUTS;
  }>(),
  { modelValue: undefined, layout: 'dropdown' },
);

const emit = defineEmits<{
  'update:modelValue': [value: string];
  close: [];
}>();

const isGrid = computed(() => props.layout === 'grid');
const layoutConfig = computed(() => LAYOUTS[props.layout]);

const search = ref('');
const scrollAreaRef = ref<InstanceType<typeof ScrollArea> | null>(null);
const searchInputRef = ref<HTMLInputElement | null>(null);

const filteredIcons = computed(() => {
  if (!search.value.trim()) return fluentFilledIcons;
  const searchLower = search.value.toLowerCase().trim();
  return fluentFilledIcons.filter((name: string) => name.includes(searchLower));
});

const rowCount = computed(() => Math.ceil(filteredIcons.value.length / layoutConfig.value.columns));

const virtualizer = useVirtualizer(
  computed(() => ({
    count: rowCount.value,
    getScrollElement: () => scrollAreaRef.value?.viewportRef?.viewportElement ?? null,
    estimateSize: () => layoutConfig.value.rowHeight,
    overscan: 3,
  })),
);

const virtualRows = computed(() => virtualizer.value.getVirtualItems());
const totalSize = computed(() => virtualizer.value.getTotalSize());

const getIconsForRow = (rowIndex: number): string[] => {
  const { columns } = layoutConfig.value;
  const start = rowIndex * columns;
  const end = Math.min(start + columns, filteredIcons.value.length);
  return filteredIcons.value.slice(start, end);
};

const resetScroll = () => {
  virtualizer.value.scrollToIndex(0);
};

const selectIcon = (iconName: string) => {
  emit('update:modelValue', iconName);
  emit('close');
};

const clearIcon = () => {
  emit('update:modelValue', '');
  emit('close');
};

onMounted(async () => {
  if (!isGrid.value) searchInputRef.value?.focus();
  const selectedIndex = props.modelValue ? filteredIcons.value.indexOf(props.modelValue) : -1;
  if (isGrid.value && selectedIndex >= 0) {
    // The virtualizer binds its scroll element after the template ref is set, which is after this hook starts.
    await nextTick();
    virtualizer.value.scrollToIndex(Math.floor(selectedIndex / layoutConfig.value.columns), { align: 'center' });
  }
});
</script>
