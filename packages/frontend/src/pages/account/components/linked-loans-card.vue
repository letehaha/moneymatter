<script setup lang="ts">
import { formatShare } from '@/common/utils/percentage';
import LoanLogo from '@/components/common/loan-logo.vue';
import { Button } from '@/components/lib/ui/button';
import { useFormatCurrency } from '@/composable';
import { useAccountAccess } from '@/composable/use-account-access';
import { useLoansSecuredBy } from '@/composable/use-loans-secured-by';
import { collateralSummary } from '@/pages/loans/utils/collateral-summary';
import { outstandingAmount } from '@/pages/loans/utils/outstanding-amount';
import { ROUTES_NAMES } from '@/routes';
import { ACCOUNT_STATUSES, type AccountModel } from '@bt/shared/types';
import { computed } from 'vue';
import { RouterLink } from 'vue-router';

const props = defineProps<{ account: AccountModel }>();

const { isOwner } = useAccountAccess(() => props.account);
const {
  loans: linkedLoans,
  isLoadingError,
  refetch,
} = useLoansSecuredBy({ accountId: () => props.account.id, enabled: isOwner });
// Archived loans are debts the user stopped tracking.
const loans = computed(() => linkedLoans.value.filter(({ status }) => status !== ACCOUNT_STATUSES.archived));
const { formatBaseCurrency } = useFormatCurrency();

const summary = computed(() => collateralSummary({ refValue: props.account.refCurrentBalance, loans: loans.value }));
</script>

<template>
  <section
    v-if="isOwner && (loans.length > 0 || isLoadingError)"
    class="bg-card @container/linked-loans rounded-2xl border p-5 shadow-xs"
    data-testid="linked-loans-card"
  >
    <h3 class="text-base font-semibold tracking-tight">{{ $t('pages.account.linkedLoans.title') }}</h3>

    <div v-if="loans.length === 0" class="mt-3 flex flex-wrap items-center justify-between gap-2">
      <p class="text-destructive-text text-sm">{{ $t('pages.account.linkedLoans.loadError') }}</p>
      <Button variant="outline" size="sm" @click="refetch()">{{ $t('common.actions.retry') }}</Button>
    </div>

    <template v-else>
      <dl
        class="mt-3 grid grid-cols-1 divide-y @md/linked-loans:grid-cols-3 @md/linked-loans:gap-3 @md/linked-loans:divide-y-0"
      >
        <div class="flex items-baseline justify-between gap-3 py-2 @md/linked-loans:block @md/linked-loans:py-0">
          <dt class="text-muted-foreground text-sm">{{ $t('pages.account.linkedLoans.equity') }}</dt>
          <dd class="text-lg font-semibold tabular-nums">{{ formatBaseCurrency(summary.equity) }}</dd>
        </div>
        <div class="flex items-baseline justify-between gap-3 py-2 @md/linked-loans:block @md/linked-loans:py-0">
          <dt class="text-muted-foreground text-sm">{{ $t('pages.account.linkedLoans.owed') }}</dt>
          <dd class="text-lg font-semibold tabular-nums">{{ formatBaseCurrency(summary.owed) }}</dd>
        </div>
        <div class="flex items-baseline justify-between gap-3 py-2 @md/linked-loans:block @md/linked-loans:py-0">
          <dt class="text-muted-foreground text-sm">{{ $t('pages.account.linkedLoans.loanToValue') }}</dt>
          <dd class="text-lg font-semibold tabular-nums">
            {{ formatShare({ fraction: summary.loanToValue }) }}
          </dd>
        </div>
      </dl>

      <ul class="mt-4 border-t pt-2">
        <li v-for="loan in loans" :key="loan.id">
          <RouterLink
            :to="{ name: ROUTES_NAMES.loanDetail, params: { id: loan.id } }"
            class="hover:bg-hover focus-visible:ring-ring -mx-2 flex items-center gap-3 rounded-lg px-2 py-2 focus-visible:ring-2 focus-visible:outline-hidden"
          >
            <LoanLogo :loan="loan" class="size-8" />
            <span class="min-w-0 flex-1 truncate">{{ loan.name }}</span>
            <span class="text-sm tabular-nums">
              {{ formatBaseCurrency(outstandingAmount({ balance: loan.refCurrentBalance })) }}
            </span>
          </RouterLink>
        </li>
      </ul>
    </template>
  </section>
</template>
