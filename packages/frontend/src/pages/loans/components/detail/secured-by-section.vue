<template>
  <RailSection
    :title="$t('loans.detail.rail.securedBy.title')"
    :folded="folded"
    :summary="securedBy?.name ?? (isAccountsFetched ? $t('common.transactions.record.hiddenAccount') : undefined)"
  >
    <RouterLink
      v-if="securedBy"
      :to="{ name: ROUTES_NAMES.account, params: { id: securedBy.id } }"
      class="hover:bg-hover -mx-2 flex items-center gap-3 rounded-xl px-2 py-1.5"
    >
      <AccountLogo :account="securedBy" class="size-8 shrink-0" />
      <span class="min-w-0 flex-1">
        <span class="block truncate font-medium">{{ securedBy.name }}</span>
        <span class="text-muted-foreground block truncate text-sm tabular-nums">{{ detailsLine }}</span>
      </span>
      <ChevronRightIcon class="text-muted-foreground size-4 shrink-0" />
    </RouterLink>
    <p v-else-if="isAccountsFetched" class="text-muted-foreground text-sm">
      {{ $t('common.transactions.record.hiddenAccount') }}
    </p>
  </RailSection>
</template>

<script setup lang="ts">
import type { LoanApi } from '@/api/loans';
import AccountLogo from '@/components/common/account-logo.vue';
import { useFormatCurrency } from '@/composable/formatters';
import { useLoans } from '@/composable/data-queries/loans';
import { ROUTES_NAMES } from '@/routes';
import { useAccountsStore } from '@/stores';
import { ChevronRightIcon } from '@lucide/vue';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';

import { assetEquity } from '@/common/utils/loan-collateral-summary';
import RailSection from './rail-section.vue';

const props = defineProps<{ loan: LoanApi; folded?: boolean }>();

const { t } = useI18n();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { accountsRecord, isAccountsFetched } = storeToRefs(useAccountsStore());
const loansQuery = useLoans();

const securedBy = computed(() => {
  const id = props.loan.loanDetails.securedByAccountId;
  return id ? accountsRecord.value[id] : undefined;
});

const detailsLine = computed(() => {
  const asset = securedBy.value;
  if (!asset) return '';
  const money = (amount: number) => formatAmountByCurrencyCode({ amount, currencyCode: asset.currencyCode });
  const valueLine = t('loans.detail.rail.securedBy.value', { amount: money(asset.currentBalance) });
  if (!loansQuery.data.value) return valueLine;
  const loans = loansQuery.data.value.filter((loan) => loan.loanDetails.securedByAccountId === asset.id);
  const equity = assetEquity({ value: asset.currentBalance, refValue: asset.refCurrentBalance, loans });
  if (!equity || equity.yours === null || equity.yoursShare === null) {
    return valueLine;
  }
  const ltv = `${Math.round((1 - equity.yoursShare) * 100)}%`;
  return `${t('loans.detail.rail.securedBy.equity', { amount: money(equity.yours) })} · ${t('loans.detail.rail.securedBy.ltv', { percent: ltv })}`;
});
</script>
