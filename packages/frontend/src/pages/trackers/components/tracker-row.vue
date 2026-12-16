<script setup lang="ts">
import Button from '@/components/lib/ui/button/Button.vue';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useFormatCurrency } from '@/composable';
import { useTrackerAccess } from '@/composable/use-tracker-access';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes';
import { TRACKER_LIMIT_KINDS, TRACKER_STATUSES, type TrackerModel, type TrackerStatsResponse } from '@bt/shared/types';
import { compact } from 'lodash-es';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import {
  formatDateRange,
  getTrackerStatusLabel,
  getTrackerTimeStatus,
  shouldSuggestArchive,
} from '../tracker-time-status';
import { getTrackerLimitSummary } from '../trackers-info/tracker-summary';
import { utilizationClasses } from '../utilization-classes';
import CategoryChips from './category-chips.vue';
import TrackerLogo from './tracker-logo.vue';
import { TRACKER_ROW_GRID } from './tracker-row-grid';
import TrackerRowMenu from './tracker-row-menu.vue';
import UtilizationBar from './utilization-bar.vue';

const props = defineProps<{
  tracker: TrackerModel;
  stats: TrackerStatsResponse['summary'] | null;
  isStatsLoading: boolean;
  isStatsError: boolean;
}>();

const emit = defineEmits<{ 'suggest-archive': [] }>();

const { t } = useI18n();
const { formatShortBaseCurrency } = useFormatCurrency();
const { canManage } = useTrackerAccess(() => props.tracker);

const isArchived = computed(() => props.tracker.status === TRACKER_STATUSES.archived);

const dateRange = computed(() => formatDateRange({ from: props.tracker.startDate, to: props.tracker.endDate }));

const transactionsLabel = computed(() => {
  if (!props.stats) return null;
  const count = props.stats.transactionsCount;
  return t('budgets.list.row.transactions', { count }, count);
});

const utilizationRate = computed<number | null>(() =>
  props.tracker.limitAmount && props.stats ? props.stats.utilizationRate : null,
);

const tone = computed(() => utilizationClasses({ rate: utilizationRate.value ?? 0, tracker: props.tracker }));

const timeStatus = computed(() =>
  isArchived.value
    ? null
    : getTrackerTimeStatus({ startDate: props.tracker.startDate, endDate: props.tracker.endDate }),
);

const limitLeft = computed(() => {
  const { limitAmount, limitKind } = props.tracker;
  if (!limitAmount || !props.stats) return null;
  const { left } = getTrackerLimitSummary({
    limitAmount,
    limitKind,
    summary: props.stats,
    timeStatus: timeStatus.value ?? { kind: 'noDates' },
  });
  const overClass = limitKind === TRACKER_LIMIT_KINDS.incomeTarget ? 'text-success-text' : 'text-app-expense-color';
  return { text: formatShortBaseCurrency({ amount: left }), class: left < 0 ? overClass : undefined };
});

const statusText = computed(() => {
  const label = timeStatus.value && getTrackerStatusLabel({ status: timeStatus.value });
  return label ? t(label.key, label.params ?? {}) : null;
});

type CaptionPiece = { key: string; text?: string; class?: string; isRules?: boolean };

const ruleChips = computed(() => [...(props.tracker.categories ?? []), ...(props.tracker.tags ?? [])]);
const rulesPiece = computed<CaptionPiece | null>(() =>
  props.tracker.rulesEnabled && ruleChips.value.length ? { key: 'rules', isRules: true } : null,
);

const desktopCaption = computed(() =>
  compact<CaptionPiece>([
    dateRange.value && { key: 'dates', text: dateRange.value },
    rulesPiece.value,
    transactionsLabel.value && { key: 'transactions', text: transactionsLabel.value },
  ]),
);

const phoneCaption = computed(() => {
  const rate = utilizationRate.value;
  const tail = statusText.value ?? transactionsLabel.value;
  return compact<CaptionPiece>([
    rate !== null && { key: 'rate', text: `${Math.round(rate)}%`, class: tone.value.text },
    !props.tracker.limitAmount && { key: 'noLimit', text: t('budgets.list.row.noLimit') },
    tail && { key: 'tail', text: tail },
  ]);
});

const captions = computed(() => [
  { key: 'desktop', class: 'hidden @2xl/trackers:block', pieces: desktopCaption.value },
  { key: 'phone', class: '@2xl/trackers:hidden', pieces: phoneCaption.value },
]);

const showArchiveSuggestion = computed(() => canManage.value && shouldSuggestArchive({ tracker: props.tracker }));
</script>

<template>
  <div
    :class="
      cn(
        TRACKER_ROW_GRID,
        'hover:bg-hover has-[a:focus-visible]:bg-hover relative transition-colors',
        isArchived && 'opacity-60',
      )
    "
  >
    <TrackerLogo :tracker="tracker" class="size-8 justify-self-end rounded-lg" />

    <div class="min-w-0">
      <div class="flex min-w-0 items-center gap-2 font-medium">
        <RouterLink
          :to="{ name: ROUTES_NAMES.plannedTrackerDetails, params: { id: tracker.id } }"
          class="truncate outline-none after:absolute after:inset-0"
        >
          {{ tracker.name }}
        </RouterLink>
        <span
          v-if="tracker.rulesEnabled"
          class="bg-primary/15 text-primary-text shrink-0 rounded-full px-2 py-0.5 text-xs font-medium"
        >
          {{ $t('budgets.list.row.auto') }}
        </span>
      </div>

      <div
        v-for="caption in captions"
        :key="caption.key"
        :class="cn('text-muted-foreground mt-0.5 truncate text-xs', caption.class)"
      >
        <template v-for="(piece, index) in caption.pieces" :key="piece.key">
          <template v-if="index > 0"> · </template>
          <CategoryChips v-if="piece.isRules" :items="ruleChips" />
          <span v-else :class="piece.class">{{ piece.text }}</span>
        </template>
      </div>
    </div>

    <div class="hidden min-w-0 @2xl/trackers:block">
      <div v-if="isStatsLoading" class="grid animate-pulse gap-1.5">
        <div class="bg-muted h-3 w-full rounded" />
        <div class="bg-muted h-1.25 rounded-full" />
      </div>
      <span v-else-if="!tracker.limitAmount" class="text-muted-foreground text-sm">
        {{ $t('budgets.list.row.noLimit') }}
      </span>
      <span v-else-if="utilizationRate === null" class="text-muted-foreground text-sm">—</span>
      <div v-else class="grid gap-1">
        <div class="text-muted-foreground flex justify-between text-sm">
          <span>{{
            tracker.limitKind === TRACKER_LIMIT_KINDS.spending ? $t('budgets.list.used') : $t('budgets.list.earned')
          }}</span>
          <span :class="cn('font-semibold tabular-nums', tone.text)">{{ Math.round(utilizationRate) }}%</span>
        </div>
        <UtilizationBar :rate="utilizationRate" :tracker="tracker" class="h-1.25" />
      </div>
    </div>

    <div class="hidden text-right text-sm whitespace-nowrap tabular-nums @6xl/trackers:block">
      {{ tracker.limitAmount ? formatShortBaseCurrency({ amount: tracker.limitAmount }) : '—' }}
    </div>

    <div class="hidden min-w-16 text-right text-sm whitespace-nowrap tabular-nums @6xl/trackers:block">
      <div v-if="isStatsLoading && tracker.limitAmount" class="bg-muted ml-auto h-4 w-14 animate-pulse rounded" />
      <span v-else-if="limitLeft" :class="cn('font-medium', limitLeft.class)">{{ limitLeft.text }}</span>
      <span v-else class="text-muted-foreground">—</span>
    </div>

    <div class="hidden min-w-0 @2xl/trackers:block @6xl/trackers:pl-4">
      <Button
        v-if="showArchiveSuggestion"
        variant="ghost"
        class="border-warning-text text-warning-text hover:bg-warning-text/10 hover:text-warning-text relative z-10 h-auto rounded-full border border-dashed px-2 py-0.5 text-xs font-medium"
        @click="emit('suggest-archive')"
      >
        {{ $t('budgets.list.row.archiveSuggestion') }}
      </Button>
      <DesktopOnlyTooltip
        v-else-if="statusText && timeStatus?.kind !== 'ended'"
        :content="statusText"
        only-when-truncated
      >
        <span
          :class="
            cn(
              'relative z-10 inline-block max-w-full truncate rounded-full px-2 py-0.5 align-middle text-xs font-medium',
              timeStatus?.kind === 'active'
                ? 'bg-success-text/15 text-success-text'
                : 'bg-primary/15 text-primary-text',
            )
          "
        >
          {{ statusText }}
        </span>
      </DesktopOnlyTooltip>
    </div>

    <div class="min-w-16 text-right">
      <div v-if="isStatsLoading" class="bg-muted ml-auto h-4 w-14 animate-pulse rounded" />
      <span
        v-else-if="stats"
        :class="
          cn(
            'text-sm font-medium whitespace-nowrap tabular-nums',
            stats.balance >= 0 ? 'text-app-income-color' : 'text-app-expense-color',
          )
        "
      >
        {{ formatShortBaseCurrency({ amount: stats.balance }) }}
      </span>
      <span v-else-if="isStatsError" class="text-muted-foreground text-sm">—</span>
    </div>

    <TrackerRowMenu :tracker="tracker" class="relative z-10 justify-self-start" />
  </div>
</template>
