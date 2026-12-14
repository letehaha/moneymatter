<script setup lang="ts">
import CurrencyChip from '@/components/common/currency-chip.vue';
import HintIcon from '@/components/common/hint-icon.vue';
import InputField from '@/components/fields/input-field.vue';
import { Checkbox } from '@/components/lib/ui/checkbox';
import { useFormatCurrency } from '@/composable/formatters';
import type { LoanBreakdown } from '@/composable/use-loan-breakdown';

defineProps<{
  breakdown: LoanBreakdown | null;
  /** Loan currency. */
  currencyCode: string;
  decimals: number;
  isCrossCurrency: boolean;
  /** Loan-side amount for the cross-currency note. */
  crossCurrencyAmount?: number | null;
  isInterestEstimate: boolean;
  disabled?: boolean;
  principalError?: string;
  interestError?: string;
}>();

const principal = defineModel<number | null>('principal', { required: true });
const interest = defineModel<number | null>('interest', { required: true });
const countPrincipalAsSpending = defineModel<boolean>('countPrincipalAsSpending', { required: true });

const emit = defineEmits<{ 'principal-blur': []; 'interest-blur': [] }>();

const { formatAmountByCurrencyCode } = useFormatCurrency();
</script>

<template>
  <div>
    <div class="flex flex-col gap-3 rounded-xl border p-3.5" :class="{ 'bg-muted/40': isCrossCurrency }">
      <div class="text-sm font-semibold">{{ $t('dialogs.loanPayment.breakdown.title') }}</div>

      <p v-if="isCrossCurrency" class="text-muted-foreground text-sm">
        {{
          $t('dialogs.loanPayment.breakdown.crossCurrency', {
            amount:
              crossCurrencyAmount != null
                ? formatAmountByCurrencyCode({ amount: Number(crossCurrencyAmount), currencyCode })
                : currencyCode,
            currency: currencyCode,
          })
        }}
      </p>

      <template v-else>
        <div v-if="breakdown" class="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
          <div v-if="breakdown.principal > 0" class="bg-loan-principal" :style="{ flex: breakdown.principal }" />
          <div v-if="breakdown.interest > 0" class="bg-loan-interest" :style="{ flex: breakdown.interest }" />
          <div v-if="breakdown.other > 0" class="bg-loan-charges" :style="{ flex: breakdown.other }" />
        </div>

        <div>
          <div class="mb-1.5 flex items-center gap-2 text-sm font-medium">
            <span class="bg-loan-principal size-2 rounded-full" aria-hidden="true" />
            {{ $t('dialogs.loanPayment.breakdown.principal') }}
            <HintIcon :content="$t('dialogs.loanPayment.principalHint')" />
          </div>
          <InputField
            v-model="principal"
            type="number"
            :decimals="decimals"
            only-positive
            non-label-wrapper
            :aria-label="$t('dialogs.loanPayment.breakdown.principal')"
            :placeholder="$t('dialogs.loanPayment.principalPlaceholder')"
            :disabled="disabled"
            :error-message="principalError"
            trailing-icon-css-class="px-2"
            @blur="emit('principal-blur')"
          >
            <template #iconTrailing>
              <CurrencyChip :code="currencyCode" />
            </template>
          </InputField>
        </div>

        <div>
          <div class="mb-1.5 flex items-center gap-2 text-sm font-medium">
            <span class="bg-loan-interest size-2 rounded-full" aria-hidden="true" />
            {{ $t('dialogs.loanPayment.breakdown.interest') }}
            <span
              v-if="isInterestEstimate"
              class="bg-warning/15 text-warning-text ml-auto rounded-full px-2 py-0.5 text-xs font-medium"
            >
              {{ $t('dialogs.loanPayment.breakdown.estimate') }}
            </span>
          </div>
          <InputField
            v-model="interest"
            type="number"
            :decimals="decimals"
            only-positive
            non-label-wrapper
            :aria-label="$t('dialogs.loanPayment.breakdown.interest')"
            :placeholder="$t('dialogs.loanPayment.breakdown.interestPlaceholder')"
            :disabled="disabled"
            :error-message="interestError"
            trailing-icon-css-class="px-2"
            @blur="emit('interest-blur')"
          >
            <template #iconTrailing>
              <CurrencyChip :code="currencyCode" />
            </template>
          </InputField>
        </div>

        <div class="flex items-center gap-2 text-sm">
          <span class="bg-loan-charges size-2 rounded-full" aria-hidden="true" />
          <span class="font-medium">{{ $t('dialogs.loanPayment.breakdown.other') }}</span>
          <span class="ml-auto font-medium">
            {{ formatAmountByCurrencyCode({ amount: Math.max(0, breakdown?.other ?? 0), currencyCode }) }}
          </span>
          <span class="text-muted-foreground">{{ $t('dialogs.loanPayment.breakdown.otherHint') }}</span>
        </div>
      </template>
    </div>

    <div v-if="!isCrossCurrency" class="mt-3 flex items-center gap-2">
      <label class="flex cursor-pointer items-center gap-3">
        <Checkbox v-model="countPrincipalAsSpending" :disabled="disabled" />
        <span class="text-sm leading-none font-medium">
          {{ $t('dialogs.loanPayment.countPrincipalAsSpendingLabel') }}
        </span>
      </label>
      <HintIcon :content="$t('dialogs.loanPayment.countPrincipalAsSpendingHint')" />
    </div>
  </div>
</template>
