<template>
  <PageWrapper class="flex min-h-full flex-col">
    <!-- Recovery method suggestion banner -->
    <RecoveryMethodBanner />

    <!-- Main period selector - floating on mobile, normal flow on desktop -->
    <div
      v-if="!hasNoAccounts"
      :class="
        cn([
          'bg-background/95 supports-backdrop-filter:bg-background/80 order-last -mx-6 mt-auto border-t py-2 backdrop-blur',
          'z-(--z-navbar)',
          'max-md:right-0 max-md:left-0',
          'sticky max-md:-bottom-px max-md:-mb-8 md:top-(--header-height)',
          'md:order-first md:-mx-6 md:-mt-1 md:mb-2 md:border-t-0 md:px-6 md:py-1',
          isScrolled &&
            'md:bg-card/95 md:supports-backdrop-filter:bg-card/95 dark:md:bg-background/95 dark:md:supports-backdrop-filter:bg-background/80 md:border-b dark:md:border-b-0',
        ])
      "
    >
      <div class="grid grid-cols-[1fr_auto_1fr] items-center">
        <div />
        <PeriodSelector v-model="currentPeriod" :payday="payday" />
        <DashboardCustomizePopover v-if="!isMobileView" class="justify-self-end" />
      </div>
    </div>

    <template v-if="hasNoAccounts">
      <DashboardOnboarding />
    </template>
    <template v-else>
      <DashboardCustomizePopover v-if="isMobileView" class="mb-4 justify-center" />

      <DashboardGrid class="max-md:mb-4" :current-period="currentPeriod" />
    </template>
  </PageWrapper>
</template>

<script lang="ts" setup>
import RecoveryMethodBanner from '@/components/banners/recovery-method-banner.vue';
import PageWrapper from '@/components/common/page-wrapper.vue';
import { SCROLL_AREA_IDS } from '@/components/lib/ui/scroll-area/types';
import DashboardOnboarding from '@/components/widgets/dashboard-onboarding.vue';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { useScrollAreaContainer } from '@/composable/scroll-area-container';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { getPayPeriod } from '@/composable/use-period-navigation';
import { cn } from '@/lib/utils';
import { useAccountsStore } from '@/stores';
import { useScroll } from '@vueuse/core';
import { isSameDay, parseISO } from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed, provide, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import DashboardCustomizePopover from './components/dashboard-customize-popover.vue';
import DashboardGrid from './components/dashboard-grid.vue';
import { DASHBOARD_LAYOUT_KEY, useDashboardLayout } from './composables/use-dashboard-layout';
import PeriodSelector from './components/period-selector.vue';
import { type Period } from './types';

const route = useRoute();

const accountsStore = useAccountsStore();
const { accounts, isAccountsFetched } = storeToRefs(accountsStore);
const hasNoAccounts = computed(() => isAccountsFetched.value && (accounts.value?.length ?? 0) === 0);

defineOptions({
  name: 'page-dashboard',
});

provide(DASHBOARD_LAYOUT_KEY, useDashboardLayout());

const isMobileView = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);

const scrollContainer = useScrollAreaContainer(SCROLL_AREA_IDS.dashboard);
const { y: scrollY } = useScroll(() => scrollContainer.value?.viewportElement ?? null);
const isScrolled = computed(() => scrollY.value > 0);

const { data: userSettings } = useUserSettings();
const payday = computed(() => userSettings.value?.payday ?? 1);

// Get initial period from URL or default to the current pay period
const getInitialPeriod = (): Period => {
  const { from, to } = route.query;
  if (from && to) {
    return {
      from: parseISO(from as string),
      to: parseISO(to as string),
    };
  }
  return getPayPeriod({ date: new Date(), payday: payday.value });
};

const currentPeriod = ref<Period>(getInitialPeriod());

// Settings can arrive after mount; move the period only if it is still the old default.
watch(payday, (newPayday, oldPayday) => {
  const oldDefault = getPayPeriod({ date: new Date(), payday: oldPayday });
  if (isSameDay(currentPeriod.value.from, oldDefault.from) && isSameDay(currentPeriod.value.to, oldDefault.to)) {
    currentPeriod.value = getPayPeriod({ date: new Date(), payday: newPayday });
  }
});
</script>
