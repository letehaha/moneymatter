<script setup lang="ts">
import { type CreateLoanPayload, type LoanApi, type UpdateLoanPayload } from '@/api/loans';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { NotificationType, useNotificationCenter } from '@/components/notification-center';
import { useUpdateLoan } from '@/composable/data-queries/loans';
import { ApiErrorResponseError, getApiErrorMessage } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';

import LoanForm from './loan-form.vue';

const FORM_ID = 'edit-loan-form';

const props = defineProps<{ open: boolean; loan: LoanApi }>();
const emit = defineEmits<{ 'update:open': [value: boolean] }>();

const { t } = useI18n();
const { addNotification } = useNotificationCenter();
const updateLoanMutation = useUpdateLoan();

const pendingPayload = ref<UpdateLoanPayload | null>(null);
const isApplyConfirmOpen = ref(false);

const handleSubmit = (payload: CreateLoanPayload | UpdateLoanPayload) => {
  const update = payload as UpdateLoanPayload;
  if (update.countPrincipalAsSpending !== undefined && props.loan.sameCurrencyPaymentsCount > 0) {
    pendingPayload.value = update;
    isApplyConfirmOpen.value = true;
    return;
  }
  save({ payload: update });
};

const resolvePending = ({ applyToExistingPayments }: { applyToExistingPayments: boolean }) => {
  isApplyConfirmOpen.value = false;
  if (!pendingPayload.value) return;
  save({ payload: { ...pendingPayload.value, applyToExistingPayments } });
  pendingPayload.value = null;
};

const save = async ({ payload }: { payload: UpdateLoanPayload }) => {
  try {
    await updateLoanMutation.mutateAsync({ id: props.loan.id, ...payload });
    addNotification({ text: t('forms.loan.notifications.updateSuccess'), type: NotificationType.success });
    emit('update:open', false);
  } catch (error) {
    // Surface the backend's validation message (e.g. out-of-range balance correction date) instead of a
    // blanket toast; falls back to the generic copy for non-conflict errors.
    addNotification({
      text: getApiErrorMessage({
        e: error,
        t,
        conflictKey: 'forms.loan.notifications.updateError',
        fallbackKey: 'forms.loan.notifications.updateError',
      }),
      type: NotificationType.error,
    });
    // Expected validation rejection is already shown above; only report unexpected failures to Sentry.
    if (!(error instanceof ApiErrorResponseError)) {
      captureException({ error, context: { source: 'editLoanDialog' } });
    }
  }
};
</script>

<template>
  <ResponsiveDialog :open="open" dialog-content-class="sm:max-w-2xl" @update:open="emit('update:open', $event)">
    <template #title>{{ $t('loans.dialog.editTitle') }}</template>
    <template #description>{{ $t('loans.dialog.editDescription') }}</template>

    <LoanForm
      mode="edit"
      :form-id="FORM_ID"
      :initial-loan="loan"
      :submitting="updateLoanMutation.isPending.value"
      @submit="handleSubmit"
    />

    <template #footer>
      <div class="flex justify-end gap-2">
        <UiButton
          type="button"
          variant="ghost"
          :disabled="updateLoanMutation.isPending.value"
          @click="emit('update:open', false)"
        >
          {{ $t('forms.loan.cancelButton') }}
        </UiButton>
        <UiButton type="submit" :form="FORM_ID" class="min-w-30" :disabled="updateLoanMutation.isPending.value">
          {{ updateLoanMutation.isPending.value ? $t('forms.loan.submitButtonLoading') : $t('forms.loan.saveButton') }}
        </UiButton>
      </div>
    </template>
  </ResponsiveDialog>

  <ResponsiveAlertDialog
    v-model:open="isApplyConfirmOpen"
    :confirm-label="
      $t('forms.loan.applyToPaymentsConfirm', { count: loan.sameCurrencyPaymentsCount }, loan.sameCurrencyPaymentsCount)
    "
    :cancel-label="$t('forms.loan.applyToPaymentsOnlyNew')"
    @confirm="resolvePending({ applyToExistingPayments: true })"
    @cancel="resolvePending({ applyToExistingPayments: false })"
  >
    <template #title>{{ $t('forms.loan.applyToPaymentsTitle') }}</template>
    <template #description>
      {{
        $t(
          'forms.loan.applyToPaymentsDescription',
          { count: loan.sameCurrencyPaymentsCount },
          loan.sameCurrencyPaymentsCount,
        )
      }}
    </template>
  </ResponsiveAlertDialog>
</template>
