<template>
  <SettingsSection :title="$t('settings.security.dangerZone')" content-class="border-destructive/50">
    <WipeDataSection />
    <DeleteAccountSection />
  </SettingsSection>
</template>

<script setup lang="ts">
import SettingsSection from '@/pages/settings/components/settings-section.vue';

import DeleteAccountSection from '../components/delete-account-section.vue';
import WipeDataSection from '../components/wipe-data-section.vue';

defineOptions({
  name: 'settings-security-danger',
});
</script>
