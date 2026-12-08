<template>
  <SettingsPage :title="$t('settings.bankSync.title')" :description="$t('settings.bankSync.description')">
    <SettingsSection>
      <BankSyncRows />
    </SettingsSection>
  </SettingsPage>
</template>

<script setup lang="ts">
import SettingsPage from '@/pages/settings/components/settings-page.vue';
import SettingsSection from '@/pages/settings/components/settings-section.vue';

import BankSyncRows from './bank-sync-rows.vue';
</script>
