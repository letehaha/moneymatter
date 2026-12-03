<script setup lang="ts">
import type { LoanApi } from '@/api/loans';
import LoanLogo from '@/components/common/loan-logo.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { Label } from '@/components/lib/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/lib/ui/radio-group';
import { useNotificationCenter } from '@/components/notification-center';
import { useFormatCurrency } from '@/composable';
import { useLoans, useUpdateLoan } from '@/composable/data-queries/loans';
import { extractApiErrorMessage, isApiErrorWithCode, isHandledByApiClient } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { cn } from '@/lib/utils';
import { outstandingAmount } from '@/pages/loans/utils/outstanding-amount';
import { ROUTES_NAMES } from '@/routes';
import { useAccountsStore } from '@/stores';
import { ACCOUNT_STATUSES, API_ERROR_CODES, type AccountModel } from '@bt/shared/types';
import { storeToRefs } from 'pinia';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';

const props = defineProps<{ account: AccountModel }>();
const isOpen = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const { formatBaseCurrency } = useFormatCurrency();
const { accountsRecord } = storeToRefs(useAccountsStore());
const { data, isPending, isLoadingError, refetch } = useLoans();
const updateLoan = useUpdateLoan();

const loans = computed(() => (data.value ?? []).filter(({ status }) => status !== ACCOUNT_STATUSES.archived));
const selectedId = ref<string | null>(null);
const selected = computed(() => loans.value.find(({ id }) => id === selectedId.value));

watch(isOpen, (open) => {
  if (open) selectedId.value = null;
});

const securedAssetName = ({ loan }: { loan: LoanApi }) =>
  accountsRecord.value[loan.loanDetails.securedByAccountId!]?.name ?? '—';
const isLinkedHere = ({ loan }: { loan: LoanApi }) => loan.loanDetails.securedByAccountId === props.account.id;

const statusLine = ({ loan }: { loan: LoanApi }) => {
  if (!loan.loanDetails.securedByAccountId) return t('pages.account.linkedLoans.linkDialog.notLinked');
  if (isLinkedHere({ loan })) return t('pages.account.linkedLoans.linkDialog.linkedHere');
  return t('pages.account.linkedLoans.linkDialog.securesOther', { asset: securedAssetName({ loan }) });
};

const movesFrom = computed(() =>
  selected.value?.loanDetails.securedByAccountId && !isLinkedHere({ loan: selected.value })
    ? securedAssetName({ loan: selected.value })
    : null,
);

const link = async () => {
  if (!selected.value) return;
  try {
    await updateLoan.mutateAsync({ id: selected.value.id, securedByAccountId: props.account.id });
    isOpen.value = false;
    addSuccessNotification(t('pages.account.linkedLoans.linkDialog.success'));
  } catch (error) {
    if (isHandledByApiClient({ error })) return;
    if (isApiErrorWithCode(error, API_ERROR_CODES.validationError)) {
      addErrorNotification(extractApiErrorMessage(error) || t('pages.account.linkedLoans.linkDialog.error'));
      return;
    }
    captureException({ error, context: { flow: 'link-loan-dialog', operation: 'link' } });
    addErrorNotification(t('pages.account.linkedLoans.linkDialog.error'));
  }
};
</script>

<template>
  <ResponsiveDialog v-model:open="isOpen">
    <template #title>{{ $t('pages.account.linkedLoans.linkDialog.title', { asset: account.name }) }}</template>
    <template #description>{{ $t('pages.account.linkedLoans.linkDialog.description') }}</template>

    <div v-if="isPending" class="grid gap-2">
      <div v-for="index in 2" :key="index" class="bg-muted/30 h-15 animate-pulse rounded-lg"></div>
    </div>

    <div v-else-if="isLoadingError" class="flex flex-wrap items-center justify-between gap-2" role="alert">
      <p class="text-destructive-text text-sm">{{ $t('pages.account.linkedLoans.loadError') }}</p>
      <Button variant="outline" size="sm" @click="refetch()">{{ $t('common.actions.retry') }}</Button>
    </div>

    <p v-else-if="loans.length === 0" class="text-muted-foreground text-sm">
      {{ $t('pages.account.linkedLoans.linkDialog.noLoans') }}
    </p>

    <RadioGroup v-else v-model="selectedId" class="grid gap-2">
      <Label
        v-for="loan in loans"
        :key="loan.id"
        :class="
          cn(
            'flex cursor-pointer items-center gap-3 rounded-lg border p-3 font-normal',
            selectedId === loan.id && 'border-primary/40 bg-primary/5',
            isLinkedHere({ loan }) && 'cursor-not-allowed opacity-60',
          )
        "
      >
        <RadioGroupItem :value="loan.id" :disabled="isLinkedHere({ loan })" />
        <LoanLogo :loan="loan" class="size-8" />
        <span class="min-w-0 flex-1">
          <span class="block truncate">{{ loan.name }}</span>
          <span class="text-muted-foreground block truncate text-xs">{{ statusLine({ loan }) }}</span>
        </span>
        <span class="text-sm tabular-nums">
          {{ formatBaseCurrency(outstandingAmount({ balance: loan.refCurrentBalance })) }}
        </span>
      </Label>
    </RadioGroup>

    <p v-if="selected && movesFrom" class="text-muted-foreground mt-3 text-sm" role="status">
      {{ $t('pages.account.linkedLoans.linkDialog.moveNote', { loan: selected.name, asset: movesFrom }) }}
    </p>

    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-between gap-2">
        <Button as-child variant="outline">
          <RouterLink :to="{ name: ROUTES_NAMES.loans }">
            {{ $t('pages.account.linkedLoans.linkDialog.createLoan') }}
          </RouterLink>
        </Button>
        <div class="flex gap-2">
          <Button variant="ghost" :disabled="updateLoan.isPending.value" @click="isOpen = false">
            {{ $t('common.actions.cancel') }}
          </Button>
          <Button
            variant="secondary"
            :disabled="!selected || updateLoan.isPending.value"
            :loading="updateLoan.isPending.value"
            @click="link"
          >
            {{
              movesFrom
                ? $t('pages.account.linkedLoans.linkDialog.moveAndLink')
                : $t('pages.account.linkedLoans.linkDialog.link')
            }}
          </Button>
        </div>
      </div>
    </template>
  </ResponsiveDialog>
</template>
