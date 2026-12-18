<script setup lang="ts">
import { type CreateLoanPayload, type LoanApi, type UpdateLoanPayload } from '@/api/loans';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { NotificationType, useNotificationCenter } from '@/components/notification-center';
import { useUpdateLoan } from '@/composable/data-queries/loans';
import { ApiErrorResponseError, getApiErrorMessage } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { useCategoriesStore, useUserStore } from '@/stores';
import { findFirstFormattedCategory } from '@/stores/categories/helpers';
import { storeToRefs } from 'pinia';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';

import LoanForm from './loan-form.vue';

const FORM_ID = 'edit-loan-form';

const props = defineProps<{ open: boolean; loan: LoanApi }>();
const emit = defineEmits<{ 'update:open': [value: boolean] }>();

const { t } = useI18n();
const { addNotification } = useNotificationCenter();
const updateLoanMutation = useUpdateLoan();

const { formattedCategories } = storeToRefs(useCategoriesStore());
const { user } = storeToRefs(useUserStore());

const pendingPayload = ref<UpdateLoanPayload | null>(null);
const isApplyConfirmOpen = ref(false);
const isRecategorizeConfirmOpen = ref(false);

const resolveEffectiveCategory = ({ loanDefaultId }: { loanDefaultId: string | null | undefined }) =>
  findFirstFormattedCategory({
    categories: formattedCategories.value,
    ids: [loanDefaultId, user.value?.defaultCategoryId],
  });
// Kept after the dialog closes so its text doesn't blank out while it animates away.
const recategorizeNames = ref({ from: '', to: '' });

const proceed = ({ payload }: { payload: UpdateLoanPayload }) => {
  pendingPayload.value = payload;
  if (
    payload.applyToExistingPayments === undefined &&
    payload.countPrincipalAsSpending !== undefined &&
    props.loan.sameCurrencyPaymentsCount > 0
  ) {
    isApplyConfirmOpen.value = true;
    return;
  }
  const from = resolveEffectiveCategory({ loanDefaultId: props.loan.loanDetails.defaultCategoryId });
  const to = resolveEffectiveCategory({ loanDefaultId: payload.defaultCategoryId });
  if (
    payload.recategorizePastPayments === undefined &&
    payload.defaultCategoryId !== undefined &&
    props.loan.defaultCategoryPaymentsCount > 0 &&
    from?.id !== to?.id
  ) {
    const unknown = t('common.labels.unknown');
    recategorizeNames.value = { from: from?.name ?? unknown, to: to?.name ?? unknown };
    isRecategorizeConfirmOpen.value = true;
    return;
  }
  pendingPayload.value = null;
  save({ payload });
};

const handleSubmit = (payload: CreateLoanPayload | UpdateLoanPayload) =>
  proceed({ payload: payload as UpdateLoanPayload });

const resolvePending = (answer: Pick<UpdateLoanPayload, 'applyToExistingPayments' | 'recategorizePastPayments'>) => {
  isApplyConfirmOpen.value = false;
  isRecategorizeConfirmOpen.value = false;
  if (!pendingPayload.value) return;
  proceed({ payload: { ...pendingPayload.value, ...answer } });
};

// Esc, overlay or swipe closes a confirm without an answer; answered ones are already closed here.
const abortPending = ({ open, wasOpen }: { open: boolean; wasOpen: boolean }) => {
  if (open || !wasOpen) return;
  isApplyConfirmOpen.value = false;
  isRecategorizeConfirmOpen.value = false;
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
    :open="isApplyConfirmOpen"
    :confirm-label="
      $t('forms.loan.applyToPaymentsConfirm', { count: loan.sameCurrencyPaymentsCount }, loan.sameCurrencyPaymentsCount)
    "
    :cancel-label="$t('forms.loan.applyToPaymentsOnlyNew')"
    @confirm="resolvePending({ applyToExistingPayments: true })"
    @cancel="resolvePending({ applyToExistingPayments: false })"
    @update:open="abortPending({ open: $event, wasOpen: isApplyConfirmOpen })"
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

  <ResponsiveAlertDialog
    :open="isRecategorizeConfirmOpen"
    :confirm-label="
      $t(
        'forms.loan.recategorizePaymentsConfirm',
        { count: loan.defaultCategoryPaymentsCount },
        loan.defaultCategoryPaymentsCount,
      )
    "
    :cancel-label="$t('forms.loan.recategorizePaymentsOnlyNew')"
    @confirm="resolvePending({ recategorizePastPayments: true })"
    @cancel="resolvePending({ recategorizePastPayments: false })"
    @update:open="abortPending({ open: $event, wasOpen: isRecategorizeConfirmOpen })"
  >
    <template #title>{{ $t('forms.loan.recategorizePaymentsTitle') }}</template>
    <template #description>
      {{
        $t(
          'forms.loan.recategorizePaymentsDescription',
          { count: loan.defaultCategoryPaymentsCount, ...recategorizeNames },
          loan.defaultCategoryPaymentsCount,
        )
      }}
    </template>
  </ResponsiveAlertDialog>
</template>
