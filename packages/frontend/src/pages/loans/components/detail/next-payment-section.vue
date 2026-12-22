<template>
  <RailSection :title="$t('loans.detail.rail.nextPayment.title')" :folded="folded" :summary="summary" default-open>
    <template v-if="payment === null">
      <p class="text-muted-foreground text-sm">{{ $t('loans.detail.rail.nextPayment.noPlan') }}</p>
      <Button variant="outline" size="sm" class="mt-3" @click="emit('edit')">
        <PencilIcon class="size-4" />
        {{ $t('common.actions.edit') }}
      </Button>
    </template>

    <template v-else>
      <div class="flex flex-wrap items-baseline justify-between gap-x-3">
        <div class="text-2xl font-semibold tabular-nums">{{ formatMoney(payment) }}</div>
        <div v-if="dateDisplay" class="text-muted-foreground text-sm">{{ dateDisplay }}</div>
      </div>

      <template v-if="monthlyPrincipal !== null">
        <div class="mt-3 flex h-2 gap-0.5" aria-hidden="true">
          <div class="bg-loan-principal rounded-full" :style="{ width: `${principalShare}%` }" />
          <div class="bg-loan-interest flex-1 rounded-full" />
        </div>
        <div class="text-muted-foreground mt-2 flex flex-wrap justify-between gap-x-3 text-sm tabular-nums">
          <span class="flex items-center gap-1.5">
            <span class="bg-loan-principal size-2 rounded-full" aria-hidden="true" />
            {{ $t('loans.detail.rail.nextPayment.principal', { amount: formatMoney(monthlyPrincipal) }) }}
          </span>
          <span class="flex items-center gap-1.5">
            <span class="bg-loan-interest size-2 rounded-full" aria-hidden="true" />
            {{ $t('loans.detail.rail.nextPayment.interest', { amount: formatMoney(monthlyInterest) }) }}
          </span>
        </div>
      </template>
      <p v-else-if="loan.projection.warning" class="text-warning-text mt-2 text-sm">
        {{ $t(`loans.warnings.${loan.projection.warning}`) }}
      </p>
    </template>
  </RailSection>
</template>

<script setup lang="ts">
import type { LoanApi } from '@/api/loans';
import { Button } from '@/components/lib/ui/button';
import { getNextMonthlyPayment } from '@/common/utils/loan-payment';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { PencilIcon } from '@lucide/vue';
import { differenceInCalendarDays } from 'date-fns';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { nextPaymentDate } from '../../utils/loan-schedule';
import RailSection from './rail-section.vue';

const props = defineProps<{ loan: LoanApi; folded?: boolean }>();
const emit = defineEmits<{ edit: [] }>();

const { t } = useI18n();
const { format: formatDate } = useDateLocale();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const formatMoney = (amount: number) => formatAmountByCurrencyCode({ amount, currencyCode: props.loan.currencyCode });

const payment = computed(() => getNextMonthlyPayment(props.loan));
const monthlyPrincipal = computed(() => props.loan.projection.monthlyPrincipal);
const monthlyInterest = computed(() => props.loan.projection.monthlyInterest);
const principalShare = computed(() =>
  payment.value && monthlyPrincipal.value !== null ? (monthlyPrincipal.value / payment.value) * 100 : 0,
);

const dueDate = computed(() =>
  nextPaymentDate({ paymentDayOfMonth: props.loan.loanDetails.paymentDayOfMonth, today: new Date() }),
);

const dateDisplay = computed(() => {
  if (!dueDate.value) return null;
  const days = differenceInCalendarDays(dueDate.value, new Date());
  const when =
    days === 0
      ? t('loans.detail.rail.nextPayment.today')
      : t('loans.detail.rail.nextPayment.inDays', { count: days }, days);
  return `${formatDate(dueDate.value, 'MMM d')} · ${when}`;
});

const summary = computed(() => {
  if (payment.value === null) return undefined;
  const amount = formatMoney(payment.value);
  return dueDate.value ? `${amount} · ${formatDate(dueDate.value, 'MMM d')}` : amount;
});
</script>
