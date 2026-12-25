<template>
  <DesktopOnlyTooltip :content="$t('review.waiting')">
    <ListChecksIcon role="img" :aria-label="$t('review.waiting')" class="text-warning-text size-4 shrink-0" />
  </DesktopOnlyTooltip>
</template>

<script setup lang="ts">
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { ListChecksIcon } from '@lucide/vue';
</script>
