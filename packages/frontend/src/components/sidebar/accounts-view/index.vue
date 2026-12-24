<script setup lang="ts">
import CreateAccountGroupDialog from '@/components/dialogs/account-groups/create-account-group-dialog.vue';
import CreateAccountDialog from '@/components/dialogs/create-account-dialog.vue';
import CreatePortfolioDialog from '@/components/dialogs/create-portfolio-dialog.vue';
import Button from '@/components/lib/ui/button/Button.vue';
import * as Popover from '@/components/lib/ui/popover';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { SCROLL_AREA_IDS } from '@/components/lib/ui/scroll-area/types';
import { waitForAnimationEnd } from '@/composable/wait-for-animation-end';
import { ROUTES_NAMES } from '@/routes/constants';
import { ChevronsUpDownIcon, LayersIcon, PlusIcon } from '@lucide/vue';
import { useLocalStorage } from '@vueuse/core';
import { computed, nextTick, provide, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import { useSidebarNavCollapse } from '../use-nav-collapse';
import { useSidebarNav } from '../use-sidebar-nav';
import { DEFAULT_SECTION_ORDER, SIDEBAR_SECTION_META } from '../use-sidebar-sections';
import AccountGroupsList from './account-groups-list.vue';
import AccountsList from './accounts-list.vue';
import AccountsSkeleton from './accounts-skeleton.vue';
import GroupTotal from './group-total.vue';
import { computeStickyOffsets } from './helpers/sticky-offsets';
import { useActiveAccountGroups } from './helpers/use-active-account-groups';
import { useSidebarSectionTotals } from './helpers/use-sidebar-section-totals';
import LoansList from './loans-list.vue';
import PortfoliosList from './portfolios-list.vue';
import SidebarCollapsibleSection from './sidebar-collapsible-section.vue';
import VenturesList from './ventures-list.vue';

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

const accountGroupsContext = useActiveAccountGroups(accountGroups);
provide('accountGroupsContext', accountGroupsContext);

const isPopoverOpen = ref(false);
const { isSectionOpen, collapseAll } = useSidebarNavCollapse();
const { navItems } = useSidebarNav();
const hasAnyOpen = computed(() => navItems.value.some(({ id, children }) => children && isSectionOpen({ id })));

const isBankAccountsOpen = useLocalStorage('sidebar:accounts-bank-open', true);
const openSections = reactive({
  portfolios: useLocalStorage('sidebar:accounts-portfolios-open', true),
  ventures: useLocalStorage('sidebar:accounts-ventures-open', true),
  vehicles: useLocalStorage('sidebar:accounts-cars-open', true),
  assets: useLocalStorage('sidebar:accounts-assets-open', true),
  loans: useLocalStorage('sidebar:accounts-loans-open', true),
});

// Bank is rendered with a plain `top-0` and no bottom, so its entry only counts as a section above.
const orderedVisibleSections = computed(() => [
  ...(bankVisible.value ? (['bank'] as const) : []),
  ...visibleSections.value,
]);

const stickyOffsets = computed(() =>
  computeStickyOffsets({ allKeys: ['bank', ...DEFAULT_SECTION_ORDER], visibleInOrder: orderedVisibleSections.value }),
);

const route = useRoute();
const isPortfolioRoute = computed(
  () => route.name === ROUTES_NAMES.portfolioDetail || route.name === ROUTES_NAMES.portfolioTransactionsImport,
);
watch(
  isPortfolioRoute,
  (val) => {
    if (val) openSections.portfolios = true;
  },
  { immediate: true },
);

const isVentureRoute = computed(
  () =>
    route.name === ROUTES_NAMES.venture ||
    route.name === ROUTES_NAMES.venturePlatformsList ||
    route.name === ROUTES_NAMES.ventureDealDetail,
);
watch(
  isVentureRoute,
  (val) => {
    if (val) openSections.ventures = true;
  },
  { immediate: true },
);

const isLoanRoute = computed(() => route.name === ROUTES_NAMES.loanDetail);
watch(
  isLoanRoute,
  (val) => {
    if (val) openSections.loans = true;
  },
  { immediate: true },
);

const scrollAreaRef = ref<InstanceType<typeof ScrollArea> | null>(null);

const scrollSectionIntoView = async (sectionEl: HTMLElement | undefined) => {
  if (!sectionEl) return;
  await nextTick();
  const viewport = scrollAreaRef.value?.viewportRef?.viewportElement;
  if (!viewport) return;
  const sectionRect = sectionEl.getBoundingClientRect();
  const viewportRect = viewport.getBoundingClientRect();
  const top = sectionRect.top - viewportRect.top + viewport.scrollTop;
  viewport.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
};

// When a section expands, wait for its open animation to settle, then bring its header into view.
const onSectionExpand = async ({ headerEl, wrapperEl }: { headerEl?: HTMLElement; wrapperEl?: HTMLElement }) => {
  await waitForAnimationEnd(wrapperEl, 'collapsible-down');
  await scrollSectionIntoView(headerEl);
};
</script>

<template>
  <div class="flex min-h-25 flex-1 flex-col gap-1.5 overflow-y-hidden">
    <div v-if="orderedVisibleSections.length" class="flex items-center justify-between px-1">
      <button
        type="button"
        class="text-muted-foreground -mx-1 flex items-center gap-1 rounded px-1 py-0.5 transition-colors"
        :class="hasAnyOpen ? 'cursor-pointer' : 'cursor-default'"
        :disabled="!hasAnyOpen"
        :aria-label="$t('sidebar.accountsView.collapseNavigation')"
        @click="collapseAll"
      >
        <span class="text-[11px] font-semibold tracking-wider uppercase">
          {{ $t('sidebar.accountsView.title') }}
        </span>
        <ChevronsUpDownIcon v-if="hasAnyOpen" class="size-3" />
      </button>

      <Popover.Popover :open="isPopoverOpen" @update:open="isPopoverOpen = $event">
        <Popover.PopoverTrigger as-child>
          <Button size="icon-sm" variant="secondary">
            <PlusIcon :class="['size-3.5 transition-transform', isPopoverOpen && '-rotate-45']" />
          </Button>
        </Popover.PopoverTrigger>
        <Popover.PopoverContent side="bottom" align="end">
          <div class="grid gap-2">
            <CreateAccountDialog @created="isPopoverOpen = false">
              <Button type="button" size="sm" variant="secondary">
                {{ $t('sidebar.accountsView.newAccount') }}
              </Button>
            </CreateAccountDialog>

            <CreateAccountGroupDialog @created="isPopoverOpen = false">
              <Button type="button" size="sm" variant="secondary">
                {{ $t('sidebar.accountsView.newAccountsGroup') }}
              </Button>
            </CreateAccountGroupDialog>

            <CreatePortfolioDialog @created="isPopoverOpen = false">
              <Button type="button" size="sm" variant="secondary">
                {{ $t('sidebar.accountsView.newPortfolio') }}
              </Button>
            </CreatePortfolioDialog>
          </div>
        </Popover.PopoverContent>
      </Popover.Popover>
    </div>

    <ScrollArea ref="scrollAreaRef" :scroll-area-id="SCROLL_AREA_IDS.sidebarAccounts" class="flex-1">
      <template v-if="isLoading">
        <AccountsSkeleton />
      </template>
      <template v-else>
        <router-link v-if="!bankVisible" :to="{ name: ROUTES_NAMES.accounts }" class="block p-1">
          <Button as="span" size="sm" variant="secondary" class="w-full">
            <PlusIcon class="size-4" />
            {{ $t('sidebar.accountsView.addAccounts') }}
          </Button>
        </router-link>

        <SidebarCollapsibleSection
          v-else
          v-model:open="isBankAccountsOpen"
          :icon="LayersIcon"
          :label="$t('sidebar.accountsView.bankAccounts')"
          top-class="top-0"
          @expand="onSectionExpand"
        >
          <template v-if="baseCurrencyCode" #trailing>
            <GroupTotal
              tiny
              :amount="bankAccountsTotal.total"
              :currency-code="baseCurrencyCode"
              :is-approx="bankAccountsTotal.isApprox"
              emphasis
            />
          </template>
          <AccountGroupsList :groups="accountGroups" />
          <AccountsList :accounts="accountsWithoutGroups" />
        </SidebarCollapsibleSection>

        <SidebarCollapsibleSection
          v-for="section in visibleSections"
          :key="section"
          v-model:open="openSections[section]"
          :icon="SIDEBAR_SECTION_META[section].icon"
          :label="$t(SIDEBAR_SECTION_META[section].labelKey)"
          :count="sectionSummaries[section].count"
          :top-class="stickyOffsets[section].top"
          :bottom-class="stickyOffsets[section].bottom"
          @expand="onSectionExpand"
        >
          <template v-if="baseCurrencyCode && sectionSummaries[section].total" #trailing>
            <GroupTotal
              tiny
              :amount="sectionSummaries[section].total.total"
              :currency-code="baseCurrencyCode"
              :is-approx="sectionSummaries[section].total.isApprox"
              :loading="sectionSummaries[section].isTotalLoading"
              emphasis
            />
          </template>
          <PortfoliosList v-if="section === 'portfolios'" />
          <VenturesList v-else-if="section === 'ventures'" />
          <AccountsList v-else-if="section === 'vehicles'" :accounts="vehicleAccounts" />
          <AccountsList v-else-if="section === 'assets'" :accounts="assetAccounts" />
          <LoansList v-else-if="section === 'loans'" />
        </SidebarCollapsibleSection>
      </template>
    </ScrollArea>
  </div>
</template>
