<script setup lang="ts">
import { getSecurityLogoUrl, isCustomSecurity, type SecurityLogoSource } from '@/common/utils/security-logo-url';
import AsyncLogo from '@/components/common/async-logo.vue';
import BrandLogo from '@/components/common/brand-logo.vue';
import { toEntityLogoDisplayProps } from '@/components/common/logo-selection';
import { computed } from 'vue';

const props = defineProps<{ security: SecurityLogoSource }>();

const url = computed(() => getSecurityLogoUrl(props.security));
</script>

<template>
  <BrandLogo
    v-if="isCustomSecurity(security)"
    v-bind="toEntityLogoDisplayProps(security)"
    :name="security.name || security.symbol || ''"
    class="bg-card size-6 rounded-full"
  />
  <!-- Ring/circle only when there's an actual logo to frame. Without a URL,
       AsyncLogo also drops its bg-white, so the slot renders as empty space. -->
  <AsyncLogo v-else :url="url" :class="url ? 'ring-border/40 rounded-full ring-1' : ''" />
</template>
