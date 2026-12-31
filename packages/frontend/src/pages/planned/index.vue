<template>
  <div
    :class="
      cn(
        'flex flex-col p-4 md:px-6',
        isMobileView
          ? 'min-h-[calc(100dvh-var(--header-height)-var(--bottom-navbar-height))]'
          : 'min-h-[calc(100dvh-var(--header-height))]',
      )
    "
  >
    <!-- Back button -->
    <BackLink v-if="route.name === ROUTES_NAMES.plannedTrackerDetails" :to="{ name: ROUTES_NAMES.plannedTrackers }">
      {{ $t('planned.budgets.backToList') }}
    </BackLink>

    <router-view />
  </div>
</template>

<script setup lang="ts">
import BackLink from '@/components/common/back-link.vue';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes';
import { useRoute } from 'vue-router';

const route = useRoute();

const isMobileView = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile, {
  wait: 50,
});
</script>
