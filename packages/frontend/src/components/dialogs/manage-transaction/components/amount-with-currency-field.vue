<script lang="ts" setup>
import ResponsiveTooltip from '@/components/common/responsive-tooltip.vue';
import CurrencySelectField from '@/components/fields/currency-select-field.vue';
import FieldError from '@/components/fields/components/field-error.vue';
import FieldLabel from '@/components/fields/components/field-label.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { type ControlSize, controlHeight } from '@/components/lib/ui/control-size';
import { formatUIAmount, getCurrencyDecimals } from '@/js/helpers';
import { cn } from '@/lib/utils';
import { type CurrencyModel } from '@bt/shared/types';
import { format } from 'date-fns';
import { InfoIcon, SparklesIcon } from '@lucide/vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const NONE_KEY = '__none__';

const props = withDefaults(
  defineProps<{
    amount?: number | null;
    currency?: CurrencyModel | null;
    currencies: CurrencyModel[];
    label: string;
    placeholder?: string;
    disabled?: boolean;
    suggestVisible?: boolean;
    suggestedAmount?: number | null;
    suggestedDate?: Date;
    size?: ControlSize;
    errorMessage?: string;
  }>(),
  {
    amount: null,
    currency: null,
    placeholder: undefined,
    disabled: false,
    suggestVisible: false,
    suggestedAmount: null,
    suggestedDate: undefined,
    size: 'default',
    errorMessage: undefined,
  },
);

const emit = defineEmits<{
  'update:amount': [value: number | null];
  'update:currency': [value: CurrencyModel | null];
  'apply-suggestion': [];
  blur: [];
}>();

const { t } = useI18n();

const leadingOptions = computed(() =>
  props.currency ? [{ value: NONE_KEY, label: t('dialogs.manageTransaction.form.originalCurrencyNone') }] : [],
);

const onCurrencyUpdate = (code: string | null) => {
  if (code === NONE_KEY) return emit('update:currency', null);
  emit('update:currency', props.currencies.find((item) => item.code === code) ?? null);
};

const amountDecimals = computed(() => getCurrencyDecimals({ code: props.currency?.code }));

const onAmountUpdate = (value: string | number | null) => {
  emit('update:amount', value === '' || value == null ? null : Number(value));
};

const hintAmount = computed(() =>
  props.suggestedAmount == null ? '' : formatUIAmount(props.suggestedAmount, { currency: props.currency?.code }),
);
const hintDate = computed(() => (props.suggestedDate ? format(props.suggestedDate, 'd MMM') : ''));
</script>

<template>
  <FieldLabel :label="label" only-template>
    <template #label-after>
      <ResponsiveTooltip
        :content="$t('dialogs.manageTransaction.form.originalAmountTooltip')"
        content-class-name="max-w-64"
      >
        <InfoIcon class="text-muted-foreground size-3.5 shrink-0 cursor-help" />
      </ResponsiveTooltip>
    </template>

    <div
      :data-disabled="disabled || undefined"
      :class="
        cn(
          'border-input bg-input-background focus-within:border-ring flex w-full items-stretch overflow-hidden rounded-md border',
          controlHeight[size],
          disabled && 'opacity-50',
          errorMessage && 'border-destructive',
        )
      "
    >
      <div class="grid min-w-0 flex-1 items-center">
        <InputField
          :model-value="amount"
          :size="size"
          type="number"
          :decimals="amountDecimals"
          only-positive
          :placeholder="placeholder"
          :disabled="disabled"
          :aria-label="label"
          class="rounded-none border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0"
          @update:model-value="onAmountUpdate"
          @blur="emit('blur')"
        />
      </div>

      <CurrencySelectField
        :model-value="currency?.code ?? null"
        :currencies="currencies"
        :leading-options="leadingOptions"
        group-linked
        compact
        :disabled="disabled"
        :size="size"
        :placeholder="$t('dialogs.manageTransaction.form.originalCurrencyTriggerEmpty')"
        :trigger-aria-label="$t('dialogs.manageTransaction.form.originalCurrencyLabel')"
        trigger-class="border-input hover:text-foreground data-placeholder:text-muted-foreground w-auto gap-1 rounded-none border-0 border-l bg-transparent px-2.5 focus:ring-0 focus:ring-offset-0"
        class="flex shrink-0 items-center"
        @update:model-value="onCurrencyUpdate"
      />
    </div>
    <FieldError :error-message="errorMessage" />

    <Button
      v-if="suggestVisible && suggestedAmount != null"
      type="button"
      variant="ghost"
      class="text-primary-text hover:text-primary-text mt-1.5 h-auto justify-start gap-1 p-0 text-xs font-normal hover:bg-transparent"
      @click="emit('apply-suggestion')"
    >
      <SparklesIcon class="size-3" />
      <span class="tabular-nums">{{
        $t('dialogs.manageTransaction.form.originalAmountSuggestHint', { amount: hintAmount, date: hintDate })
      }}</span>
      <span aria-hidden="true">·</span>
      <span class="underline">{{ $t('dialogs.manageTransaction.form.originalAmountSuggestApply') }}</span>
    </Button>
  </FieldLabel>
</template>
