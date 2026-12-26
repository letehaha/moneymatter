<template>
  <TwoFactorSection v-if="isAvailable" />
</template>

<script setup lang="ts">
import { ROUTES_NAMES } from '@/routes/constants';
import { watch } from 'vue';
import { useRouter } from 'vue-router';

import TwoFactorSection from '../components/two-factor-section.vue';
import { useTwoFactorStatus } from '../use-two-factor-status';

defineOptions({
  name: 'settings-security-two-factor',
});

const router = useRouter();
const { query, isAvailable } = useTwoFactorStatus();

watch(
  () => query.isSuccess.value && !query.isFetching.value && !isAvailable.value,
  (isUnavailable) => {
    if (isUnavailable) router.replace({ name: ROUTES_NAMES.settingsSecurityLoginMethods });
  },
  { immediate: true },
);
</script>
