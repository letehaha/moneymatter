<script setup lang="ts">
import ResponsiveTooltip from '@/components/common/responsive-tooltip.vue';
import { Button } from '@/components/lib/ui/button';
import { getGainColorClass } from '@/composable/gain-color';
import { cn } from '@/lib/utils';
import type { PortfolioSummaryModel } from '@bt/shared/types/investments/portfolio-summary.model';
import { createReusableTemplate } from '@vueuse/core';
import { computed } from 'vue';

import { type getPeriodStats, getTotalReturn } from './portfolio-hero-derivations';
import { useHeroFormat } from './use-hero-format';

const props = defineProps<{
  variant: 'card' | 'panel';
  summary: PortfolioSummaryModel;
  periodLabel: string;
  /** Derived from the value history, so its money is in `historyCurrencyCode`. */
  periodStats: ReturnType<typeof getPeriodStats>;
  /** Latest cumulative net deposits in `historyCurrencyCode`; null while the history is unavailable. */
  netDeposits: number | null;
  /** The history falls back to the base currency when the display rate is missing, so it can differ from the summary's. */
  historyCurrencyCode: string;
}>();

const { formatMoney, formatSignedMoney, formatPercent } = useHeroFormat({
  currencyCode: () => props.summary.currencyCode,
});
const { formatMoney: formatBaseMoney } = useHeroFormat({ currencyCode: () => props.summary.baseCurrencyCode });
const { formatMoney: formatHistoryMoney, formatSignedMoney: formatSignedHistoryMoney } = useHeroFormat({
  currencyCode: () => props.historyCurrencyCode,
});

const totalValue = computed(() => Number(props.summary.totalPortfolioValue));
// Summary value minus history deposits only makes sense when both sides share a currency.
const totalReturnStats = computed(() =>
  props.historyCurrencyCode === props.summary.currencyCode
    ? getTotalReturn({ totalValue: totalValue.value, netDeposits: props.netDeposits })
    : null,
);
const totalReturn = computed(() => totalReturnStats.value?.amount ?? null);
const totalReturnPct = computed(() => totalReturnStats.value?.pct ?? null);
const unrealized = computed(() => Number(props.summary.unrealizedGainValue));
const realized = computed(() => Number(props.summary.realizedGainValue));

const showBaseEquivalent = computed(
  () => props.summary.baseCurrencyCode && props.summary.currencyCode !== props.summary.baseCurrencyCode,
);

const labelClass = 'text-muted-foreground text-sm wrap-break-word hyphens-auto';

const [DefineTimeWeightedLabel, TimeWeightedLabel] = createReusableTemplate();
</script>

<template>
  <div
    :class="
      cn(
        '@container/stats flex flex-col',
        variant === 'card'
          ? 'bg-card/80 gap-2 rounded-xl border px-4 py-3 shadow-lg backdrop-blur-md'
          : 'bg-card gap-4 rounded-xl border p-5',
      )
    "
  >
    <DefineTimeWeightedLabel>
      <ResponsiveTooltip content-class-name="max-w-80 whitespace-normal">
        <template #content>
          <div class="flex flex-col gap-2 text-sm">
            <p class="font-semibold">{{ $t('portfolioDetail.hero.stats.timeWeightedHint.title') }}</p>
            <p>{{ $t('portfolioDetail.hero.stats.timeWeightedHint.growth') }}</p>
            <p>{{ $t('portfolioDetail.hero.stats.timeWeightedHint.notMoney') }}</p>
            <p>{{ $t('portfolioDetail.hero.stats.timeWeightedHint.compare') }}</p>
          </div>
        </template>
        <Button
          variant="link"
          class="text-muted-foreground inline h-auto cursor-help p-0 text-left font-normal whitespace-normal underline decoration-dotted underline-offset-4"
        >
          {{ $t('portfolioDetail.hero.stats.timeWeighted') }}
        </Button>
      </ResponsiveTooltip>
    </DefineTimeWeightedLabel>

    <div>
      <p :class="labelClass">{{ $t('portfolioDetail.hero.stats.totalValue') }}</p>
      <p class="text-3xl leading-tight font-bold tracking-tight tabular-nums">
        {{ formatMoney({ amount: totalValue }) }}
      </p>
      <i18n-t
        v-if="showBaseEquivalent"
        keypath="portfolioDetail.balance.baseCurrencyEquivalent"
        tag="p"
        class="text-muted-foreground text-sm tabular-nums"
      >
        <template #value>
          <span class="text-foreground font-medium">
            {{ formatBaseMoney({ amount: Number(summary.totalPortfolioValueInBaseCurrency) }) }}
          </span>
        </template>
        <template #code>{{ summary.baseCurrencyCode }}</template>
      </i18n-t>
      <div class="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm">
        <span
          :class="
            cn(
              'text-base font-semibold tabular-nums',
              periodStats && getGainColorClass({ gainValue: periodStats.gain }),
            )
          "
        >
          {{ formatSignedHistoryMoney({ amount: periodStats?.gain ?? null }) }}
          <template v-if="periodStats && periodStats.gainPct !== null">
            ({{ formatPercent({ fraction: periodStats.gainPct }) }})
          </template>
        </span>
        <span class="text-muted-foreground">
          <template v-if="periodStats?.isTotal">{{ $t('portfolioDetail.hero.stats.totalReturn') }}</template>
          <template v-else>
            {{
              $t(
                (periodStats?.gain ?? 0) >= 0
                  ? 'portfolioDetail.hero.stats.marketGain'
                  : 'portfolioDetail.hero.stats.marketLoss',
                { period: periodLabel },
              )
            }}
          </template>
        </span>
      </div>
    </div>

    <div
      v-if="variant === 'card'"
      class="grid grid-cols-1 divide-y border-t text-sm tabular-nums @xs/stats:grid-cols-3 @xs/stats:gap-3 @xs/stats:divide-y-0 @xs/stats:pt-2"
    >
      <div class="flex min-w-0 items-baseline justify-between gap-4 py-1.5 @xs/stats:block @xs/stats:py-0">
        <p :class="labelClass">{{ $t('portfolioDetail.hero.stats.netDeposits') }}</p>
        <p class="truncate font-semibold @xs/stats:mt-0.5">
          {{ formatHistoryMoney({ amount: netDeposits }) }}
        </p>
      </div>
      <div class="flex min-w-0 items-baseline justify-between gap-4 py-1.5 @xs/stats:block @xs/stats:py-0">
        <p :class="labelClass">{{ $t('portfolioDetail.hero.stats.unrealized') }}</p>
        <p :class="cn('truncate font-semibold @xs/stats:mt-0.5', getGainColorClass({ gainValue: unrealized }))">
          {{ formatSignedMoney({ amount: unrealized }) }}
        </p>
      </div>
      <div class="flex min-w-0 items-baseline justify-between gap-4 py-1.5 @xs/stats:block @xs/stats:py-0">
        <p :class="labelClass"><TimeWeightedLabel /></p>
        <p
          :class="
            cn(
              'truncate font-semibold @xs/stats:mt-0.5',
              periodStats && getGainColorClass({ gainValue: periodStats.timeWeightedPct }),
            )
          "
        >
          {{ periodStats ? formatPercent({ fraction: periodStats.timeWeightedPct }) : '—' }}
        </p>
      </div>
    </div>

    <dl v-else class="divide-y text-sm tabular-nums">
      <div class="flex items-baseline justify-between gap-4 py-2">
        <dt class="text-muted-foreground">{{ $t('portfolioDetail.hero.stats.netDeposits') }}</dt>
        <dd class="font-semibold">{{ formatHistoryMoney({ amount: netDeposits }) }}</dd>
      </div>
      <div class="flex items-baseline justify-between gap-4 py-2">
        <dt class="text-muted-foreground">{{ $t('portfolioDetail.hero.stats.costBasis') }}</dt>
        <dd class="font-semibold">{{ formatMoney({ amount: Number(summary.totalCostBasis) }) }}</dd>
      </div>
      <div class="flex items-baseline justify-between gap-4 py-2">
        <dt class="text-muted-foreground">{{ $t('portfolioDetail.hero.stats.unrealized') }}</dt>
        <dd :class="cn('text-right font-semibold', getGainColorClass({ gainValue: unrealized }))">
          {{ formatSignedMoney({ amount: unrealized }) }} ·
          {{ formatPercent({ fraction: Number(summary.unrealizedGainPercent) / 100 }) }}
        </dd>
      </div>
      <div class="flex items-baseline justify-between gap-4 py-2">
        <dt class="text-muted-foreground">{{ $t('portfolioDetail.hero.stats.realized') }}</dt>
        <dd :class="cn('font-semibold', getGainColorClass({ gainValue: realized }))">
          {{ formatSignedMoney({ amount: realized }) }}
        </dd>
      </div>
      <div class="flex items-baseline justify-between gap-4 py-2">
        <dt class="text-muted-foreground">{{ $t('portfolioDetail.hero.stats.cash') }}</dt>
        <dd class="font-semibold">{{ formatMoney({ amount: Number(summary.totalCashInBaseCurrency) }) }}</dd>
      </div>
      <div v-if="!periodStats?.isTotal" class="flex items-baseline justify-between gap-4 py-2">
        <dt class="font-semibold">{{ $t('portfolioDetail.hero.stats.totalReturn') }}</dt>
        <dd :class="cn('text-right font-bold', totalReturn !== null && getGainColorClass({ gainValue: totalReturn }))">
          <template v-if="totalReturn === null">—</template>
          <template v-else>
            {{ formatSignedMoney({ amount: totalReturn }) }}
            <template v-if="totalReturnPct !== null"> · {{ formatPercent({ fraction: totalReturnPct }) }}</template>
          </template>
        </dd>
      </div>
      <div class="flex items-baseline justify-between gap-4 py-2">
        <dt class="text-muted-foreground"><TimeWeightedLabel /> · {{ periodLabel }}</dt>
        <dd :class="cn('font-semibold', periodStats && getGainColorClass({ gainValue: periodStats.timeWeightedPct }))">
          {{ periodStats ? formatPercent({ fraction: periodStats.timeWeightedPct }) : '—' }}
        </dd>
      </div>
    </dl>
  </div>
</template>
