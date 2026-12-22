<template>
  <!-- Never overflow-hidden on the card or the content: it would stop the year bar from sticking to the page. -->
  <Card v-if="rows.length" class="min-w-0 overflow-clip">
    <Collapsible v-model:open="isOpen">
      <CollapsibleTrigger
        class="hover:bg-hover focus-visible:ring-ring/25 flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left transition-colors focus-visible:ring-[3px] focus-visible:outline-none"
      >
        <span class="min-w-0 flex-1">
          <span class="block text-sm font-semibold">{{ $t('settings.customInvestments.history.title') }}</span>
          <span class="text-muted-foreground block text-sm">
            {{
              $t(
                'settings.customInvestments.history.summary',
                { count: rows.length, date: formatDay({ day: rows.at(-1)!.date }) },
                rows.length,
              )
            }}
          </span>
        </span>
        <ChevronDownIcon
          :class="cn('text-muted-foreground size-4 shrink-0 transition-transform', isOpen && 'rotate-180')"
        />
      </CollapsibleTrigger>

      <CollapsibleContent class="animate-none! overflow-visible!">
        <div ref="listTopRef" class="scroll-mt-(--header-height)" />
        <div ref="yearBarRef" class="bg-card sticky top-(--header-height) z-(--z-navbar) flex border-y px-4 py-2">
          <PillTabs :model-value="year" :items="yearItems" @update:model-value="selectYear" />
        </div>

        <table class="w-full text-sm">
          <thead class="bg-table-header text-muted-foreground text-left">
            <tr>
              <th class="px-4 py-2 font-medium">{{ $t('settings.customInvestments.history.date') }}</th>
              <th class="px-4 py-2 text-right font-medium">{{ $t('settings.customInvestments.history.price') }}</th>
              <th class="w-24 px-4 py-2">
                <span class="sr-only">{{ $t('settings.customInvestments.history.actions') }}</span>
              </th>
            </tr>
          </thead>
          <tbody class="divide-y">
            <tr v-for="row in yearRows.slice(0, visibleCount)" :key="row.date" class="hover:bg-hover">
              <td class="px-4 py-2 tabular-nums">{{ formatDay({ day: row.date }) }}</td>
              <td class="px-4 py-2 text-right font-medium tabular-nums">
                {{ formatSecurityPrice({ price: row.price, currencyCode: security.currencyCode }) }}
              </td>
              <td class="px-4 py-1">
                <div class="flex justify-end gap-1">
                  <DesktopOnlyTooltip :content="$t('common.actions.edit')">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      class="hover:bg-transparent"
                      :aria-label="$t('common.actions.edit')"
                      @click="emit('edit', { date: row.date, price: row.price })"
                    >
                      <PencilIcon class="size-4" />
                    </Button>
                  </DesktopOnlyTooltip>
                  <DesktopOnlyTooltip :content="$t('common.actions.delete')">
                    <Button
                      variant="ghost-destructive"
                      size="icon-sm"
                      :disabled="isPending"
                      :aria-label="$t('common.actions.delete')"
                      @click="askDelete({ day: row.date })"
                    >
                      <Trash2Icon class="size-4" />
                    </Button>
                  </DesktopOnlyTooltip>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <!-- The key re-observes it after each page: it may never leave the view during a fast scroll. -->
        <div v-if="yearRows.length > visibleCount" :key="visibleCount" ref="sentinelRef" class="h-px" />
      </CollapsibleContent>
    </Collapsible>
  </Card>

  <ResponsiveAlertDialog
    v-model:open="isDeleteOpen"
    :confirm-label="$t('common.actions.delete')"
    confirm-variant="destructive"
    :confirm-disabled="isPending"
    @confirm="handleDelete"
  >
    <template #title>
      {{
        dayToDelete && $t('settings.customInvestments.history.deleteTitle', { date: formatDay({ day: dayToDelete }) })
      }}
    </template>
    <template #description>{{ $t('settings.customInvestments.history.deleteDescription') }}</template>
  </ResponsiveAlertDialog>
</template>

<script setup lang="ts">
import { utcDayKey } from '@/common/utils/date';
import { formatSecurityPrice } from '@/common/utils/format-security-price';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { Card } from '@/components/lib/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/lib/ui/collapsible';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useDeleteCustomSecurityPrice } from '@/composable/data-queries/custom-securities';
import { useSecurityPrices } from '@/composable/data-queries/security-prices';
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import type { CustomSecurityModel, CustomSecurityPriceInput } from '@bt/shared/types/investments';
import { ChevronDownIcon, PencilIcon, Trash2Icon } from '@lucide/vue';
import { useIntersectionObserver } from '@vueuse/core';
import { countBy } from 'lodash-es';
import { computed, nextTick, ref } from 'vue';

const PAGE_SIZE = 50;

const props = defineProps<{ security: CustomSecurityModel }>();
const emit = defineEmits<{ edit: [price: CustomSecurityPriceInput] }>();

const { formatDay } = useDateLocale();
const { data: prices } = useSecurityPrices({ securityId: () => props.security.id });
const { mutateAsync: deletePrice, isPending } = useDeleteCustomSecurityPrice();

const isOpen = ref(false);

const rows = computed(() =>
  (prices.value ?? []).map(({ date, priceClose }) => ({ date: utcDayKey({ date }), price: priceClose })).reverse(),
);

const yearOf = ({ date }: { date: string }) => date.slice(0, 4);
const yearItems = computed(() =>
  Object.entries(countBy(rows.value, yearOf))
    .map(([value, count]) => ({ value, label: value, count }))
    .sort((a, b) => b.value.localeCompare(a.value)),
);
const pickedYear = ref<string | null>(null);
// Deleting the picked year's last price removes the year.
const year = computed(
  () => (yearItems.value.find(({ value }) => value === pickedYear.value) ?? yearItems.value[0])?.value ?? '',
);
const yearRows = computed(() => rows.value.filter((row) => yearOf(row) === year.value));

const visibleCount = ref(PAGE_SIZE);
const sentinelRef = ref<HTMLElement | null>(null);
useIntersectionObserver(sentinelRef, ([entry]) => {
  if (entry?.isIntersecting) visibleCount.value += PAGE_SIZE;
});

const listTopRef = ref<HTMLElement | null>(null);
const yearBarRef = ref<HTMLElement | null>(null);

const selectYear = async (value: string) => {
  const isBarStuck =
    !!listTopRef.value &&
    !!yearBarRef.value &&
    yearBarRef.value.getBoundingClientRect().top - listTopRef.value.getBoundingClientRect().top > 1;
  pickedYear.value = value;
  visibleCount.value = PAGE_SIZE;
  if (!isBarStuck) return;
  await nextTick();
  listTopRef.value?.scrollIntoView({ block: 'start' });
};

const isDeleteOpen = ref(false);
const dayToDelete = ref<string | null>(null);

const askDelete = ({ day }: { day: string }) => {
  dayToDelete.value = day;
  isDeleteOpen.value = true;
};

const handleDelete = async () => {
  if (!dayToDelete.value || isPending.value) return;
  try {
    await deletePrice({ id: props.security.id, date: dayToDelete.value });
  } catch {
    // The mutation shows the error.
  }
  isDeleteOpen.value = false;
};
</script>
