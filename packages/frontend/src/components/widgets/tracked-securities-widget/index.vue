<script setup lang="ts">
import {
  type TrackedSelectionChange,
  getTrackedSecurities,
  trackSecurity,
  untrackSecurity,
} from '@/api/tracked-securities';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import SecurityLogo from '@/components/common/security-logo.vue';
import { Button, buttonVariants } from '@/components/lib/ui/button';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import WidgetSettingsPopover from '@/components/widgets/components/widget-settings-popover.vue';
import { useInvalidatingMutation } from '@/composable/data-queries/use-invalidating-mutation';
import { getGainColorClass } from '@/composable/gain-color';
import { useFeatureTrialAccess } from '@/composable/use-ai-feature-access';
import { cn } from '@/lib/utils';
import { useFormatWatchlistPrice } from '@/pages/portfolios/components/watchlist/use-watchlist';
import { formatPercentPoints } from '@/pages/portfolios/components/watchlist/watchlist-helpers';
import { ROUTES_NAMES } from '@/routes/constants';
import { useUserStore } from '@/stores';
import { FEATURES } from '@bt/shared/types';
import { ChartCandlestickIcon, ListChecksIcon, LockIcon } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';
import { ref } from 'vue';

import ErrorState from '../components/error-state.vue';
import WidgetWrapper from '../components/widget-wrapper.vue';
import TrackedSecuritiesSkeleton from '../skeletons/tracked-securities-skeleton.vue';
import TrackedSecuritiesDialog from './tracked-securities-dialog.vue';

defineOptions({ name: 'tracked-securities-widget' });

const userStore = useUserStore();
const formatPrice = useFormatWatchlistPrice();
const { isPlanGated, isTrialAvailable, trialDays, isStartingTrial, startTrial } = useFeatureTrialAccess({
  feature: FEATURES.watchlist,
});

const { data, isPending, isFetching, isError, refetch } = useQuery({
  queryKey: VUE_QUERY_CACHE_KEYS.trackedSecurities,
  queryFn: getTrackedSecurities,
  enabled: () => !isPlanGated.value,
});

const { mutate: saveSelection, isPending: isSaving } = useInvalidatingMutation({
  // One call at a time, removals first: a swap at the cap fits, and the list keeps the order picked.
  mutationFn: async ({ removeIds, add }: TrackedSelectionChange) => {
    const calls: (() => Promise<unknown>)[] = [
      ...removeIds.map((securityId) => () => untrackSecurity({ securityId })),
      ...add.map((body) => () => trackSecurity(body)),
    ];
    const errors: unknown[] = [];
    for (const call of calls) await call().catch((error: unknown) => errors.push(error));
    if (errors.length) throw errors[0];
  },
  invalidateKeys: [],
  // A save that failed part way still changed the list.
  invalidateOnSettleKeys: [VUE_QUERY_CACHE_KEYS.trackedSecurities],
  errorKey: 'dashboard.widgets.trackedSecurities.dialog.saveError',
});

const isSettingsOpen = ref(false);
const isPickerOpen = ref(false);
// The popover closes first so the dialog never opens on top of it.
const openPicker = () => {
  isSettingsOpen.value = false;
  isPickerOpen.value = true;
};
</script>

<template>
  <WidgetWrapper class="max-md:max-h-96" :is-fetching="isFetching || isSaving" data-testid="widget-tracked-securities">
    <template #title>{{ $t('dashboard.widgets.registry.trackedSecurities.name') }}</template>
    <template v-if="!isPlanGated" #action>
      <WidgetSettingsPopover v-model:open="isSettingsOpen">
        <header class="border-b px-3 py-2 text-sm font-medium">
          {{ $t('common.actions.settings') }}
        </header>
        <div class="flex flex-col p-2">
          <Button
            variant="ghost"
            size="sm"
            class="justify-start px-2"
            :disabled="!data || isSaving"
            @click="openPicker"
          >
            <ListChecksIcon class="size-4" />
            {{ $t('dashboard.widgets.trackedSecurities.chooseSecurities') }}
          </Button>
        </div>
      </WidgetSettingsPopover>
    </template>

    <div v-if="isPlanGated" class="flex h-full flex-col items-center justify-center gap-2 text-center">
      <span class="bg-muted text-muted-foreground flex size-12 items-center justify-center rounded-full">
        <LockIcon class="size-6" />
      </span>
      <p class="font-bold">{{ $t('dashboard.widgets.trackedSecurities.locked.title') }}</p>
      <p class="text-muted-foreground max-w-64 text-sm">
        {{ $t('dashboard.widgets.trackedSecurities.locked.description') }}
      </p>
      <Button v-if="isTrialAvailable" size="sm" class="mt-1" :disabled="isStartingTrial" @click="startTrial">
        {{ $t('billing.featureTrialGate.startTrial', { days: trialDays }) }}
      </Button>
      <RouterLink
        v-else-if="userStore.canSeeBilling"
        :class="buttonVariants({ size: 'sm', class: 'mt-1' })"
        :to="{ name: ROUTES_NAMES.settingsPlanBilling }"
      >
        {{ $t('dashboard.widgets.trackedSecurities.locked.action') }}
      </RouterLink>
    </div>

    <ErrorState v-else-if="isError" :message="$t('errors.api.unexpectedError')" @retry="refetch" />

    <TrackedSecuritiesSkeleton v-else-if="isPending || (isSaving && !data?.length)" />

    <div v-else-if="!data?.length" class="flex h-full flex-col items-center justify-center gap-2 text-center">
      <span class="bg-muted text-muted-foreground flex size-12 items-center justify-center rounded-full">
        <ChartCandlestickIcon class="size-6" />
      </span>
      <p class="font-bold">{{ $t('dashboard.widgets.trackedSecurities.empty.title') }}</p>
      <p class="text-muted-foreground max-w-64 text-sm">
        {{ $t('dashboard.widgets.trackedSecurities.empty.description') }}
      </p>
      <Button size="sm" class="mt-1" @click="openPicker">
        <ListChecksIcon class="size-4" />
        {{ $t('dashboard.widgets.trackedSecurities.chooseSecurities') }}
      </Button>
    </div>

    <ScrollArea v-else class="-mx-2 min-h-0 flex-1" viewport-class="px-2 md:overscroll-contain-if-scrollable">
      <div v-for="item in data" :key="item.security.id" class="flex items-center gap-3 py-2">
        <SecurityLogo :security="item.security" class="size-7 shrink-0" />
        <span class="min-w-0 flex-1">
          <span class="block truncate text-sm font-semibold">{{ item.security.symbol }}</span>
          <span class="text-muted-foreground block truncate text-xs">{{ item.security.name }}</span>
        </span>
        <span class="shrink-0 text-right tabular-nums">
          <span class="block text-sm font-semibold">
            {{ formatPrice({ value: item.lastClose, currencyCode: item.security.currencyCode }) }}
          </span>
          <span
            v-if="item.changePercent !== null"
            :class="cn('block text-xs font-semibold', getGainColorClass({ gainValue: item.changePercent }))"
          >
            {{ formatPercentPoints({ value: item.changePercent, options: { signDisplay: 'exceptZero' } }) }}
          </span>
        </span>
      </div>
    </ScrollArea>

    <TrackedSecuritiesDialog
      v-if="!isPlanGated"
      v-model:open="isPickerOpen"
      :tracked="data ?? []"
      @save="saveSelection($event)"
    />
  </WidgetWrapper>
</template>
