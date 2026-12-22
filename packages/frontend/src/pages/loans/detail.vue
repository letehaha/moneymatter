<template>
  <PageWrapper>
    <div ref="pageRef" class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex min-w-0 items-center gap-3">
          <DesktopOnlyTooltip :content="$t('loans.detail.backToList')">
            <UiButton
              variant="ghost"
              size="icon-sm"
              class="-ml-2 shrink-0"
              :aria-label="$t('loans.detail.backToList')"
              @click="goBack"
            >
              <ChevronLeftIcon class="size-4" />
            </UiButton>
          </DesktopOnlyTooltip>
          <template v-if="loan">
            <AccountLogoPicker :account-id="loan.id" class="size-10" />
            <div class="min-w-0">
              <h1 class="truncate text-xl font-semibold">{{ loan.name }}</h1>
              <div class="text-muted-foreground truncate text-sm">{{ subtitle }}</div>
            </div>
          </template>
        </div>
        <div v-if="loan" class="flex items-center gap-2">
          <RecordPaymentButton v-if="!isPaidOff" :loan="loan" />
          <LoanActionsMenu ref="actionsMenu" :loan="loan" />
        </div>
      </div>

      <div v-if="loanQuery.isLoading.value" :class="cn('grid gap-4', hasRail && 'grid-cols-[minmax(0,1fr)_22rem]')">
        <Card v-for="i in 2" :key="i">
          <CardHeader>
            <div class="bg-muted h-5 w-32 animate-pulse rounded" />
          </CardHeader>
          <CardContent class="space-y-3">
            <div class="bg-muted h-8 w-40 animate-pulse rounded" />
            <div class="bg-muted h-3 w-full animate-pulse rounded" />
            <div class="bg-muted h-3 w-2/3 animate-pulse rounded" />
          </CardContent>
        </Card>
      </div>

      <div v-else-if="!loan" class="py-12 text-center">
        <div class="text-destructive-text mb-4">{{ $t('loans.detail.loadError') }}</div>
        <UiButton @click="loanQuery.refetch()">{{ $t('loans.tryAgain') }}</UiButton>
      </div>

      <template v-else>
        <ArchivedBanner v-if="isArchived" :loan="loan" />

        <div :class="cn('grid items-start gap-4', hasRail && 'grid-cols-[minmax(0,1fr)_22rem]')">
          <div class="flex min-w-0 flex-col gap-4">
            <LoanOverviewCard :loan="loan" />

            <section v-if="!hasRail" class="bg-card overflow-hidden rounded-2xl border shadow-xs">
              <template v-if="!isPaidOff">
                <NextPaymentSection :loan="loan" folded @edit="openEdit" />
                <PayoffSection :loan="loan" folded />
              </template>
              <LoanTermsSection :loan="loan" folded @edit="openEdit" />
              <SecuredBySection v-if="loan.loanDetails.securedByAccountId" :loan="loan" folded />
            </section>

            <section class="bg-card rounded-2xl border shadow-xs">
              <Tabs v-model="activeTab">
                <div class="bg-card sticky top-(--app-header-height) z-20 rounded-t-2xl">
                  <TabsList variant="underline" class="px-5">
                    <TabsTrigger value="activity">{{ $t('loans.detail.tabs.activity') }}</TabsTrigger>
                    <TabsTrigger v-if="!isPaidOff" value="payoff">{{ $t('loans.detail.tabs.payoffPlan') }}</TabsTrigger>
                    <TabsTrigger value="history">{{ $t('loans.detail.tabs.history') }}</TabsTrigger>
                  </TabsList>
                  <div
                    v-if="activeTab === 'activity'"
                    class="@container/activity-filters flex items-center gap-2 border-b px-5 py-3"
                  >
                    <Tabs v-if="hasActivity" v-model="activityFilter">
                      <TabsList :aria-label="$t('loans.detail.activity.filterLabel')">
                        <TabsTrigger v-for="option in visibleActivityFilters" :key="option" :value="option">
                          {{ $t(`loans.detail.activity.filters.${option}`) }}
                        </TabsTrigger>
                      </TabsList>
                    </Tabs>
                    <UiButton
                      variant="outline"
                      size="sm"
                      class="ml-auto"
                      :aria-label="$t('loans.detail.activity.linkPayments')"
                      @click="openLinkPayments"
                    >
                      <LinkIcon class="size-4" />
                      <span class="hidden @md/activity-filters:inline">{{
                        $t('loans.detail.activity.linkPayments')
                      }}</span>
                    </UiButton>
                  </div>
                </div>
                <div v-if="activeTab === 'activity' && showMissingPaymentsNotice" class="px-5 pt-4">
                  <Callout variant="info">
                    <div class="font-medium">{{ $t('loans.detail.missingPayments.title') }}</div>
                    <p class="mt-1">
                      {{
                        $t('loans.detail.missingPayments.description', {
                          start: formatDate(parseISO(loan.loanDetails.startDate), 'MMMM yyyy'),
                          first: formatDate(parseISO(loan.firstPaymentAt!), 'MMM yyyy'),
                        })
                      }}
                    </p>
                    <div class="mt-3 flex gap-2">
                      <UiButton size="sm" @click="openLinkPayments">
                        {{ $t('loans.detail.missingPayments.link') }}
                      </UiButton>
                      <UiButton size="sm" variant="ghost" @click="dismissMissingPaymentsNotice">
                        {{ $t('loans.detail.missingPayments.notNow') }}
                      </UiButton>
                    </div>
                  </Callout>
                </div>
                <TabsContent value="activity" class="mt-0 px-3 pb-3">
                  <LoanActivity :loan="loan" :filter="activityFilter" />
                </TabsContent>
                <TabsContent v-if="!isPaidOff" value="payoff" class="mt-0 p-5">
                  <PayoffProjectionChart :loan="loan" />
                </TabsContent>
                <TabsContent value="history" class="mt-0 p-5">
                  <LoanHistory
                    v-model:period="historyPeriod"
                    v-model:view="historyView"
                    :loan="loan"
                    @review-unsplit="reviewUnsplit"
                    @link-payments="openLinkPayments"
                  />
                </TabsContent>
              </Tabs>
            </section>
          </div>

          <div v-if="hasRail" ref="railRef" class="sticky flex flex-col gap-4 self-start" :style="{ top: railTop }">
            <template v-if="!isPaidOff">
              <NextPaymentSection :loan="loan" @edit="openEdit" />
              <PayoffSection :loan="loan" />
            </template>
            <LoanTermsSection :loan="loan" @edit="openEdit" />
            <SecuredBySection v-if="loan.loanDetails.securedByAccountId" :loan="loan" />
          </div>
        </div>
      </template>
    </div>
  </PageWrapper>
</template>

<script setup lang="ts">
import PageWrapper from '@/components/common/page-wrapper.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { Callout } from '@/components/lib/ui/callout';
import { Card, CardContent, CardHeader } from '@/components/lib/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/lib/ui/tabs';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useLoanById, useLoanPaymentSplits } from '@/composable/data-queries/loans';
import { useDateLocale } from '@/composable/use-date-locale';
import type { Period } from '@/composable/use-period-navigation';
import { cn } from '@/lib/utils';
import AccountLogoPicker from '@/pages/account/components/account-logo-picker.vue';
import { ROUTES_NAMES } from '@/routes';
import { ACCOUNT_STATUSES } from '@bt/shared/types';
import { ChevronLeftIcon, LinkIcon } from '@lucide/vue';
import { useElementSize, useLocalStorage } from '@vueuse/core';
import { parseISO } from 'date-fns';
import { computed, ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import ArchivedBanner from './components/archived-banner.vue';
import LoanHistory from './components/detail/history/loan-history.vue';
import LoanActivity from './components/detail/loan-activity.vue';
import LoanOverviewCard from './components/detail/loan-overview-card.vue';
import LoanTermsSection from './components/detail/loan-terms-section.vue';
import NextPaymentSection from './components/detail/next-payment-section.vue';
import PayoffSection from './components/detail/payoff-section.vue';
import SecuredBySection from './components/detail/secured-by-section.vue';
import LoanActionsMenu from './components/loan-actions-menu.vue';
import PayoffProjectionChart from './components/payoff-projection-chart.vue';
import RecordPaymentButton from './components/record-payment-button.vue';
import { ACTIVITY_FILTERS, type ActivityFilter } from './utils/activity-timeline';
import { looksLikeMissingPayments } from './utils/missing-payments';
import { DEFAULT_HISTORY_MONTHS, lastMonthsPeriod } from './utils/split-history-buckets';

// The main column's ~35rem, the 22rem sidebar and the gap between them.
const RAIL_MIN_PAGE_WIDTH_PX = 940;

const actionsMenu = useTemplateRef<InstanceType<typeof LoanActionsMenu>>('actionsMenu');

const route = useRoute();
const router = useRouter();
const { t } = useI18n();

const loanId = computed(() => route.params.id as string);
const loanQuery = useLoanById({ id: loanId });
const loan = computed(() => loanQuery.data.value ?? null);

const isPaidOff = computed(() => loan.value?.projection.isPaidOff ?? false);
const isArchived = computed(() => loan.value?.status === ACCOUNT_STATUSES.archived);

const subtitle = computed(() => {
  if (!loan.value) return '';
  const { loanType, lenderName } = loan.value.loanDetails;
  return [t(`loans.types.${loanType}`), lenderName, loan.value.currencyCode].filter(Boolean).join(' · ');
});

const activeTab = ref<'activity' | 'payoff' | 'history'>('activity');
watch(isPaidOff, (paidOff) => {
  if (paidOff && activeTab.value === 'payoff') activeTab.value = 'activity';
});
const activityFilter = ref<ActivityFilter>('all');

const splitsQuery = useLoanPaymentSplits({ loanId });
const hasUnsplitPayments = computed(() =>
  (splitsQuery.data.value ?? []).some((split) => split.status === 'missing_interest' || split.status === 'not_split'),
);
const visibleActivityFilters = computed(() =>
  ACTIVITY_FILTERS.filter(
    (filter) => filter !== 'notSplit' || hasUnsplitPayments.value || activityFilter.value === 'notSplit',
  ),
);
// Kept here: the History tab unmounts while another tab is open.
const historyPeriod = ref<Period>(lastMonthsPeriod({ count: DEFAULT_HISTORY_MONTHS }));
const historyView = ref<'bars' | 'trends'>('bars');
const reviewUnsplit = () => {
  activityFilter.value = 'notSplit';
  activeTab.value = 'activity';
};
const hasActivity = computed(
  () => (loan.value?.paymentsCount ?? 0) > 0 || (loan.value?.loanDetails.events.length ?? 0) > 0,
);

// Never render both layouts and hide one: the sections own queries and dialogs that would run twice.
const pageRef = ref<HTMLElement | null>(null);
const { width: pageWidth } = useElementSize(pageRef);
// Unmeasured (0) counts as wide so desktop users see no layout flash.
const hasRail = computed(() => pageWidth.value === 0 || pageWidth.value >= RAIL_MIN_PAGE_WIDTH_PX);

// A sidebar taller than the viewport scrolls with the page until its last card reaches the bottom
// edge, then stays; a shorter one sticks under the header.
const railRef = ref<HTMLElement | null>(null);
const { height: railHeight } = useElementSize(railRef, undefined, { box: 'border-box' });
const railTop = computed(
  () => `min(calc(var(--app-header-height) + 1rem), calc(var(--app-viewport-height) - ${railHeight.value}px - 1rem))`,
);

const openEdit = () => actionsMenu.value?.openEdit();
const openLinkPayments = () => actionsMenu.value?.openLinkPayments();

const { format: formatDate } = useDateLocale();
const dismissedMissingPaymentsNotices = useLocalStorage<string[]>('loans-missing-payments-dismissed', []);
const showMissingPaymentsNotice = computed(
  () =>
    !!loan.value &&
    !dismissedMissingPaymentsNotices.value.includes(loan.value.id) &&
    looksLikeMissingPayments({
      startDate: loan.value.loanDetails.startDate,
      firstPaymentAt: loan.value.firstPaymentAt,
    }),
);
const dismissMissingPaymentsNotice = () => {
  if (loan.value) dismissedMissingPaymentsNotices.value = [...dismissedMissingPaymentsNotices.value, loan.value.id];
};

const goBack = () => {
  // Prefer browser back (keeps scroll position); fall back to the list route on direct deep-links.
  if (window.history.state?.back) {
    router.back();
  } else {
    router.push({ name: ROUTES_NAMES.loans });
  }
};
</script>
