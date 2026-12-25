<script setup lang="ts">
import CurrencyAmount from '@/components/common/currency-amount.vue';
import { getTransactionRowDate } from '@/common/utils/valuation-dates';
import { getPaymentRowAmounts } from '@/components/dialogs/manage-transaction/utils/payment-legs';
import { TRANSACTION_TYPES, type TransactionModel } from '@bt/shared/types';
import { format } from 'date-fns';
import { computed } from 'vue';

const props = defineProps<{
  title: string;
  subtitle?: string | null;
  /** Adds its amount and date on the right. */
  tx?: TransactionModel;
  isLarge?: boolean;
}>();

const isExpense = computed(() => props.tx?.transactionType === TRANSACTION_TYPES.expense);
const amount = computed(() => {
  if (!props.tx) return 0;
  const value = getPaymentRowAmounts({ transaction: props.tx }).amount;
  return isExpense.value ? -value : value;
});
</script>

<template>
  <div class="flex min-w-0 flex-1 items-center gap-3 text-left text-sm font-normal">
    <span :class="['flex shrink-0 items-center justify-center', isLarge ? 'size-10' : 'size-8']">
      <slot name="icon" />
    </span>
    <div class="min-w-0 flex-1">
      <div :class="['truncate', isLarge ? 'text-lg/6 font-semibold' : 'font-medium']">{{ title }}</div>
      <div v-if="subtitle" class="text-muted-foreground truncate">{{ subtitle }}</div>
    </div>
    <div class="flex shrink-0 flex-col items-end gap-0.5">
      <div
        v-if="tx"
        :class="[
          'text-amount whitespace-nowrap',
          isLarge && 'text-lg/6',
          isExpense ? 'text-app-expense-color' : 'text-app-income-color',
        ]"
      >
        <CurrencyAmount :amount="amount" :owner="tx" />
      </div>
      <div class="text-muted-foreground flex flex-wrap justify-end gap-x-2">
        <slot name="meta" />
        <span v-if="tx && !$slots.icons">{{ format(getTransactionRowDate({ transaction: tx }), 'd MMM y') }}</span>
        <slot name="icons" />
      </div>
    </div>
  </div>
</template>
