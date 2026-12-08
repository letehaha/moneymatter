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
  </SettingsPage>
</template>

<script setup lang="ts">
import SettingsPage from '@/pages/settings/components/settings-page.vue';
import SettingsSection from '@/pages/settings/components/settings-section.vue';

import NotificationChannelRows from './notification-channel-rows.vue';
import UnrealizedLossAlertRows from './unrealized-loss-alert-rows.vue';
</script>
