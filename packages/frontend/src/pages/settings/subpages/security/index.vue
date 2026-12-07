<template>
  <SettingsPage :title="$t('settings.security.title')" :description="$t('settings.security.description')">
    <RouterTabs :items="tabs" />
    <router-view />
  </SettingsPage>
</template>

<script setup lang="ts">
import { RouterTabs, type RouterTabItem } from '@/components/lib/ui/router-tabs';
import SettingsPage from '@/pages/settings/components/settings-page.vue';
import { ROUTES_NAMES } from '@/routes';
import { DatabaseBackupIcon, KeyRoundIcon, LockIcon, MonitorSmartphoneIcon, TriangleAlertIcon } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

defineOptions({
  name: 'settings-security',
});

const { t } = useI18n();

const tabs = computed<RouterTabItem[]>(() => [
  {
    value: ROUTES_NAMES.settingsSecurityLoginMethods,
    label: t('settings.security.tabs.loginMethods'),
    icon: KeyRoundIcon,
  },
  {
    value: ROUTES_NAMES.settingsSecuritySessions,
    label: t('settings.security.tabs.activeSessions'),
    icon: MonitorSmartphoneIcon,
  },
  {
    value: ROUTES_NAMES.settingsSecurityPassword,
    label: t('settings.security.tabs.password'),
    icon: LockIcon,
  },
  {
    value: ROUTES_NAMES.settingsSecurityBackup,
    label: t('settings.security.tabs.backup'),
    icon: DatabaseBackupIcon,
  },
  {
    value: ROUTES_NAMES.settingsSecurityDanger,
    label: t('settings.security.tabs.dangerZone'),
    icon: TriangleAlertIcon,
    iconClass: 'text-destructive-text',
  },
]);
</script>
