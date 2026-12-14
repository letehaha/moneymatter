<script setup lang="ts">
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { useNotificationCenter } from '@/components/notification-center';
import { extractApiErrorMessage, isApiErrorWithCode, isHandledByApiClient } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { useAccountsStore } from '@/stores';
import { API_ERROR_CODES, type AccountModel } from '@bt/shared/types';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const MIN_NAME_LENGTH = 2;

const props = defineProps<{ account: AccountModel }>();
const isOpen = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const accountsStore = useAccountsStore();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();

const name = ref('');
const isSaving = ref(false);
const canSave = computed(() => name.value.trim().length >= MIN_NAME_LENGTH && name.value.trim() !== props.account.name);

watch(isOpen, (open) => {
  if (open) name.value = props.account.name;
});

const save = async () => {
  if (!canSave.value) return;
  isSaving.value = true;
  try {
    await accountsStore.editAccount({ id: props.account.id, name: name.value.trim() });
    isOpen.value = false;
    addSuccessNotification(t('pages.account.header.updateSuccess'));
  } catch (error) {
    if (isHandledByApiClient({ error })) return;
    if (isApiErrorWithCode(error, API_ERROR_CODES.validationError)) {
      addErrorNotification(extractApiErrorMessage(error) || t('pages.account.header.updateError'));
      return;
    }
    captureException({ error, context: { flow: 'asset-rename', accountId: props.account.id } });
    addErrorNotification(t('pages.account.header.updateError'));
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <ResponsiveDialog v-model:open="isOpen">
    <template #title>{{ $t('pages.account.header.renameAccount') }}</template>

    <form class="grid gap-4" @submit.prevent="save">
      <InputField
        v-model="name"
        autofocus
        :disabled="isSaving"
        :label="$t('pages.account.header.nameLabel')"
        :placeholder="$t('pages.account.header.namePlaceholder')"
      />
      <Button type="submit" class="justify-self-end" :disabled="!canSave || isSaving" :loading="isSaving">
        {{ $t('pages.account.header.save') }}
      </Button>
    </form>
  </ResponsiveDialog>
</template>
