<script setup lang="ts">
import BrandLogo from '@/components/common/brand-logo.vue';
import { toEntityLogoDisplayProps, toLogoSelection } from '@/components/common/logo-selection';
import { cn } from '@/lib/utils';
import { CALENDAR_EVENT_KINDS, type CalendarEvent } from '@bt/shared/types';
import { computed } from 'vue';

import { EVENT_KIND_STYLE } from '../calendar-events';

const props = defineProps<{ event: CalendarEvent }>();

const logo = computed(() => {
  const { event } = props;
  if (event.kind === CALENDAR_EVENT_KINDS.reminder || !toLogoSelection(event)) return null;
  return { name: event.name, ...toEntityLogoDisplayProps(event) };
});
const style = computed(() => EVENT_KIND_STYLE[props.event.kind]);
</script>

<template>
  <BrandLogo v-if="logo" v-bind="logo" class="shrink-0 rounded" />
  <component :is="style.glyph" v-else :class="cn('shrink-0', style.icon)" aria-hidden="true" />
</template>
