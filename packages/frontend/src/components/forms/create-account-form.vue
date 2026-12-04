<script setup lang="ts">
import { createAccount } from '@/api';
import {
  NO_PAYMENT_TYPE_OPTION,
  NULLABLE_PAYMENT_TYPE_OPTIONS,
  type NullablePaymentTypeOption,
  VUE_QUERY_GLOBAL_PREFIXES,
} from '@/common/const';
import { normalizeExternalUrl, validateOptionalExternalUrl } from '@/common/utils/external-url';
import { MIN_VALUATION_DATE, toValuationDatePayload } from '@/common/utils/valuation-dates';
import AccountLogo from '@/components/common/account-logo.vue';
import CollapsibleSection from '@/components/common/collapsible-section.vue';
import CurrencyChip from '@/components/common/currency-chip.vue';
import DocsLink from '@/components/common/docs-link.vue';
import FieldLabel from '@/components/fields/components/field-label.vue';
import { ACCOUNT_LOGO_TABS, type LogoSelection, toOptionalLogoPayload } from '@/components/common/logo-selection';
import LogoSquareField from '@/components/common/logo-square-field.vue';
import AccountCategoryField from '@/components/fields/account-category-field.vue';
import DateField from '@/components/fields/date-field.vue';
import ExternalUrlField from '@/components/fields/external-url-field.vue';
import InputField from '@/components/fields/input-field.vue';
import SelectField from '@/components/fields/select-field.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import * as Select from '@/components/lib/ui/select';
import { NotificationType, useNotificationCenter } from '@/components/notification-center';
import { useCurrencyName, useFormatCurrency } from '@/composable';
import { useDateLocale } from '@/composable/use-date-locale';
import { useFormValidation } from '@/composable/form-validator';
import { useCurrencyDecimalRule } from '@/composable/use-currency-decimal-rule';
import { getCurrencyDecimals } from '@/js/helpers/currency-decimals';
import * as validators from '@/js/helpers/validators';
import { trackAnalyticsEvent } from '@/lib/posthog';
import { useCurrenciesStore } from '@/stores';
import { useOnboardingStore } from '@/stores/onboarding';
import {
  ACCOUNT_CATEGORIES,
  isValueTrackedCategory,
  isCashCategory,
  isDedicatedFlowAccountCategory,
} from '@bt/shared/types';
import { PlusIcon, ReceiptTextIcon } from '@lucide/vue';
import { useMutation, useQueryClient } from '@tanstack/vue-query';
import { createReusableTemplate } from '@vueuse/core';
import { storeToRefs } from 'pinia';
import { computed, defineAsyncComponent, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import AssetPurchaseFields, { type AssetPurchaseForm } from './asset-purchase-fields.vue';

const AddCurrencyDialog = defineAsyncComponent(() => import('@/components/dialogs/add-currency-dialog.vue'));

const props = defineProps<{ defaultCategory?: ACCOUNT_CATEGORIES }>();
const emit = defineEmits(['created']);

const { t } = useI18n();
const [DefineCurrencyOptions, CurrencyOptions] = createReusableTemplate();
const queryClient = useQueryClient();
const currenciesStore = useCurrenciesStore();
const { addNotification } = useNotificationCenter();
const { formatCurrencyLabel } = useCurrencyName();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { format } = useDateLocale();

const { baseCurrency, systemCurrenciesVerbose } = storeToRefs(currenciesStore);

const defaultCurrency = computed(
  () => systemCurrenciesVerbose.value.linked.find((i) => i.code === baseCurrency.value!.currencyCode)!.code || '',
);

const defaultAccountCategory =
  props.defaultCategory && !isDedicatedFlowAccountCategory(props.defaultCategory)
    ? props.defaultCategory
    : ACCOUNT_CATEGORIES.general;

const form = reactive<{
  name: string;
  currencyCode: string;
  accountCategory: ACCOUNT_CATEGORIES;
  defaultPaymentType: NullablePaymentTypeOption | null;
  initialBalance: number;
  creditLimit: number;
  /** The day the opening value of a value-tracked account is valued at. */
  valueAsOf: Date;
  externalUrl: string;
  /** Chosen brand or monogram. null = no logo; the account renders its account-type chip (accounts have no auto-resolution). */
  logo: LogoSelection | null;
  purchase: AssetPurchaseForm;
}>({
  name: '',
  currencyCode: String(defaultCurrency.value),
  accountCategory: defaultAccountCategory,
  defaultPaymentType: NO_PAYMENT_TYPE_OPTION,
  initialBalance: 0,
  creditLimit: 0,
  valueAsOf: new Date(),
  externalUrl: '',
  logo: null,
  purchase: { purchasePrice: null, otherPurchaseCosts: null, purchaseDate: undefined },
});
const isPurchaseOpen = ref(false);

const purchaseSectionDescription = computed(() => {
  if (isPurchaseOpen.value) return t('forms.assetPurchase.subtitle');

  const { purchasePrice, otherPurchaseCosts, purchaseDate } = form.purchase;
  const amounts = [purchasePrice, otherPurchaseCosts]
    .filter((amount): amount is number => !!amount)
    .map((amount) => formatAmountByCurrencyCode({ amount, currencyCode: form.currencyCode }))
    .join(' + ');
  const summary = [amounts, purchaseDate ? format(purchaseDate, 'PP') : ''].filter(Boolean).join(' · ');

  return summary || t('forms.assetPurchase.collapsedHint');
});

const isCash = computed(() => isCashCategory({ category: form.accountCategory }));
const isValueTracked = computed(() => isValueTrackedCategory({ category: form.accountCategory }));
const valueAsOfOptions = { minDate: MIN_VALUATION_DATE, maxDate: new Date() };

const amountDecimals = computed(() => getCurrencyDecimals({ code: form.currencyCode }));
const currencyDecimal = useCurrencyDecimalRule({ decimals: amountDecimals });

// The credit limit is hidden outside cash categories, so its rule must not block the submit there.
const rules = computed(() => ({
  form: {
    name: { required: validators.required },
    initialBalance: { currencyDecimal: currencyDecimal.rule.value },
    creditLimit: { ...(isCash.value ? { currencyDecimal: currencyDecimal.rule.value } : {}) },
  },
}));

const { isFormValid, touchField, getFieldErrorMessage } = useFormValidation({ form }, rules, undefined, {
  customValidationMessages: { currencyDecimal: currencyDecimal.message },
});

const logoPlaceholderAccount = computed(() => ({
  name: form.name,
  logoDomain: null,
  logoInitials: null,
  logoColor: null,
  logoIcon: null,
  logoImageId: null,
  accountCategory: form.accountCategory,
}));

const createAccountMutation = useMutation({ mutationFn: createAccount });
const showExternalUrlError = ref(false);
const isExternalUrlValid = computed(() => validateOptionalExternalUrl({ value: form.externalUrl }) === null);

const submit = async () => {
  showExternalUrlError.value = true;
  if (createAccountMutation.isPending.value || !isFormValid() || !isExternalUrlValid.value) return;

  const normalizedExternalUrl = normalizeExternalUrl({ value: form.externalUrl });

  try {
    await createAccountMutation.mutateAsync({
      currencyCode: form.currencyCode,
      name: form.name.trim(),
      accountCategory: form.accountCategory,
      // Hidden fields send their empty value, so input typed before a category switch never lands.
      defaultPaymentType: isCash.value ? (form.defaultPaymentType?.value ?? null) : null,
      creditLimit: isCash.value ? form.creditLimit : 0,
      initialBalance: form.initialBalance,
      ...(isValueTracked.value
        ? {
            valueAsOf: toValuationDatePayload({ date: form.valueAsOf }),
            purchasePrice: form.purchase.purchasePrice,
            otherPurchaseCosts: form.purchase.otherPurchaseCosts,
            purchaseDate: form.purchase.purchaseDate
              ? toValuationDatePayload({ date: form.purchase.purchaseDate })
              : null,
          }
        : {}),
      ...(normalizedExternalUrl ? { externalUrl: normalizedExternalUrl } : {}),
      ...toOptionalLogoPayload({ selection: form.logo }),
    });

    trackAnalyticsEvent({
      event: 'account_created',
      properties: {
        currency: form.currencyCode,
      },
    });

    addNotification({
      text: t('forms.createAccount.notifications.success'),
      type: NotificationType.success,
    });

    queryClient.invalidateQueries({
      predicate: (query) => {
        const queryKey = query.queryKey as string[];
        return queryKey.includes(VUE_QUERY_GLOBAL_PREFIXES.transactionChange);
      },
    });

    useOnboardingStore().completeTask('create-account');

    emit('created');
  } catch (error) {
    addNotification({
      text: error instanceof Error ? error.message : t('forms.createAccount.notifications.error'),
      type: NotificationType.error,
    });
  }
};
</script>

<template>
  <form class="grid gap-6" @submit.prevent="submit">
    <DefineCurrencyOptions>
      <Select.SelectContent>
        <template v-for="item of systemCurrenciesVerbose.linked" :key="item.code">
          <Select.SelectItem :value="String(item.code)">
            {{ formatCurrencyLabel({ code: item.code, fallbackName: item.currency }) }}
          </Select.SelectItem>
        </template>

        <AddCurrencyDialog @added="form.currencyCode = String($event)">
          <ui-button type="button" class="mt-4 w-full" variant="link">
            <PlusIcon class="size-4" />
            {{ $t('forms.createAccount.addCurrencyButton') }}
          </ui-button>
        </AddCurrencyDialog>
      </Select.SelectContent>
    </DefineCurrencyOptions>

    <AccountCategoryField v-model="form.accountCategory" :label="$t('forms.createAccount.accountCategoryLabel')" />

    <div class="flex items-start gap-3">
      <div class="min-w-0 flex-1">
        <input-field
          v-model="form.name"
          :label="$t('forms.createAccount.nameLabel')"
          :placeholder="$t('forms.createAccount.namePlaceholder')"
          :error-message="getFieldErrorMessage('form.name')"
          @blur="touchField('form.name')"
        />
      </div>
      <LogoSquareField
        v-model="form.logo"
        :name-for-search="form.name"
        :reset-label="$t('common.logo.remove')"
        :tabs="ACCOUNT_LOGO_TABS"
        size-class="size-10 rounded-lg"
        align="with-labeled-field"
      >
        <template #placeholder>
          <AccountLogo :account="logoPlaceholderAccount" class="size-10 rounded-lg" />
        </template>
      </LogoSquareField>
    </div>

    <FieldLabel v-if="!isValueTracked" :label="$t('forms.createAccount.currencyLabel')">
      <Select.Select v-model="form.currencyCode">
        <Select.SelectTrigger>
          <Select.SelectValue :placeholder="$t('forms.createAccount.currencyPlaceholder')" />
        </Select.SelectTrigger>
        <CurrencyOptions />
      </Select.Select>
    </FieldLabel>

    <input-field
      v-model="form.initialBalance"
      type="number"
      :class="isValueTracked && '[&_input]:pr-28'"
      trailing-icon-css-class="px-0"
      :decimals="amountDecimals"
      :label="
        isValueTracked ? $t('forms.createAccount.currentValueLabel') : $t('forms.createAccount.initialBalanceLabel')
      "
      :placeholder="
        isValueTracked
          ? $t('forms.createAccount.currentValuePlaceholder')
          : $t('forms.createAccount.initialBalancePlaceholder')
      "
      :error-message="getFieldErrorMessage('form.initialBalance')"
      @blur="touchField('form.initialBalance')"
    >
      <template #label-right>
        <DocsLink v-if="isValueTracked" path="/accounts/real-estate-and-valuables/" class="text-xs" />
        <DocsLink v-else path="/accounts/create-an-account/#choose-the-right-initial-balance" class="text-xs">
          {{ $t('forms.createAccount.initialBalanceHelpLink') }}
        </DocsLink>
      </template>
      <template v-if="isValueTracked" #iconTrailing>
        <Select.Select v-model="form.currencyCode">
          <Select.SelectTrigger
            :aria-label="$t('forms.createAccount.currencyLabel')"
            class="bg-input-background w-auto gap-1.5 rounded-l-none px-3 hover:bg-[linear-gradient(var(--color-hover),var(--color-hover))]"
          >
            <CurrencyChip :code="form.currencyCode" />
          </Select.SelectTrigger>
          <CurrencyOptions />
        </Select.Select>
      </template>
    </input-field>

    <DateField
      v-if="isValueTracked"
      v-model="form.valueAsOf"
      mode="date"
      :label="$t('forms.createAccount.valueAsOfLabel')"
      :calendar-options="valueAsOfOptions"
    />

    <CollapsibleSection
      v-if="isValueTracked"
      v-model:open="isPurchaseOpen"
      :title="$t('forms.assetPurchase.sectionTitle')"
      :description="purchaseSectionDescription"
    >
      <template #icon><ReceiptTextIcon /></template>
      <AssetPurchaseFields v-model="form.purchase" :currency-code="form.currencyCode" />
    </CollapsibleSection>

    <SelectField
      v-if="isCash"
      v-model="form.defaultPaymentType"
      :values="NULLABLE_PAYMENT_TYPE_OPTIONS"
      :label-key="(item) => $t(item.label)"
      :label="$t('forms.createAccount.defaultPaymentTypeLabel')"
    />

    <input-field
      v-if="isCash"
      v-model="form.creditLimit"
      type="number"
      :decimals="amountDecimals"
      :label="$t('forms.createAccount.creditLimitLabel')"
      :placeholder="$t('forms.createAccount.creditLimitPlaceholder')"
      :error-message="getFieldErrorMessage('form.creditLimit')"
      @blur="touchField('form.creditLimit')"
    />

    <external-url-field
      v-model="form.externalUrl"
      :label="$t('forms.createAccount.externalUrlLabel')"
      :placeholder="$t('forms.createAccount.externalUrlPlaceholder')"
      :disabled="createAccountMutation.isPending.value"
      :show-error="showExternalUrlError"
    />

    <div class="flex">
      <ui-button type="submit" class="ml-auto min-w-30" :disabled="createAccountMutation.isPending.value">
        {{
          createAccountMutation.isPending.value
            ? $t('forms.createAccount.submitButtonLoading')
            : $t('forms.createAccount.submitButton')
        }}
      </ui-button>
    </div>
  </form>
</template>
