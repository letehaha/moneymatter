<script setup lang="ts">
import { fromValuationDatePayload, toValuationDatePayload } from '@/common/utils/valuation-dates';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import AssetPurchaseFields, { type AssetPurchaseForm } from '@/components/forms/asset-purchase-fields.vue';
import { Button } from '@/components/lib/ui/button';
import { useNotificationCenter } from '@/components/notification-center';
import { extractApiErrorMessage, isApiErrorWithCode, isHandledByApiClient } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { useAccountsStore } from '@/stores';
import { API_ERROR_CODES, type AccountModel } from '@bt/shared/types';
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{ account: AccountModel }>();
const isOpen = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const accountsStore = useAccountsStore();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();

const form = ref<AssetPurchaseForm>({ purchasePrice: null, otherPurchaseCosts: null, purchaseDate: undefined });
const isSaving = ref(false);

watch(isOpen, (open) => {
  if (!open) return;
  form.value = {
    purchasePrice: props.account.purchasePrice,
    otherPurchaseCosts: props.account.otherPurchaseCosts,
    purchaseDate: props.account.purchaseDate
      ? fromValuationDatePayload({ value: props.account.purchaseDate })
      : undefined,
  };
});

const save = async () => {
  isSaving.value = true;
  try {
    await accountsStore.editAccount({
      id: props.account.id,
      purchasePrice: form.value.purchasePrice,
      otherPurchaseCosts: form.value.otherPurchaseCosts,
      purchaseDate: form.value.purchaseDate ? toValuationDatePayload({ date: form.value.purchaseDate }) : null,
    });
    isOpen.value = false;
    addSuccessNotification(t('pages.account.asset.purchase.saveSuccess'));
  } catch (error) {
    if (isHandledByApiClient({ error })) return;
    if (isApiErrorWithCode(error, API_ERROR_CODES.validationError)) {
      addErrorNotification(extractApiErrorMessage(error) || t('pages.account.asset.purchase.saveError'));
      return;
    }
    captureException({ error, context: { flow: 'asset-purchase-edit', accountId: props.account.id } });
    addErrorNotification(t('pages.account.asset.purchase.saveError'));
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <ResponsiveDialog v-model:open="isOpen">
    <template #title>{{ $t('pages.account.asset.purchase.dialogTitle') }}</template>
    <template #description>{{ $t('forms.assetPurchase.subtitle') }}</template>

    <form id="edit-asset-purchase-form" @submit.prevent="save">
      <AssetPurchaseFields v-model="form" :currency-code="account.currencyCode" :disabled="isSaving" />
    </form>

    <template #footer>
      <div class="flex justify-end gap-2">
        <Button variant="ghost" :disabled="isSaving" @click="isOpen = false">{{ $t('common.actions.cancel') }}</Button>
        <Button type="submit" form="edit-asset-purchase-form" :disabled="isSaving" :loading="isSaving">
          {{ $t('common.actions.save') }}
        </Button>
      </div>
    </template>
  </ResponsiveDialog>
</template>
