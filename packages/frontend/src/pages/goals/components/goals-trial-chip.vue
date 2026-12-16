<script setup lang="ts">
import { ROUTES_NAMES } from '@/routes/constants';
import { useUserStore } from '@/stores';

import { useGoalsAccess } from '../composables/use-goals-access';

const userStore = useUserStore();
const { trialDaysLeft } = useGoalsAccess();
</script>

<template>
  <span
    v-if="trialDaysLeft !== null"
    class="border-border text-muted-foreground inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs whitespace-nowrap"
  >
    {{ $t('goals.access.trialDaysLeft', trialDaysLeft) }}
    <RouterLink
      v-if="userStore.canSeeBilling"
      :to="{ name: ROUTES_NAMES.settingsPlanBilling }"
      class="text-primary-text hover:underline"
    >
      {{ $t('billing.seePlans') }}
    </RouterLink>
  </span>
</template>
