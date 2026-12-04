<template>
  <Card>
    <div
      class="flex flex-col gap-4 px-4 py-4 @[40rem]/accounts-page:flex-row @[40rem]/accounts-page:items-center @[40rem]/accounts-page:justify-between @[40rem]/accounts-page:gap-6 @[40rem]/accounts-page:px-6 @[40rem]/accounts-page:py-5"
    >
      <div>
        <div :class="LABEL_CLASS">
          {{ $t('accounts.overview.totalBalance') }}
        </div>
        <div class="mt-1 text-2xl font-semibold tracking-tight tabular-nums @[40rem]/accounts-page:text-4xl">
          {{ totalDisplay }}
        </div>

        <i18n-t
          v-if="hasPendingPlans"
          keypath="accounts.overview.projected"
          :plural="planned.count"
          tag="div"
          class="text-muted-foreground mt-1 text-xs"
        >
          <template #amount>
            <span class="text-foreground font-semibold tabular-nums">{{ projectedDisplay }}</span>
          </template>
          <template #count>{{ planned.count }}</template>
          <template #date>{{ latestPlannedDisplay }}</template>
        </i18n-t>
      </div>

      <div
        class="divide-border flex flex-col divide-y @md/accounts-page:flex-row @md/accounts-page:gap-4 @md/accounts-page:divide-y-0 @[40rem]/accounts-page:gap-8"
      >
        <div :class="CELL_CLASS">
          <div :class="LABEL_CLASS">
            {{ $t('accounts.overview.assets') }}
          </div>
          <div :class="VALUE_CLASS">
            {{ formatBaseCurrency(overview.assets) }}
          </div>
        </div>

        <div :class="CELL_CLASS">
          <div :class="LABEL_CLASS">
            {{ $t('accounts.overview.liabilities') }}
          </div>
          <div :class="cn(VALUE_CLASS, 'text-destructive-text')">
            {{ formatBaseCurrency(overview.liabilities) }}
          </div>
        </div>

        <div v-if="hasVehicles" :class="CELL_CLASS">
          <div :class="LABEL_CLASS">
            {{ $t('accounts.overview.vehicles') }}
          </div>
          <div :class="cn(VALUE_CLASS, 'text-muted-foreground')">
            {{ formatBaseCurrency(overview.vehicles) }}
          </div>
        </div>

        <div v-if="hasRealAssets" :class="CELL_CLASS">
          <div :class="LABEL_CLASS">
            {{ $t('accounts.overview.realAssets') }}
          </div>
          <div :class="cn(VALUE_CLASS, 'text-muted-foreground')">
            {{ formatBaseCurrency(overview.realAssets) }}
          </div>
        </div>
      </div>
    </div>
  </Card>
</template>

<script setup lang="ts">
import { Card } from '@/components/lib/ui/card';
import { useFormatCurrency } from '@/composable';
import { type PlannedAggregate, usePlannedDateLabel } from '@/composable/use-projected-balance';
import { cn } from '@/lib/utils';
import type { AccountsOverview } from '@/pages/accounts/accounts-overview-totals';
import { computed } from 'vue';

// Below @md the figures stack as label/value rows; from @md they sit side by side as cells.
const CELL_CLASS =
  'flex min-w-0 items-baseline justify-between gap-3 py-2 @md/accounts-page:block @md/accounts-page:flex-1 @md/accounts-page:py-0 @[40rem]/accounts-page:flex-none';
const LABEL_CLASS = 'text-muted-foreground min-w-0 truncate text-xs font-semibold tracking-[0.16em] uppercase';
const VALUE_CLASS =
  'shrink-0 text-base font-semibold tabular-nums @md/accounts-page:mt-1 @md/accounts-page:truncate @[40rem]/accounts-page:text-lg';

const props = defineProps<{
  overview: AccountsOverview;
  baseCurrencyCode: string;
  hasVehicles: boolean;
  hasRealAssets: boolean;
  planned: PlannedAggregate;
  projectedTotal: number;
}>();

const { formatBaseCurrency } = useFormatCurrency();
const { formatPlannedDate } = usePlannedDateLabel();

const totalDisplay = computed(
  () => `${props.overview.isApprox ? '≈ ' : ''}${formatBaseCurrency(props.overview.total)}`,
);

const hasPendingPlans = computed(() => props.planned.count > 0);
const projectedDisplay = computed(
  () => `${props.overview.isApprox ? '≈ ' : ''}${formatBaseCurrency(props.projectedTotal)}`,
);
const latestPlannedDisplay = computed(() => formatPlannedDate({ time: props.planned.latestTime }));
</script>
