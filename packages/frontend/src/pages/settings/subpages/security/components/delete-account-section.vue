<script setup lang="ts">
import { deleteUserAccount } from '@/api/user';
import ClickToCopy from '@/components/common/click-to-copy.vue';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import SettingRow from '@/pages/settings/components/setting-row.vue';
import { Callout } from '@/components/lib/ui/callout';
import { useNotificationCenter } from '@/components/notification-center';
import { extractApiErrorMessage } from '@/js/errors';
import { ROUTES_NAMES } from '@/routes';
import { useAuthStore, useUserStore } from '@/stores';
import { EXTERNAL_URLS } from '@bt/shared/const/external-urls';
import { BILLING_PROVIDERS, isEntitledSubscription } from '@bt/shared/types';
import { Loader2Icon } from '@lucide/vue';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

const router = useRouter();
const authStore = useAuthStore();
const { user, entitlements } = storeToRefs(useUserStore());
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const { t } = useI18n();

const isDialogOpen = ref(false);
const confirmEmail = ref('');
const isDeleting = ref(false);

const hasEntitledAppStoreSubscription = computed(() =>
  Boolean(
    entitlements.value?.subscriptions.some(
      (sub) => sub.provider === BILLING_PROVIDERS.apple && isEntitledSubscription(sub),
    ),
  ),
);

const isDeleteDisabled = computed(() => confirmEmail.value !== user.value?.email || isDeleting.value);

const handleDeleteAccount = async () => {
  if (confirmEmail.value !== user.value?.email) return;

  isDeleting.value = true;
  try {
    await deleteUserAccount();
  } catch (error) {
    addErrorNotification(extractApiErrorMessage(error) || t('settings.security.deleteAccount.notifications.failed'));
    return;
  } finally {
    isDeleting.value = false;
  }

  addSuccessNotification(t('settings.security.deleteAccount.notifications.success'));
  await authStore.logout({ disablePush: true });
  router.push({ name: ROUTES_NAMES.signIn });
};

const handleOpenChange = (open: boolean) => {
  isDialogOpen.value = open;
  if (!open) confirmEmail.value = '';
};
</script>

<template>
  <SettingRow setting-id="delete-account" :label="$t('settings.security.deleteAccount.title')">
    <template #description>
      <i18n-t keypath="settings.security.deleteAccount.warningFull">
        <template #strong>
          <b>{{ $t('settings.security.deleteAccount.warningStrong') }}</b>
        </template>
      </i18n-t>
    </template>

    <Button
      variant="outline-destructive"
      size="sm"
      class="shrink-0"
      :disabled="isDeleting"
      @click="isDialogOpen = true"
    >
      <Loader2Icon v-if="isDeleting" class="size-4 animate-spin" />
      {{
        isDeleting
          ? $t('settings.security.deleteAccount.dialog.acceptButtonLoading')
          : $t('settings.security.deleteAccount.button')
      }}
    </Button>

    <ResponsiveAlertDialog
      :open="isDialogOpen"
      :confirm-disabled="isDeleteDisabled"
      confirm-variant="destructive"
      :confirm-label="
        isDeleting
          ? $t('settings.security.deleteAccount.dialog.acceptButtonLoading')
          : $t('settings.security.deleteAccount.dialog.acceptButton')
      "
      @update:open="handleOpenChange"
      @confirm="handleDeleteAccount"
    >
      <template #title>{{ $t('settings.security.deleteAccount.dialog.title') }}</template>
      <template #description>
        <div class="text-left">
          {{ $t('settings.security.deleteAccount.dialog.description') }}
          <ul class="mt-2 list-disc pl-5 text-sm">
            <li>{{ $t('settings.security.deleteAccount.dialog.dataList.accounts') }}</li>
            <li>{{ $t('settings.security.deleteAccount.dialog.dataList.categories') }}</li>
            <li>{{ $t('settings.security.deleteAccount.dialog.dataList.portfolios') }}</li>
            <li>{{ $t('settings.security.deleteAccount.dialog.dataList.settings') }}</li>
          </ul>
        </div>
      </template>

      <Callout v-if="hasEntitledAppStoreSubscription" class="mt-4 text-left">
        <i18n-t keypath="settings.security.deleteAccount.dialog.appStoreWarning" tag="p">
          <template #link>
            <a
              :href="EXTERNAL_URLS.appStoreSubscriptions"
              target="_blank"
              rel="noopener noreferrer"
              class="font-medium underline underline-offset-2 hover:no-underline"
            >
              {{ $t('settings.security.deleteAccount.dialog.appStoreWarningLink') }}
            </a>
          </template>
        </i18n-t>
      </Callout>

      <i18n-t
        keypath="settings.security.deleteAccount.dialog.confirmFull"
        tag="div"
        class="mt-4 mb-2 text-left text-sm"
      >
        <template #email>
          <ClickToCopy :value="user?.email ?? ''" />
        </template>
      </i18n-t>
      <InputField
        v-model="confirmEmail"
        :placeholder="$t('settings.security.deleteAccount.dialog.placeholder')"
        class="border-destructive focus-visible:outline-destructive"
      />
    </ResponsiveAlertDialog>
  </SettingRow>
</template>
