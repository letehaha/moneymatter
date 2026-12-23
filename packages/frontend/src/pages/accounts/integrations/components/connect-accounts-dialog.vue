<template>
  <ResponsiveDialog v-model:open="isOpen" dialog-content-class="max-w-xl">
    <template #title>{{
      setupConnectionId
        ? $t('pages.integrations.managed.finishTitle')
        : $t('pages.integrations.details.fetchAccountsDialog.title')
    }}</template>
    <template v-if="!setupConnectionId" #description>
      {{ $t('pages.integrations.details.fetchAccountsDialog.description', { providerName }) }}
    </template>

    <div class="flex flex-col gap-4">
      <ConnectionIdentityFields
        v-if="setupConnectionId"
        v-model:name="connectionName"
        v-model:logo="connectionLogo"
        :connection-id="setupConnectionId"
        :disabled="isConnecting"
      />

      <div v-if="isLoading" class="flex flex-col gap-2" aria-hidden="true">
        <div v-for="i in 3" :key="i" class="bg-muted h-14.5 animate-pulse rounded-lg" />
      </div>

      <div v-else-if="errorType" class="border-destructive text-destructive-text rounded-lg border p-4 text-sm">
        <p v-if="errorType === 'forbidden'">
          {{ $t('pages.integrations.details.fetchAccountsDialog.sessionExpired') }}
        </p>
        <p v-else>{{ $t('pages.integrations.details.fetchAccountsDialog.loadFailed') }}</p>
      </div>

      <p v-else-if="accounts && accounts.length === 0" class="text-muted-foreground py-8 text-center text-sm">
        {{ $t('pages.integrations.details.fetchAccountsDialog.noAdditionalAccounts') }}
      </p>

      <template v-else-if="accounts">
        <AccountSelectionList
          v-if="selectableAccounts.length"
          v-model="selectedIds"
          v-model:currency-overrides="currencyOverrides"
          :accounts="selectableAccounts"
          :provider-type="providerType"
          :disabled="isConnecting"
          :get-meta="secondaryMeta"
        />

        <p v-else class="text-muted-foreground py-4 text-center text-sm">
          {{ $t('pages.integrations.details.fetchAccountsDialog.noAdditionalAccounts') }}
        </p>

        <Collapsible v-if="connectedAccounts.length" v-slot="{ open }">
          <CollapsibleTrigger
            class="text-muted-foreground flex items-center gap-2 py-1 text-[11px] font-semibold tracking-[0.14em] uppercase"
          >
            <ChevronRightIcon :class="cn('size-3.5 transition-transform', open && 'rotate-90')" />
            {{ $t('pages.integrations.details.fetchAccountsDialog.alreadyConnected') }}
            <span class="text-muted-foreground/70 font-medium tracking-normal tabular-nums">
              {{ connectedAccounts.length }}
            </span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div class="flex flex-col gap-1.5 pt-1.5">
              <div
                v-for="account in connectedAccounts"
                :key="account.externalId"
                class="bg-card text-muted-foreground flex items-center gap-3 rounded-lg px-3 py-2 text-sm"
              >
                <span class="bg-success-text size-1.5 shrink-0 rounded-full" aria-hidden="true" />
                <AccountVisualChip :account="account" :provider-type="providerType" />
                <span class="min-w-0 flex-1 truncate">{{ account.name }}</span>
                <span class="shrink-0 text-xs whitespace-nowrap tabular-nums">
                  {{ formatAmountByCurrencyCode({ amount: account.balance, currencyCode: account.currency }) }}
                </span>
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </template>

      <Popover.Popover>
        <Popover.PopoverTrigger
          class="text-muted-foreground hover:text-foreground flex w-fit cursor-pointer items-center gap-2 text-sm"
        >
          {{ $t('pages.integrations.details.fetchAccountsDialog.missingAccountsQuestion') }}
          <InfoIcon class="size-4" />
        </Popover.PopoverTrigger>
        <Popover.PopoverContent class="max-w-[320px]">
          <i18n-t
            keypath="pages.integrations.details.fetchAccountsDialog.missingAccountsHint"
            tag="p"
            class="text-sm leading-6"
          >
            <template #section>
              <strong>{{ $t('pages.integrations.details.fetchAccountsDialog.missingAccountsSectionName') }}</strong>
            </template>
            <template #button>
              <strong>{{ $t('pages.integrations.details.fetchAccountsDialog.missingAccountsButtonName') }}</strong>
            </template>
          </i18n-t>
          <p class="text-muted-foreground mt-2 text-sm">
            {{ $t('pages.integrations.details.fetchAccountsDialog.missingAccountsPersist') }}
          </p>
        </Popover.PopoverContent>
      </Popover.Popover>
    </div>

    <template #footer="{ close }">
      <div class="grid w-full gap-3 sm:grid-cols-2">
        <UiButton variant="outline" @click="close">{{ $t('common.actions.cancel') }}</UiButton>
        <UiButton
          :disabled="isConnecting || selectedIds.length === 0 || isMissingCurrencySelection"
          @click="emitConnect"
        >
          <Loader2Icon v-if="isConnecting" class="size-4 animate-spin" />
          {{
            selectedIds.length
              ? $t('pages.integrations.details.fetchAccountsDialog.connectSelectedButton', selectedIds.length)
              : $t('pages.integrations.details.fetchAccountsDialog.selectAccountsButton')
          }}
        </UiButton>
      </div>
    </template>
  </ResponsiveDialog>
</template>

<script lang="ts" setup>
import type { AvailableAccount } from '@/api/bank-data-providers';
import { type LogoSelection, logoSelectionKey, toLogoPatch } from '@/components/common/logo-selection';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/lib/ui/collapsible';
import { useFormatCurrency } from '@/composable';
import * as Popover from '@/components/lib/ui/popover';
import { cn } from '@/lib/utils';
import { BANK_PROVIDER_TYPE, type EntityLogoWritePayload } from '@bt/shared/types';
import { ChevronRightIcon, InfoIcon, Loader2Icon } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { formatIbanCompact, getAccountSecondaryMeta } from '../utils/account-visual';
import { getSuggestedBank } from '../utils/suggested-bank';
import { countMissingCurrencySelections } from '../utils/currency-overrides';
import AccountSelectionList from './account-selection-list.vue';
import AccountVisualChip from './account-visual-chip.vue';
import ConnectionIdentityFields from './connection-identity-fields.vue';

export interface ConnectAccountsPayload {
  externalIds: string[];
  currencyOverrides: Record<string, string>;
  /** Only what differs from the saved name and logo. */
  identity: { providerName?: string } & EntityLogoWritePayload;
}

const props = defineProps<{
  open: boolean;
  accounts: AvailableAccount[] | undefined;
  isLoading: boolean;
  errorType: 'forbidden' | 'generic' | null;
  connectedExternalIds: Set<string>;
  providerName: string;
  logo: LogoSelection | null;
  providerType: BANK_PROVIDER_TYPE | undefined;
  isConnecting: boolean;
  /** Set on the first import of a managed connection, which also asks for its name and logo. */
  setupConnectionId?: string | null;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  connect: [payload: ConnectAccountsPayload];
}>();

const { t } = useI18n();

const isOpen = computed({
  get: () => props.open,
  set: (value) => emit('update:open', value),
});

const suggestedBank = computed(() => getSuggestedBank({ accounts: props.accounts ?? [] }));

const defaultName = computed(() => suggestedBank.value?.name ?? props.providerName);
const connectionName = ref(defaultName.value);
// The accounts, and the bank's name with them, load after the field appears, so typed text must survive.
watch(defaultName, (name, previousName) => {
  if (connectionName.value === previousName) connectionName.value = name;
});

const defaultLogo = computed((): LogoSelection | null => {
  const domain = suggestedBank.value?.logoDomain;
  return props.logo ?? (domain ? { kind: 'brand', domain } : null);
});
const connectionLogo = ref<LogoSelection | null>(defaultLogo.value);
watch(defaultLogo, (logo, previousLogo) => {
  if (logoSelectionKey({ selection: connectionLogo.value }) === logoSelectionKey({ selection: previousLogo })) {
    connectionLogo.value = logo;
  }
});

const getIdentity = () => {
  if (!props.setupConnectionId) return {};
  const name = connectionName.value.trim();
  return {
    ...(name && name !== props.providerName && { providerName: name }),
    ...toLogoPatch({ selection: connectionLogo.value, stored: props.logo }),
  };
};

const selectedIds = ref<string[]>([]);
// externalId → user-picked currency for accounts listed without one (NO_CURRENCY_CODE).
const currencyOverrides = ref<Record<string, string>>({});

// Selected no-currency accounts without a picked currency block the connect.
const isMissingCurrencySelection = computed(
  () =>
    countMissingCurrencySelections({
      accounts: selectableAccounts.value,
      selectedIds: selectedIds.value,
      overrides: currencyOverrides.value,
    }) > 0,
);

const emitConnect = () => {
  if (isMissingCurrencySelection.value) return;
  emit('connect', {
    externalIds: selectedIds.value,
    currencyOverrides: currencyOverrides.value,
    identity: getIdentity(),
  });
};

const selectableAccounts = computed(
  () => props.accounts?.filter((account) => !props.connectedExternalIds.has(account.externalId)) ?? [],
);
const connectedAccounts = computed(
  () => props.accounts?.filter((account) => props.connectedExternalIds.has(account.externalId)) ?? [],
);

const { formatAmountByCurrencyCode } = useFormatCurrency();

const secondaryMeta = (account: AvailableAccount): string | null => {
  const { iban } = getAccountSecondaryMeta({ metadata: account.metadata });
  if (account.creditLimit > 0) {
    return t('pages.integrations.details.fetchAccountsDialog.creditLimitMeta', {
      amount: formatAmountByCurrencyCode({ amount: account.creditLimit, currencyCode: account.currency }),
    });
  }
  if (iban) return formatIbanCompact({ iban });
  if (props.providerType !== BANK_PROVIDER_TYPE.MONOBANK) return account.type;
  return null;
};

watch(isOpen, (open) => {
  if (!open) {
    selectedIds.value = [];
    currencyOverrides.value = {};
  }
});
</script>
