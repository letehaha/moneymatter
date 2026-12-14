<script setup lang="ts">
import { normalizeExternalUrl, validateOptionalExternalUrl } from '@/common/utils/external-url';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import ExternalUrlField from '@/components/fields/external-url-field.vue';
import { Button } from '@/components/lib/ui/button';
import { useNotificationCenter } from '@/components/notification-center';
import { extractApiErrorMessage, isApiErrorWithCode, isHandledByApiClient } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { useAccountsStore } from '@/stores';
import { API_ERROR_CODES, type AccountModel } from '@bt/shared/types';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{ account: AccountModel }>();
const isOpen = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const accountsStore = useAccountsStore();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();

const url = ref('');
const showError = ref(false);
const isSaving = ref(false);

const next = computed(() => normalizeExternalUrl({ value: url.value }));
const isSaveDisabled = computed(
  () =>
    validateOptionalExternalUrl({ value: url.value }) !== null ||
    next.value === normalizeExternalUrl({ value: props.account.externalUrl }) ||
    isSaving.value,
);

watch(isOpen, (open) => {
  if (!open) return;
  url.value = props.account.externalUrl ?? '';
  showError.value = false;
});

const save = async () => {
  showError.value = true;
  if (isSaveDisabled.value) return;
  isSaving.value = true;
  try {
    await accountsStore.editAccount({ id: props.account.id, externalUrl: next.value });
    isOpen.value = false;
    addSuccessNotification(t('pages.account.details.externalUrlUpdateSuccess'));
  } catch (error) {
    if (isHandledByApiClient({ error })) return;
    if (isApiErrorWithCode(error, API_ERROR_CODES.validationError)) {
      addErrorNotification(extractApiErrorMessage(error) || t('pages.account.details.externalUrlUpdateError'));
      return;
    }
    captureException({ error, context: { flow: 'asset-external-url', accountId: props.account.id } });
    addErrorNotification(t('pages.account.details.externalUrlUpdateError'));
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <ResponsiveDialog v-model:open="isOpen">
    <template #title>{{ $t('pages.account.details.editExternalUrl') }}</template>

    <form class="grid gap-4" @submit.prevent="save">
      <ExternalUrlField
        v-model="url"
        :label="$t('pages.account.details.externalUrl')"
        :placeholder="$t('pages.account.details.externalUrlPlaceholder')"
        :show-error="showError"
        :disabled="isSaving"
      />
      <Button type="submit" class="justify-self-end" :disabled="isSaveDisabled" :loading="isSaving">
        {{ $t('pages.account.details.save') }}
      </Button>
    </form>
  </ResponsiveDialog>
</template>
