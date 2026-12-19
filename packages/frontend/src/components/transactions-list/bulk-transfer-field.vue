<script lang="ts" setup>
import HintIcon from '@/components/common/hint-icon.vue';
import AccountSelectField from '@/components/fields/account-select-field.vue';
import SelectField from '@/components/fields/select-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Checkbox } from '@/components/lib/ui/checkbox';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { usePortfolios } from '@/composable/data-queries/portfolios';
import { useAccountsStore } from '@/stores';
import { BriefcaseIcon, WalletIcon, XIcon } from '@lucide/vue';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import type { BulkTransferForm } from './bulk-transfer-form';

const form = defineModel<BulkTransferForm>({ required: true });

const emit = defineEmits<{ remove: [] }>();

const { t } = useI18n();
// The picked account is the source for incomes and the destination for expenses, so it must suit both.
const { txTargetableSourceAccountsActiveFirst: accounts } = storeToRefs(useAccountsStore());
const { data: portfolios } = usePortfolios();

const typeItems = computed(() => [
  { value: 'account', label: t('dialogs.manageTransaction.form.destinationTypeAccount'), icon: WalletIcon },
  { value: 'portfolio', label: t('dialogs.manageTransaction.form.destinationTypePortfolio'), icon: BriefcaseIcon },
]);

const update = (patch: Partial<BulkTransferForm>) => {
  form.value = { ...form.value, ...patch };
};
</script>

<template>
  <div class="border-border bg-muted/30 fields-plain grid gap-3 rounded-xl border p-3">
    <div class="flex items-center justify-between gap-2">
      <span class="text-sm font-medium">{{ t('transactions.bulkEdit.transferLabel') }}</span>
      <DesktopOnlyTooltip :content="t('transactions.bulkEdit.transferRemove')">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          :aria-label="t('transactions.bulkEdit.transferRemove')"
          @click="emit('remove')"
        >
          <XIcon class="size-4" />
        </Button>
      </DesktopOnlyTooltip>
    </div>

    <PillTabs
      role="group"
      :aria-label="t('transactions.bulkEdit.transferLabel')"
      :model-value="form.type"
      :items="typeItems"
      size="sm"
      full-width
      @update:model-value="(value) => update({ type: value as BulkTransferForm['type'] })"
    />

    <template v-if="form.type === 'account'">
      <AccountSelectField
        group-by-connection
        include-out-of-wallet
        :label="t('transactions.bulkEdit.transferAccountLabel')"
        :placeholder="t('dialogs.manageTransaction.form.selectAccountPlaceholder')"
        :accounts="accounts"
        :model-value="form.account"
        @update:model-value="(account) => update({ account })"
      />
      <p class="text-muted-foreground text-sm">
        {{ t('transactions.bulkEdit.transferHint') }}
      </p>
    </template>

    <template v-else>
      <SelectField
        :label="t('transactions.bulkEdit.transferPortfolioLabel')"
        :placeholder="
          portfolios?.length === 0
            ? t('dialogs.manageTransaction.form.noPortfoliosExist')
            : t('dialogs.manageTransaction.form.selectPortfolioPlaceholder')
        "
        :values="portfolios ?? []"
        label-key="name"
        value-key="id"
        with-search
        :disabled="!portfolios?.length"
        :model-value="form.portfolio"
        @update:model-value="(portfolio) => update({ portfolio })"
      />

      <div v-if="form.portfolio" class="flex items-center gap-2">
        <label class="flex cursor-pointer items-center gap-3">
          <Checkbox
            :model-value="form.cashAlreadyReflected"
            @update:model-value="(value) => update({ cashAlreadyReflected: !!value })"
          />
          <span class="text-sm leading-none font-medium">
            {{ t('dialogs.manageTransaction.form.portfolioCashAlreadyReflectedLabel') }}
          </span>
        </label>
        <HintIcon :content="t('dialogs.manageTransaction.form.portfolioCashAlreadyReflectedHint')" />
      </div>
    </template>
  </div>
</template>
