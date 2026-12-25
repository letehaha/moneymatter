<script setup lang="ts">
import ResponsiveHoverCard from '@/components/common/responsive-hover-card.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { Card } from '@/components/lib/ui/card';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { SLIDING_PILL_SURFACE, useSlidingIndicator } from '@/composable/use-sliding-indicator';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes/constants';
import { LayersIcon, PanelLeftIcon } from '@lucide/vue';
import { type Component, computed, provide, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';

import AccountGroupsList from './accounts-view/account-groups-list.vue';
import AccountsList from './accounts-view/accounts-list.vue';
import AccountsSkeleton from './accounts-view/accounts-skeleton.vue';
import GroupTotal from './accounts-view/group-total.vue';
import HideAmountsButton from './hide-amounts-button.vue';
import type { GroupBaseTotal } from './accounts-view/helpers/account-totals';
import { useActiveAccountGroups } from './accounts-view/helpers/use-active-account-groups';
import { useSidebarSectionTotals } from './accounts-view/helpers/use-sidebar-section-totals';
import LoansList from './accounts-view/loans-list.vue';
import PortfoliosList from './accounts-view/portfolios-list.vue';
import VenturesList from './accounts-view/ventures-list.vue';
import ManageSidebarButton from './manage-sidebar-button.vue';
import { DEFAULT_NAV_TREE } from './nav-tree';
import RailIconTrigger from './rail-icon-trigger.vue';
import ReviewNavBadge from './review-nav-badge.vue';
import { useSidebarCollapsed } from './use-sidebar-collapsed';
import { useSidebarNav } from './use-sidebar-nav';
import { SIDEBAR_SECTION_META, type SidebarSectionKey } from './use-sidebar-sections';
import UserMenu from './user-menu.vue';

// `nav-item-active` marks the item the sliding pill sits behind.
const railItemActive = 'nav-item-active hover:bg-transparent dark:hover:bg-hover';

const { t } = useI18n();
const route = useRoute();
const { isCollapsed } = useSidebarCollapsed();
const { navItems, isLayoutPending } = useSidebarNav();

const {
  accountGroups,
  isLoading,
  accountsWithoutGroups,
  vehicleAccounts,
  assetAccounts,
  baseCurrencyCode,
  bankAccountsTotal,
  bankVisible,
  sectionSummaries,
  visibleSections,
} = useSidebarSectionTotals();

// The account lists inject this context; group open state lives in a module-level localStorage ref
// inside the composable, so this instance and the docked sidebar's stay in sync.
provide('accountGroupsContext', useActiveAccountGroups(accountGroups));

const pillRef = ref<HTMLElement | null>(null);
const { indicator } = useSlidingIndicator({
  containerRef: computed(() => pillRef.value?.parentElement),
  activeSelector: '.nav-item-active',
  activeKey: () => route.name,
});

// One flyout at a time, closed on navigation so a clicked account doesn't leave it over the page.
const openFlyoutKey = ref<string | null>(null);
// Only the flyout that still holds the key may clear it. Moving between two icons opens the next
// one before the previous one's close delay elapses, and that late close would shut the new one.
const setFlyoutOpen = ({ key, open }: { key: string; open: boolean }) => {
  if (open) openFlyoutKey.value = key;
  else if (openFlyoutKey.value === key) openFlyoutKey.value = null;
};
watch(
  () => route.fullPath,
  () => {
    openFlyoutKey.value = null;
  },
);

const SECTION_ROUTES: Record<SidebarSectionKey, string> = {
  portfolios: ROUTES_NAMES.investments,
  ventures: ROUTES_NAMES.venture,
  vehicles: ROUTES_NAMES.accounts,
  assets: ROUTES_NAMES.accounts,
  loans: ROUTES_NAMES.loans,
};

interface RailSectionItem {
  key: 'bank' | SidebarSectionKey;
  routeName: string;
  icon: Component;
  label: string;
  loading: boolean;
  total?: GroupBaseTotal;
  count?: number;
}

const sectionItems = computed<RailSectionItem[]>(() => {
  const sections = visibleSections.value.map((key): RailSectionItem => {
    const { total, isTotalLoading = false, count } = sectionSummaries.value[key];
    return {
      key,
      routeName: SECTION_ROUTES[key],
      icon: SIDEBAR_SECTION_META[key].icon,
      label: t(SIDEBAR_SECTION_META[key].labelKey),
      loading: isLoading.value || isTotalLoading,
      total,
      count,
    };
  });
  if (!bankVisible.value) return sections;

  return [
    {
      key: 'bank',
      routeName: ROUTES_NAMES.accounts,
      icon: LayersIcon,
      label: t('sidebar.accountsView.bankAccounts'),
      loading: isLoading.value,
      total: bankAccountsTotal.value,
    },
    ...sections,
  ];
});
</script>

<template>
  <Card class="bg-background dark:bg-card flex h-full w-16 flex-col rounded-none">
    <div class="flex h-14 shrink-0 items-center justify-center">
      <img src="/img/logo.svg" alt="MoneyMatter" class="size-8" />
    </div>

    <div class="flex min-h-0 grow flex-col gap-3 px-3 pt-0 pb-3">
      <ScrollArea class="-mx-1 flex min-h-0 flex-col" viewport-class="min-h-0 px-1">
        <div class="grid gap-3">
          <nav class="relative isolate grid gap-0.5">
            <div ref="pillRef" v-bind="indicator" />
            <template v-if="isLayoutPending">
              <div v-for="{ id } in DEFAULT_NAV_TREE" :key="id" class="bg-muted/30 size-10 animate-pulse rounded-md" />
            </template>
            <template v-for="item in navItems" v-else :key="item.id">
              <ResponsiveHoverCard
                v-if="item.children"
                :open="openFlyoutKey === item.id"
                content-class-name="w-60"
                @update:open="setFlyoutOpen({ key: item.id, open: $event })"
              >
                <RailIconTrigger :to="{ name: item.routeName }" :aria-label="$t(item.labelKey)">
                  <ui-button variant="ghost" as="span" size="icon" :class="cn(item.isActive && railItemActive)">
                    <component :is="item.icon" :class="cn('size-4 shrink-0', item.isActive && 'text-primary-text')" />
                  </ui-button>
                </RailIconTrigger>

                <template #content>
                  <div class="grid gap-0.5">
                    <div class="text-muted-foreground px-3 pb-1 text-[11px] font-semibold tracking-wider uppercase">
                      {{ $t(item.labelKey) }}
                    </div>
                    <router-link v-for="child in item.children" :key="child.id" :to="{ name: child.routeName }">
                      <ui-button
                        variant="ghost"
                        as="span"
                        size="sm"
                        :class="
                          cn(
                            'w-full justify-start gap-2 border px-3',
                            child.isActive
                              ? [SLIDING_PILL_SURFACE, 'text-foreground hover:bg-card dark:hover:bg-secondary']
                              : 'border-transparent',
                          )
                        "
                      >
                        <component
                          :is="child.icon"
                          :class="['size-4 shrink-0', child.isActive && 'text-primary-text']"
                        />
                        <span>{{ $t(child.labelKey) }}</span>
                        <ReviewNavBadge v-if="child.id === 'review'" />
                      </ui-button>
                    </router-link>
                  </div>
                </template>
              </ResponsiveHoverCard>

              <DesktopOnlyTooltip v-else :content="$t(item.labelKey)" side="right">
                <router-link :to="{ name: item.routeName }">
                  <ui-button
                    variant="ghost"
                    as="span"
                    size="icon"
                    :aria-label="$t(item.labelKey)"
                    :class="cn(item.isActive && railItemActive)"
                  >
                    <component :is="item.icon" :class="cn('size-4 shrink-0', item.isActive && 'text-primary-text')" />
                  </ui-button>
                </router-link>
              </DesktopOnlyTooltip>
            </template>
          </nav>

          <div v-if="sectionItems.length" class="bg-border/50 h-px" />

          <div class="grid gap-0.5">
            <ResponsiveHoverCard
              v-for="section in sectionItems"
              :key="section.key"
              :open="openFlyoutKey === section.key"
              content-class-name="w-max min-w-72 max-w-96"
              @update:open="setFlyoutOpen({ key: section.key, open: $event })"
            >
              <RailIconTrigger :to="{ name: section.routeName }" :aria-label="section.label">
                <ui-button variant="ghost" as="span" size="icon">
                  <component :is="section.icon" class="text-muted-foreground size-4 shrink-0" />
                </ui-button>
              </RailIconTrigger>

              <template #content>
                <div class="grid grid-cols-[minmax(0,1fr)] gap-1">
                  <router-link
                    :to="{ name: section.routeName }"
                    class="hover:bg-hover flex items-center justify-between gap-2 rounded-md px-2 py-1.5"
                  >
                    <span class="text-sm font-medium">{{ section.label }}</span>
                    <GroupTotal
                      v-if="section.total && baseCurrencyCode"
                      tiny
                      :amount="section.total.total"
                      :currency-code="baseCurrencyCode"
                      :is-approx="section.total.isApprox"
                      :loading="section.loading"
                      emphasis
                    />
                    <span v-else-if="section.count !== undefined" class="text-muted-foreground text-sm tabular-nums">
                      {{ section.count }}
                    </span>
                  </router-link>

                  <div class="bg-border/50 h-px" />

                  <template v-if="section.key === 'bank'">
                    <AccountsSkeleton v-if="isLoading" />
                    <template v-else>
                      <AccountGroupsList :groups="accountGroups" />
                      <AccountsList :accounts="accountsWithoutGroups" />
                    </template>
                  </template>
                  <PortfoliosList v-else-if="section.key === 'portfolios'" />
                  <VenturesList v-else-if="section.key === 'ventures'" />
                  <AccountsList v-else-if="section.key === 'vehicles'" :accounts="vehicleAccounts" />
                  <AccountsList v-else-if="section.key === 'assets'" :accounts="assetAccounts" />
                  <LoansList v-else-if="section.key === 'loans'" />
                </div>
              </template>
            </ResponsiveHoverCard>
          </div>
        </div>
      </ScrollArea>

      <div class="mt-auto grid shrink-0 gap-1">
        <HideAmountsButton size="icon" side="right" />
        <ManageSidebarButton size="icon" side="right" />
        <DesktopOnlyTooltip :content="$t('sidebar.expand')" side="right">
          <ui-button variant="ghost" size="icon" :aria-label="$t('sidebar.expand')" @click="isCollapsed = false">
            <PanelLeftIcon class="size-4" />
          </ui-button>
        </DesktopOnlyTooltip>

        <UserMenu compact />
      </div>
    </div>
  </Card>
</template>
