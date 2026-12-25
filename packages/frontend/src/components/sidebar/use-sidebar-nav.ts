import { useUserSettings } from '@/composable/data-queries/user-settings';
import type { SidebarNavPageId } from '@bt/shared/types';
import { computed } from 'vue';
import { useRoute } from 'vue-router';

import { BOTTOM_NAV_TREE, buildNavItems, resolveNavTree } from './nav-tree';
import { useShownSidebarSettings } from './use-sidebar-editor';

declare module 'vue-router' {
  interface RouteMeta {
    /** Sidebar page this route highlights. Inherited from parent routes. */
    navItem?: SidebarNavPageId;
  }
}

export const useSidebarNav = () => {
  const route = useRoute();
  const { data: userSettings, isPending, failureCount, errorUpdateCount, isPaused } = useUserSettings();
  const shownSettings = useShownSidebarSettings();

  const isLayoutLoaded = computed(() => !!userSettings.value);
  // A failing or offline request shows the default menu at once: retries take seconds, and the user needs links.
  const isLayoutPending = computed(
    () => isPending.value && !failureCount.value && !errorUpdateCount.value && !isPaused.value,
  );

  const navItems = computed(() =>
    buildNavItems({
      tree: resolveNavTree({ layout: shownSettings.value?.sidebarNavLayout }),
      visibility: shownSettings.value?.sidebarNav,
      activePage: route.meta.navItem,
    }),
  );
  const bottomNavItems = computed(() => buildNavItems({ tree: BOTTOM_NAV_TREE, activePage: route.meta.navItem }));

  return { navItems, bottomNavItems, isLayoutLoaded, isLayoutPending };
};
