<template>
  <SettingsSection :title="$t('settings.security.twoFactor.title')">
    <template v-if="isEnabled" #title-after>
      <StatusBadge variant="success">{{ $t('settings.security.twoFactor.statusOn') }}</StatusBadge>
    </template>

    <div v-if="isLoading" class="flex items-center justify-center py-8">
      <Loader2Icon class="text-muted-foreground size-6 animate-spin" />
    </div>

    <div v-else-if="loadFailed" class="flex flex-col items-center gap-3 px-4 py-8 text-center">
      <p class="text-destructive-text text-sm">{{ $t('settings.security.loadError') }}</p>
      <Button variant="outline" size="sm" @click="refetch()">{{ $t('common.actions.retry') }}</Button>
    </div>

    <SettingRow
      v-else-if="!hasPassword"
      :label="$t('settings.security.twoFactor.rows.authenticator.label')"
      :description="$t('settings.security.twoFactor.rows.authenticator.descriptionNoPassword')"
    >
      <Button as-child variant="outline">
        <RouterLink :to="{ name: ROUTES_NAMES.settingsSecurityPassword }">
          {{ $t('settings.security.twoFactor.buttons.setPassword') }}
        </RouterLink>
      </Button>
    </SettingRow>

    <template v-else-if="isEnabled">
      <SettingRow
        :label="$t('settings.security.twoFactor.rows.authenticator.label')"
        :description="$t('settings.security.twoFactor.rows.authenticator.descriptionOn')"
      >
        <Button variant="outline-destructive" @click="openDialog({ mode: 'disable' })">
          <ShieldOffIcon class="size-4" /> {{ $t('settings.security.twoFactor.buttons.turnOff') }}
        </Button>
      </SettingRow>
      <SettingRow
        :label="$t('settings.security.twoFactor.rows.backupCodes.label')"
        :description="$t('settings.security.twoFactor.rows.backupCodes.description')"
      >
        <Button variant="outline" @click="openDialog({ mode: 'backupCodes' })">
          <RefreshCwIcon class="size-4" /> {{ $t('settings.security.twoFactor.buttons.regenerate') }}
        </Button>
      </SettingRow>
      <SettingRow v-if="trustedDevicesFailed" :label="$t('settings.security.twoFactor.rows.trustedDevices.label')">
        <template #description>
          <span class="text-destructive-text">{{ $t('settings.security.loadError') }}</span>
        </template>
        <Button variant="outline" :disabled="isFetchingTrustedDevices" @click="refetchTrustedDevices()">
          {{ $t('common.actions.retry') }}
        </Button>
      </SettingRow>
      <SettingRow
        v-else-if="trustedDeviceCount > 0"
        :label="$t('settings.security.twoFactor.rows.trustedDevices.label')"
        :description="$t('settings.security.twoFactor.rows.trustedDevices.description', { count: trustedDeviceCount })"
      >
        <Button variant="outline-destructive" :disabled="isForgetting" @click="forgetAll()">
          <Loader2Icon v-if="isForgetting" class="size-4 animate-spin" />
          <MonitorOffIcon v-else class="size-4" />
          {{ $t('settings.security.twoFactor.buttons.forgetAll') }}
        </Button>
      </SettingRow>
    </template>

    <SettingRow
      v-else
      :label="$t('settings.security.twoFactor.rows.authenticator.label')"
      :description="$t('settings.security.twoFactor.rows.authenticator.descriptionOff')"
    >
      <Button @click="openDialog({ mode: 'enable' })">
        <ShieldCheckIcon class="size-4" /> {{ $t('settings.security.twoFactor.buttons.turnOn') }}
      </Button>
    </SettingRow>

    <TwoFactorDialog v-model:open="isDialogOpen" :mode="dialogMode" @changed="onChanged()" />
  </SettingsSection>
</template>

<script setup lang="ts">
import { forgetTrustedDevices, getTrustedDevices } from '@/api/user';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const/vue-query';
import { Button } from '@/components/lib/ui/button';
import { StatusBadge } from '@/components/lib/ui/status-badge';
import { useInvalidatingMutation } from '@/composable/data-queries/use-invalidating-mutation';
import SettingRow from '@/pages/settings/components/setting-row.vue';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import { ROUTES_NAMES } from '@/routes/constants';
import { Loader2Icon, MonitorOffIcon, RefreshCwIcon, ShieldCheckIcon, ShieldOffIcon } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';
import { computed, ref } from 'vue';

import { useAuthAccounts } from '../use-auth-accounts';
import { useTwoFactorStatus } from '../use-two-factor-status';
import TwoFactorDialog, { type TwoFactorDialogMode } from './two-factor-dialog.vue';

const { query: accountsQuery, hasPassword } = useAuthAccounts();

const { query: statusQuery, isEnabled } = useTwoFactorStatus();
const queries = [accountsQuery, statusQuery];
const loadFailed = computed(() => queries.some((query) => query.isError.value && query.data.value === undefined));
const isLoading = computed(
  () => queries.some((query) => query.isPending.value) || (loadFailed.value && queries.some((q) => q.isFetching.value)),
);
const refetch = () => queries.forEach((query) => query.refetch());

const {
  data: trustedDevices,
  isSuccess: areTrustedDevicesLoaded,
  isFetching: isFetchingTrustedDevices,
  errorUpdateCount: trustedDevicesErrorCount,
  refetch: refetchTrustedDevices,
} = useQuery({
  queryKey: VUE_QUERY_CACHE_KEYS.authTrustedDevices,
  queryFn: getTrustedDevices,
  enabled: isEnabled,
});
// `isError` turns false during a retry, which would hide the row.
const trustedDevicesFailed = computed(() => !areTrustedDevicesLoaded.value && trustedDevicesErrorCount.value > 0);
const trustedDeviceCount = computed(() => trustedDevices.value?.count ?? 0);

const { mutate: forgetAll, isPending: isForgetting } = useInvalidatingMutation<void, void>({
  mutationFn: forgetTrustedDevices,
  invalidateKeys: [VUE_QUERY_CACHE_KEYS.authTrustedDevices],
  successKey: 'settings.security.twoFactor.notifications.trustedDevicesForgotten',
  errorKey: 'settings.security.twoFactor.errors.generic',
});

const onChanged = () => {
  statusQuery.refetch();
  refetchTrustedDevices();
};

const isDialogOpen = ref(false);
const dialogMode = ref<TwoFactorDialogMode>('enable');
const openDialog = ({ mode }: { mode: TwoFactorDialogMode }) => {
  dialogMode.value = mode;
  isDialogOpen.value = true;
};
</script>
