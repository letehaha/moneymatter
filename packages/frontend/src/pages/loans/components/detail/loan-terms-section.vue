<template>
  <RailSection :title="$t('loans.detail.rail.terms.title')" :folded="folded" :summary="summary">
    <template #action>
      <Button variant="ghost-primary" size="xs" @click="emit('edit')">
        <PencilIcon class="size-4" />
        {{ $t('common.actions.edit') }}
      </Button>
    </template>

    <dl class="divide-y text-sm">
      <div v-for="row in visibleRows" :key="row.label" class="flex justify-between gap-3 py-2 first:pt-0">
        <dt class="text-muted-foreground flex items-center gap-1">
          {{ row.label }}
          <HintIcon v-if="row.hint" :content="row.hint" />
        </dt>
        <dd class="text-right font-medium tabular-nums">{{ row.value }}</dd>
      </div>
    </dl>

    <Button
      v-if="hiddenCount > 0"
      variant="link"
      size="sm"
      class="mt-1 h-auto p-0"
      :aria-expanded="isExpanded"
      @click="isExpanded = !isExpanded"
    >
      {{ isExpanded ? $t('loans.detail.rail.terms.seeLess') : $t('loans.detail.rail.terms.seeAll') }}
    </Button>
  </RailSection>
</template>

<script setup lang="ts">
import type { LoanApi } from '@/api/loans';
import HintIcon from '@/components/common/hint-icon.vue';
import { Button } from '@/components/lib/ui/button';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { PencilIcon } from '@lucide/vue';
import { parseISO } from 'date-fns';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import RailSection from './rail-section.vue';

const VISIBLE_ROWS = 4;

const props = defineProps<{ loan: LoanApi; folded?: boolean }>();
const emit = defineEmits<{ edit: [] }>();

const { t } = useI18n();
const { format: formatDate } = useDateLocale();
const { formatAmountByCurrencyCode } = useFormatCurrency();

const isExpanded = ref(false);

const aprDisplay = computed(() => `${Number(props.loan.loanDetails.interestRate.toFixed(3))}%`);

const termDisplay = computed(() => {
  const months = props.loan.loanDetails.termMonths;
  return months === null ? '—' : t('loans.detail.summary.termMonths', { count: months }, months);
});

const rows = computed(() => {
  const details = props.loan.loanDetails;
  const all: { label: string; value: string; hint?: string }[] = [
    { label: t('loans.detail.summary.apr'), value: aprDisplay.value },
    {
      label: t('loans.detail.summary.originalPrincipal'),
      value: formatAmountByCurrencyCode({ amount: details.originalPrincipal, currencyCode: props.loan.currencyCode }),
    },
    { label: t('loans.detail.summary.term'), value: termDisplay.value },
    { label: t('loans.detail.summary.startDate'), value: formatDate(parseISO(details.startDate), 'MMM d, yyyy') },
    {
      label: t('loans.detail.summary.paymentDay'),
      value:
        details.paymentDayOfMonth === null
          ? '—'
          : t('loans.detail.summary.dayOfMonth', { day: details.paymentDayOfMonth }),
    },
    {
      label: t('loans.detail.summary.balanceAnchor'),
      value: formatDate(parseISO(details.balanceAnchorDate), 'MMM d, yyyy'),
      hint: t('loans.detail.summary.balanceAnchorTooltip'),
    },
  ];
  if (details.accountNumber) all.push({ label: t('loans.detail.summary.accountNumber'), value: details.accountNumber });
  return all;
});

const hiddenCount = computed(() => Math.max(0, rows.value.length - VISIBLE_ROWS));
const visibleRows = computed(() => (isExpanded.value ? rows.value : rows.value.slice(0, VISIBLE_ROWS)));

const summary = computed(() => `${aprDisplay.value} · ${termDisplay.value}`);
</script>
