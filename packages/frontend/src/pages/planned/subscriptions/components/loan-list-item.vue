<script setup lang="ts">
import LoanLogo from '@/components/common/loan-logo.vue';
import { useFormatCurrency } from '@/composable/formatters';
import { maskAmountText } from '@/js/helpers/formatters';
import { ROUTES_NAMES } from '@/routes/constants';
import { useCategoriesStore } from '@/stores';
import { ChevronRightIcon } from '@lucide/vue';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import LinkedTransactionsBadge from './linked-transactions-badge.vue';
import SubscriptionTypeBadge from './subscription-type-badge.vue';
import type { LoanRow } from '../recurring-rows';
import { daysUntilDue } from '../subscription-due-status';
import { LOANS_FILTER } from '../utils';

const props = defineProps<{ row: LoanRow; now: Date }>();

const emit = defineEmits<{ select: [] }>();

const { t } = useI18n();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { categoriesMap } = storeToRefs(useCategoriesStore());

const category = computed(() => (props.row.categoryId ? categoriesMap.value[props.row.categoryId] : undefined));

const schedule = computed(() => {
  if (props.row.missing === 'plannedPayment') return t('planned.subscriptions.loans.noPlannedPayment');
  if (props.row.missing === 'paymentDay') return t('planned.subscriptions.loans.noPaymentDay');
  return t('planned.subscriptions.frequency.monthly');
});

const formattedAmount = computed(() => {
  const { expectedAmount, expectedCurrencyCode } = props.row;
  if (!expectedAmount || !expectedCurrencyCode) return null;
  return maskAmountText({
    text: formatAmountByCurrencyCode({ amount: expectedAmount, currencyCode: expectedCurrencyCode }),
  });
});

const daysLeft = computed(() =>
  props.row.nextDueDate ? daysUntilDue({ dueDate: props.row.nextDueDate, now: props.now }) : null,
);
</script>

<template>
  <!-- Same grid as subscription-list-item.vue, so the two kinds of rows line up. -->
  <div
    class="hover:bg-hover grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 transition-colors @[700px]:grid-cols-[minmax(0,1fr)_7rem_6.5rem_auto_2rem_auto] @[700px]:gap-x-4 @[700px]:gap-y-0"
    @click="emit('select')"
  >
    <div class="col-start-1 row-start-1 flex min-w-0 items-center gap-2.5">
      <LoanLogo :loan="row.loan" class="size-8 shrink-0" />
      <div class="min-w-0">
        <div class="flex min-w-0 items-center gap-2">
          <h3 class="min-w-0 truncate font-medium">
            <RouterLink :to="{ name: ROUTES_NAMES.loanDetail, params: { id: row.id } }" @click.stop>
              {{ row.name }}
            </RouterLink>
          </h3>
          <SubscriptionTypeBadge :type="LOANS_FILTER" class="shrink-0" />
        </div>
        <p class="text-muted-foreground mt-0.5 flex min-w-0 items-center gap-1.5 text-xs">
          <template v-if="category">
            <span class="inline-block size-2 shrink-0 rounded-full" :style="{ backgroundColor: category.color }" />
            <span class="truncate">{{ category.name }}</span>
            <span aria-hidden="true">&middot;</span>
          </template>
          <span class="whitespace-nowrap">{{ schedule }}</span>
        </p>
      </div>
    </div>

    <span
      v-if="formattedAmount"
      class="col-start-1 row-start-2 text-sm font-medium tabular-nums @[700px]:col-start-2 @[700px]:row-start-1 @[700px]:justify-self-end @[700px]:text-right"
    >
      {{ formattedAmount }}
    </span>

    <span
      v-if="daysLeft !== null"
      class="bg-success-text/10 text-success-text col-start-2 row-start-2 inline-flex items-center justify-self-end rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap @[700px]:col-start-3 @[700px]:row-start-1 @[700px]:justify-self-start"
    >
      {{ $t('planned.subscriptions.periods.inDays', { count: daysLeft }) }}
    </span>

    <div
      class="col-start-2 row-start-1 flex items-center justify-end gap-1 justify-self-end @[700px]:contents @sm:gap-2"
    >
      <div class="@[700px]:col-start-4 @[700px]:row-start-1">
        <LinkedTransactionsBadge :count="row.loan.paymentsCount" />
      </div>
      <span class="flex size-8 items-center justify-center @[700px]:col-start-6 @[700px]:row-start-1">
        <ChevronRightIcon class="text-muted-foreground size-4" />
      </span>
    </div>
  </div>
</template>
