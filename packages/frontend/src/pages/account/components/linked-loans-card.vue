<script setup lang="ts">
import type { LoanApi } from '@/api/loans';
import { formatShare } from '@/common/utils/percentage';
import LoanLogo from '@/components/common/loan-logo.vue';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/common/dropdown-menu';
import { Button } from '@/components/lib/ui/button';
import { useNotificationCenter } from '@/components/notification-center';
import { useFormatCurrency } from '@/composable';
import { useUpdateLoan } from '@/composable/data-queries/loans';
import { useAccountAccess } from '@/composable/use-account-access';
import { useDateLocale } from '@/composable/use-date-locale';
import { useLoansSecuredBy } from '@/composable/use-loans-secured-by';
import { extractApiErrorMessage, isApiErrorWithCode, isHandledByApiClient } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { collateralSummary } from '@/common/utils/loan-collateral-summary';
import { outstandingAmount } from '@/common/utils/loan-outstanding-amount';
import { getNextMonthlyPayment } from '@/common/utils/loan-payment';
import { ROUTES_NAMES } from '@/routes';
import { API_ERROR_CODES, type AccountModel } from '@bt/shared/types';
import { ChevronDownIcon, ChevronRightIcon, LinkIcon, UnlinkIcon } from '@lucide/vue';
import { parseISO } from 'date-fns';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';

import LinkLoanDialog from './link-loan-dialog.vue';

const props = defineProps<{
  account: AccountModel;
  /** Hides the equity, owed and loan-to-value figures where the page already shows them. */
  hideSummary?: boolean;
  /** No card frame, for a parent that frames it. */
  bare?: boolean;
  /** Heading in place of "Loans". */
  title?: string;
  /** Adds each loan's rate, planned payment and payoff date. */
  showTerms?: boolean;
}>();

const { t } = useI18n();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const { isOwner } = useAccountAccess(() => props.account);
const { loans, isLoading, isLoadingError, refetch } = useLoansSecuredBy({
  accountId: () => props.account.id,
  enabled: isOwner,
  excludeArchived: true,
});
const { formatBaseCurrency, formatAmountByCurrencyCode, formatCompactLargeBaseCurrency } = useFormatCurrency();
const { format } = useDateLocale();
const updateLoan = useUpdateLoan();

const summary = computed(() => collateralSummary({ refValue: props.account.refCurrentBalance, loans: loans.value }));

const loanTerms = ({ loan }: { loan: LoanApi }) => {
  const monthly = getNextMonthlyPayment(loan);
  return [
    { labelKey: 'pages.account.linkedLoans.terms.rate', value: `${loan.loanDetails.interestRate.toFixed(2)}%` },
    {
      labelKey: 'pages.account.linkedLoans.terms.monthly',
      value: monthly === null ? '—' : formatAmountByCurrencyCode({ amount: monthly, currencyCode: loan.currencyCode }),
    },
    {
      labelKey: 'pages.account.linkedLoans.terms.payoff',
      value: loan.projection.payoffDate ? format(parseISO(loan.projection.payoffDate), 'MMM yyyy') : '—',
    },
  ];
};

const isLinkDialogOpen = ref(false);
const isUnlinkDialogOpen = ref(false);
// Kept after the dialog closes so its title doesn't blank out during the exit animation.
const loanToUnlink = ref<LoanApi | null>(null);
const askToUnlink = ({ loan }: { loan: LoanApi }) => {
  loanToUnlink.value = loan;
  isUnlinkDialogOpen.value = true;
};

const unlink = async () => {
  const loan = loanToUnlink.value;
  if (!loan) return;
  try {
    await updateLoan.mutateAsync({ id: loan.id, securedByAccountId: null });
    isUnlinkDialogOpen.value = false;
    addSuccessNotification(t('pages.account.linkedLoans.unlinkSuccess'));
  } catch (error) {
    if (isHandledByApiClient({ error })) return;
    if (isApiErrorWithCode(error, API_ERROR_CODES.validationError)) {
      addErrorNotification(extractApiErrorMessage(error) || t('pages.account.linkedLoans.unlinkError'));
      return;
    }
    captureException({ error, context: { flow: 'linked-loans', operation: 'unlink' } });
    addErrorNotification(t('pages.account.linkedLoans.unlinkError'));
  }
};
</script>

<template>
  <section
    v-if="isOwner"
    :class="['@container/linked-loans', !bare && 'bg-card rounded-2xl border p-5 shadow-xs']"
    data-testid="linked-loans-card"
  >
    <div class="mb-3 flex items-center justify-between gap-2">
      <h3 class="text-base font-semibold tracking-tight">{{ title ?? $t('pages.account.linkedLoans.title') }}</h3>
      <DropdownMenu v-if="loans.length > 0">
        <DropdownMenuTrigger as-child>
          <Button variant="outline" size="sm">
            {{ $t('pages.account.linkedLoans.manage') }}
            <ChevronDownIcon class="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem @select="isLinkDialogOpen = true">
            <LinkIcon class="size-4" />
            {{ $t('pages.account.linkedLoans.linkLoan') }}
          </DropdownMenuItem>
          <DropdownMenuItem
            v-for="loan in loans"
            :key="loan.id"
            class="text-destructive-text focus:bg-destructive-text/10 focus:text-destructive-text"
            @select="askToUnlink({ loan })"
          >
            <UnlinkIcon class="size-4" />
            <span class="max-w-40 truncate" :title="loan.name">
              {{ $t('pages.account.linkedLoans.unlinkLoan', { loan: loan.name }) }}
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button v-else-if="!isLoading && !isLoadingError" variant="outline" size="sm" @click="isLinkDialogOpen = true">
        <LinkIcon class="size-4" />
        {{ $t('pages.account.linkedLoans.linkLoan') }}
      </Button>
    </div>

    <slot />

    <div v-if="isLoading" class="bg-muted/30 h-12 animate-pulse rounded-lg"></div>

    <div v-else-if="isLoadingError" class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-destructive-text text-sm">{{ $t('pages.account.linkedLoans.loadError') }}</p>
      <Button variant="outline" size="sm" @click="refetch()">{{ $t('common.actions.retry') }}</Button>
    </div>

    <p v-else-if="loans.length === 0" class="text-muted-foreground text-sm">
      {{ $t('pages.account.linkedLoans.empty') }}
    </p>

    <template v-else>
      <dl
        v-if="!hideSummary"
        class="grid grid-cols-1 divide-y @md/linked-loans:grid-cols-3 @md/linked-loans:gap-3 @md/linked-loans:divide-y-0"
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

      <ul :class="['grid grid-cols-1', showTerms && 'gap-3', !hideSummary && 'mt-4 border-t pt-2']">
        <li v-for="loan in loans" :key="loan.id">
          <RouterLink
            :to="{ name: ROUTES_NAMES.loanDetail, params: { id: loan.id } }"
            class="hover:bg-hover focus-visible:ring-ring/25 -mx-2 flex items-center gap-3 rounded-lg px-2 py-2 focus-visible:ring-[3px] focus-visible:outline-hidden"
          >
            <LoanLogo :loan="loan" class="size-8" />
            <span class="min-w-0 flex-1">
              <span class="block truncate">{{ loan.name }}</span>
              <span v-if="loan.loanDetails.lenderName" class="text-muted-foreground block truncate text-xs">
                {{ loan.loanDetails.lenderName }}
              </span>
            </span>
            <span class="shrink-0 text-sm tabular-nums">
              {{ formatCompactLargeBaseCurrency({ amount: outstandingAmount({ balance: loan.refCurrentBalance }) }) }}
            </span>
            <ChevronRightIcon class="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
          </RouterLink>

          <dl v-if="showTerms" class="mt-1 grid grid-cols-3 gap-3 tabular-nums">
            <div v-for="term in loanTerms({ loan })" :key="term.labelKey" class="min-w-0">
              <dt class="text-muted-foreground text-xs">{{ $t(term.labelKey) }}</dt>
              <dd class="truncate text-sm font-medium">{{ term.value }}</dd>
            </div>
          </dl>
        </li>
      </ul>
    </template>

    <LinkLoanDialog v-model:open="isLinkDialogOpen" :account="account" />

    <ResponsiveAlertDialog
      v-model:open="isUnlinkDialogOpen"
      :confirm-label="$t('pages.account.linkedLoans.unlink')"
      confirm-variant="destructive"
      :confirm-disabled="updateLoan.isPending.value"
      @confirm="unlink"
    >
      <template #title>{{ $t('pages.account.linkedLoans.unlinkTitle', { loan: loanToUnlink?.name }) }}</template>
      <template #description>
        {{ $t('pages.account.linkedLoans.unlinkDescription', { asset: account.name }) }}
      </template>
    </ResponsiveAlertDialog>
  </section>
</template>
