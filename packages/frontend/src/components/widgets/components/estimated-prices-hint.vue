<script setup lang="ts">
import ResponsiveTooltip from '@/components/common/responsive-tooltip.vue';
import { TriangleAlertIcon } from '@lucide/vue';
</script>

<template>
  <ResponsiveTooltip
    :content="$t('dashboard.widgets.estimatedPrices')"
    content-class-name="max-w-56"
    :delay-duration="100"
  >
    <TriangleAlertIcon
      tabindex="0"
      class="text-warning-text focus-visible:ring-ring/25 size-4 shrink-0 cursor-help rounded-full focus:outline-none focus-visible:ring-[3px]"
      role="img"
      :aria-label="$t('dashboard.widgets.estimatedPrices')"
      data-testid="estimated-prices-hint"
    />
  </ResponsiveTooltip>
</template>
