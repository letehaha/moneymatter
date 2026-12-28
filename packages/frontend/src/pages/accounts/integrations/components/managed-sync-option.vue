<template>
  <div class="@container flex flex-col gap-4 sm:min-h-136">
    <div class="flex flex-1 flex-col justify-between gap-5 rounded-xl border p-4 @md:p-5">
      <div class="flex items-start gap-3.5">
        <span class="bg-primary/15 text-primary-text flex size-10 shrink-0 items-center justify-center rounded-lg">
          <LandmarkIcon class="size-5" aria-hidden="true" />
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 class="font-semibold">{{ $t('pages.integrations.managed.title') }}</h3>
            <span
              v-if="badge"
              class="bg-primary/15 text-primary-text inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold"
            >
              <LockIcon v-if="access === 'denied'" class="size-3" aria-hidden="true" />
              {{ badge }}
            </span>
          </div>
          <p class="text-muted-foreground mt-1 flex items-center gap-2 text-sm">
            <EuUkFlags class="shrink-0" />
            {{ $t('pages.integrations.managed.description') }}
          </p>
        </div>
      </div>

      <ol class="flex flex-col gap-3.5">
        <li v-for="(step, index) in steps" :key="step" class="flex gap-3 text-sm">
          <span
            class="bg-muted flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums"
            aria-hidden="true"
          >
            {{ index + 1 }}
          </span>
          <div class="min-w-0">
            <p class="leading-6 font-semibold">{{ $t(`pages.integrations.managed.steps.${step}.title`) }}</p>
            <p class="text-muted-foreground">
              {{
                $t(
                  `pages.integrations.managed.steps.${step}.description`,
                  { days: MANAGED_SYNC_TRIAL_DAYS },
                  MANAGED_SYNC_TRIAL_DAYS,
                )
              }}
            </p>
          </div>
        </li>
      </ol>

      <div class="flex flex-wrap items-center gap-x-3.5 gap-y-3">
        <div v-if="access === 'trial_available'" class="flex w-full flex-wrap items-center gap-x-3.5 gap-y-2">
          <PillTabs v-model="selectedCycle" :items="cycleItems" size="sm" :disabled="isBusy" />
          <span class="text-success-text text-sm font-semibold">
            {{
              $t('pages.integrations.managed.yearlySavings', {
                amount: formatUsd(yearlySavings({ tier: PLANS.premium })),
              })
            }}
          </span>
        </div>
        <template v-if="!poolFull">
          <UiButton v-if="access === 'denied'" as-child size="lg">
            <RouterLink :to="{ name: ROUTES_NAMES.settingsPlanBilling }">{{ $t('billing.seePlans') }}</RouterLink>
          </UiButton>
          <UiButton v-else size="lg" :disabled="isBusy" @click="leaveForPartner()">
            <Loader2Icon v-if="isBusy" class="size-4 motion-safe:animate-spin" aria-hidden="true" />
            <LandmarkIcon v-else class="size-4" aria-hidden="true" />
            {{
              access === 'trial_available'
                ? $t('pages.integrations.managed.startTrialButton')
                : $t('pages.integrations.managed.connectButton')
            }}
          </UiButton>
        </template>
        <span class="text-muted-foreground text-sm" aria-live="polite">{{ note }}</span>
      </div>
    </div>

    <div class="bg-muted/50 flex flex-col gap-3 rounded-lg px-3.5 py-3 @md:flex-row @md:items-center">
      <GlobeIcon class="text-muted-foreground hidden size-5 shrink-0 @md:block" aria-hidden="true" />
      <div class="min-w-0 flex-1 text-sm">
        <p class="font-semibold">{{ $t('pages.integrations.managed.elsewhere.title') }}</p>
        <p class="text-muted-foreground">{{ $t('pages.integrations.managed.elsewhere.description') }}</p>
      </div>
      <UiButton variant="outline" size="sm" @click="emit('show-other')">
        {{ $t('pages.integrations.managed.elsewhere.action') }}
      </UiButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { connectProvider } from '@/api/bank-data-providers';
import { createBankTrialCheckout } from '@/api/billing';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { DISPLAY_PRICES, formatUsd, yearlySavings } from '@/common/const/billing';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { useNotificationCenter } from '@/components/notification-center';
import { isHandledByApiClient } from '@/js/errors';
import { trackAnalyticsEvent } from '@/lib/posthog';
import { ROUTES_NAMES } from '@/routes/constants';
import { useUserStore } from '@/stores';
import {
  BANK_PROVIDER_TYPE,
  BILLING_CYCLES,
  MANAGED_SYNC_BANK_LIMIT,
  MANAGED_SYNC_TRIAL_DAYS,
  PLANS,
  type BillingCycle,
  type ManagedSyncAccess,
} from '@bt/shared/types';
import { GlobeIcon, LandmarkIcon, Loader2Icon, LockIcon } from '@lucide/vue';
import { useMutation, useQueryClient } from '@tanstack/vue-query';
import { useEventListener } from '@vueuse/core';
import { computed, onUnmounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import EuUkFlags from './eu-uk-flags.vue';

export type TrialActivation = 'waiting' | 'delayed';

const props = defineProps<{
  access: ManagedSyncAccess;
  /** Every Premium spot is taken, so nothing can be bought here. */
  poolFull?: boolean;
  /** Set after Stripe's checkout, until its webhook starts the trial. */
  trialActivation?: TrialActivation | null;
}>();
const emit = defineEmits<{ 'show-other': [] }>();

const steps = computed(() => [...(props.access === 'trial_available' ? ['card'] : []), 'pick', 'approve', 'choose']);

const { t } = useI18n();
const userStore = useUserStore();
const { addErrorNotification } = useNotificationCenter();
const queryClient = useQueryClient();

// Same preselected cycle as the plan page.
const selectedCycle = ref<BillingCycle>(BILLING_CYCLES.year);
const cycleItems = computed(() =>
  Object.values(BILLING_CYCLES).map((cycle) => ({
    value: cycle,
    label: t(`pages.integrations.managed.cycle.${cycle}`),
  })),
);

const badge = computed(() => {
  if (props.access === 'denied') return t('pages.integrations.managed.premiumBadge');
  if (props.access === 'trial_available') {
    return t(
      'pages.integrations.managed.trialBadge',
      { days: MANAGED_SYNC_TRIAL_DAYS, count: MANAGED_SYNC_BANK_LIMIT.trial },
      MANAGED_SYNC_BANK_LIMIT.trial,
    );
  }
  // A self-hosted install has no plans.
  return props.access === 'plan' && userStore.canSeeBilling ? t('pages.integrations.managed.includedBadge') : null;
});

const note = computed(() => {
  if (props.poolFull) return t('billing.premiumPoolFull');
  if (props.access === 'trial_available') {
    if (props.trialActivation === 'waiting') return t('pages.integrations.managed.trialStarting');
    if (props.trialActivation === 'delayed') return t('pages.integrations.managed.trialDelayed');
    return t(`pages.integrations.managed.trialNote.${selectedCycle.value}`, {
      price: formatUsd(DISPLAY_PRICES.premium[selectedCycle.value]),
    });
  }
  if (props.access === 'denied') return t('pages.integrations.managed.premiumNote', MANAGED_SYNC_BANK_LIMIT.plan);
  return t('pages.integrations.managed.bankLimit', MANAGED_SYNC_BANK_LIMIT[props.access]);
});

let isUnmounted = false;
onUnmounted(() => {
  isUnmounted = true;
});

const createTrialCheckoutUrl = async () => {
  const cycle = selectedCycle.value;
  trackAnalyticsEvent({
    event: 'checkout_opened',
    properties: { tier: PLANS.premium, cycle, plan: userStore.entitlements?.plan ?? null },
  });
  return (await createBankTrialCheckout({ cycle })).url;
};

const createPortalUrl = async () => {
  trackAnalyticsEvent({ event: 'bank_connection_opened', properties: { provider: 'synci_managed' } });
  const { authUrl } = await connectProvider(BANK_PROVIDER_TYPE.SYNCI, { managed: true });
  if (!authUrl) throw new Error(t('pages.integrations.managed.openFailed'));
  return authUrl;
};

// Stays pending after success, so the button can't open a second page while the browser leaves the page.
const {
  mutate: leaveForPartner,
  isPending,
  isSuccess,
  reset,
} = useMutation({
  mutationFn: async () => {
    const url = props.access === 'trial_available' ? await createTrialCheckoutUrl() : await createPortalUrl();
    // Closing the dialog or switching tabs while the link loads means the user changed their mind.
    if (!isUnmounted) window.location.href = url;
  },
  onError: (error) => {
    // The connection may exist even though its portal link failed.
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.bankConnections });
    // A refusal can mean the pool filled since the offer loaded.
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.bankProviders });
    if (isHandledByApiClient({ error })) return;
    addErrorNotification(
      error.message ||
        t(
          props.access === 'trial_available'
            ? 'pages.integrations.managed.checkoutFailed'
            : 'pages.integrations.managed.openFailed',
        ),
    );
  },
});
// The browser's back button can restore this page as it was left, with the button still disabled.
useEventListener(window, 'pageshow', (event) => {
  if (event.persisted) reset();
});
const isBusy = computed(
  () => isPending.value || isSuccess.value || (props.access === 'trial_available' && !!props.trialActivation),
);
</script>
