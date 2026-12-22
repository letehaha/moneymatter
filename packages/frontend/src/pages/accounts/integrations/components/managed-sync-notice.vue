<template>
  <div
    v-if="notice"
    :class="
      cn(
        'mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2.5 text-sm',
        notice.isWarning ? 'border-warning/25 bg-warning/10 text-warning-text' : 'bg-muted/50 text-muted-foreground',
      )
    "
  >
    <component :is="notice.isWarning ? TriangleAlertIcon : InfoIcon" class="size-4 shrink-0" aria-hidden="true" />
    <p class="min-w-40 flex-1">{{ notice.text }}</p>
    <UiButton
      v-if="notice.action === 'reconnect'"
      variant="outline"
      size="sm"
      :disabled="isOpeningPortal"
      @click="emit('open-portal')"
    >
      {{ $t('pages.integrations.details.connectionValidity.reconnectButton') }}
    </UiButton>
    <UiButton v-else-if="userStore.canSeeBilling" as-child variant="outline" size="sm">
      <RouterLink :to="{ name: ROUTES_NAMES.settingsPlanBilling }">{{ $t('billing.seePlans') }}</RouterLink>
    </UiButton>
  </div>
</template>

<script setup lang="ts">
import UiButton from '@/components/lib/ui/button/Button.vue';
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes/constants';
import { useUserStore } from '@/stores';
import type { ConnectionManagedSync } from '@bt/shared/types';
import { InfoIcon, TriangleAlertIcon } from '@lucide/vue';
import { isFuture, parseISO } from 'date-fns';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{
  managedSync: ConnectionManagedSync;
  needsReconnect: boolean;
  isOpeningPortal: boolean;
}>();
const emit = defineEmits<{ 'open-portal': [] }>();

const { t } = useI18n();
const userStore = useUserStore();
const { format } = useDateLocale();

const notice = computed((): { text: string; isWarning: boolean; action: 'reconnect' | 'plans' } | null => {
  const { access, trialEndsAt, removesAt } = props.managedSync;
  if (props.needsReconnect) {
    const action = access === 'denied' ? 'plans' : 'reconnect';
    return { text: t('pages.integrations.managed.restored'), isWarning: true, action };
  }
  if (access === 'denied') {
    const text =
      removesAt && isFuture(parseISO(removesAt))
        ? t('pages.integrations.managed.planEnded', { date: format(parseISO(removesAt), 'PP') })
        : t('pages.integrations.managed.planEndedSoon');
    return { text, isWarning: true, action: 'plans' };
  }
  if (access === 'trial' && trialEndsAt) {
    const date = format(parseISO(trialEndsAt), 'PP');
    return { text: t('pages.integrations.managed.trialEnds', { date }), isWarning: false, action: 'plans' };
  }
  return null;
});
</script>
