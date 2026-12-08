<template>
  <SettingsPage
    class="@container/sharing"
    :title="$t('settings.sharing.title')"
    :description="$t('settings.sharing.description')"
  >
    <HouseholdSection />
    <SharedWithMeSection />
  </SettingsPage>
</template>

<script setup lang="ts">
import SettingsPage from '@/pages/settings/components/settings-page.vue';

import HouseholdSection from './household-section.vue';
import SharedWithMeSection from './shared-with-me-section.vue';
</script>
