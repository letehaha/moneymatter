<script setup lang="ts">
import CountBadge from '@/components/common/count-badge.vue';
import { useReviewSummary } from '@/composable/data-queries/review';
import { useIdleEnabled } from '@/composable/use-idle-enabled';

const { data: summary } = useReviewSummary({ enabled: useIdleEnabled() });
</script>

<template>
  <CountBadge v-if="summary?.total" :count="summary.total" class="ml-auto" />
</template>
