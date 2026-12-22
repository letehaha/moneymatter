<script setup lang="ts">
/**
 * Import-wide "update account balances from imported transactions" checkbox,
 * shared by the CSV, OFX, Budget Bakers Wallet and MS Money wizards. Purely presentational:
 * the parent store owns the value (seeded from the persisted
 * `import.recalculateAccountBalance` user setting and written back on execute).
 */
import DocsLink from '@/components/common/docs-link.vue';
import { Checkbox } from '@/components/lib/ui/checkbox';
import type { BankTargets } from '@/pages/import-export/utils/bank-targets';

const model = defineModel<boolean>({ required: true });

withDefaults(
  defineProps<{
    /** Persisted preference is still loading; the checkbox is disabled so the shown "off" isn't taken as a resolved choice. */
    settingsLoading?: boolean;
    /** Persisted preference failed to load; a non-blocking hint tells the user the fallback is off. */
    settingsLoadFailed?: boolean;
    /** The bank sets a bank account's balance, so the checkbox is hidden when every target is one. */
    bankTargets?: BankTargets;
  }>(),
  { settingsLoading: false, settingsLoadFailed: false },
);
</script>

<template>
  <p v-if="bankTargets?.isEveryTargetBank" data-testid="bank-balance-hint" class="text-muted-foreground text-sm">
    {{ $t('importShared.bankBalanceHint') }}
  </p>
  <div v-else class="border-border overflow-hidden rounded-md border">
    <label class="hover:bg-hover flex cursor-pointer items-start gap-3 p-4 transition-colors">
      <Checkbox
        :model-value="model"
        :disabled="settingsLoading"
        class="mt-0.5"
        @update:model-value="(value) => (model = !!value)"
      />
      <span class="grid gap-0.5">
        <span class="text-sm font-medium">{{ $t('importShared.recalculateBalance.label') }}</span>
        <span class="text-muted-foreground text-xs">
          {{ $t('importShared.recalculateBalance.hint') }}
          <DocsLink path="/import/import-from-csv/#how-an-import-affects-balances" @click.stop />
        </span>
        <span v-if="bankTargets?.hasBankTarget" class="text-muted-foreground text-xs">
          {{ $t('importShared.bankBalanceMixedHint') }}
        </span>
        <span v-if="settingsLoadFailed" class="text-warning-text text-xs">
          {{ $t('importShared.recalculateBalance.loadFailedHint') }}
        </span>
      </span>
    </label>
  </div>
</template>
