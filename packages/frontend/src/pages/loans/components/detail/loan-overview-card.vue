<template>
  <section class="bg-card @container/loan-overview rounded-2xl border p-5 shadow-xs">
    <div class="flex flex-col gap-5 @xl/loan-overview:flex-row @xl/loan-overview:items-center">
      <div v-if="loan.projection.isPaidOff" class="min-w-0 flex-1">
        <div class="text-success-text flex items-center gap-2.5">
          <CircleCheckIcon class="size-7 shrink-0" />
          <span class="text-3xl font-semibold tracking-tight">{{ $t('loans.detail.overview.paidOff') }}</span>
        </div>
        <div class="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span v-if="closedDate">{{ formatDate(closedDate, 'MMM d, yyyy') }} ·</span>
          <span>{{ $t('loans.detail.overview.took', { duration: durationDisplay }) }}</span>
          <span
            v-if="monthsEarly && monthsEarly > 0"
            class="bg-success/15 text-success-text rounded-full px-2.5 py-0.5 text-xs font-semibold"
          >
            {{ $t('loans.detail.paidOff.monthsEarly', { count: monthsEarly }) }}
          </span>
        </div>
      </div>

      <div v-else class="min-w-0 flex-1">
        <div class="text-muted-foreground text-sm">{{ $t('loans.detail.overview.principalLeft') }}</div>
        <div class="mt-1 text-3xl font-semibold tracking-tight tabular-nums @lg/loan-overview:text-4xl">
          {{ outstandingDisplay }}
        </div>
        <div class="bg-muted mt-4 h-2 overflow-hidden rounded-full">
          <div class="bg-app-income-color h-full rounded-full" :style="{ width: `${progressBarWidth}%` }" />
        </div>
        <div class="text-muted-foreground mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm tabular-nums">
          <span>{{ $t('loans.detail.overview.repaid', { percent: repaidPercentDisplay }) }}</span>
          <span>{{ $t('loans.detail.overview.ofBorrowed', { amount: originalPrincipalDisplay }) }}</span>
        </div>
      </div>

      <div
        v-if="hasPayments"
        class="flex items-center gap-5 border-t pt-5 @xl/loan-overview:border-t-0 @xl/loan-overview:border-l @xl/loan-overview:pt-0 @xl/loan-overview:pl-6"
      >
        <svg
          :width="DONUT_SIZE"
          :height="DONUT_SIZE"
          :viewBox="`0 0 ${DONUT_SIZE} ${DONUT_SIZE}`"
          class="shrink-0 -rotate-90"
          role="img"
          :aria-label="donutAriaLabel"
        >
          <circle
            v-for="slice in donutSlices"
            :key="slice.key"
            :cx="DONUT_SIZE / 2"
            :cy="DONUT_SIZE / 2"
            :r="radius"
            fill="none"
            :class="slice.strokeClass"
            :stroke-width="DONUT_STROKE"
            :stroke-dasharray="`${slice.arc} ${circumference}`"
            :stroke-dashoffset="-slice.offset"
          />
        </svg>

        <div class="min-w-0">
          <div class="text-muted-foreground text-sm">{{ $t('loans.detail.overview.paidSoFar') }}</div>
          <div class="text-lg font-semibold tabular-nums">{{ formatMoney(totalPaid) }}</div>
          <div class="mt-2 grid gap-1.5 text-sm">
            <div v-for="part in paidParts" :key="part.key" class="flex items-center gap-2">
              <span :class="cn('size-2.5 shrink-0 rounded-full', part.dotClass)" aria-hidden="true" />
              <span class="text-muted-foreground">{{ part.label }}</span>
              <span class="ml-auto pl-3 font-medium tabular-nums">{{ formatMoney(part.amount) }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { LoanApi } from '@/api/loans';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import { CircleCheckIcon } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { useLoanProjectionDisplay } from '../../composables/use-loan-projection-display';
import { usePaidOffSummary } from '../../composables/use-paid-off-summary';
import { outstandingAmount } from '@/common/utils/loan-outstanding-amount';

const DONUT_SIZE = 96;
const DONUT_STROKE = 12;

const props = defineProps<{ loan: LoanApi }>();

const { t, locale } = useI18n();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { format: formatDate } = useDateLocale();
const { closedDate, durationDisplay, monthsEarly } = usePaidOffSummary({ loan: () => props.loan });
const formatMoney = (amount: number) => formatAmountByCurrencyCode({ amount, currencyCode: props.loan.currencyCode });

const { progressBarWidth } = useLoanProjectionDisplay({ loan: () => props.loan, payoffDateFormat: 'MMM yyyy' });

const outstandingDisplay = computed(() => formatMoney(outstandingAmount({ balance: props.loan.currentBalance })));
const originalPrincipalDisplay = computed(() => formatMoney(props.loan.loanDetails.originalPrincipal));
const repaidPercentDisplay = computed(() => `${Math.round(progressBarWidth.value)}%`);

const totalPaid = computed(() => props.loan.paymentsSummary.totalPaid);
const hasPayments = computed(() => totalPaid.value > 0);

const paidParts = computed(() => {
  const { principalPaid, interestPaid, unsplitPaid } = props.loan.paymentsSummary;
  const otherCharges = Math.max(0, totalPaid.value - principalPaid - interestPaid - unsplitPaid);
  return [
    {
      key: 'principal',
      label: t('loans.detail.overview.principal'),
      amount: principalPaid,
      dotClass: 'bg-loan-principal',
      strokeClass: 'stroke-loan-principal',
    },
    {
      key: 'interest',
      label: t('loans.detail.overview.interest'),
      amount: interestPaid,
      dotClass: 'bg-loan-interest',
      strokeClass: 'stroke-loan-interest',
    },
    {
      key: 'other',
      label: t('loans.detail.overview.otherCharges'),
      amount: otherCharges,
      dotClass: 'bg-loan-charges',
      strokeClass: 'stroke-loan-charges',
    },
    ...(unsplitPaid > 0
      ? [
          {
            key: 'unsplit',
            label: t('loans.detail.overview.notSplitYet'),
            amount: unsplitPaid,
            dotClass: 'bg-muted-foreground/30',
            strokeClass: 'stroke-muted-foreground/30',
          },
        ]
      : []),
  ];
});

const radius = (DONUT_SIZE - DONUT_STROKE) / 2;
const circumference = 2 * Math.PI * radius;
const donutSlices = computed(() => {
  if (!hasPayments.value) return [];
  let offset = 0;
  return paidParts.value.map((part) => {
    const arc = (part.amount / totalPaid.value) * circumference;
    const slice = { key: part.key, strokeClass: part.strokeClass, arc, offset };
    offset += arc;
    return slice;
  });
});

const donutAriaLabel = computed(() =>
  new Intl.ListFormat(locale.value, { style: 'long', type: 'unit' }).format(
    paidParts.value.map((part) => `${part.label} ${formatMoney(part.amount)}`),
  ),
);
</script>
