<template>
  <div class="flex flex-col gap-3">
    <SettingsSection
      setting-id="login-methods"
      :title="$t('settings.security.loginMethods.title')"
      :description="$t('settings.security.loginMethods.description')"
    >
      <div v-if="isLoading" class="flex items-center justify-center py-8">
        <Loader2Icon class="text-muted-foreground size-6 animate-spin" />
      </div>

      <div v-else-if="loadFailed" class="flex flex-col items-center gap-3 px-4 py-8 text-center">
        <p class="text-destructive-text text-sm">{{ $t('settings.security.loadError') }}</p>
        <Button variant="outline" size="sm" @click="retryLoad">{{ $t('common.actions.retry') }}</Button>
      </div>

      <template v-else>
        <div v-for="provider in visibleProviders" :key="provider" class="flex items-center gap-3 px-4 py-3">
          <div class="bg-muted flex size-8 shrink-0 items-center justify-center rounded-md">
            <component :is="providerIcons[provider]" class="size-4" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">{{ getProviderName({ provider }) }}</p>
            <p v-if="getAccountByProvider(provider)" class="text-muted-foreground truncate text-xs">
              {{
                $t('settings.security.loginMethods.oauth.connectedAs', {
                  email: $t('settings.security.loginMethods.oauth.accountName', {
                    provider: getProviderName({ provider }),
                  }),
                })
              }}
            </p>
            <p v-else class="text-muted-foreground text-xs">
              {{ $t('settings.security.loginMethods.oauth.notConnected') }}
            </p>
          </div>
          <Button
            v-if="getAccountByProvider(provider)"
            variant="outline"
            size="xs"
            :disabled="!canDisconnect || isDisconnecting"
            @click="providerToDisconnect = provider"
          >
            <Loader2Icon v-if="isDisconnecting" class="size-4 animate-spin" />
            {{ $t('settings.security.loginMethods.oauth.disconnect') }}
          </Button>
          <DemoRestricted v-else feature="connect_oauth_provider">
            <Button
              variant="outline"
              size="xs"
              :disabled="isConnecting || isDemo"
              @click="handleConnectOAuth({ provider })"
            >
              <Loader2Icon v-if="isConnecting" class="size-4 animate-spin" />
              {{ $t('settings.security.loginMethods.oauth.connect') }}
            </Button>
          </DemoRestricted>
        </div>

        <div class="flex items-center gap-3 px-4 py-3">
          <div class="bg-muted flex size-8 shrink-0 items-center justify-center rounded-md">
            <LockIcon class="text-muted-foreground size-4" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">{{ $t('settings.security.loginMethods.password.title') }}</p>
            <p class="text-muted-foreground text-xs">
              {{
                hasPassword
                  ? $t('settings.security.loginMethods.password.passwordSet')
                  : $t('settings.security.loginMethods.password.noPassword')
              }}
            </p>
          </div>
          <span class="text-muted-foreground text-sm">
            {{
              hasPassword
                ? $t('settings.security.loginMethods.password.manageInTab')
                : $t('settings.security.loginMethods.password.setupInTab')
            }}
          </span>
        </div>

        <div data-setting-id="passkeys" class="flex items-center gap-3 px-4 py-3">
          <div class="bg-muted flex size-8 shrink-0 items-center justify-center rounded-md">
            <KeyRoundIcon class="text-muted-foreground size-4" />
          </div>
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium">{{ $t('settings.security.loginMethods.passkeys.title') }}</p>
            <p class="text-muted-foreground text-xs">
              {{
                passkeys.length === 0
                  ? $t('settings.security.loginMethods.passkeys.noPasskeys')
                  : $t('settings.security.loginMethods.passkeys.passkeyCount', { count: passkeys.length })
              }}
            </p>
          </div>
          <DemoRestricted feature="add_passkey">
            <Button variant="outline" size="xs" :disabled="isAddingPasskey || isDemo" @click="handleAddPasskey">
              <Loader2Icon v-if="isAddingPasskey" class="size-4 animate-spin" />
              <PlusIcon v-else class="size-4" />
              {{ $t('settings.security.loginMethods.passkeys.addButton') }}
            </Button>
          </DemoRestricted>
        </div>

        <div
          v-for="passkey in passkeys"
          :key="passkey.id"
          class="flex min-h-12 items-center justify-between gap-2 py-2 pr-4 pl-15"
        >
          <form
            v-if="editingPasskeyId === passkey.id"
            class="flex flex-1 items-center gap-2"
            @submit.prevent="handleRenamePasskey(passkey.id)"
          >
            <InputField
              v-model="editingName"
              size="xs"
              class="flex-1"
              autofocus
              :placeholder="$t('settings.security.loginMethods.passkeys.renamePlaceholder')"
              @keydown.esc="editingPasskeyId = null"
            />
            <DesktopOnlyTooltip :content="$t('common.actions.save')">
              <Button type="submit" size="icon-sm" :disabled="!editingName.trim() || isRenamingPasskey">
                <Loader2Icon v-if="isRenamingPasskey" class="size-4 animate-spin" />
                <CheckIcon v-else class="size-4" />
              </Button>
            </DesktopOnlyTooltip>
            <DesktopOnlyTooltip :content="$t('common.actions.cancel')">
              <Button type="button" variant="ghost" size="icon-sm" @click="editingPasskeyId = null">
                <XIcon class="size-4" />
              </Button>
            </DesktopOnlyTooltip>
          </form>
          <template v-else>
            <div class="flex min-w-0 items-center gap-3">
              <FingerprintIcon class="text-muted-foreground size-4 shrink-0" />
              <div class="min-w-0">
                <p class="truncate text-sm font-medium">
                  {{ passkey.name || $t('settings.security.loginMethods.passkeys.passkeyName') }}
                </p>
                <p class="text-muted-foreground text-xs">
                  {{ $t('settings.security.loginMethods.passkeys.added', { date: formatDate(passkey.createdAt) }) }}
                </p>
              </div>
            </div>
            <div class="flex items-center">
              <DesktopOnlyTooltip :content="$t('settings.security.loginMethods.passkeys.rename')">
                <Button variant="ghost" size="icon-sm" @click="startRenamePasskey(passkey)">
                  <PencilIcon class="size-4" />
                </Button>
              </DesktopOnlyTooltip>
              <DesktopOnlyTooltip :content="$t('common.actions.delete')">
                <Button
                  variant="ghost-destructive"
                  size="icon-sm"
                  :disabled="!canDisconnect || isDeletingPasskey === passkey.id"
                  @click="passkeyToDelete = passkey"
                >
                  <Loader2Icon v-if="isDeletingPasskey === passkey.id" class="size-4 animate-spin" />
                  <TrashIcon v-else class="size-4" />
                </Button>
              </DesktopOnlyTooltip>
            </div>
          </template>
        </div>
      </template>
    </SettingsSection>

    <p v-if="!isLoading && !loadFailed && !canDisconnect && hasAnyOAuthAccount" class="text-muted-foreground text-sm">
      <AlertTriangleIcon class="mr-1 inline size-4" />
      {{ $t('settings.security.loginMethods.warningOneMethod') }}
    </p>

    <ResponsiveAlertDialog
      :open="!!providerToDisconnect"
      :confirm-label="$t('settings.security.loginMethods.oauth.disconnect')"
      confirm-variant="destructive"
      :confirm-disabled="isDisconnecting"
      @update:open="(open) => !open && (providerToDisconnect = null)"
      @confirm="handleDisconnectOAuth"
    >
      <template #title>
        {{
          $t('settings.security.loginMethods.oauth.disconnectConfirmTitle', {
            provider: providerToDisconnect ? getProviderName({ provider: providerToDisconnect }) : '',
          })
        }}
      </template>
      <template #description>
        {{
          $t('settings.security.loginMethods.oauth.disconnectConfirmDescription', {
            provider: providerToDisconnect ? getProviderName({ provider: providerToDisconnect }) : '',
          })
        }}
      </template>
    </ResponsiveAlertDialog>

    <ResponsiveAlertDialog
      :open="!!passkeyToDelete"
      :confirm-label="$t('common.actions.delete')"
      confirm-variant="destructive"
      :confirm-disabled="!!isDeletingPasskey"
      @update:open="(open) => !open && (passkeyToDelete = null)"
      @confirm="handleDeletePasskey"
    >
      <template #title>{{ $t('settings.security.loginMethods.passkeys.deleteConfirmTitle') }}</template>
      <template #description>
        {{
          $t('settings.security.loginMethods.passkeys.deleteConfirmDescription', {
            name: passkeyToDelete?.name || $t('settings.security.loginMethods.passkeys.passkeyName'),
          })
        }}
      </template>
    </ResponsiveAlertDialog>
  </div>
</template>

<script setup lang="ts">
import { AppleIcon, GithubIcon, GoogleIcon } from '@/components/auth';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import DemoRestricted from '@/components/demo/demo-restricted.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useNotificationCenter } from '@/components/notification-center';
import { useAuthFeatures } from '@/composable';
import { UnexpectedError, getAuthErrorMessage } from '@/js/errors';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const/vue-query';
import { authClient } from '@/lib/auth-client';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import { useAuthStore, useUserStore } from '@/stores';
import { OAUTH_PROVIDER, OAUTH_PROVIDERS_LIST } from '@bt/shared/types';
import {
  AlertTriangleIcon,
  CheckIcon,
  FingerprintIcon,
  KeyRoundIcon,
  Loader2Icon,
  LockIcon,
  PencilIcon,
  PlusIcon,
  ShieldUserIcon,
  TrashIcon,
  XIcon,
} from '@lucide/vue';
import { format } from 'date-fns';
import { storeToRefs } from 'pinia';
import { useQuery } from '@tanstack/vue-query';
import { type Component, computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import { useAuthAccounts } from '../use-auth-accounts';

const providerIcons: Record<OAUTH_PROVIDER, Component> = {
  [OAUTH_PROVIDER.google]: GoogleIcon,
  [OAUTH_PROVIDER.github]: GithubIcon,
  [OAUTH_PROVIDER.apple]: AppleIcon,
  [OAUTH_PROVIDER.oidc]: ShieldUserIcon,
};

interface Passkey {
  id: string;
  name?: string | null;
  createdAt: Date;
}

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const userStore = useUserStore();
const { isDemo } = storeToRefs(userStore);
const { t } = useI18n();
const { addErrorNotification, addSuccessNotification } = useNotificationCenter();

const isConnecting = ref(false);
const isDisconnecting = ref(false);
const providerToDisconnect = ref<OAUTH_PROVIDER | null>(null);
const isAddingPasskey = ref(false);
const isDeletingPasskey = ref<string | null>(null);
const passkeyToDelete = ref<Passkey | null>(null);
const editingPasskeyId = ref<string | null>(null);
const editingName = ref('');
const isRenamingPasskey = ref(false);

const { query: accountsQuery, accounts, hasPassword } = useAuthAccounts();
const passkeysQuery = useQuery({
  queryKey: VUE_QUERY_CACHE_KEYS.authPasskeys,
  queryFn: async (): Promise<Passkey[]> => {
    const { data, error } = await authClient.passkey.listUserPasskeys();
    if (error) throw new UnexpectedError(error.message, error);
    return data;
  },
});
const passkeys = computed(() => passkeysQuery.data.value ?? []);
const loadFailed = computed(
  () =>
    (accountsQuery.isError.value && !accountsQuery.data.value) ||
    (passkeysQuery.isError.value && !passkeysQuery.data.value),
);
const isLoading = computed(
  () =>
    accountsQuery.isPending.value ||
    passkeysQuery.isPending.value ||
    (loadFailed.value && (accountsQuery.isFetching.value || passkeysQuery.isFetching.value)),
);
const retryLoad = () => Promise.all([accountsQuery.refetch(), passkeysQuery.refetch()]);

const getAccountByProvider = (provider: OAUTH_PROVIDER) => accounts.value.find((a) => a.providerId === provider);

const { isProviderEnabled, getProviderName } = useAuthFeatures();

// Accounts on unconfigured providers can't sign in, so they're hidden and don't count as login methods.
const visibleProviders = computed(() => OAUTH_PROVIDERS_LIST.filter((provider) => isProviderEnabled({ provider })));

const hasAnyOAuthAccount = computed(() => visibleProviders.value.some((p) => getAccountByProvider(p)));

// Count total login methods
const loginMethodCount = computed(() => {
  const oauthCount = visibleProviders.value.filter((p) => getAccountByProvider(p)).length;
  const passkeyCount = passkeys.value.length;
  const passwordCount = hasPassword.value ? 1 : 0;
  return oauthCount + passkeyCount + passwordCount;
});

const canDisconnect = computed(() => loginMethodCount.value > 1);

const formatDate = (dateStr: string | Date) => format(new Date(dateStr), 'P');

const handleConnectOAuth = async ({ provider }: { provider: OAUTH_PROVIDER }) => {
  const providerName = getProviderName({ provider });
  try {
    isConnecting.value = true;
    sessionStorage.setItem('oauth_return_url', window.location.pathname);
    const { error } = await authClient.linkSocial({
      provider,
      callbackURL: `${window.location.origin}/auth/callback`,
    });
    if (error) throw new UnexpectedError(error.message, error);
  } catch (error) {
    addErrorNotification(
      await getAuthErrorMessage({
        error,
        fallbackKey: 'settings.security.loginMethods.notifications.oauthConnectFailed',
        params: { provider: providerName },
      }),
    );
  } finally {
    isConnecting.value = false;
  }
};

const handleDisconnectOAuth = async () => {
  const provider = providerToDisconnect.value;
  if (!provider) return;

  const account = getAccountByProvider(provider);
  const providerName = getProviderName({ provider });

  if (!account || !canDisconnect.value) return;

  try {
    isDisconnecting.value = true;
    const { error } = await authClient.unlinkAccount({ accountId: account.id });
    if (error) throw new UnexpectedError(error.message, error);
    addSuccessNotification(
      t('settings.security.loginMethods.notifications.oauthDisconnectSuccess', { provider: providerName }),
    );
    providerToDisconnect.value = null;
    await accountsQuery.refetch();
  } catch (error) {
    addErrorNotification(
      await getAuthErrorMessage({
        error,
        fallbackKey: 'settings.security.loginMethods.notifications.oauthDisconnectFailed',
        params: { provider: providerName },
      }),
    );
  } finally {
    isDisconnecting.value = false;
  }
};

const handleAddPasskey = async () => {
  try {
    isAddingPasskey.value = true;
    await authStore.registerPasskey();
    addSuccessNotification(t('settings.security.loginMethods.notifications.passkeyAddSuccess'));
    await passkeysQuery.refetch();
  } catch (error) {
    addErrorNotification(
      await getAuthErrorMessage({
        error,
        fallbackKey: 'settings.security.loginMethods.notifications.passkeyAddFailed',
      }),
    );
  } finally {
    isAddingPasskey.value = false;
  }
};

const startRenamePasskey = (passkey: Passkey) => {
  editingPasskeyId.value = passkey.id;
  editingName.value = passkey.name ?? '';
};

const handleRenamePasskey = async (passkeyId: string) => {
  const name = editingName.value.trim();
  if (!name) return;

  try {
    isRenamingPasskey.value = true;
    const { error } = await authClient.passkey.updatePasskey({ id: passkeyId, name });
    if (error) throw new UnexpectedError(error.message, error);
    editingPasskeyId.value = null;
    await passkeysQuery.refetch();
  } catch (error) {
    addErrorNotification(
      await getAuthErrorMessage({
        error,
        fallbackKey: 'settings.security.loginMethods.notifications.passkeyRenameFailed',
      }),
    );
  } finally {
    isRenamingPasskey.value = false;
  }
};

const handleDeletePasskey = async () => {
  const passkeyId = passkeyToDelete.value?.id;
  if (!passkeyId || !canDisconnect.value) return;

  try {
    isDeletingPasskey.value = passkeyId;
    const { error } = await authClient.passkey.deletePasskey({ id: passkeyId });
    if (error) throw new UnexpectedError(error.message, error);
    addSuccessNotification(t('settings.security.loginMethods.notifications.passkeyRemoveSuccess'));
    passkeyToDelete.value = null;
    await passkeysQuery.refetch();
  } catch (error) {
    addErrorNotification(
      await getAuthErrorMessage({
        error,
        fallbackKey: 'settings.security.loginMethods.notifications.passkeyRemoveFailed',
      }),
    );
  } finally {
    isDeletingPasskey.value = null;
  }
};

onMounted(() => {
  // Check for OAuth error from callback redirect
  const oauthError = route.query.oauth_error as string | undefined;
  if (oauthError) {
    addErrorNotification(oauthError);
    // Clean up the URL without triggering a navigation
    router.replace({ query: {} });
  }
});
</script>
