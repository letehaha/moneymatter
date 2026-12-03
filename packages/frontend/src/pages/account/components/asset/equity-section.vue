<script setup lang="ts">
import { formatShare } from '@/common/utils/percentage';
import { useFormatCurrency } from '@/composable';
import { useLoansSecuredBy } from '@/composable/use-loans-secured-by';
import { assetEquity } from '@/pages/loans/utils/collateral-summary';
import type { AccountModel } from '@bt/shared/types';
import { computed } from 'vue';

import LinkedLoansCard from '../linked-loans-card.vue';

const props = defineProps<{ account: AccountModel }>();

const { formatAccountAmount, formatBaseCurrency } = useFormatCurrency();

const { loans } = useLoansSecuredBy({ accountId: () => props.account.id, excludeArchived: true });

const equity = computed(() =>
  assetEquity({ value: props.account.currentBalance, refValue: props.account.refCurrentBalance, loans: loans.value }),
);

const formatAmount = ({ amount }: { amount: number }) => formatAccountAmount({ amount, account: props.account });
</script>

<template>
  <LinkedLoansCard
    :account="account"
    :title="equity && equity.owed !== null ? $t('pages.account.linkedLoans.equity') : undefined"
    hide-summary
    bare
    show-terms
  >
    <div v-if="equity && equity.owed === null" class="text-muted-foreground mb-4 text-sm tabular-nums">
      {{ $t('pages.account.asset.equity.owed', { amount: formatBaseCurrency(equity.refOwed) }) }}
    </div>
    <div v-else-if="equity" class="mb-4 grid gap-2.5">
      <div class="text-amount text-2xl">{{ formatAmount({ amount: equity.yours }) }}</div>
      <div class="grid gap-1.5">
        <div class="bg-muted h-1.5 overflow-hidden rounded-full" aria-hidden="true">
          <div class="bg-primary h-full rounded-full" :style="{ width: `${equity.yoursShare * 100}%` }" />
        </div>
        <div class="flex flex-wrap justify-between gap-x-4 text-sm tabular-nums">
          <span>
            {{ $t('pages.account.asset.equity.yoursShare', { pct: formatShare({ fraction: equity.yoursShare }) }) }}
          </span>
          <span class="text-muted-foreground">
            {{ $t('pages.account.asset.equity.owed', { amount: formatAmount({ amount: equity.owed }) }) }}
          </span>
        </div>
      </div>
    </div>
  </LinkedLoansCard>
</template>
