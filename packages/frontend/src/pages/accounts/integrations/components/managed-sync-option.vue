<template>
  <UiButton
    v-if="access !== 'denied'"
    variant="outline"
    class="border-primary/40 bg-primary/5 h-auto w-full min-w-0 justify-start gap-3 px-3 py-3"
    :disabled="isOpening"
    @click="openPortal()"
  >
    <span class="bg-primary/15 text-primary-text flex size-9 shrink-0 items-center justify-center rounded-md">
      <Loader2Icon v-if="isOpening" class="size-5 motion-safe:animate-spin" aria-hidden="true" />
      <LandmarkIcon v-else class="size-5" aria-hidden="true" />
    </span>
    <ManagedSyncLabel :badge="trialBadge" />
    <ChevronRightIcon class="text-muted-foreground size-4 shrink-0" />
  </UiButton>

  <div v-else class="@container rounded-md border p-3">
    <div class="flex flex-col gap-3 @sm:flex-row @sm:items-center">
      <div class="flex min-w-0 flex-1 items-center gap-3">
        <span class="bg-muted text-muted-foreground flex size-9 shrink-0 items-center justify-center rounded-md">
          <LockIcon class="size-5" aria-hidden="true" />
        </span>
        <ManagedSyncLabel :badge="$t('pages.integrations.managed.premiumBadge')" />
      </div>
      <UiButton as-child size="sm">
        <RouterLink :to="{ name: ROUTES_NAMES.settingsPlanBilling }">{{ $t('billing.seePlans') }}</RouterLink>
      </UiButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { connectProvider } from '@/api/bank-data-providers';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { useNotificationCenter } from '@/components/notification-center';
import { isHandledByApiClient } from '@/js/errors';
import { trackAnalyticsEvent } from '@/lib/posthog';
import { ROUTES_NAMES } from '@/routes/constants';
import { useUserStore } from '@/stores';
import {
  BANK_PROVIDER_TYPE,
  MANAGED_SYNC_BANK_LIMIT,
  MANAGED_SYNC_TRIAL_DAYS,
  type ManagedSyncAccess,
} from '@bt/shared/types';
import { ChevronRightIcon, LandmarkIcon, Loader2Icon, LockIcon } from '@lucide/vue';
import { useMutation, useQueryClient } from '@tanstack/vue-query';
import { useEventListener } from '@vueuse/core';
import { computed, onUnmounted } from 'vue';
import { useI18n } from 'vue-i18n';

import ManagedSyncLabel from './managed-sync-label.vue';

const props = defineProps<{ access: ManagedSyncAccess }>();

const { t } = useI18n();
const userStore = useUserStore();
const { addErrorNotification } = useNotificationCenter();
const queryClient = useQueryClient();

// Bank sync ends with the app trial when that one has fewer days left.
const trialDays = computed(() =>
  Math.max(1, Math.min(MANAGED_SYNC_TRIAL_DAYS, userStore.trialDaysLeft ?? MANAGED_SYNC_TRIAL_DAYS)),
);

const trialBadge = computed(() =>
  props.access === 'trial_available'
    ? t(
        'pages.integrations.managed.trialBadge',
        { days: trialDays.value, count: MANAGED_SYNC_BANK_LIMIT.trial },
        MANAGED_SYNC_BANK_LIMIT.trial,
      )
    : null,
);

let isUnmounted = false;
onUnmounted(() => {
  isUnmounted = true;
});

// Stays pending after success, so the button can't open a second portal while the browser leaves the page.
const {
  mutate: openPortal,
  isPending,
  isSuccess,
  reset,
} = useMutation({
  mutationFn: async () => {
    trackAnalyticsEvent({ event: 'bank_connection_opened', properties: { provider: 'synci_managed' } });
    const { authUrl } = await connectProvider(BANK_PROVIDER_TYPE.SYNCI, { managed: true });
    if (!authUrl) throw new Error(t('pages.integrations.managed.openFailed'));
    // Closing the dialog or switching tabs while the link loads means the user changed their mind.
    if (!isUnmounted) window.location.href = authUrl;
  },
  onError: (error) => {
    // The connection may exist even though its portal link failed.
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.bankConnections });
    if (isHandledByApiClient({ error })) return;
    addErrorNotification(error.message || t('pages.integrations.managed.openFailed'));
  },
});
// The browser's back button can restore this page as it was left, with the button still disabled.
useEventListener(window, 'pageshow', (event) => {
  if (event.persisted) reset();
});
const isOpening = computed(() => isPending.value || isSuccess.value);
</script>
