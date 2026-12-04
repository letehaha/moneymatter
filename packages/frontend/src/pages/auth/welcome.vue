<script lang="ts" setup>
import CurrencySelectField from '@/components/fields/currency-select-field.vue';
import FormWrapper from '@/components/fields/form-wrapper.vue';
import Button from '@/components/lib/ui/button/Button.vue';
import { useLogout } from '@/composable/actions/logout';
import { useAllCurrencies, useBaseCurrency, useSetBaseCurrency } from '@/composable/data-queries/currencies';
import { trackAnalyticsEvent } from '@/lib/posthog';
import { ROUTES_NAMES } from '@/routes/constants';
import { useUserStore } from '@/stores';
import { CurrencyModel } from '@bt/shared/types';
import { ExternalLinkIcon } from '@lucide/vue';
import { storeToRefs } from 'pinia';
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

onMounted(() => {
  trackAnalyticsEvent({ event: 'onboarding_visited' });
});

const router = useRouter();
const logoutHandler = useLogout();
const { t } = useI18n();
// Plan & billing sits behind the base-currency guard, so the only reachable plan page is the landing one.
const PRICING_URL = 'https://moneymatter.app/#pricing';
const { canSeeBilling, trialDaysLeft } = storeToRefs(useUserStore());

const selectedCurrency = ref<string | null>(null);
const formError = ref<string | null>(null);
const forwardToDashboard = () => {
  router.push({ name: ROUTES_NAMES.home });
};

const { data: allCurrencies, isLoading: isCurrenciesLoading, isError: isErrorLoadingCurrencies } = useAllCurrencies();
const { data: baseCurrency } = useBaseCurrency();
const { mutate: setBaseCurrency, isPending: isSubmitting } = useSetBaseCurrency();

// Sort currencies with priority currencies first (USD, EUR, UAH, PLN)
const currencies = computed(() => {
  if (!allCurrencies.value || allCurrencies.value.length === 0) return [];

  const priorityCurrencies = ['USD', 'EUR', 'UAH', 'PLN'];
  const priority: CurrencyModel[] = [];
  const others: CurrencyModel[] = [];

  allCurrencies.value.forEach((currency) => {
    if (priorityCurrencies.includes(currency.code)) {
      priority.push(currency);
    } else {
      others.push(currency);
    }
  });

  // Sort priority currencies by their order in the priorityCurrencies array
  priority.sort((a, b) => priorityCurrencies.indexOf(a.code) - priorityCurrencies.indexOf(b.code));

  return [...priority, ...others];
});

watch(selectedCurrency, () => (formError.value = null));
watch(currencies, () => (selectedCurrency.value = currencies.value[0]?.code ?? null));
watch(isErrorLoadingCurrencies, () => (formError.value = t('auth.welcome.errors.unableToLoadCurrencies')));
watch(baseCurrency, (value) => {
  if (value) forwardToDashboard();
});

const isFormDisabled = computed(() => isCurrenciesLoading.value || isSubmitting.value);

const submitBaseCurrency = () => {
  if (!selectedCurrency.value) return;

  formError.value = null;
  setBaseCurrency(selectedCurrency.value, {
    onSuccess: () => {
      trackAnalyticsEvent({
        event: 'onboarding_completed',
        properties: { base_currency: selectedCurrency.value! },
      });
      forwardToDashboard();
    },
    onError: () => {
      formError.value = t('auth.welcome.errors.unableToSetCurrency');
    },
  });
};
</script>

<template>
  <div class="flex min-h-screen flex-col px-4">
    <div class="flex justify-end px-6 pt-4 pr-40">
      <Button theme="primary" class="sidebar__logout" @click="logoutHandler"> {{ $t('auth.welcome.logout') }} </Button>
    </div>

    <div class="flex flex-auto items-center justify-center">
      <div class="max-w-112.5">
        <h1 class="text-center">{{ $t('auth.welcome.title') }}</h1>

        <form-wrapper :error="formError">
          <div class="my-6">
            <CurrencySelectField
              :key="currencies.length"
              v-model="selectedCurrency"
              :currencies="currencies"
              :placeholder="$t('auth.welcome.placeholders.loading')"
              :label="$t('auth.welcome.labels.baseCurrency')"
              :disabled="isFormDisabled"
            />
          </div>
          <p class="mt-3 mb-14 text-sm">
            {{ $t('auth.welcome.description') }}
          </p>
          <Button class="w-full" :disabled="isFormDisabled" @click="submitBaseCurrency">
            {{ $t('auth.welcome.submitButton') }}
          </Button>
        </form-wrapper>

        <p v-if="canSeeBilling && trialDaysLeft !== null" class="text-muted-foreground mt-6 text-center text-sm">
          <i18n-t keypath="auth.welcome.trialStarted" :plural="trialDaysLeft" tag="span">
            <template #link>
              <a
                :href="PRICING_URL"
                target="_blank"
                rel="noopener"
                class="text-primary-text inline-flex items-center gap-1 font-semibold underline underline-offset-2"
              >
                {{ $t('billing.seePlans') }}
                <ExternalLinkIcon class="size-3.5" />
              </a>
            </template>
          </i18n-t>
        </p>
      </div>
    </div>
  </div>
</template>
