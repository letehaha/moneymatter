<script setup lang="ts">
import UiButton from '@/components/lib/ui/button/Button.vue';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/lib/ui/collapsible';
import { useSlidingIndicator } from '@/composable/use-sliding-indicator';
import { ChevronRightIcon } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import { DEFAULT_NAV_TREE, type SidebarNavItem } from './nav-tree';
import ReviewNavBadge from './review-nav-badge.vue';
import { useSidebarNavCollapse } from './use-nav-collapse';
import { useSidebarNav } from './use-sidebar-nav';

const props = withDefaults(defineProps<{ bottomNav?: boolean }>(), { bottomNav: false });

const navItemBase = 'h-9 w-full gap-2 border px-3 touch:h-10';
const navChildBase = 'h-8 w-full justify-start gap-2 border px-3 touch:h-9';
const navItemIdle = 'border-transparent text-foreground dark:text-muted-foreground';
// `nav-item-active` carries no styles: it marks the item the sliding pill sits behind.
const navItemActive = 'nav-item-active border-transparent text-foreground hover:bg-transparent dark:hover:bg-hover';
// Idle and active classes never share an element: Button's fallthrough attrs re-apply the raw class list, so tailwind-merge can't settle conflicts between them.
const navItemState = ({ active, expanded = false }: { active: boolean; expanded?: boolean }) => {
  if (!active) return navItemIdle;
  return expanded ? 'border-transparent text-foreground' : navItemActive;
};
const navIconBase = 'size-4 shrink-0';
const navIconActive = 'text-primary-text';

const { isSectionOpen, setSectionOpen } = useSidebarNavCollapse();
const { navItems, bottomNavItems, isLayoutLoaded, isLayoutPending } = useSidebarNav();
const items = computed(() => (props.bottomNav ? bottomNavItems.value : navItems.value));

// An open section hands the highlight to its active child, but that child can be hidden by user settings.
const isChildHighlighted = ({ item }: { item: SidebarNavItem }) =>
  isSectionOpen({ id: item.id }) && !!item.children?.some((child) => child.isActive);

const activeSectionId = computed(() => items.value.find((item) => item.children && item.isActive)?.id);

const route = useRoute();
const pillRef = ref<HTMLElement | null>(null);
const { indicator } = useSlidingIndicator({
  containerRef: computed(() => pillRef.value?.parentElement),
  activeSelector: '.nav-item-active',
  // Opening or closing the section that holds the current page moves the pill between the parent and its child.
  activeKey: () => `${String(route.name)}|${!!activeSectionId.value && isSectionOpen({ id: activeSectionId.value })}`,
});

watch(
  // Until the user's layout loads, the page may look nested in a section it was moved out of.
  () => (isLayoutLoaded.value ? activeSectionId.value : undefined),
  (id) => {
    if (id) setSectionOpen({ id, open: true });
  },
  { immediate: true },
);
</script>

<template>
  <div ref="pillRef" v-bind="indicator" />

  <template v-if="!bottomNav && isLayoutPending">
    <div v-for="{ id } in DEFAULT_NAV_TREE" :key="id" class="bg-muted/30 touch:h-10 h-9 animate-pulse rounded-md" />
  </template>
  <template v-for="item in items" v-else :key="item.id">
    <Collapsible
      v-if="item.children"
      :open="isSectionOpen({ id: item.id })"
      @update:open="(open: boolean) => setSectionOpen({ id: item.id, open })"
    >
      <CollapsibleTrigger class="w-full">
        <ui-button
          variant="ghost"
          as="div"
          :class="[
            navItemBase,
            'justify-start',
            navItemState({ active: item.isActive, expanded: isChildHighlighted({ item }) }),
          ]"
          size="default"
        >
          <component :is="item.icon" :class="[navIconBase, item.isActive && navIconActive]" />
          <span>{{ $t(item.labelKey) }}</span>
          <ChevronRightIcon
            :class="[
              'ml-auto size-4 shrink-0 transition-transform duration-200',
              { 'rotate-90': isSectionOpen({ id: item.id }) },
            ]"
          />
        </ui-button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div class="border-border/40 mt-1 ml-2 grid gap-0.5 border-l pl-2">
          <router-link v-for="child in item.children" :key="child.id" :to="{ name: child.routeName }">
            <ui-button
              variant="ghost"
              as="span"
              :class="[navChildBase, navItemState({ active: child.isActive })]"
              size="sm"
            >
              <component :is="child.icon" :class="[navIconBase, child.isActive && navIconActive]" />
              <span>{{ $t(child.labelKey) }}</span>
              <ReviewNavBadge v-if="child.id === 'review'" />
            </ui-button>
          </router-link>
        </div>
      </CollapsibleContent>
    </Collapsible>

    <router-link v-else :to="{ name: item.routeName }">
      <ui-button
        variant="ghost"
        as="span"
        :class="[navItemBase, !bottomNav && 'justify-start', navItemState({ active: item.isActive })]"
        size="default"
      >
        <component :is="item.icon" :class="[navIconBase, item.isActive && navIconActive]" />
        <span :class="{ 'max-sm:hidden': bottomNav }">{{ $t(item.labelKey) }}</span>
        <ReviewNavBadge v-if="item.id === 'review'" />
      </ui-button>
    </router-link>
  </template>
</template>
