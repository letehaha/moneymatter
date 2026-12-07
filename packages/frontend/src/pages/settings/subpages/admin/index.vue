<template>
  <SettingsPage :title="$t('settings.admin.title')" :description="$t('settings.admin.description')">
    <Tabs :model-value="activeTab" @update:model-value="onTabChange">
      <TabsList variant="underline">
        <TabsTrigger :value="TAB.investments">{{ $t('settings.admin.tabs.investments') }}</TabsTrigger>
        <TabsTrigger :value="TAB.notifications">{{ $t('settings.admin.tabs.notifications') }}</TabsTrigger>
      </TabsList>

      <TabsContent :value="TAB.investments" class="mt-6">
        <SettingsSection>
          <SettingRow
            :label="$t('settings.admin.priceSync.title')"
            :description="$t('settings.admin.priceSync.description')"
          >
            <Button size="sm" :disabled="isPriceSyncLoading" @click="triggerPriceSync">
              <span
                v-if="isPriceSyncLoading"
                class="size-4 animate-spin rounded-full border-2 border-white border-t-transparent"
              />
              {{
                isPriceSyncLoading
                  ? $t('settings.admin.priceSync.buttonLoading')
                  : $t('settings.admin.priceSync.button')
              }}
            </Button>
          </SettingRow>

          <SettingRow
            :label="$t('settings.admin.priceUpload.title')"
            :description="$t('settings.admin.priceUpload.description')"
          >
            <SecurityPriceUpload>
              <Button size="sm">{{ $t('settings.admin.priceUpload.button') }}</Button>
            </SecurityPriceUpload>
          </SettingRow>
        </SettingsSection>
      </TabsContent>

      <TabsContent :value="TAB.notifications" class="mt-6">
        <SettingsSection
          :title="$t('settings.admin.broadcast.title')"
          :description="$t('settings.admin.broadcast.description')"
        >
          <BroadcastNotificationForm />
        </SettingsSection>
      </TabsContent>
    </Tabs>
  </SettingsPage>
</template>

<script setup lang="ts">
import { triggerSecuritiesPriceSync } from '@/api/investments';
import Button from '@/components/lib/ui/button/Button.vue';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/lib/ui/tabs';
import { NotificationType, useNotificationCenter } from '@/components/notification-center';
import SettingRow from '@/pages/settings/components/setting-row.vue';
import SettingsPage from '@/pages/settings/components/settings-page.vue';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import { useUserStore } from '@/stores';
import { API_ERROR_CODES } from '@bt/shared/types';
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import BroadcastNotificationForm from './broadcast-notification-form.vue';
import SecurityPriceUpload from './security-price-upload.vue';

const TAB = { investments: 'investments', notifications: 'notifications' } as const;
type Tab = (typeof TAB)[keyof typeof TAB];
const TAB_VALUES = Object.values(TAB) as string[];

const userStore = useUserStore();
const route = useRoute();
const router = useRouter();

const activeTab = computed<Tab>(() =>
  TAB_VALUES.includes(String(route.query.tab)) ? (route.query.tab as Tab) : TAB.investments,
);
const onTabChange = (value: string | number) => {
  router.replace({ query: { ...route.query, tab: String(value) } });
};
const { addNotification } = useNotificationCenter();
const { t } = useI18n();

const isPriceSyncLoading = ref(false);
const showAccessDenied = ref(false);

const triggerPriceSync = async () => {
  isPriceSyncLoading.value = true;

  try {
    await triggerSecuritiesPriceSync();

    addNotification({
      id: 'price-sync-success',
      text: t('settings.admin.priceSync.notifications.success'),
      type: NotificationType.success,
    });
  } catch (error) {
    const errorData = (error as any)?.data;
    const errorMessage = (error as any)?.message || 'Failed to trigger price sync';

    if (errorData?.code === API_ERROR_CODES.tooManyRequests) {
      const retryAfter = errorData?.details?.retryAfter || 300; // Default 5 minutes
      const minutes = Math.ceil(retryAfter / 60);
      const time = retryAfter < 60 ? `${retryAfter} seconds` : `${minutes} minutes`;

      addNotification({
        id: 'price-sync-rate-limited',
        text: t('settings.admin.priceSync.notifications.rateLimited', { time }),
        type: NotificationType.warning,
      });
    }
    // Check if it's an admin access error
    else if (errorData?.code === 'unauthorized' || errorMessage.includes('Admin')) {
      showAccessDenied.value = true;
      addNotification({
        id: 'admin-access-denied',
        text: t('settings.admin.priceSync.notifications.adminRequired'),
        type: NotificationType.error,
      });
    } else {
      addNotification({
        id: 'price-sync-error',
        text: t('settings.admin.priceSync.notifications.failed'),
        type: NotificationType.error,
      });
    }
  } finally {
    isPriceSyncLoading.value = false;
  }
};

// Check admin access on mount
onMounted(() => {
  if (!userStore.user) {
    router.push('/sign-in');
  }
});
</script>
