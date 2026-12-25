<script setup lang="ts">
import { localDayStart, toDayKey, utcDayKey } from '@/common/utils/date';
import { formatSecurityPrice } from '@/common/utils/format-security-price';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import DateField from '@/components/fields/date-field.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Callout } from '@/components/lib/ui/callout';
import { useSaveCustomSecurityPrices } from '@/composable/data-queries/custom-securities';
import { useSecurityPrices } from '@/composable/data-queries/security-prices';
import { useFormValidation } from '@/composable/form-validator';
import {
  CUSTOM_PRICE_DECIMALS,
  customPriceCalendarOptions,
  useCustomPriceRules,
} from '@/composable/use-custom-price-rules';
import { useDateLocale } from '@/composable/use-date-locale';
import { ROUTES_NAMES } from '@/routes/constants';
import type { CustomSecurityModel, CustomSecurityPriceInput } from '@bt/shared/types/investments';
import { computed, ref, watch } from 'vue';

const props = defineProps<{
  security: Pick<CustomSecurityModel, 'id' | 'symbol' | 'currencyCode'>;
  /** A stored price to change; without it the dialog adds one. */
  editedPrice?: CustomSecurityPriceInput | null;
}>();

const open = defineModel<boolean>('open', { default: false });

const FORM_ID = 'custom-investment-price-form';

const { format } = useDateLocale();
const { data: prices } = useSecurityPrices({ securityId: () => props.security.id });
const { mutateAsync: savePrices, isPending } = useSaveCustomSecurityPrices();

const buildForm = () => ({
  price: props.editedPrice?.price ?? (null as number | null),
  date: props.editedPrice ? localDayStart({ day: props.editedPrice.date }) : new Date(),
});
const form = ref(buildForm());

const rules = useCustomPriceRules();
const { isFormValid, getFieldErrorMessage, touchField, resetValidation } = useFormValidation(
  { form },
  computed(() => ({ form: rules.value })),
);

watch(open, (isOpen) => {
  if (!isOpen) return;
  form.value = buildForm();
  resetValidation();
});

const day = computed(() => toDayKey({ date: form.value.date }));
const replacedPrice = computed(() =>
  props.editedPrice ? undefined : prices.value?.find(({ date }) => utcDayKey({ date }) === day.value),
);

const save = async () => {
  if (isPending.value || !isFormValid()) return;
  try {
    await savePrices({ id: props.security.id, prices: [{ date: day.value, price: form.value.price! }] });
    open.value = false;
  } catch {
    // The mutation shows the error; the dialog stays open for another try.
  }
};
</script>

<template>
  <ResponsiveDialog v-model:open="open" dialog-content-class="max-w-md" :dismissible="!isPending">
    <template #title>
      {{ editedPrice ? $t('dialogs.customInvestment.price.editTitle') : $t('dialogs.customInvestment.price.addTitle') }}
    </template>
    <template #description>
      {{ [security.symbol, editedPrice && format(form.date, 'd MMM yyyy')].filter(Boolean).join(' · ') }}
    </template>

    <form :id="FORM_ID" class="grid gap-4" @submit.prevent="save">
      <InputField
        v-model="form.price"
        type="number"
        only-positive
        autofocus
        :decimals="CUSTOM_PRICE_DECIMALS"
        :label="$t('dialogs.customInvestment.price.label', { currency: security.currencyCode })"
        :placeholder="$t('dialogs.customInvestment.price.placeholder')"
        :error-message="getFieldErrorMessage('form.price')"
        :disabled="isPending"
        @blur="touchField('form.price')"
      />
      <DateField
        v-if="!editedPrice"
        v-model="form.date"
        mode="date"
        :label="$t('dialogs.customInvestment.price.dateLabel')"
        :calendar-options="customPriceCalendarOptions()"
        :error-message="getFieldErrorMessage('form.date')"
        :disabled="isPending"
      />
      <Callout v-if="replacedPrice">
        {{
          $t('dialogs.customInvestment.price.replaceNote', {
            price: formatSecurityPrice({ price: replacedPrice.priceClose, currencyCode: security.currencyCode }),
          })
        }}
      </Callout>
      <Callout v-else-if="!editedPrice && !prices">
        {{ $t('dialogs.customInvestment.price.replaceUnknownNote') }}
      </Callout>
      <i18n-t
        v-if="!editedPrice"
        keypath="dialogs.customInvestment.price.aiNote"
        tag="p"
        class="text-muted-foreground text-sm"
      >
        <template #link>
          <RouterLink
            :to="{ name: ROUTES_NAMES.settingsAiConnectedApps }"
            class="text-primary-text underline-offset-4 hover:underline"
          >
            {{ $t('dialogs.customInvestment.price.aiNoteLink') }}
          </RouterLink>
        </template>
      </i18n-t>
    </form>

    <template #footer>
      <div class="flex justify-end gap-2">
        <Button type="button" variant="outline" :disabled="isPending" @click="open = false">
          {{ $t('common.actions.cancel') }}
        </Button>
        <Button type="submit" :form="FORM_ID" :disabled="isPending" :loading="isPending">
          {{ $t('common.actions.save') }}
        </Button>
      </div>
    </template>
  </ResponsiveDialog>
</template>
