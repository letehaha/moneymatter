<script setup lang="ts">
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useFormatCurrency } from '@/composable';
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import type { BudgetPlanPeriod, BudgetPlanPeriodView } from '@bt/shared/types';
import { CircleCheckIcon, InfoIcon, PlusIcon } from '@lucide/vue';
import { computed, ref } from 'vue';

import {
  type headerStats,
  amountToneClass,
  formatPeriodLabel,
  isPastPeriod,
  linesInGridOrder,
  overspentCarryIns,
} from '../helpers';
import PoolActionsPopover from './pool-actions-popover.vue';
import PeriodTransactionsAmount from './period-transactions-amount.vue';
import PoolCalculationDialog from './pool-calculation-dialog.vue';

const props = defineProps<{
  planId: string;
  view: BudgetPlanPeriodView;
  stats: ReturnType<typeof headerStats>;
  previousPeriod?: BudgetPlanPeriod;
  zeroSum: boolean;
}>();

const emit = defineEmits<{ 'add-line': []; 'open-carried-line': [lineId: string] }>();

const { formatBaseCurrency } = useFormatCurrency();
const { locale } = useDateLocale();

const isCalculationOpen = ref(false);

const zeroSumNow = computed(() => props.zeroSum && props.view.period.isCurrent);
const isPast = computed(() => isPastPeriod({ period: props.view.period }));
// A take-back in a past period rewrites history and leaves the current shortfall as it is.
const canFixPool = computed(() => (props.view.pool?.readyToAssign ?? 0) < 0 && !isPast.value);

const periodLabel = computed(() => formatPeriodLabel({ ...props.view.period, locale: locale.value }));
const previousPeriodLabel = computed(() =>
  props.previousPeriod ? formatPeriodLabel({ ...props.previousPeriod, locale: locale.value }) : undefined,
);

const carriedLines = computed(() => overspentCarryIns({ lines: linesInGridOrder({ view: props.view }) }));

const statusStats = computed(() =>
  props.stats.stats.map((stat) => {
    const scope: 'spent' | 'overspent' | null = stat.key === 'spent' || stat.key === 'overspent' ? stat.key : null;
    return { ...stat, scope };
  }),
);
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
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <p
            :class="
              cn('text-2xl leading-tight font-bold tabular-nums', amountToneClass({ amount: view.pool.readyToAssign }))
            "
          >
            {{ formatBaseCurrency(view.pool.readyToAssign) }}
          </p>
          <div v-if="!isPast" class="flex flex-wrap items-center gap-2">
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
        </div>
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

        <PoolCalculationDialog
          v-model:open="isCalculationOpen"
          :pool="view.pool"
          :period-label="periodLabel"
          :previous-period-label="previousPeriodLabel"
        />
      </section>

      <section>
        <h2 class="text-muted-foreground flex min-h-5 items-center text-xs font-medium tracking-wide uppercase">
          {{ $t('budgetPlans.tiles.budgetStatus') }}
        </h2>
        <dl
          class="grid grid-cols-[minmax(0,1fr)_max-content] gap-x-2 gap-y-1 text-sm @md/budget-plan:w-fit @lg/budget-plan:grid-cols-[repeat(2,minmax(0,1fr)_max-content)]"
        >
          <div
            v-for="stat in statusStats"
            :key="stat.key"
            class="relative col-span-2 grid grid-cols-subgrid items-baseline @lg/budget-plan:odd:pr-3"
          >
            <dt class="text-muted-foreground">
              {{
                stat.key === 'overspent'
                  ? $t(
                      'budgetPlans.tiles.overspentWithLines',
                      { count: stats.overspentLineCount },
                      stats.overspentLineCount,
                    )
                  : $t(stat.labelKey)
              }}
            </dt>
            <dd
              :class="
                cn(
                  'text-right font-semibold whitespace-nowrap tabular-nums',
                  stat.toned && amountToneClass({ amount: stat.amount }),
                )
              "
            >
              <PeriodTransactionsAmount
                v-if="stat.scope"
                :plan-id="planId"
                :period="view.period"
                :scope="stat.scope"
                :amount="stat.amount"
                :label="$t(stat.labelKey)"
                :carried-lines="stat.scope === 'overspent' ? carriedLines : undefined"
                @open-carried-line="(lineId) => emit('open-carried-line', lineId)"
              />
              <template v-else>{{ formatBaseCurrency(stat.amount) }}</template>
            </dd>
          </div>
        </dl>
      </section>
    </div>
  </div>
</template>
