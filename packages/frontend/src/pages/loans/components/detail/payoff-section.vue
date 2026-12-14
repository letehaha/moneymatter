<template>
  <RailSection :title="$t('loans.detail.rail.payoff.title')" :folded="folded" :summary="payoffDateDisplay">
    <div v-if="historyQuery.data.value && paths" class="mb-4">
      <svg
        :viewBox="`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`"
        preserveAspectRatio="none"
        class="h-24 w-full overflow-visible"
        role="img"
        :aria-label="$t('loans.detail.rail.payoff.chartAria')"
      >
        <path :d="paths.actualArea" class="fill-loan-principal/15" />
        <path
          v-if="showSchedule && paths.schedule"
          :d="paths.schedule"
          fill="none"
          class="stroke-muted-foreground"
          stroke-width="1.5"
          stroke-dasharray="2 4"
          vector-effect="non-scaling-stroke"
        />
        <path
          :d="paths.actual"
          fill="none"
          class="stroke-loan-principal"
          stroke-width="2.5"
          vector-effect="non-scaling-stroke"
        />
        <path
          v-if="paths.projected"
          :d="paths.projected"
          fill="none"
          class="stroke-loan-principal opacity-60"
          stroke-width="2.5"
          vector-effect="non-scaling-stroke"
        />
        <line
          :x1="paths.today.x"
          :x2="paths.today.x"
          y1="0"
          :y2="CHART_HEIGHT"
          class="stroke-muted-foreground opacity-50"
          stroke-dasharray="2 3"
          vector-effect="non-scaling-stroke"
        />
      </svg>

      <div
        v-if="showSchedule"
        class="text-muted-foreground mt-2 flex flex-wrap items-center justify-between gap-2 text-xs"
      >
        <span class="flex items-center gap-1.5">
          <span class="border-loan-principal w-3.5 border-t-2" aria-hidden="true" />
          {{ $t('loans.detail.rail.payoff.balance') }}
          <span class="border-muted-foreground ml-2 w-3.5 border-t-2 border-dotted" aria-hidden="true" />
          {{ $t('loans.detail.rail.payoff.schedule') }}
        </span>
        <span :class="cn('font-semibold tabular-nums', gap! > 0 ? 'text-success-text' : 'text-destructive-text')">
          {{
            gap! > 0
              ? $t('loans.detail.rail.payoff.ahead', { amount: formatMoney(gap!) })
              : $t('loans.detail.rail.payoff.behind', { amount: formatMoney(-gap!) })
          }}
        </span>
      </div>
    </div>

    <p v-if="loan.projection.warning" class="text-warning-text text-sm">
      {{ $t(`loans.warnings.${loan.projection.warning}`) }}
    </p>
    <div v-else class="grid grid-cols-2 gap-3">
      <div>
        <div class="text-muted-foreground text-sm">{{ $t('loans.detail.rail.payoff.debtFree') }}</div>
        <div class="font-semibold">{{ payoffDateDisplay }}</div>
      </div>
      <div>
        <div class="text-muted-foreground text-sm">{{ $t('loans.detail.rail.payoff.interestToCome') }}</div>
        <div class="font-semibold tabular-nums">
          {{ formatMoney(loan.projection.totalInterestRemaining ?? 0) }}
        </div>
      </div>
    </div>
  </RailSection>
</template>

<script setup lang="ts">
import { type LoanApi, getLoanBalanceHistory } from '@/api/loans';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { useFormatCurrency } from '@/composable/formatters';
import { cn } from '@/lib/utils';
import { getCurrencyDecimals } from '@/js/helpers/currency-decimals';
import { useQuery } from '@tanstack/vue-query';
import { parseISO } from 'date-fns';
import { computed } from 'vue';

import { useLoanProjectionDisplay } from '../../composables/use-loan-projection-display';
import { buildScheduleSeries, scheduleGap } from '../../utils/loan-schedule';
import { buildMiniChartPaths } from '../../utils/mini-chart-paths';
import { outstandingAmount } from '@/common/utils/loan-outstanding-amount';
import { computePayoffScenario } from '@/common/utils/loan-payoff-schedule';
import RailSection from './rail-section.vue';

const CHART_WIDTH = 300;
const CHART_HEIGHT = 96;

const props = defineProps<{ loan: LoanApi; folded?: boolean }>();

const { formatAmountByCurrencyCode } = useFormatCurrency();
const formatMoney = (amount: number) => formatAmountByCurrencyCode({ amount, currencyCode: props.loan.currencyCode });

const { payoffDateDisplay } = useLoanProjectionDisplay({ loan: () => props.loan, payoffDateFormat: 'MMM yyyy' });

const historyQuery = useQuery({
  queryKey: computed(() => [...VUE_QUERY_CACHE_KEYS.loanBalanceHistory, props.loan.id] as const),
  queryFn: () => getLoanBalanceHistory({ id: props.loan.id }),
  staleTime: 1000 * 60 * 5,
});

const decimals = computed(() => getCurrencyDecimals({ code: props.loan.currencyCode, meta: props.loan.currencyMeta }));
const startDate = computed(() => parseISO(props.loan.loanDetails.startDate));
const outstanding = computed(() => outstandingAmount({ balance: props.loan.currentBalance }));

const schedule = computed(() =>
  buildScheduleSeries({
    originalPrincipal: props.loan.loanDetails.originalPrincipal,
    interestRate: props.loan.loanDetails.interestRate,
    termMonths: props.loan.loanDetails.termMonths,
    startDate: startDate.value,
    decimals: decimals.value,
    fixedPrincipal: props.loan.loanDetails.fixedPrincipal,
  }),
);

const gap = computed(() =>
  scheduleGap({
    schedule: schedule.value,
    startDate: startDate.value,
    today: new Date(),
    outstanding: outstanding.value,
    originalPrincipal: props.loan.loanDetails.originalPrincipal,
  }),
);
const showSchedule = computed(() => gap.value !== null);

const paths = computed(() => {
  const today = new Date();
  const history = (historyQuery.data.value ?? []).map((point) => ({
    date: parseISO(point.date),
    balance: outstandingAmount({ balance: point.amount }),
  }));
  const actual = [...history.filter((point) => point.date < today), { date: today, balance: outstanding.value }];

  const { fixedPrincipal } = props.loan.loanDetails;
  const planned = fixedPrincipal ?? props.loan.loanDetails.plannedPayment;
  const projected = planned
    ? computePayoffScenario({
        balance: outstanding.value,
        interestRate: props.loan.loanDetails.interestRate,
        payment: planned,
        today,
        decimals: decimals.value,
        isFixedPrincipal: fixedPrincipal != null,
      })
    : null;

  return buildMiniChartPaths({
    actual,
    projected: projected?.paysOff ? projected.points : null,
    schedule: showSchedule.value ? schedule.value : null,
    width: CHART_WIDTH,
    height: CHART_HEIGHT,
  });
});
</script>
