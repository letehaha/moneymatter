<template>
  <SettingsPage :title="$t('settings.notifications.title')" :description="$t('settings.notifications.description')">
    <SettingsSection>
      <NotificationChannelRows category="watchlistAlerts" />
      <div>
        <UnrealizedLossAlertRows />
        <NotificationChannelRows category="unrealizedLoss" />
      </div>
      <NotificationChannelRows category="subscriptionReminders" />
      <NotificationChannelRows category="invitations" />
      <NotificationChannelRows category="appUpdates" />
    </SettingsSection>

    <template v-if="isWebPushEnabled">
      <ThisDeviceCard />
      <PushDevicesCard />
    </template>
  </SettingsPage>
</template>

<script setup lang="ts">
import { useWebPush } from '@/composable/use-web-push';
import SettingsPage from '@/pages/settings/components/settings-page.vue';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import { computed, watch } from 'vue';

import PushDevicesCard from './components/push-devices-card.vue';
import ThisDeviceCard from './components/this-device-card.vue';
import NotificationChannelRows from './notification-channel-rows.vue';
import UnrealizedLossAlertRows from './unrealized-loss-alert-rows.vue';

const { config, prepare } = useWebPush();

const isWebPushEnabled = computed(() => config.value?.enabled === true);

watch(
  isWebPushEnabled,
  (enabled) => {
    // Registers the worker so the toggle's click can call `subscribe()` first; failures leave the toggle off.
    if (enabled) void prepare().catch(() => undefined);
  },
  { immediate: true },
);
</script>
