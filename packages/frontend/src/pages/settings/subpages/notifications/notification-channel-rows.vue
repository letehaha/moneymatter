<template>
  <div>
    <SettingRow
      v-if="category !== 'unrealizedLoss'"
      :setting-id="`notifications-${category}`"
      :label="$t(`settings.notifications.categories.${category}.label`)"
      :description="$t(`settings.notifications.categories.${category}.description`)"
    >
      <Switch :model-value="isOn" :disabled="isPatching" @update:model-value="save({ enabled: $event })" />
    </SettingRow>

    <div v-if="isOn && hasChannelSettings" class="flex flex-wrap gap-x-6 gap-y-2 px-4 pb-3">
      <label
        v-for="channel in channels"
        :key="channel"
        :class="
          cn(
            'flex cursor-pointer items-center gap-2 text-sm',
            (isLocked(channel) || isUnavailable(channel)) && 'cursor-not-allowed',
            isUnavailable(channel) && 'text-muted-foreground',
          )
        "
      >
        <Checkbox
          :data-testid="`notification-channel-${category}-${channel}`"
          :model-value="isChecked(channel)"
          :disabled="isPatching || isLocked(channel) || isUnavailable(channel)"
          @update:model-value="save({ [channel]: $event === true })"
        />
        <span>{{ $t(`settings.notifications.channels.${channel}`) }}</span>
      </label>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Checkbox } from '@/components/lib/ui/checkbox';
import { Switch } from '@/components/lib/ui/switch';
import { useNotificationCenter } from '@/components/notification-center';
import { usePushConfig, usePushDevices } from '@/composable/data-queries/web-push';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { cn } from '@/lib/utils';
import {
  NOTIFICATION_PREFERENCE_DEFAULTS,
  type NotificationCategory,
  type NotificationChannelPreferences,
  getNotificationChannels,
} from '@bt/shared/types';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import SettingRow from '@/pages/settings/components/setting-row.vue';

type Channel = keyof ReturnType<typeof getNotificationChannels>;

const ALL_CHANNELS: Channel[] = ['inApp', 'push', 'browser', 'email'];

const props = defineProps<{ category: NotificationCategory }>();

const { t } = useI18n();
const { addSuccessNotification } = useNotificationCenter();
const { data: userSettings, patch, isPatching } = useUserSettings();
const { config: pushConfig } = usePushConfig();
const { devices: pushDevices } = usePushDevices();

const isWebPushEnabled = computed(() => pushConfig.value?.enabled === true);
// Browser reaches only subscribed browsers; the server ignores it until one exists. Unknown while loading.
const hasNoPushDevice = computed(() => pushDevices.value?.length === 0);

const resolved = computed<NotificationChannelPreferences>(() => ({
  ...NOTIFICATION_PREFERENCE_DEFAULTS[props.category],
  ...userSettings.value?.notifications?.[props.category],
}));
const channelsOn = computed(() =>
  getNotificationChannels({
    category: props.category,
    preferences: userSettings.value?.notifications,
    browserAvailable: isWebPushEnabled.value && !hasNoPushDevice.value,
  }),
);
const channels = computed(() => ALL_CHANNELS.filter((channel) => channel !== 'browser' || isWebPushEnabled.value));
// A category with no channel of its own (app updates are in-app only) is just its switch.
const hasChannelSettings = ALL_CHANNELS.some((channel) => channel in NOTIFICATION_PREFERENCE_DEFAULTS[props.category]);
// Always on: a channel the category has no setting for (the invitation email is the invitation itself),
// and in-app while push or browser is on.
const isLocked = (channel: Channel) =>
  !(channel in NOTIFICATION_PREFERENCE_DEFAULTS[props.category]) ||
  (channel === 'inApp' && (channelsOn.value.push || channelsOn.value.browser));
const isUnavailable = (channel: Channel) => channel === 'browser' && hasNoPushDevice.value;
const isChecked = (channel: Channel) => isLocked(channel) || channelsOn.value[channel];
// Loss alerts switch on with their thresholds in `unrealizedLossAlerts`.
const isOn = computed(() =>
  props.category === 'unrealizedLoss'
    ? (userSettings.value?.unrealizedLossAlerts?.enabled ?? false)
    : resolved.value.enabled !== false,
);

const save = (update: NotificationChannelPreferences) =>
  patch(
    { notifications: { [props.category]: update } },
    { onSuccess: () => addSuccessNotification(t('settings.notifications.successNotification')) },
  );
</script>
