<script setup lang="ts">
import { type CreateLoanPayload, type UpdateLoanPayload } from '@/api/loans';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { NotificationType, useNotificationCenter } from '@/components/notification-center';
import { useCreateLoan } from '@/composable/data-queries/loans';
import { captureException } from '@/lib/sentry';
import { ROUTES_NAMES } from '@/routes';
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import LoanForm, { LOAN_FORM_STEPS } from './loan-form.vue';

const FORM_ID = 'create-loan-form';

const router = useRouter();
const { t } = useI18n();
const { addNotification } = useNotificationCenter();
const createLoanMutation = useCreateLoan();

const isOpen = ref(false);
const step = ref(1);
// The Back button turns into Cancel on step 1; a double click on Back must not close the dialog.
const BACK_COOLDOWN_MS = 500;
let backAt = 0;

watch(isOpen, (open) => {
  if (open) step.value = 1;
});

const goBack = () => {
  if (step.value > 1) {
    step.value -= 1;
    backAt = Date.now();
  } else if (Date.now() - backAt >= BACK_COOLDOWN_MS) {
    isOpen.value = false;
  }
};

const handleSubmit = async (payload: CreateLoanPayload | UpdateLoanPayload) => {
  try {
    const loan = await createLoanMutation.mutateAsync(payload as CreateLoanPayload);
    // Don't bother with closing dialog, navigating out will do it
    await router.push({ name: ROUTES_NAMES.loanDetail, params: { id: loan.id } });
    addNotification({ text: t('forms.loan.notifications.success'), type: NotificationType.success });
  } catch (error) {
    addNotification({ text: t('forms.loan.notifications.error'), type: NotificationType.error });
    captureException({ error, context: { source: 'createLoanDialog' } });
  }
};
</script>

<template>
  <ResponsiveDialog v-model:open="isOpen" dialog-content-class="sm:max-w-2xl">
    <template #trigger>
      <slot />
    </template>

    <template #title>{{ $t('loans.dialog.createTitle') }}</template>
    <template #description>{{ $t('loans.dialog.createDescription') }}</template>

    <LoanForm
      v-model:step="step"
      :form-id="FORM_ID"
      :submitting="createLoanMutation.isPending.value"
      @submit="handleSubmit"
    />

    <template #footer>
      <div class="flex justify-between gap-2 pt-4">
        <UiButton type="button" variant="ghost" :disabled="createLoanMutation.isPending.value" @click="goBack">
          {{ step > 1 ? $t('forms.loan.wizard.backButton') : $t('forms.loan.cancelButton') }}
        </UiButton>
        <UiButton type="submit" :form="FORM_ID" class="min-w-30" :disabled="createLoanMutation.isPending.value">
          <template v-if="step < LOAN_FORM_STEPS.length">{{ $t('forms.loan.wizard.continueButton') }}</template>
          <template v-else>
            {{
              createLoanMutation.isPending.value ? $t('forms.loan.submitButtonLoading') : $t('forms.loan.submitButton')
            }}
          </template>
        </UiButton>
      </div>
    </template>
  </ResponsiveDialog>
</template>
