<script setup lang="ts">
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useFormatCurrency } from '@/composable';
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import type { BudgetPlanPeriod, BudgetPlanPeriodView } from '@bt/shared/types';
import { CircleCheckIcon, InfoIcon, PlusIcon } from '@lucide/vue';
import { createReusableTemplate, useElementSize } from '@vueuse/core';
import { computed, ref, useTemplateRef } from 'vue';

import { type headerStats, amountToneClass, formatPeriodLabel, isPastPeriod } from '../helpers';
import PoolActionsPopover from './pool-actions-popover.vue';
import PoolCalculationDialog from './pool-calculation-dialog.vue';

const props = defineProps<{
  planId: string;
  view: BudgetPlanPeriodView;
  stats: ReturnType<typeof headerStats>;
  previousPeriod?: BudgetPlanPeriod;
  zeroSum: boolean;
}>();

const emit = defineEmits<{ 'add-line': [] }>();

const { formatBaseCurrency } = useFormatCurrency();
const { locale } = useDateLocale();

const isCalculationOpen = ref(false);
const isForecastOpen = ref(false);

const zeroSumNow = computed(() => props.zeroSum && props.view.period.isCurrent);
const isPast = computed(() => isPastPeriod({ period: props.view.period }));
// A take-back in a past period rewrites history and leaves the current shortfall as it is.
const canFixPool = computed(() => (props.view.pool?.readyToAssign ?? 0) < 0 && !isPast.value);

const periodLabel = computed(() => formatPeriodLabel({ ...props.view.period, locale: locale.value }));
const previousPeriodLabel = computed(() =>
  props.previousPeriod ? formatPeriodLabel({ ...props.previousPeriod, locale: locale.value }) : undefined,
);

const groups = computed(
  () =>
    [
      { key: 'budgetStatus', title: 'budgetPlans.tiles.budgetStatus', stats: props.stats.totals, twoColumns: true },
      {
        key: 'upcomingPayments',
        title: 'budgetPlans.tiles.upcomingPayments',
        stats: props.stats.upcoming,
        twoColumns: false,
      },
    ] as const,
);

const showForecast = computed(() => Boolean(props.view.cashForecast) || !isPast.value);
const hasPrimary = computed(() => Boolean(props.view.pool) || showForecast.value);

const CELL_GAP = 16;
const CELL_DIVIDER = 'relative before:absolute before:inset-y-0 before:-left-2 before:w-px before:bg-border';

const { width: summaryWidth } = useElementSize(useTemplateRef<HTMLElement>('summary'));
const { width: readyWidth } = useElementSize(useTemplateRef<HTMLElement>('readyCell'));
const { width: forecastWidth } = useElementSize(useTemplateRef<HTMLElement>('forecastMeasure'));
const { width: secondaryWidth } = useElementSize(useTemplateRef<HTMLElement>('secondaryMeasure'));

const layout = computed(() => {
  const primary =
    (props.view.pool ? readyWidth.value : 0) +
    (showForecast.value ? forecastWidth.value : 0) +
    (props.view.pool && showForecast.value ? CELL_GAP : 0);
  const secondary = secondaryWidth.value;
  if (!summaryWidth.value || summaryWidth.value < Math.max(primary, secondary)) return 'stacked';
  return summaryWidth.value < primary + secondary + (hasPrimary.value ? CELL_GAP : 0) ? 'paired' : 'inline';
});
const isStacked = computed(() => layout.value === 'stacked');
const isPaired = computed(() => layout.value === 'paired');

const [DefineStats, SummaryStats] = createReusableTemplate<{ group: (typeof groups.value)[number] }>();
const [DefineForecastFigures, ForecastFigures] = createReusableTemplate();

const forecastRows = computed(() => {
  const forecast = props.view.cashForecast;
  if (!forecast) return [];
  return [
    { label: 'budgetPlans.cashForecast.openingBalance', amount: forecast.openingBalance },
    { label: 'budgetPlans.cashForecast.income', amount: forecast.income },
    { label: 'budgetPlans.cashForecast.spending', amount: -forecast.spending },
    ...(forecast.otherMovements
      ? [{ label: 'budgetPlans.cashForecast.otherMovements', amount: forecast.otherMovements }]
      : []),
  ];
});
</script>

<template>
  <div ref="summary" class="relative min-w-0" :style="{ '--summary-gap': `${CELL_GAP}px` }">
    <DefineStats v-slot="{ group }">
      <dl
        :class="
          cn(
            'grid w-fit gap-x-2 gap-y-1 text-left',
            group.twoColumns ? 'grid-cols-[repeat(4,max-content)]' : 'grid-cols-[repeat(2,max-content)]',
          )
        "
      >
        <div
          v-for="stat in group.stats"
          :key="stat.key"
          :class="cn('col-span-2 grid grid-cols-subgrid items-baseline', group.twoColumns && 'odd:pr-3')"
        >
          <dt class="text-muted-foreground text-sm">
            {{ $t(stat.labelKey) }}
            <span v-if="stat.key === 'overspent'">
              · {{ $t('budgetPlans.tiles.overspentLines', { count: stats.overspentLineCount }) }}
            </span>
          </dt>
          <dd :class="cn('text-sm font-semibold whitespace-nowrap tabular-nums', stat.toneClass)">
            {{ formatBaseCurrency(stat.amount) }}
          </dd>
        </div>
      </dl>
    </DefineStats>

    <DefineForecastFigures>
      <template v-if="view.cashForecast">
        <p
          :class="
            cn(
              'text-2xl leading-tight font-bold tabular-nums',
              amountToneClass({ amount: view.cashForecast.closingBalance }),
            )
          "
        >
          {{ formatBaseCurrency(view.cashForecast.closingBalance) }}
        </p>
        <dl class="grid w-fit grid-cols-[repeat(2,max-content)] items-baseline gap-x-2 text-left text-sm">
          <dt class="text-muted-foreground">{{ $t('budgetPlans.cashForecast.netCashFlow') }}</dt>
          <dd class="font-semibold tabular-nums">
            {{ formatBaseCurrency(view.cashForecast.income - view.cashForecast.spending) }}
          </dd>
        </dl>
      </template>
      <p v-else class="text-muted-foreground text-sm">{{ $t('budgetPlans.cashForecast.currentPeriodOnly') }}</p>
    </DefineForecastFigures>

    <!-- Measure the natural widths independently of the rendered row layout. -->
    <div aria-hidden="true" inert class="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden">
      <div v-if="showForecast" ref="forecastMeasure" class="w-max">
        <div class="flex min-h-5 items-center gap-1 text-xs font-medium tracking-wide uppercase">
          {{ $t('budgetPlans.cashForecast.title') }}
          <span v-if="view.cashForecast" class="size-5" />
        </div>
        <ForecastFigures />
      </div>
      <div ref="secondaryMeasure" class="flex w-max items-start gap-x-(--summary-gap)">
        <div v-for="group in groups" :key="group.key">
          <div class="flex min-h-5 items-center text-xs font-medium tracking-wide uppercase">{{ $t(group.title) }}</div>
          <SummaryStats :group="group" />
        </div>
      </div>
    </div>

    <div
      :class="
        cn(
          'flex items-start gap-x-(--summary-gap)',
          layout === 'inline' ? 'flex-row' : 'flex-col',
          isPaired && 'gap-y-2',
        )
      "
    >
      <div
        v-if="hasPrimary"
        :class="cn('flex max-w-full items-start gap-x-(--summary-gap)', isStacked ? 'w-full flex-col' : 'shrink-0')"
      >
        <section v-if="view.pool" ref="readyCell" :class="cn('w-fit max-w-full min-w-0 shrink-0', isStacked && 'pb-2')">
          <div
            class="text-muted-foreground flex min-h-5 items-center gap-1 text-xs font-medium tracking-wide uppercase"
          >
            <h2>
              {{
                $t(
                  view.pool.expectedRecurringIncome == null
                    ? 'budgetPlans.pool.readyToAssign'
                    : 'budgetPlans.pool.readyToAssignForecast',
                )
              }}
            </h2>
            <DesktopOnlyTooltip :content="$t('budgetPlans.pool.calc.title')" side="right">
              <Button
                variant="ghost"
                size="icon-sm"
                class="size-5"
                :aria-label="$t('budgetPlans.pool.calc.title')"
                @click="isCalculationOpen = true"
              >
                <InfoIcon class="size-3.5" />
              </Button>
            </DesktopOnlyTooltip>
          </div>
          <p
            :class="
              cn('text-2xl leading-tight font-bold tabular-nums', amountToneClass({ amount: view.pool.readyToAssign }))
            "
          >
            {{ formatBaseCurrency(view.pool.readyToAssign) }}
          </p>
          <p v-if="view.pool.readyToAssign < 0" class="text-app-expense-color text-xs font-medium">
            {{
              $t('budgetPlans.pool.overAssigned', {
                amount: formatBaseCurrency(-view.pool.readyToAssign),
              })
            }}
          </p>
          <p v-else-if="zeroSumNow && view.pool.readyToAssign > 0" class="text-muted-foreground text-xs">
            {{ $t('budgetPlans.pool.zeroSumNag') }}
          </p>
          <p v-else-if="zeroSumNow" class="text-muted-foreground flex items-center gap-1 text-xs">
            <CircleCheckIcon class="text-success-text size-3.5" />
            {{ $t('budgetPlans.pool.allAssigned') }}
          </p>
          <p v-else class="text-muted-foreground text-xs">{{ $t('budgetPlans.pool.notInLine') }}</p>
          <div v-if="!isPast" class="mt-1.5 flex flex-wrap items-center gap-2">
            <PoolActionsPopover :plan-id="planId" :view="view" mode="fix" :visible="canFixPool" />
            <PoolActionsPopover
              v-if="view.lines.length"
              :plan-id="planId"
              :view="view"
              mode="assign"
              :prominent="zeroSumNow && view.pool.readyToAssign > 0"
            />
            <Button v-else size="sm" @click="emit('add-line')">
              <PlusIcon class="size-4" />
              {{ $t('budgetPlans.pool.addLine') }}
            </Button>
          </div>

          <PoolCalculationDialog
            v-model:open="isCalculationOpen"
            :pool="view.pool"
            :period-label="periodLabel"
            :previous-period-label="previousPeriodLabel"
          />
        </section>

        <section
          v-if="showForecast"
          :class="
            cn(
              isStacked ? 'w-full pb-2' : 'shrink-0',
              view.pool && (isStacked ? 'border-border border-t pt-2' : CELL_DIVIDER),
            )
          "
        >
          <div class="flex items-center gap-1">
            <h2 class="text-muted-foreground flex min-h-5 items-center text-xs font-medium tracking-wide uppercase">
              {{ $t('budgetPlans.cashForecast.title') }}
            </h2>
            <DesktopOnlyTooltip
              v-if="view.cashForecast"
              :content="$t('budgetPlans.cashForecast.detailsTitle')"
              side="right"
            >
              <Button
                variant="ghost"
                size="icon-sm"
                class="size-5"
                :aria-label="$t('budgetPlans.cashForecast.detailsTitle')"
                @click="isForecastOpen = true"
              >
                <InfoIcon class="size-3.5" />
              </Button>
            </DesktopOnlyTooltip>
          </div>
          <ForecastFigures />

          <ResponsiveDialog v-if="view.cashForecast" v-model:open="isForecastOpen">
            <template #title>{{ $t('budgetPlans.cashForecast.detailsTitle') }}</template>
            <template #description>{{ periodLabel }}</template>

            <dl class="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-2 text-sm">
              <div v-for="row in forecastRows" :key="row.label" class="col-span-2 grid grid-cols-subgrid">
                <dt>{{ $t(row.label) }}</dt>
                <dd class="text-right tabular-nums">{{ formatBaseCurrency(row.amount) }}</dd>
              </div>
              <div class="border-border col-span-2 grid grid-cols-subgrid border-t pt-2 font-semibold">
                <dt>{{ $t('budgetPlans.cashForecast.title') }}</dt>
                <dd class="text-right tabular-nums">{{ formatBaseCurrency(view.cashForecast.closingBalance) }}</dd>
              </div>
            </dl>
            <p class="text-muted-foreground mt-3 text-sm">{{ $t('budgetPlans.cashForecast.hint') }}</p>
          </ResponsiveDialog>
        </section>
      </div>

      <div
        :class="
          cn(
            'flex items-start gap-x-(--summary-gap)',
            isStacked ? 'w-full flex-col' : 'shrink-0',
            layout === 'inline' && hasPrimary && CELL_DIVIDER,
            isPaired && 'border-border w-full border-t pt-2',
          )
        "
      >
        <section
          v-for="(group, index) in groups"
          :key="group.key"
          :class="
            cn(
              isStacked ? 'w-full pb-2' : 'shrink-0',
              isStacked && (hasPrimary || index > 0) && 'border-border border-t pt-2',
              !isStacked && index > 0 && CELL_DIVIDER,
            )
          "
        >
          <h2 class="text-muted-foreground flex min-h-5 items-center text-xs font-medium tracking-wide uppercase">
            {{ $t(group.title) }}
          </h2>
          <SummaryStats :group="group" />
        </section>
      </div>
    </div>
  </div>
</template>
