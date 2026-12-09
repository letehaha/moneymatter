<script setup lang="ts">
import LoanLogo from '@/components/common/loan-logo.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import FieldLabel from '@/components/fields/components/field-label.vue';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useLoans } from '@/composable/data-queries/loans';
import { toNumberOrNull } from '@/pages/loans/composables/use-loan-breakdown';
import type { AccountModel, TransactionModel } from '@bt/shared/types';
import { HandCoinsIcon, Undo2Icon, XIcon } from '@lucide/vue';
import { computed, ref, watch } from 'vue';

import { isLoanPaymentForm } from '../../helpers';
import type { LoanPaymentValues, UI_FORM_STRUCT } from '../../types';
import LoanPaymentEditor from './loan-payment-editor.vue';

const props = defineProps<{
  form: UI_FORM_STRUCT;
  /** Loans the payment can go to. */
  loanAccounts: AccountModel[];
  /** Loan leg of the saved pair, if any; credited back in the overpay check. */
  storedLoanLeg: TransactionModel | null;
  disabled?: boolean;
  principalError?: string;
  interestError?: string;
}>();

const emit = defineEmits<{ apply: [values: LoanPaymentValues]; remove: [] }>();

const pickValues = (): LoanPaymentValues => ({
  loanAccount: props.form.loanAccount,
  loanPrincipal: props.form.loanPrincipal,
  loanInterest: props.form.loanInterest,
  countPrincipalAsSpending: props.form.countPrincipalAsSpending,
});

const isLoanSet = computed(() => isLoanPaymentForm({ form: props.form }));
const { data: loansData } = useLoans();
const loan = computed(() => loansData.value?.find((item) => item.id === props.form.loanAccount?.id));
const amount = computed(() => toNumberOrNull({ value: props.form.amount }));

// A saved pair's loan can sit outside the offered list, and the picker must still show it.
const options = computed(() => {
  const current = props.form.loanAccount;
  if (!current || props.loanAccounts.some((item) => item.id === current.id)) return props.loanAccounts;
  return [current, ...props.loanAccounts];
});

const isOpen = ref(false);
const selectedLoanId = ref<string | null>(null);
const selectedLoan = computed(() => options.value.find((item) => item.id === selectedLoanId.value) ?? null);
const editorRef = ref<InstanceType<typeof LoanPaymentEditor> | null>(null);

const open = () => {
  selectedLoanId.value = props.form.loanAccount?.id ?? options.value[0]?.id ?? null;
  isOpen.value = true;
};
defineExpose({ open });

const appliedForSelected = computed(() =>
  props.form.loanAccount && props.form.loanAccount.id === selectedLoanId.value ? pickValues() : null,
);

const onApply = (values: LoanPaymentValues) => {
  emit('apply', values);
  isOpen.value = false;
};

const removedSnapshot = ref<LoanPaymentValues | null>(null);
const remove = () => {
  removedSnapshot.value = pickValues();
  emit('remove');
};
const undo = () => {
  if (removedSnapshot.value) emit('apply', removedSnapshot.value);
  removedSnapshot.value = null;
};
// The removed values were applied against the old source currency.
watch(
  () => props.form.account?.currencyCode,
  () => (removedSnapshot.value = null),
);
</script>

<template>
  <FieldLabel
    v-if="isLoanSet || form.isLoanLinkRemoved"
    :label="$t('dialogs.manageTransaction.loanPayment.cardLabel')"
    only-template
  >
    <div
      v-if="isLoanSet"
      data-test="loan-payment-card"
      class="border-input bg-input-background flex w-full min-w-0 items-center gap-2 rounded-md border py-1 pr-1 pl-2 text-sm"
    >
      <Button
        type="button"
        variant="ghost"
        class="h-auto min-w-0 flex-1 justify-start gap-2 p-0 text-left font-normal hover:bg-transparent"
        :disabled="disabled"
        @click="open"
      >
        <LoanLogo v-if="loan" :loan="loan" class="size-5" />
        <HandCoinsIcon v-else class="text-app-transfer-color size-4 shrink-0" />
        <span class="truncate">{{ form.loanAccount!.name }}</span>
      </Button>

      <DesktopOnlyTooltip :content="$t('dialogs.manageTransaction.loanPayment.removeLabel')">
        <Button
          type="button"
          variant="ghost-destructive"
          size="icon-sm"
          class="shrink-0"
          :disabled="disabled"
          :aria-label="$t('dialogs.manageTransaction.loanPayment.removeLabel')"
          @click.stop="remove"
        >
          <XIcon class="size-4" />
        </Button>
      </DesktopOnlyTooltip>
    </div>

    <div
      v-else
      data-test="loan-payment-removed"
      class="border-border text-muted-foreground flex items-center justify-between gap-2 rounded-md border border-dashed py-1.5 pr-1.5 pl-3 text-sm"
    >
      <span>{{ $t('dialogs.manageTransaction.loanPayment.removedText') }}</span>
      <Button v-if="removedSnapshot" type="button" variant="ghost" size="xs" :disabled="disabled" @click="undo">
        <Undo2Icon class="size-3.5" />
        {{ $t('dialogs.manageTransaction.loanPayment.undo') }}
      </Button>
    </div>

    <p v-if="isLoanSet && (principalError || interestError)" class="text-destructive-text mt-1 text-sm">
      {{ principalError || interestError }}
    </p>
  </FieldLabel>

  <ResponsiveDialog
    v-model:open="isOpen"
    custom-close
    dialog-content-class="max-h-[90dvh] max-w-md"
    drawer-content-class="max-h-[90dvh]"
  >
    <template #title>{{ $t('dialogs.manageTransaction.loanPayment.dialogTitle') }}</template>

    <LoanPaymentEditor
      v-if="isOpen && selectedLoan"
      ref="editorRef"
      :key="selectedLoan.id"
      :loan="selectedLoan"
      :loan-accounts="options"
      :amount="amount"
      :account="form.account"
      :time="form.time"
      :applied="appliedForSelected"
      :stored-loan-leg="storedLoanLeg"
      @update:loan="(loan) => (selectedLoanId = loan.id)"
      @apply="onApply"
    />

    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <Button variant="ghost" @click="isOpen = false">{{ $t('common.actions.cancel') }}</Button>
        <Button
          data-test="loan-payment-apply"
          :disabled="!editorRef || editorRef.isLoansPending || !editorRef.hasAmount"
          @click="editorRef?.apply()"
        >
          {{ $t('dialogs.manageTransaction.loanPayment.apply') }}
        </Button>
      </div>
    </template>
  </ResponsiveDialog>
</template>
