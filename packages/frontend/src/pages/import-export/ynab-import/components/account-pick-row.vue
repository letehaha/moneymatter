<template>
  <div class="bg-muted/30 fields-plain rounded-md border px-4 py-3" :class="isSkipped ? 'opacity-60' : ''">
    <div class="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <div class="flex min-w-0 items-baseline gap-2">
        <span class="truncate font-medium">{{ account.originalName }}</span>
        <span class="text-muted-foreground text-xs whitespace-nowrap">
          {{
            $t('pages.importExport.ynabImport.accountRow.transactionsCount', {
              count: account.transactionCount,
            })
          }}
        </span>
      </div>
      <div class="flex items-center gap-2">
        <div class="text-muted-foreground text-xs whitespace-nowrap">
          {{ $t('pages.importExport.ynabImport.accountRow.startingBalance') }}:
          <span class="text-foreground ml-1 text-sm font-semibold">
            {{ formattedStartingBalance }}
          </span>
        </div>
        <DesktopOnlyTooltip :content="skipToggleLabel">
          <UiButton variant="ghost" size="icon-sm" :aria-label="skipToggleLabel" @click="emit('toggle-skip')">
            <Undo2Icon v-if="isSkipped" class="size-4" />
            <BanIcon v-else class="size-4" />
          </UiButton>
        </DesktopOnlyTooltip>
      </div>
    </div>

    <div class="max-w-xs">
      <CurrencySelectField
        group-linked
        :model-value="mapping?.currencyCode ?? ''"
        :currencies="currencies"
        :disabled="isSkipped"
        :label="$t('pages.importExport.ynabImport.accountRow.currencyLabel')"
        :placeholder="$t('pages.importExport.ynabImport.accountRow.currencyPlaceholder')"
        :error-message="currencyErrorMessage"
        @update:model-value="onCurrencySelected"
      />
    </div>

    <p v-if="isSkipped" class="text-muted-foreground mt-2 text-sm">
      {{ $t('importShared.account.willSkip') }}
    </p>
  </div>
</template>

<script setup lang="ts">
import CurrencySelectField from '@/components/fields/currency-select-field.vue';
import { Button as UiButton } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { formatUIAmount } from '@/js/helpers';
import type { CurrencyModel, YnabAccountMappingValue, YnabParseAccount } from '@bt/shared/types';
import { BanIcon, Undo2Icon } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const CURRENCY_CODE_LENGTH = 3;

const props = defineProps<{
  account: YnabParseAccount;
  mapping: YnabAccountMappingValue | undefined;
  currencies: CurrencyModel[];
}>();

const emit = defineEmits<{
  (e: 'update', mapping: YnabAccountMappingValue): void;
  (e: 'toggle-skip'): void;
}>();

const { t } = useI18n();

const isSkipped = computed(() => props.mapping?.skip === true);

const skipToggleLabel = computed(() =>
  isSkipped.value ? t('pages.importExport.ynabImport.accountRow.undoSkip') : t('importShared.action.skip'),
);

const formattedStartingBalance = computed(() =>
  formatUIAmount(props.account.startingBalance, {
    currency: props.mapping?.currencyCode || props.account.detectedCurrency || undefined,
  }),
);

const currencyErrorMessage = computed(() => {
  if (isSkipped.value) return undefined;
  if (props.mapping?.currencyCode.length === CURRENCY_CODE_LENGTH) return undefined;
  return t('pages.importExport.ynabImport.accountRow.currencyInvalid');
});

function onCurrencySelected(code: string) {
  emit('update', { ...props.mapping, currencyCode: code });
}
</script>
