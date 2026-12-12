<script setup lang="ts">
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useFormatCurrency } from '@/composable';
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import type { BudgetPlanPeriod, BudgetPlanPeriodView } from '@bt/shared/types';
import { CircleCheckIcon, InfoIcon, PlusIcon } from '@lucide/vue';
import { computed, ref } from 'vue';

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
      { title: 'budgetPlans.tiles.budgetStatus', stats: props.stats.stats, twoColumns: true },
      {
        title: 'budgetPlans.tiles.upcomingPayments',
        twoColumns: false,
        stats: [
          {
            key: 'inflows',
            labelKey: 'budgetPlans.panel.inflows',
            amount: props.view.upcoming?.income ?? 0,
            toned: true,
          },
          {
            key: 'outflows',
            labelKey: 'budgetPlans.panel.outflows',
            amount: props.view.upcoming?.expense ?? 0,
            toned: true,
          },
        ],
      },
    ] as const,
);

const showForecast = computed(() => Boolean(props.view.cashForecast) || !isPast.value);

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
  <div class="@container/budget-plan min-w-0">
    <div
      class="divide-border flex flex-wrap items-start gap-x-4 gap-y-2 divide-y *:w-full *:max-w-full *:min-w-0 @max-md/budget-plan:*:not-last:pb-2 @md/budget-plan:divide-y-0 @md/budget-plan:*:w-auto"
    >
      <section v-if="view.pool">
        <div class="text-muted-foreground flex min-h-5 items-center gap-1 text-xs font-medium tracking-wide uppercase">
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

      <section v-if="showForecast">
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
          <dl class="grid grid-cols-[minmax(0,1fr)_max-content] items-baseline gap-x-2 text-sm @md/budget-plan:w-fit">
            <dt class="text-muted-foreground">{{ $t('budgetPlans.cashForecast.netCashFlow') }}</dt>
            <dd class="font-semibold tabular-nums">
              {{ formatBaseCurrency(view.cashForecast.closingBalance - view.cashForecast.openingBalance) }}
            </dd>
          </dl>
        </template>
        <p v-else class="text-muted-foreground text-sm">{{ $t('budgetPlans.cashForecast.currentPeriodOnly') }}</p>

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
      <section v-for="group in groups" :key="group.title">
        <h2 class="text-muted-foreground flex min-h-5 items-center text-xs font-medium tracking-wide uppercase">
          {{ $t(group.title) }}
        </h2>
        <dl
          :class="
            cn(
              'grid grid-cols-[minmax(0,1fr)_max-content] gap-x-2 gap-y-1 text-sm @md/budget-plan:w-fit',
              group.twoColumns && '@lg/budget-plan:grid-cols-[repeat(2,minmax(0,1fr)_max-content)]',
            )
          "
        >
          <div
            v-for="stat in group.stats"
            :key="stat.key"
            :class="
              cn('col-span-2 grid grid-cols-subgrid items-baseline', group.twoColumns && '@lg/budget-plan:odd:pr-3')
            "
          >
            <dt class="text-muted-foreground">
              {{ $t(stat.labelKey) }}
              <span v-if="stat.key === 'overspent'">
                · {{ $t('budgetPlans.tiles.overspentLines', { count: stats.overspentLineCount }) }}
              </span>
            </dt>
            <dd
              :class="
                cn(
                  'text-right font-semibold whitespace-nowrap tabular-nums',
                  stat.toned && amountToneClass({ amount: stat.key === 'outflows' ? -stat.amount : stat.amount }),
                )
              "
            >
              {{ formatBaseCurrency(stat.amount) }}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  </div>
</template>
