<template>
  <SettingsPage class="@container/currencies max-w-4xl" :title="$t('settings.currencies.page.title')">
    <template #description>
      {{ $t('settings.currencies.page.description') }}
      <HowItWorksPopover />
    </template>

    <template #actions>
      <div data-setting-id="add-custom-currency" class="-m-1 rounded-lg p-1">
        <AddCustomCurrency />
      </div>
      <div data-setting-id="add-currency" class="-m-1 rounded-lg p-1">
        <AddNewCurrency />
      </div>
    </template>

    <CurrenciesList />
  </SettingsPage>
</template>

<script setup lang="ts">
import SettingsPage from '@/pages/settings/components/settings-page.vue';

import AddCustomCurrency from './add-custom-currency.vue';
import AddNewCurrency from './add-new-currency.vue';
import HowItWorksPopover from './how-it-works-popover.vue';
import CurrenciesList from './list.vue';
</script>
