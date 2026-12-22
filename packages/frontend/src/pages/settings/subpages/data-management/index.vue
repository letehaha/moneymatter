<template>
  <SettingsPage :title="$t('settings.dataManagement.title')" :description="$t('settings.dataManagement.description')">
    <RouterTabs :items="tabs" />
    <router-view />
  </SettingsPage>
</template>

<script setup lang="ts">
import { RouterTabs, type RouterTabItem } from '@/components/lib/ui/router-tabs';
import SettingsPage from '@/pages/settings/components/settings-page.vue';
import { ROUTES_NAMES } from '@/routes';
import { DownloadIcon, UploadIcon } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

defineOptions({
  name: 'settings-data-management',
});

const { t } = useI18n();

const tabs = computed<RouterTabItem[]>(() => [
  {
    value: ROUTES_NAMES.settingsDataManagementImport,
    label: t('settings.dataManagement.tabs.import'),
    icon: UploadIcon,
  },
  {
    value: ROUTES_NAMES.settingsDataManagementExport,
    label: t('settings.dataManagement.tabs.export'),
    icon: DownloadIcon,
  },
]);
</script>
