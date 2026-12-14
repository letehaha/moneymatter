<template>
  <SettingsSection
    :title="$t('settings.notifications.devices.title')"
    :description="$t('settings.notifications.devices.description')"
  >
    <template v-if="devices?.length" #actions>
      <Button variant="outline" size="xs" data-testid="push-test" :disabled="isSendingTest" @click="sendTest">
        <Loader2Icon v-if="isSendingTest" class="size-4 animate-spin" />
        <SendIcon v-else class="size-4" />
        {{ $t('settings.notifications.devices.test.button') }}
      </Button>
    </template>

    <ul v-if="isLoading" class="divide-y" role="status" aria-busy="true">
      <li v-for="row in SKELETON_ROWS" :key="row" class="flex items-center gap-3 px-4 py-3">
        <div class="bg-muted size-8 shrink-0 animate-pulse rounded-md" />
        <div class="flex min-w-0 flex-1 flex-col gap-1.5">
          <div class="bg-muted h-4 w-1/3 animate-pulse rounded-md" />
          <div class="bg-muted h-3 w-1/4 animate-pulse rounded-md" />
        </div>
      </li>
    </ul>

    <ul v-else-if="devices?.length" class="divide-y">
      <li
        v-for="device in devices"
        :key="device.id"
        :data-testid="`push-device-${device.id}`"
        :class="
          cn('flex items-center gap-3 px-4 py-3', isThisDevice({ endpointHash: device.endpointHash }) && 'bg-primary/5')
        "
      >
        <div class="bg-muted flex size-8 shrink-0 items-center justify-center rounded-md">
          <component :is="getDeviceIcon({ label: device.deviceLabel })" class="text-muted-foreground size-4" />
        </div>

        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <p class="truncate text-sm font-medium">
              {{ device.deviceLabel || $t('settings.notifications.devices.unnamed') }}
            </p>
            <StatusBadge v-if="isThisDevice({ endpointHash: device.endpointHash })" variant="info">
              {{ $t('settings.notifications.devices.thisDeviceBadge') }}
            </StatusBadge>
          </div>
          <p class="text-muted-foreground text-xs">{{ describeLastSuccess({ device }) }}</p>
        </div>

        <DesktopOnlyTooltip :content="$t('settings.notifications.devices.remove')">
          <Button
            variant="ghost-destructive"
            size="icon-sm"
            :data-testid="`push-device-remove-${device.id}`"
            :aria-label="$t('settings.notifications.devices.remove')"
            @click="askToRemove({ device })"
          >
            <Trash2Icon class="size-4" />
          </Button>
        </DesktopOnlyTooltip>
      </li>
    </ul>

    <div v-else-if="isError" class="px-4 py-3">
      <Callout variant="warning" data-testid="push-devices-error">
        <p>{{ $t('settings.notifications.devices.loadFailed') }}</p>
        <Button variant="outline" size="xs" class="mt-2" data-testid="push-devices-retry" @click="refetch()">
          <RotateCwIcon class="size-4" />
          {{ $t('common.actions.retry') }}
        </Button>
      </Callout>
    </div>

    <div v-else class="flex flex-col items-center gap-3 px-4 py-8 text-center">
      <div class="bg-muted flex size-12 items-center justify-center rounded-full">
        <BellOffIcon class="text-muted-foreground size-6" />
      </div>
      <h3 class="font-medium">{{ $t('settings.notifications.devices.empty.title') }}</h3>
      <p class="text-muted-foreground max-w-sm text-sm">
        {{ $t('settings.notifications.devices.empty.description') }}
      </p>
      <Button v-if="state === 'off'" size="sm" data-testid="push-empty-enable" @click="turnOn">
        <BellIcon class="size-4" />
        {{ $t('settings.notifications.devices.empty.action') }}
      </Button>
    </div>
  </SettingsSection>

  <ResponsiveAlertDialog
    v-model:open="isRemoveOpen"
    confirm-variant="destructive"
    :confirm-label="$t('settings.notifications.devices.removeDialog.confirm')"
    :confirm-disabled="isRemoving"
    @confirm="confirmRemove"
  >
    <template #title>{{ $t('settings.notifications.devices.removeDialog.title') }}</template>
    <template #description>
      <p>
        {{
          $t('settings.notifications.devices.removeDialog.description', {
            device: deviceToRemove?.deviceLabel || $t('settings.notifications.devices.unnamed'),
          })
        }}
      </p>
      <p v-if="isRemovingThisDevice" class="mt-2">
        {{ $t('settings.notifications.devices.removeDialog.thisDeviceNote') }}
      </p>
    </template>
  </ResponsiveAlertDialog>
</template>

<script setup lang="ts">
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { Callout } from '@/components/lib/ui/callout';
import { StatusBadge } from '@/components/lib/ui/status-badge';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useNotificationCenter } from '@/components/notification-center';
import {
  useInvalidatePushDevices,
  usePushDevices,
  useRemovePushDevice,
  useSendTestPush,
} from '@/composable/data-queries/web-push';
import { useDateLocale } from '@/composable/use-date-locale';
import { useWebPush } from '@/composable/use-web-push';
import { AuthError, extractApiErrorMessage } from '@/js/errors';
import { cn } from '@/lib/utils';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import type { PushDeviceDto } from '@bt/shared/types';
import {
  BellIcon,
  BellOffIcon,
  Loader2Icon,
  MonitorIcon,
  RotateCwIcon,
  SendIcon,
  SmartphoneIcon,
  Trash2Icon,
} from '@lucide/vue';
import { type Component, computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { usePushActions } from '../use-push-actions';

const MOBILE_LABEL_PATTERN = /iphone|ipad|android|home screen/i;
const SKELETON_ROWS = 2;

const { t } = useI18n();
const { formatDistanceToNow } = useDateLocale();
const { addSuccessNotification, addErrorNotification, addWarningNotification } = useNotificationCenter();
const { state, disable, isThisDevice } = useWebPush();
const { turnOn } = usePushActions();
const { devices, isLoading, isError, refetch } = usePushDevices();
const invalidateDevices = useInvalidatePushDevices();
const removeDevice = useRemovePushDevice();
const sendTestPush = useSendTestPush();

const isSendingTest = sendTestPush.isPending;

const deviceToRemove = ref<PushDeviceDto | null>(null);
const isRemoveOpen = ref(false);
const isRemoving = ref(false);

const isRemovingThisDevice = computed(
  () => !!deviceToRemove.value && isThisDevice({ endpointHash: deviceToRemove.value.endpointHash }),
);

const getDeviceIcon = ({ label }: { label: string | null }): Component =>
  label && MOBILE_LABEL_PATTERN.test(label) ? SmartphoneIcon : MonitorIcon;

const describeLastSuccess = ({ device }: { device: PushDeviceDto }): string =>
  device.lastSuccessAt
    ? t('settings.notifications.devices.lastSuccess', {
        time: formatDistanceToNow(new Date(device.lastSuccessAt), { addSuffix: true }),
      })
    : t('settings.notifications.devices.never');

const askToRemove = ({ device }: { device: PushDeviceDto }) => {
  deviceToRemove.value = device;
  isRemoveOpen.value = true;
};

const confirmRemove = async () => {
  const device = deviceToRemove.value;
  if (!device) return;

  isRemoving.value = true;

  try {
    if (isThisDevice({ endpointHash: device.endpointHash })) {
      // Leaves the browser subscription and the server row together.
      await disable();
    } else {
      await removeDevice.mutateAsync({ id: device.id });
    }

    addSuccessNotification(t('settings.notifications.devices.toasts.removed'));
  } catch (error) {
    if (!(error instanceof AuthError)) addErrorNotification(t('settings.notifications.devices.toasts.removeFailed'));
  } finally {
    isRemoving.value = false;
    isRemoveOpen.value = false;
    void invalidateDevices();
  }
};

const sendTest = async () => {
  try {
    const { sent, failed, removed } = await sendTestPush.mutateAsync();
    const message = t('settings.notifications.devices.test.result', { sent, failed, removed });

    if (sent > 0 && failed === 0) addSuccessNotification(message);
    else addWarningNotification(message);
  } catch (error) {
    if (error instanceof AuthError) return;
    addErrorNotification(extractApiErrorMessage(error) || t('settings.notifications.devices.test.failed'));
  }
};
</script>
