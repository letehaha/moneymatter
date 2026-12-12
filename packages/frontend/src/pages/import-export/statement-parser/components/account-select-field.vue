<script setup lang="ts">
import AccountLogo from '@/components/common/account-logo.vue';
import CurrencyChip from '@/components/common/currency-chip.vue';
import ResponsiveTooltip from '@/components/common/responsive-tooltip.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import * as Select from '@/components/lib/ui/select';
import type { AccountModel } from '@bt/shared/types';
import { InfoIcon, XIcon } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const { t } = useI18n();

const props = defineProps<{
  modelValue: AccountModel | null;
  accounts: AccountModel[];
  detectedCurrency?: string | null;
  placeholder?: string;
  disabled?: boolean;
  isNewAccount?: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: AccountModel | null];
}>();

const searchQuery = ref('');
const isOpen = ref(false);

// Helper to check if account is linked to a bank
const isLinkedToBank = (account: AccountModel) => !!account.externalId;

const filteredAccounts = computed(() => {
  const query = searchQuery.value.toLowerCase();
  if (!query) return props.accounts;
  return props.accounts.filter(
    (account) => account.name.toLowerCase().includes(query) || account.currencyCode.toLowerCase().includes(query),
  );
});

// Selectable accounts: matching currency AND not linked to bank
const selectableAccounts = computed(() => {
  if (!props.detectedCurrency) {
    return filteredAccounts.value.filter((account) => !isLinkedToBank(account));
  }
  return filteredAccounts.value.filter(
    (account) => account.currencyCode === props.detectedCurrency && !isLinkedToBank(account),
  );
});

// Different currency accounts (disabled)
const differentCurrencyAccounts = computed(() => {
  if (!props.detectedCurrency) {
    return [];
  }
  return filteredAccounts.value.filter(
    (account) => account.currencyCode !== props.detectedCurrency && !isLinkedToBank(account),
  );
});

// Bank-linked accounts (disabled)
const linkedToBankAccounts = computed(() => {
  return filteredAccounts.value.filter((account) => isLinkedToBank(account));
});

const selectedKey = computed({
  get: () => (props.modelValue ? String(props.modelValue.id) : ''),
  set: (key: string) => {
    const newValue = props.accounts.find((account) => String(account.id) === key) ?? null;
    searchQuery.value = '';
    emit('update:modelValue', newValue);
  },
});

// Reset search when dropdown closes
watch(isOpen, (open) => {
  if (!open) {
    searchQuery.value = '';
  }
});
</script>

<template>
  <Select.Select v-model="selectedKey" :disabled="disabled" @update:open="isOpen = $event">
    <Select.SelectTrigger class="w-full">
      <Select.SelectValue :placeholder="placeholder ?? $t('pages.statementParser.selectAccount')">
        <template v-if="modelValue">
          <span class="flex min-w-0 items-center gap-1.5">
            <AccountLogo :account="modelValue" class="size-5 shrink-0" />
            <span class="truncate">{{ modelValue.name }}</span>
            <CurrencyChip :code="modelValue.currencyCode" />
            <span v-if="isNewAccount" class="text-primary-text shrink-0">
              {{ t('pages.statementParser.accountSelect.newlyCreated') }}
            </span>
          </span>
        </template>
        <template v-else>
          {{ placeholder ?? $t('pages.statementParser.selectAccount') }}
        </template>
      </Select.SelectValue>
    </Select.SelectTrigger>

    <Select.SelectContent class="max-h-80">
      <!-- Search input -->
      <div class="p-2">
        <InputField
          v-model="searchQuery"
          type="text"
          :placeholder="$t('pages.statementParser.searchAccounts')"
          trailing-icon-css-class="px-0"
          @keydown.stop
        >
          <template #iconTrailing>
            <template v-if="searchQuery">
              <Button variant="ghost" size="icon" @click.stop="searchQuery = ''">
                <XIcon class="size-4" />
              </Button>
            </template>
          </template>
        </InputField>
      </div>

      <!-- Selectable accounts (matching currency, not linked to bank) -->
      <Select.SelectGroup v-if="selectableAccounts.length > 0">
        <Select.SelectLabel v-if="detectedCurrency" class="text-muted-foreground text-xs">
          {{ t('pages.statementParser.accountSelect.currencyAccounts', { currency: detectedCurrency }) }}
        </Select.SelectLabel>
        <Select.SelectItem v-for="account in selectableAccounts" :key="account.id" :value="String(account.id)">
          <span class="flex min-w-0 items-center gap-2">
            <AccountLogo :account="account" class="size-6 shrink-0" />
            <span>
              {{ account.name }}
              <CurrencyChip class="ml-1" :code="account.currencyCode" />
              <span v-if="isNewAccount && modelValue?.id === account.id" class="text-primary-text ml-1">
                {{ t('pages.statementParser.accountSelect.newlyCreated') }}
              </span>
            </span>
          </span>
        </Select.SelectItem>
      </Select.SelectGroup>

      <!-- Different currency accounts (disabled) -->
      <template v-if="differentCurrencyAccounts.length > 0">
        <Select.SelectSeparator v-if="selectableAccounts.length > 0" />
        <Select.SelectGroup>
          <Select.SelectLabel class="text-muted-foreground text-xs">
            {{ t('pages.statementParser.accountSelect.differentCurrency') }}
          </Select.SelectLabel>
          <Select.SelectItem
            v-for="account in differentCurrencyAccounts"
            :key="account.id"
            :value="String(account.id)"
            disabled
          >
            <span class="flex min-w-0 items-center gap-2">
              <AccountLogo :account="account" class="size-6 shrink-0" />
              <span>
                {{ account.name }}
                <CurrencyChip class="ml-1" :code="account.currencyCode" />
              </span>
            </span>
          </Select.SelectItem>
        </Select.SelectGroup>
      </template>

      <!-- Bank-linked accounts (disabled) -->
      <template v-if="linkedToBankAccounts.length > 0">
        <Select.SelectSeparator v-if="selectableAccounts.length > 0 || differentCurrencyAccounts.length > 0" />
        <Select.SelectGroup>
          <Select.SelectLabel class="text-muted-foreground flex items-center gap-1 text-xs">
            {{ t('pages.statementParser.accountSelect.linkedToBanks') }}
            <ResponsiveTooltip :content="t('pages.statementParser.accountSelect.linkedToBanksTooltip')">
              <InfoIcon class="size-3 cursor-help" />
            </ResponsiveTooltip>
          </Select.SelectLabel>
          <Select.SelectItem
            v-for="account in linkedToBankAccounts"
            :key="account.id"
            :value="String(account.id)"
            disabled
          >
            <span class="flex min-w-0 items-center gap-2">
              <AccountLogo :account="account" class="size-6 shrink-0" />
              <span>
                {{ account.name }}
                <CurrencyChip class="ml-1" :code="account.currencyCode" />
              </span>
            </span>
          </Select.SelectItem>
        </Select.SelectGroup>
      </template>

      <!-- No accounts found -->
      <div
        v-if="
          selectableAccounts.length === 0 && differentCurrencyAccounts.length === 0 && linkedToBankAccounts.length === 0
        "
        class="text-muted-foreground py-4 text-center text-sm"
      >
        {{ t('pages.statementParser.accountSelect.noAccountsFound') }}
      </div>
    </Select.SelectContent>
  </Select.Select>
</template>
