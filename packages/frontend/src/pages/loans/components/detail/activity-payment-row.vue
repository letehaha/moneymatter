<template>
  <div
    role="button"
    tabindex="0"
    aria-haspopup="true"
    class="hover:bg-hover focus-visible:ring-ring flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-2.5 outline-none focus-visible:ring-2"
    @click="open"
    @keydown.enter.prevent="open"
    @keydown.space.prevent="open"
  >
    <AccountLogo v-if="cashAccount" :account="cashAccount" class="size-8 shrink-0" />
    <span v-else class="bg-muted size-8 shrink-0 rounded-lg" aria-hidden="true" />

    <span class="min-w-0 flex-1">
      <span v-if="isCashLegLoading" class="bg-muted my-1 block h-3.5 w-24 animate-pulse rounded" aria-hidden="true" />
      <span v-else class="block truncate font-medium">{{ cashAccount?.name ?? '—' }}</span>
      <span class="text-muted-foreground block text-sm">{{ dateDisplay }}</span>
    </span>

    <span v-if="isCashLegLoading" class="shrink-0 space-y-2" aria-hidden="true">
      <span class="bg-muted ml-auto block h-3.5 w-20 animate-pulse rounded" />
      <span class="bg-muted block h-3 w-28 animate-pulse rounded" />
    </span>
    <span v-else class="shrink-0 text-right">
      <span class="block font-semibold tabular-nums">{{ formatMoney(paid) }}</span>
      <span
        v-if="split"
        class="text-muted-foreground flex items-center justify-end gap-3 text-xs whitespace-nowrap tabular-nums"
      >
        <span class="flex items-center gap-1.5">
          <span class="bg-loan-principal size-1.5 rounded-full" aria-hidden="true" />
          <span class="sr-only">{{ $t('loans.detail.overview.principal') }}</span>
          {{ formatMoney(split.principal) }}
        </span>
        <span class="flex items-center gap-1.5">
          <span class="bg-loan-interest size-1.5 rounded-full" aria-hidden="true" />
          <span class="sr-only">{{ $t('loans.detail.overview.interestAndCharges') }}</span>
          {{ formatMoney(split.other) }}
        </span>
      </span>
      <span v-else-if="canAddSplit" class="text-primary-text block text-sm font-semibold">
        {{ $t('loans.detail.activity.addSplit') }}
      </span>
    </span>
  </div>
</template>

<script setup lang="ts">
import AccountLogo from '@/components/common/account-logo.vue';
import { useOppositeTxRecord } from '@/composable/data-queries/opposite-tx-record';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { useAccountsStore } from '@/stores';
import type { TransactionModel } from '@bt/shared/types';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';

const props = defineProps<{ payment: TransactionModel; currencyCode: string }>();
const emit = defineEmits<{ open: [legs: { loanLeg: TransactionModel; cashLeg: TransactionModel | undefined }] }>();

const { format: formatDate } = useDateLocale();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { accountsRecord } = storeToRefs(useAccountsStore());

const formatMoney = (amount: number) => formatAmountByCurrencyCode({ amount, currencyCode: props.currencyCode });

const { data: cashLeg, isLoading: isCashLegLoading } = useOppositeTxRecord(() => props.payment);

const open = () => emit('open', { loanLeg: props.payment, cashLeg: cashLeg.value ?? undefined });

const cashAccount = computed(() => (cashLeg.value ? accountsRecord.value[cashLeg.value.accountId] : undefined));
const sameCurrencyCashLeg = computed(() =>
  cashLeg.value?.currencyCode === props.currencyCode ? cashLeg.value : undefined,
);

/** What left the cash account, in the loan's currency; a cross-currency payment only has its loan leg. */
const paid = computed(() => sameCurrencyCashLeg.value?.amount ?? props.payment.amount);

const split = computed(() => {
  if (!sameCurrencyCashLeg.value) return null;
  const other = sameCurrencyCashLeg.value.amount - props.payment.amount;
  return other > 0 ? { principal: props.payment.amount, other } : null;
});
const canAddSplit = computed(() => !!sameCurrencyCashLeg.value && !split.value);

const dateDisplay = computed(() => formatDate(new Date(props.payment.time), 'MMM d'));
</script>
