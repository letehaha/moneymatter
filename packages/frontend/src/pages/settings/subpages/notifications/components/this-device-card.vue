<template>
  <SettingsSection :title="$t('settings.notifications.thisDevice.title')">
    <div v-if="state === 'checking'" class="flex flex-col gap-3 px-4 py-3" role="status" aria-busy="true">
      <div class="bg-muted h-5 w-1/2 animate-pulse rounded-md" />
      <div class="bg-muted h-4 w-3/4 animate-pulse rounded-md" />
    </div>

    <div v-else-if="state === 'failed'" class="px-4 py-3">
      <Callout variant="warning" data-testid="push-state-failed">
        <p>{{ $t('settings.notifications.thisDevice.setupFailed') }}</p>
        <Button variant="outline" size="xs" class="mt-2" data-testid="push-retry" @click="prepare">
          <RotateCwIcon class="size-4" />
          {{ $t('common.actions.retry') }}
        </Button>
      </Callout>
    </div>

    <div v-else-if="state === 'unsupported'" class="px-4 py-3">
      <Callout variant="info" data-testid="push-state-unsupported">
        {{ $t('settings.notifications.thisDevice.unsupported') }}
      </Callout>
    </div>

    <div v-else-if="state === 'needs-home-screen'" class="px-4 py-3">
      <Callout variant="info" data-testid="push-state-needs-home-screen">
        {{ $t('settings.notifications.thisDevice.needsHomeScreen') }}
      </Callout>
    </div>

    <template v-else-if="TOGGLE_STATES.includes(state)">
      <div v-if="state === 'denied' || needsTapAgain || pushServiceBlock" class="flex flex-col gap-3 px-4 py-3">
        <Callout v-if="state === 'denied'" variant="warning" data-testid="push-state-denied">
          <p>{{ $t('settings.notifications.thisDevice.denied') }}</p>
          <p class="mt-1">{{ $t(`settings.notifications.thisDevice.blockedHint.${blockedHintKey}`) }}</p>
        </Callout>

        <Callout v-if="needsTapAgain" variant="info" data-testid="push-state-tap-again">
          {{ $t('settings.notifications.thisDevice.tapAgain') }}
        </Callout>

        <Callout v-if="pushServiceBlock === 'brave'" variant="warning" data-testid="push-state-brave-blocked">
          <i18n-t keypath="settings.notifications.thisDevice.braveBlocked" tag="span">
            <template #url>
              <ClickToCopy value="brave://settings/privacy" class="align-middle" />
            </template>
          </i18n-t>
        </Callout>

        <Callout
          v-if="pushServiceBlock === 'unreachable'"
          variant="warning"
          data-testid="push-state-push-service-unreachable"
        >
          {{ $t('settings.notifications.thisDevice.pushServiceUnreachable') }}
        </Callout>
      </div>

      <SettingRow
        :label="$t('settings.notifications.thisDevice.toggleLabel')"
        :description="$t('settings.notifications.thisDevice.toggleDescription')"
      >
        <span class="flex items-center gap-2">
          <Loader2Icon v-if="isPending" class="text-muted-foreground size-4 animate-spin" data-testid="push-pending" />
          <Switch
            :model-value="state === 'on'"
            :disabled="isPending || state === 'denied'"
            :aria-label="$t('settings.notifications.thisDevice.toggleLabel')"
            @update:model-value="(value) => (value ? turnOn() : turnOff())"
          />
        </span>
      </SettingRow>
    </template>
  </SettingsSection>
</template>

<script setup lang="ts">
import { getPushBlockedHintKey } from '@/common/utils/push-blocked-hint';
import ClickToCopy from '@/components/common/click-to-copy.vue';
import { Button } from '@/components/lib/ui/button';
import { Callout } from '@/components/lib/ui/callout';
import { Switch } from '@/components/lib/ui/switch';
import { useSafariDetection } from '@/composable/detect-safari';
import { type WebPushState, useWebPush } from '@/composable/use-web-push';
import SettingRow from '@/pages/settings/components/setting-row.vue';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import { Loader2Icon, RotateCwIcon } from '@lucide/vue';

import { usePushActions } from '../use-push-actions';

// The states in which this browser can show the toggle; the others get an explanation instead.
const TOGGLE_STATES: WebPushState[] = ['off', 'on', 'denied'];

const { state, isPending, needsTapAgain, pushServiceBlock, prepare } = useWebPush();
const { turnOn, turnOff } = usePushActions();

const blockedHintKey = getPushBlockedHintKey({
  userAgent: navigator.userAgent,
  isIOS: useSafariDetection().isIOS,
});
</script>
