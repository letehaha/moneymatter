<template>
  <div :class="cn('flex flex-col items-center justify-center opacity-70', !isShort && 'min-h-[220px]')">
    <slot v-if="!isShort"></slot>
    <p class="mt-4 text-center text-sm">{{ t('dashboard.widgets.emptyState') }}</p>
  </div>
</template>

<script lang="ts" setup>
import { cn } from '@/lib/utils';
import { useI18n } from 'vue-i18n';

import { useDashboardWidgetSize } from '../dashboard-widget-context';

const { t } = useI18n();
const { isShort } = useDashboardWidgetSize();
</script>
