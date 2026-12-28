<template>
  <ResponsiveDialog
    v-if="plaidPhase !== 'open'"
    :open="open"
    :dismissible="plaidPhase !== 'finishing'"
    dialog-content-class="sm:max-w-2xl"
    @update:open="handleOpenChange"
  >
    <template #title>{{ dialogTitle }}</template>

    <PlanRestricted :feature="FEATURES.bank_providers" overlay>
      <!-- Step 1: Select Provider -->
      <template v-if="currentStep === 'select-provider'">
        <div
          v-if="noticeKey"
          role="status"
          class="bg-muted/50 mb-4 flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm"
        >
          <InfoIcon class="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div>
            <p class="font-semibold">{{ t(`pages.integrations.addDialog.${noticeKey}Title`) }}</p>
            <p class="text-muted-foreground">{{ t(`pages.integrations.addDialog.${noticeKey}Description`) }}</p>
          </div>
        </div>

        <div v-if="isLoading" class="bg-muted h-136 animate-pulse rounded-xl" aria-hidden="true" />

        <PillTabs
          v-else-if="offeredManagedSync"
          class="mt-2 mb-4"
          full-width
          :items="connectTabs"
          :model-value="activeTab"
          @update:model-value="selectedTab = $event as ConnectTab"
        />

        <ManagedSyncOption
          v-if="offeredManagedSync && activeTab === 'managed'"
          :access="offeredManagedSync.access"
          :pool-full="offeredManagedSync.poolFull"
          :trial-activation="trialActivation"
          @show-other="selectedTab = 'own'"
        />

        <div v-else-if="isError" role="alert" class="flex flex-col items-center gap-3 py-8 text-center text-sm">
          <p class="text-muted-foreground">{{ t('pages.integrations.addDialog.loadFailed') }}</p>
          <UiButton variant="outline" size="sm" @click="emit('retry')">{{ t('common.actions.retry') }}</UiButton>
        </div>

        <!-- One height for both tabs, so switching between them doesn't resize the dialog. -->
        <div v-else-if="!isLoading" :class="cn('flex flex-col', offeredManagedSync && 'sm:h-136')">
          <p class="text-muted-foreground mb-3 text-sm">
            {{ t('pages.integrations.addDialog.selectProviderHint') }}
          </p>

          <div class="mb-4 flex flex-wrap gap-1.5">
            <UiButton
              variant="ghost"
              :class="chipClass(selectedRegionFilter === REGION_FILTER_ALL)"
              @click="selectedRegionFilter = REGION_FILTER_ALL"
            >
              {{ t('pages.integrations.filters.all') }}
            </UiButton>
            <UiButton
              v-for="group in REGION_FILTER_GROUPS"
              :key="group.key"
              variant="ghost"
              :class="chipClass(selectedRegionFilter === group.key)"
              @click="selectedRegionFilter = group.key"
            >
              <img
                :src="`/img/flags/${group.flagCode}.svg`"
                :alt="t(group.labelKey)"
                class="h-3 w-[18px] rounded-[2px] object-cover"
              />
              {{ t(group.labelKey) }}
            </UiButton>
          </div>

          <ScrollArea class="min-h-0 flex-1" :viewport-class="offeredManagedSync ? 'pr-3' : ''">
            <div class="grid gap-0.5">
              <UiButton
                v-for="row in providerRows"
                :key="row.type"
                variant="ghost"
                :class="
                  cn('h-auto w-full min-w-0 justify-start gap-3 px-3 py-2.5', row.isDimmed && 'disabled:opacity-25')
                "
                :disabled="row.isDimmed"
                @click="handleSelectProvider(row.type)"
              >
                <BankProviderLogo class="size-9 shrink-0" :provider="row.type" />

                <span class="min-w-0 flex-1 text-left">
                  <span class="flex items-center gap-2">
                    <span class="truncate text-sm font-medium">{{ row.name }}</span>
                    <span
                      v-if="row.type === BANK_PROVIDER_TYPE.ENABLE_BANKING"
                      class="bg-warning/20 text-warning-text shrink-0 rounded px-1.5 text-[10px] font-semibold uppercase"
                    >
                      {{ t('pages.integrations.addDialog.betaBadge') }}
                    </span>
                  </span>

                  <span class="text-muted-foreground block truncate text-xs font-normal">
                    {{ t(row.meta.descriptionKey) }}
                  </span>

                  <span class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-normal">
                    <template v-if="row.price">
                      <span :class="pricingClass('paid')">{{ row.price.label }}</span>
                      <span class="text-muted-foreground">·</span>
                      <span class="text-muted-foreground">{{ row.price.checkedAt }}</span>
                      <span class="text-muted-foreground">·</span>
                    </template>
                    <template v-else-if="row.meta.pricing && row.meta.pricingLabelKey">
                      <span :class="pricingClass(row.meta.pricing)">{{ t(row.meta.pricingLabelKey) }}</span>
                      <span class="text-muted-foreground">·</span>
                    </template>

                    <ResponsiveTooltip
                      :content="t(row.meta.difficultyTooltipKey)"
                      content-class-name="max-w-xs text-wrap"
                    >
                      <span class="text-muted-foreground inline-flex items-center gap-1">
                        <span :class="difficultyDotClass(row.meta.difficulty)" />
                        {{ t(row.meta.difficultyLabelKey) }}
                        <InfoIcon class="size-3" />
                      </span>
                    </ResponsiveTooltip>

                    <span class="text-muted-foreground">·</span>

                    <ResponsiveTooltip :content="row.regionsTooltip" content-class-name="max-w-xs text-wrap">
                      <span class="inline-flex items-center gap-1">
                        <img
                          v-for="region in row.visibleRegions"
                          :key="region.code"
                          :src="`/img/flags/${region.code}.svg`"
                          :alt="t(region.labelKey)"
                          class="h-3 w-[18px] rounded-[2px] object-cover"
                        />
                        <span v-if="row.hiddenRegionsCount" class="text-muted-foreground text-[11px] font-semibold">
                          +{{ row.hiddenRegionsCount }}
                        </span>
                      </span>
                    </ResponsiveTooltip>
                  </span>
                </span>

                <ChevronRightIcon class="text-muted-foreground size-4 shrink-0" />
              </UiButton>
            </div>
          </ScrollArea>
        </div>
      </template>

      <!-- Step 2: Provider-specific connection flow -->
      <template v-else-if="currentStep === 'connect-provider' && selectedProviderType">
        <MonobankConnector
          v-if="selectedProviderType === BANK_PROVIDER_TYPE.MONOBANK"
          @connected="handleProviderConnected"
          @cancel="handleCancel"
        />
        <EnableBankingConnector
          v-else-if="selectedProviderType === BANK_PROVIDER_TYPE.ENABLE_BANKING"
          @connected="handleProviderConnected"
          @cancel="handleCancel"
        />
        <ApiKeyConnector
          v-else-if="
            selectedProviderType === BANK_PROVIDER_TYPE.LUNCHFLOW || selectedProviderType === BANK_PROVIDER_TYPE.SYNCI
          "
          :provider-type="selectedProviderType"
          @connected="handleProviderConnected"
          @cancel="handleCancel"
        />
        <WalutomatConnector
          v-else-if="selectedProviderType === BANK_PROVIDER_TYPE.WALUTOMAT"
          @connected="handleProviderConnected"
          @cancel="handleCancel"
        />
        <SimplefinConnector
          v-else-if="selectedProviderType === BANK_PROVIDER_TYPE.SIMPLEFIN"
          @connected="handleProviderConnected"
          @cancel="handleCancel"
        />
        <AkahuConnector
          v-else-if="selectedProviderType === BANK_PROVIDER_TYPE.AKAHU"
          @connected="handleProviderConnected"
          @cancel="handleCancel"
        />
        <PlaidConnector
          v-else-if="selectedProviderType === BANK_PROVIDER_TYPE.PLAID"
          :phase="plaidPhase"
          :error="plaidError"
          @connect="handlePlaidConnect"
          @cancel="handleCancel"
        />
      </template>
    </PlanRestricted>
  </ResponsiveDialog>
</template>

<script lang="ts" setup>
import type { BankProvider } from '@/api/bank-data-providers';
import {
  type DifficultyType,
  METAINFO_FROM_TYPE,
  type PricingType,
  type ProviderPrice,
  PROVIDER_DISPLAY_ORDER,
  REGION_FILTER_ALL,
  REGION_FILTER_GROUPS,
  providerMatchesRegionFilter,
} from '@/common/const/bank-providers';
import PlanRestricted from '@/components/billing/plan-restricted.vue';
import BankProviderLogo from '@/components/common/bank-providers/bank-provider-logo.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import ResponsiveTooltip from '@/components/common/responsive-tooltip.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { type PillTabItem, PillTabs } from '@/components/lib/ui/pill-tabs';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { useDateLocale } from '@/composable/use-date-locale';
import { formatUIAmount } from '@/js/helpers';
import { liveSubscription } from '@/common/const/billing';
import { trackAnalyticsEvent } from '@/lib/posthog';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes/constants';
import { useUserStore } from '@/stores';
import {
  BANK_PROVIDER_ANALYTICS_NAME,
  BANK_PROVIDER_TYPE,
  FEATURES,
  type ManagedSync,
  hasManagedAccess,
} from '@bt/shared/types';
import { ChevronRightIcon, GlobeIcon, InfoIcon } from '@lucide/vue';
import { parseISO } from 'date-fns';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { usePlaidLink } from '../use-plaid-link';
import AkahuConnector from './akahu-connector.vue';
import ApiKeyConnector from './api-key-connector.vue';
import EnableBankingConnector from './enable-banking-connector.vue';
import EuUkFlags from './eu-uk-flags.vue';
import ManagedSyncOption, { type TrialActivation } from './managed-sync-option.vue';
import MonobankConnector from './monobank-connector.vue';
import PlaidConnector from './plaid-connector.vue';
import SimplefinConnector from './simplefin-connector.vue';
import WalutomatConnector from './walutomat-connector.vue';

const { t } = useI18n();
const { format: formatDate } = useDateLocale();
const router = useRouter();
const userStore = useUserStore();
const { phase: plaidPhase, run: runPlaidLink, cancel: cancelPlaidLink } = usePlaidLink();
const plaidError = ref<string | null>(null);

export type ConnectNotice = 'notConnected' | 'trialStarted';

interface Props {
  open: boolean;
  providers: BankProvider[];
  managedSync: ManagedSync | null;
  isLoading?: boolean;
  isError?: boolean;
  /** What happened on the partner page the user just came back from. */
  noticeKey?: ConnectNotice | null;
  /** Set after Stripe's checkout, until its webhook starts the bank trial. */
  trialActivation?: TrialActivation | null;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  'integration-added': [];
  retry: [];
}>();

type Step = 'select-provider' | 'connect-provider';
type ConnectTab = 'managed' | 'own';

const currentStep = ref<Step>('select-provider');
const selectedProviderType = ref<string | null>(null);
const selectedRegionFilter = ref<string>(REGION_FILTER_ALL);
const selectedTab = ref<ConnectTab | null>(null);

// A locked option is worth showing only to users who can buy the plan that unlocks it.
const offeredManagedSync = computed(() =>
  props.managedSync?.access === 'denied' && !userStore.canSeeBilling ? null : props.managedSync,
);

const activeTab = computed<ConnectTab>(
  () => selectedTab.value ?? (offeredManagedSync.value?.access === 'denied' ? 'own' : 'managed'),
);

// Back from the trial's checkout, the user has already taken the offer.
const isPremiumOffered = computed(
  () =>
    props.open &&
    currentStep.value === 'select-provider' &&
    activeTab.value === 'managed' &&
    !!offeredManagedSync.value &&
    !hasManagedAccess(offeredManagedSync.value.access) &&
    !props.trialActivation,
);
// Once per opening: switching tabs is not another view.
let isPremiumViewTracked = false;
watch(
  isPremiumOffered,
  (isOffered) => {
    if (!isOffered || isPremiumViewTracked) return;
    isPremiumViewTracked = true;
    const { entitlements } = userStore;
    trackAnalyticsEvent({
      event: 'premium_viewed',
      properties: {
        location: 'connect_bank',
        plan: liveSubscription({ entitlements })?.tier ?? entitlements?.plan ?? null,
      },
    });
  },
  { immediate: true },
);

const connectTabs = computed<PillTabItem[]>(() => [
  {
    value: 'managed',
    label: t('pages.integrations.managed.tabManaged'),
    icon: EuUkFlags,
    iconClass: 'inline-flex h-3 w-auto align-[-1px] max-sm:hidden',
  },
  {
    value: 'own',
    label: t('pages.integrations.managed.tabOwn'),
    icon: GlobeIcon,
    iconClass: 'max-sm:hidden',
  },
]);

const dialogTitle = computed(() => {
  if (currentStep.value === 'select-provider') {
    return t('pages.integrations.addDialog.titleSelect');
  }
  const provider = props.providers.find((p) => p.type === selectedProviderType.value);
  return t('pages.integrations.addDialog.titleConnect', { provider: provider?.name || 'Provider' });
});

const sortedProviders = computed(() => {
  const orderIndex = (type: string) => {
    const index = PROVIDER_DISPLAY_ORDER.indexOf(type);
    return index === -1 ? PROVIDER_DISPLAY_ORDER.length : index;
  };
  return [...props.providers].sort((a, b) => orderIndex(a.type) - orderIndex(b.type));
});

const MAX_VISIBLE_FLAGS = 3;

const formatProviderPrice = ({ price }: { price: ProviderPrice }): { label: string; checkedAt: string } => {
  const amount = formatUIAmount(price.monthly, {
    currency: price.currency,
    fractionDigits: Number.isInteger(price.monthly) ? 0 : 2,
    revealed: true,
  });
  return {
    label: t('pages.integrations.labels.priceFrom', { price: amount }),
    checkedAt: t('pages.integrations.labels.priceCheckedAt', {
      date: formatDate(parseISO(price.checkedAt), 'LLL yyyy'),
    }),
  };
};

const providerRows = computed(() => {
  const activeGroup = REGION_FILTER_GROUPS.find((group) => group.key === selectedRegionFilter.value);

  return sortedProviders.value.map((provider) => {
    const meta = METAINFO_FROM_TYPE[provider.type]!;
    return {
      type: provider.type,
      name: provider.name,
      meta,
      price: meta.price ? formatProviderPrice({ price: meta.price }) : null,
      visibleRegions: meta.regions.slice(0, MAX_VISIBLE_FLAGS),
      hiddenRegionsCount: Math.max(meta.regions.length - MAX_VISIBLE_FLAGS, 0),
      regionsTooltip: meta.regions.map((region) => t(region.labelKey)).join(', '),
      isDimmed: activeGroup ? !providerMatchesRegionFilter({ regions: meta.regions, codes: activeGroup.codes }) : false,
    };
  });
});

const chipClass = (isActive: boolean) =>
  cn(
    'h-auto rounded-full px-3 py-1 text-xs font-semibold',
    isActive ? 'bg-primary/15 border-primary text-primary-text border' : 'bg-muted text-foreground',
  );

const pricingClass = (pricing: PricingType) =>
  pricing === 'free' ? 'text-success-text font-medium' : 'text-warning-text font-medium';

const DIFFICULTY_DOT_COLOR: Record<DifficultyType, string> = {
  easy: 'bg-success-text',
  medium: 'bg-warning-text',
  'very-difficult': 'bg-destructive-text',
};

const difficultyDotClass = (difficulty: DifficultyType) =>
  cn('size-1.5 rounded-full', DIFFICULTY_DOT_COLOR[difficulty]);

const handleSelectProvider = (providerType: BANK_PROVIDER_TYPE) => {
  selectedProviderType.value = providerType;
  currentStep.value = 'connect-provider';
  trackAnalyticsEvent({
    event: 'bank_connection_opened',
    properties: { provider: BANK_PROVIDER_ANALYTICS_NAME[providerType] },
  });
};

const handleProviderConnected = () => {
  emit('integration-added');
  resetDialog();
};

const handlePlaidConnect = async () => {
  if (
    !props.open ||
    plaidPhase.value ||
    !props.providers.some((provider) => provider.type === BANK_PROVIDER_TYPE.PLAID)
  ) {
    return;
  }
  plaidError.value = null;
  const result = await runPlaidLink();
  if (!result) return;
  if (result.status === 'connected') {
    handleProviderConnected();
    await router.push({
      name: ROUTES_NAMES.accountIntegrationDetails,
      params: { connectionId: result.connectionId },
      query: { connect: 'accounts' },
    });
  } else if (result.status !== 'cancelled') {
    plaidError.value = (result.status === 'failed' && result.message) || '';
  }
};

const handleOpenChange = (open: boolean) => {
  if (!open) cancelPlaidLink();
  emit('update:open', open);
};

const handleCancel = () => {
  cancelPlaidLink();
  plaidError.value = null;
  currentStep.value = 'select-provider';
  selectedProviderType.value = null;
};

const resetDialog = () => {
  plaidError.value = null;
  currentStep.value = 'select-provider';
  selectedProviderType.value = null;
  selectedRegionFilter.value = REGION_FILTER_ALL;
  selectedTab.value = null;
};

// Reset dialog state when it closes
watch(
  () => props.open,
  (isOpen, _wasOpen, onCleanup) => {
    if (!isOpen) {
      isPremiumViewTracked = false;
      cancelPlaidLink();
      const reset = window.setTimeout(resetDialog, 200);
      onCleanup(() => window.clearTimeout(reset));
    }
  },
);
</script>
