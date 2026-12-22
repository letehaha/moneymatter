<template>
  <Card class="flex min-w-0 flex-col gap-3 p-4">
    <div v-if="security.latestPriceDate === null" class="relative flex min-h-80 items-center justify-center">
      <svg
        class="text-muted-foreground/30 absolute inset-0 size-full"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        fill="none"
        stroke="currentColor"
        aria-hidden="true"
      >
        <path
          v-for="y in [10, 35, 60, 85]"
          :key="y"
          :d="`M0 ${y}H100`"
          stroke-opacity="0.5"
          vector-effect="non-scaling-stroke"
        />
        <path
          d="M0 74C9 70 13 55 23 58S37 72 47 60 60 36 70 41 86 30 100 18"
          stroke-width="2"
          stroke-dasharray="4 5"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <div class="bg-card relative flex max-w-sm flex-col items-center gap-4 rounded-lg p-4 text-center">
        <div>
          <h3 class="text-lg font-semibold">{{ $t('settings.customInvestments.detail.noPrice.title') }}</h3>
          <p class="text-muted-foreground mt-1 text-sm">
            {{ $t('settings.customInvestments.detail.noPrice.description') }}
          </p>
        </div>
        <Button size="lg" @click="emit('update')">{{ $t('settings.customInvestments.updatePrice') }}</Button>
      </div>
    </div>

    <template v-else>
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-muted-foreground text-sm">{{ $t('dialogs.customInvestment.price.labelNoCurrency') }}</p>
          <p class="text-2xl font-bold tracking-tight tabular-nums">
            {{ formatPrice({ amount: Number(security.latestPrice) }) }}
          </p>
          <p
            :class="
              cn(
                'flex items-center gap-1.5 text-sm',
                isDue ? 'text-warning-text font-semibold' : 'text-muted-foreground',
              )
            "
          >
            <TriangleAlertIcon v-if="isDue" class="size-4 shrink-0" />
            {{
              $t('settings.customInvestments.detail.lastUpdated', {
                age: formatPriceAge({ day: security.latestPriceDate, now, locale: getCurrentLocale() }),
                date: formatDay({ day: security.latestPriceDate }),
              })
            }}
          </p>
        </div>
        <PillTabs
          :model-value="period"
          :items="periodItems"
          @update:model-value="(value) => (period = value as HoldingChartPeriod)"
        />
      </div>

      <div v-if="isLoading" class="bg-muted h-60 animate-pulse rounded-lg" />
      <div
        v-else-if="isError && !prices"
        class="flex h-60 flex-col items-center justify-center gap-3 text-center"
        role="alert"
      >
        <p class="text-destructive-text text-sm">{{ $t('settings.customInvestments.history.loadError') }}</p>
        <Button variant="outline" size="sm" @click="refetch()">{{ $t('common.actions.retry') }}</Button>
      </div>
      <div
        v-else-if="!visiblePoints.length"
        class="text-muted-foreground flex h-60 items-center justify-center text-center text-sm"
      >
        {{ $t('portfolioHolding.chart.empty') }}
      </div>
      <template v-else>
        <HoldingPriceChart
          :points="visiblePoints"
          :trades="[]"
          :average-cost="null"
          :currency-code="security.currencyCode"
          :series="{ buys: false, sells: false, averageCost: false }"
          :height="240"
          :held-until="today"
          :format-close="formatPrice"
        />
        <p v-if="security.latestPriceDate < today" class="text-muted-foreground text-xs">
          {{ $t('settings.customInvestments.detail.heldNote') }}
        </p>
      </template>
    </template>
  </Card>
</template>

<script setup lang="ts">
import { toDayKey } from '@/common/utils/date';
import { formatSecurityPrice } from '@/common/utils/format-security-price';
import { Button } from '@/components/lib/ui/button';
import { Card } from '@/components/lib/ui/card';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { useSecurityPrices } from '@/composable/data-queries/security-prices';
import { useDateLocale } from '@/composable/use-date-locale';
import { getCurrentLocale } from '@/i18n';
import { cn } from '@/lib/utils';
import {
  HOLDING_CHART_PERIODS,
  type HoldingChartPeriod,
  getManualPricePoints,
  toPricePoints,
} from '@/pages/portfolios/components/holding-detail/holding-derivations';
import HoldingPriceChart from '@/pages/portfolios/components/holding-detail/holding-price-chart.vue';
import { usePeriodLabels } from '@/pages/portfolios/components/portfolio-hero/use-period-labels';
import type { CustomSecurityModel } from '@bt/shared/types/investments';
import { TriangleAlertIcon } from '@lucide/vue';
import { computed, ref } from 'vue';

import { formatPriceAge, needsPrice } from './custom-investments-list';

const props = defineProps<{ security: CustomSecurityModel }>();
const emit = defineEmits<{ update: [] }>();

const { formatDay } = useDateLocale();
const { data: prices, isLoading, isError, refetch } = useSecurityPrices({ securityId: () => props.security.id });

const now = new Date();
const today = toDayKey({ date: now });
const isDue = computed(() => needsPrice({ security: props.security, now }));

const period = ref<HoldingChartPeriod>('1Y');
const periodLabels = usePeriodLabels();
const periodItems = computed(() => HOLDING_CHART_PERIODS.map((value) => ({ value, label: periodLabels.value[value] })));

const points = computed(() => toPricePoints({ prices: prices.value ?? [], keepZeros: true }));
const visiblePoints = computed(() => getManualPricePoints({ points: points.value, period: period.value, today: now }));

const formatPrice = ({ amount }: { amount: number }) =>
  formatSecurityPrice({ price: amount, currencyCode: props.security.currencyCode });
</script>
