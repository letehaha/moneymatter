<script setup lang="ts">
import { SECURITY_TYPE_LABEL_KEYS } from '@/common/const/security-type-labels';
import { toDayKey } from '@/common/utils/date';
import PlanRestricted from '@/components/billing/plan-restricted.vue';
import {
  type LogoSelection,
  toLogoPatch,
  toLogoSelection,
  toOptionalLogoPayload,
} from '@/components/common/logo-selection';
import LogoSquareField from '@/components/common/logo-square-field.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import CurrencySelectField from '@/components/fields/currency-select-field.vue';
import DateField from '@/components/fields/date-field.vue';
import InputField from '@/components/fields/input-field.vue';
import SelectField from '@/components/fields/select-field.vue';
import { Button } from '@/components/lib/ui/button';
import { useCreateCustomSecurity, useUpdateCustomSecurity } from '@/composable/data-queries/custom-securities';
import { useFormValidation } from '@/composable/form-validator';
import {
  CUSTOM_PRICE_DECIMALS,
  customPriceCalendarOptions,
  useCustomPriceRules,
} from '@/composable/use-custom-price-rules';
import { required } from '@/js/helpers/validators';
import { useCurrenciesStore, useUserStore } from '@/stores';
import { FEATURES } from '@bt/shared/types';
import {
  CUSTOM_SECURITY_LIMITS,
  CUSTOM_SECURITY_TYPES,
  type CustomSecurityModel,
  type CustomSecurityType,
} from '@bt/shared/types/investments';
import { storeToRefs } from 'pinia';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{
  /** The investment being edited; unset creates a new one. */
  security?: CustomSecurityModel;
  defaultName?: string;
}>();

const emit = defineEmits<{ created: [security: CustomSecurityModel] }>();
const open = defineModel<boolean>('open', { default: false });

const FORM_ID = 'custom-investment-form';

const { t } = useI18n();
const userStore = useUserStore();
const isGated = computed(() => !props.security && userStore.isFeatureGated(FEATURES.custom_investments));
const { baseCurrency, isoCurrencies } = storeToRefs(useCurrenciesStore());

const defaultCurrencyCode = computed(
  () => isoCurrencies.value.find(({ code }) => code === baseCurrency.value?.currencyCode)?.code ?? '',
);

interface CustomInvestmentForm {
  symbol: string;
  name: string;
  securityType: CustomSecurityType | null;
  currencyCode: string;
  exchangeName: string;
  price: number | null;
  date: Date;
}

const buildForm = (): CustomInvestmentForm => ({
  symbol: props.security?.symbol ?? '',
  name: props.security?.name ?? props.defaultName ?? '',
  securityType: props.security?.securityType ?? null,
  currencyCode: props.security?.currencyCode ?? defaultCurrencyCode.value,
  exchangeName: props.security?.exchangeName ?? '',
  price: null,
  date: new Date(),
});
const form = ref(buildForm());
const storedLogo = computed(() => (props.security ? toLogoSelection(props.security) : null));
const logo = ref<LogoSelection | null>(storedLogo.value);

const typeOptions = computed(() =>
  CUSTOM_SECURITY_TYPES.map((value) => ({ value, label: t(SECURITY_TYPE_LABEL_KEYS[value]) })),
);
const selectedType = computed({
  get: () => typeOptions.value.find(({ value }) => value === form.value.securityType) ?? null,
  set: (option) => {
    form.value.securityType = option?.value ?? null;
  },
});

const priceRules = useCustomPriceRules({ isOptional: true });
const { isFormValid, getFieldErrorMessage, touchField, resetValidation } = useFormValidation(
  { form },
  computed(() => ({
    form: {
      symbol: { required },
      name: { required },
      securityType: { required },
      currencyCode: { required },
      ...(!props.security && priceRules.value),
    },
  })),
);

watch(open, (isOpen) => {
  if (!isOpen) return;
  form.value = buildForm();
  logo.value = storedLogo.value;
  resetValidation();
});

const createMutation = useCreateCustomSecurity();
const updateMutation = useUpdateCustomSecurity();
const isPending = computed(() => createMutation.isPending.value || updateMutation.isPending.value);

const save = async () => {
  if (isPending.value || !isFormValid()) return;

  const { symbol, name, securityType, currencyCode, exchangeName, price, date } = form.value;
  const fields = {
    symbol: symbol.trim(),
    name: name.trim(),
    securityType: securityType!,
    exchangeName: exchangeName.trim() || null,
  };

  try {
    if (props.security) {
      await updateMutation.mutateAsync({
        id: props.security.id,
        ...fields,
        ...toLogoPatch({ selection: logo.value, stored: storedLogo.value }),
      });
      open.value = false;
    } else {
      const created = await createMutation.mutateAsync({
        ...fields,
        ...toOptionalLogoPayload({ selection: logo.value }),
        currencyCode,
        ...(price !== null && { price: { date: toDayKey({ date }), price } }),
      });
      open.value = false;
      emit('created', created);
    }
  } catch {
    // The mutation shows the error; the dialog stays open for another try.
  }
};
</script>

<template>
  <ResponsiveDialog v-model:open="open" dialog-content-class="max-w-lg" :dismissible="!isPending">
    <template #title>
      {{ security ? $t('dialogs.customInvestment.form.editTitle') : $t('dialogs.customInvestment.form.createTitle') }}
    </template>
    <template #description>{{ $t('dialogs.customInvestment.form.description') }}</template>

    <PlanRestricted v-if="isGated" :feature="FEATURES.custom_investments" />
    <form v-else :id="FORM_ID" class="@container/custom-investment grid gap-4" @submit.prevent="save">
      <div class="flex items-start gap-3">
        <LogoSquareField
          v-model="logo"
          :name-for-search="form.name"
          :reset-label="$t('common.logo.remove')"
          :disabled="isPending"
          align="with-labeled-field"
        />
        <div class="min-w-0 flex-1">
          <InputField
            v-model="form.name"
            :label="$t('dialogs.customInvestment.form.nameLabel')"
            :placeholder="$t('dialogs.customInvestment.form.namePlaceholder')"
            :maxlength="CUSTOM_SECURITY_LIMITS.nameMaxLength"
            :error-message="getFieldErrorMessage('form.name')"
            :disabled="isPending"
            @blur="touchField('form.name')"
          />
        </div>
      </div>

      <div class="grid items-start gap-4 @sm/custom-investment:grid-cols-2">
        <InputField
          v-model="form.symbol"
          :label="$t('dialogs.customInvestment.form.symbolLabel')"
          :placeholder="$t('dialogs.customInvestment.form.symbolPlaceholder')"
          :maxlength="CUSTOM_SECURITY_LIMITS.symbolMaxLength"
          :error-message="getFieldErrorMessage('form.symbol')"
          :disabled="isPending"
          @blur="touchField('form.symbol')"
        />
        <SelectField
          v-model="selectedType"
          :values="typeOptions"
          :label="$t('dialogs.customInvestment.form.typeLabel')"
          :placeholder="$t('dialogs.customInvestment.form.typePlaceholder')"
          :error-message="getFieldErrorMessage('form.securityType')"
          :disabled="isPending"
        />
        <div>
          <CurrencySelectField
            v-model="form.currencyCode"
            :currencies="isoCurrencies"
            group-linked
            :label="$t('dialogs.customInvestment.form.currencyLabel')"
            :placeholder="$t('dialogs.customInvestment.form.currencyPlaceholder')"
            :error-message="getFieldErrorMessage('form.currencyCode')"
            :disabled="!!security || isPending"
          />
          <p v-if="security" class="text-muted-foreground mt-1.5 text-xs">
            {{ $t('dialogs.customInvestment.form.currencyFixedHint') }}
          </p>
        </div>
        <InputField
          v-model="form.exchangeName"
          :label="$t('dialogs.customInvestment.form.exchangeLabel')"
          :placeholder="$t('dialogs.customInvestment.form.exchangePlaceholder')"
          :maxlength="CUSTOM_SECURITY_LIMITS.exchangeNameMaxLength"
          :disabled="isPending"
        />
      </div>

      <div v-if="!security" class="grid items-start gap-4 @sm/custom-investment:grid-cols-2">
        <InputField
          v-model="form.price"
          type="number"
          only-positive
          :decimals="CUSTOM_PRICE_DECIMALS"
          :label="
            form.currencyCode
              ? $t('dialogs.customInvestment.price.label', { currency: form.currencyCode })
              : $t('dialogs.customInvestment.price.labelNoCurrency')
          "
          :placeholder="$t('dialogs.customInvestment.price.placeholder')"
          :error-message="getFieldErrorMessage('form.price')"
          :disabled="isPending"
          @blur="touchField('form.price')"
        />
        <DateField
          v-model="form.date"
          mode="date"
          :label="$t('dialogs.customInvestment.price.dateLabel')"
          :calendar-options="customPriceCalendarOptions()"
          :error-message="getFieldErrorMessage('form.date')"
          :disabled="isPending"
        />
        <p class="text-muted-foreground text-xs @sm/custom-investment:col-span-2">
          {{ $t('dialogs.customInvestment.form.priceOptionalHint') }}
        </p>
      </div>
    </form>

    <template v-if="!isGated" #footer>
      <div class="flex justify-end gap-2">
        <Button type="button" variant="outline" :disabled="isPending" @click="open = false">
          {{ $t('common.actions.cancel') }}
        </Button>
        <Button type="submit" :form="FORM_ID" :disabled="isPending" :loading="isPending">
          {{ security ? $t('common.actions.save') : $t('dialogs.customInvestment.form.createButton') }}
        </Button>
      </div>
    </template>
  </ResponsiveDialog>
</template>
