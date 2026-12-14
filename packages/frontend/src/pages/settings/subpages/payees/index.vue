<template>
  <SettingsPage class="max-w-5xl" :title="$t('payees.title')" :description="$t('payees.subtitle')">
    <RouterTabs :items="tabs" />
    <router-view />
  </SettingsPage>
</template>

<script setup lang="ts">
import { RouterTabs, type RouterTabItem } from '@/components/lib/ui/router-tabs';
import SettingsPage from '@/pages/settings/components/settings-page.vue';
import { ROUTES_NAMES } from '@/routes';
import { SlidersHorizontalIcon, StoreIcon } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

defineOptions({ name: 'settings-payees' });

const { t } = useI18n();

const tabs = computed<RouterTabItem[]>(() => [
  {
    value: ROUTES_NAMES.settingsPayeesManage,
    label: t('payees.tabs.manage'),
    icon: StoreIcon,
  },
  {
    value: ROUTES_NAMES.settingsPayeesSettings,
    label: t('payees.tabs.settings'),
    icon: SlidersHorizontalIcon,
  },
]);
</script>
