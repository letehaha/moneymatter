<script lang="ts" setup>
import { applyOnboardingSetup, getOnboardingSetupCatalog } from '@/api/onboarding';
import { patchUserSettings } from '@/api/user-settings';
import { applyColorTheme } from '@/common/utils/color-theme';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const/vue-query';
import Button from '@/components/lib/ui/button/Button.vue';
import { useNotificationCenter } from '@/components/notification-center';
import { useLogout } from '@/composable/actions/logout';
import { useAllCurrencies, useBaseCurrency, useSetBaseCurrency } from '@/composable/data-queries/currencies';
import { useCurrencyName } from '@/composable/formatters';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { isApiErrorWithCode } from '@/js/errors';
import { getDeviceTimezone } from '@/js/helpers';
import { trackAnalyticsEvent } from '@/lib/posthog';
import { captureException } from '@/lib/sentry';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes/constants';
import { useAccountsStore, useCategoriesStore, useCurrenciesStore, useUserStore } from '@/stores';
import { useTagsStore } from '@/stores/tags';
import {
  API_ERROR_CODES,
  COLOR_THEME_PRESETS,
  type ColorThemePreset,
  DEFAULT_COLOR_THEME,
  type SetupAnswers,
} from '@bt/shared/types';
import { ArrowLeftIcon, ArrowRightIcon } from '@lucide/vue';
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { useEventListener, useSessionStorage } from '@vueuse/core';
import { storeToRefs } from 'pinia';
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import ChoiceTile from './components/choice-tile.vue';
import OnboardingShell from './components/onboarding-shell.vue';
import { suggestCurrency } from './helpers/suggest-currency';
import CurrencyStep from './setup/currency-step.vue';
import AppPreview from './setup/preview/app-preview.vue';
import { buildPreview } from './setup/preview/build-preview';
import { type QuestionId, SETUP_QUESTIONS, suggestAnswers, suggestionReasonKey } from './setup/questions';
import SetupSummary from './setup/setup-summary.vue';
import ThemeStep from './setup/theme-step.vue';
import TimezoneStep from './setup/timezone-step.vue';

const STEPS = ['currency', 'timezone', 'theme', 'goals', 'holdings', 'tagSets', 'summary'] as const;
const SUMMARY_STEP = STEPS.length - 1;

interface FlowState {
  step: number;
  maxStep: number;
  currency: string | null;
  timezone: string | null;
  colorTheme: ColorThemePreset;
  answers: SetupAnswers;
  /** Questions whose suggested answers were already ticked, so revisiting keeps the user's own picks. */
  suggested: QuestionId[];
}

const createFlow = (): FlowState => ({
  step: 0,
  maxStep: 0,
  currency: null,
  timezone: getDeviceTimezone(),
  colorTheme: DEFAULT_COLOR_THEME,
  answers: { goals: [], holdings: [], tagSets: [] },
  suggested: [],
});

const router = useRouter();
const { t, locale } = useI18n();
const queryClient = useQueryClient();
const logout = useLogout();
const { addErrorNotification } = useNotificationCenter();
const { getCurrencyName } = useCurrencyName();
const categoriesStore = useCategoriesStore();
const tagsStore = useTagsStore();
const accountsStore = useAccountsStore();
const currenciesStore = useCurrenciesStore();
const { user, canSeeBilling, trialDaysLeft } = storeToRefs(useUserStore());
const isDesktop = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiDesktop, { direction: 'up', wait: 0 });

const storageKey = `onboarding-flow:${user.value?.id ?? 'guest'}`;
const flow = useSessionStorage<FlowState>(storageKey, createFlow(), { mergeDefaults: true });
if (!COLOR_THEME_PRESETS.includes(flow.value.colorTheme)) flow.value.colorTheme = DEFAULT_COLOR_THEME;
const direction = ref<'forward' | 'back'>('forward');
const pointerHovered = ref<string | null>(null);
const keyboardFocused = ref<string | null>(null);
const hovered = computed(() => pointerHovered.value ?? keyboardFocused.value);
const isFinishing = ref(false);
const currencyStep = useTemplateRef('currencyStep');
const themeStep = useTemplateRef('themeStep');
const shell = useTemplateRef('shell');

const stepId = computed(() => STEPS[flow.value.step] ?? 'currency');
const question = computed(() => SETUP_QUESTIONS.find((item) => item.id === stepId.value));
const isSummary = computed(() => flow.value.step === SUMMARY_STEP);
const stepNames = computed(() => STEPS.map((id) => t(`auth.welcome.steps.${id}`)));

const { data: allCurrencies, isPlaceholderData: isCurrenciesLoading, isError: isCurrenciesError } = useAllCurrencies();
const currencies = computed(() => allCurrencies.value ?? []);
const timeZone = getDeviceTimezone();
const currencySuggestion = computed(() =>
  suggestCurrency({ locales: navigator.languages, timeZone, available: currencies.value.map((c) => c.code) }),
);
const currencyLabel = computed(() => {
  const code = flow.value.currency;
  if (!code) return '';
  return `${code}, ${getCurrencyName({ code, fallbackName: currencies.value.find((c) => c.code === code)?.currency })}`;
});

const { data: catalog } = useQuery({
  queryKey: [...VUE_QUERY_CACHE_KEYS.onboardingSetupCatalog, locale],
  queryFn: getOnboardingSetupCatalog,
  staleTime: Infinity,
});

const answerList = ({ id }: { id: QuestionId }) => flow.value.answers[id] as string[];
const isSelected = ({ value }: { value: string }) =>
  !!question.value && answerList({ id: question.value.id }).includes(value);

const toggle = ({ value }: { value: string }) => {
  if (!question.value) return;
  const { id } = question.value;
  const list = answerList({ id });
  flow.value.answers = {
    ...flow.value.answers,
    [id]: list.includes(value) ? list.filter((item) => item !== value) : [...list, value],
  };
};

const goTo = ({ step }: { step: number }) => {
  if (isFinishing.value || step === flow.value.step || step < 0 || step > SUMMARY_STEP) return;
  const target = SETUP_QUESTIONS.find((item) => item.id === STEPS[step]);
  if (target && !flow.value.suggested.includes(target.id)) {
    flow.value.answers = {
      ...flow.value.answers,
      ...suggestAnswers({ question: target.id, answers: flow.value.answers }),
    };
    flow.value.suggested = [...flow.value.suggested, target.id];
  }
  direction.value = step > flow.value.step ? 'forward' : 'back';
  pointerHovered.value = null;
  keyboardFocused.value = null;
  flow.value.step = step;
  flow.value.maxStep = Math.max(flow.value.maxStep, step);
  shell.value?.$el.scrollIntoView({ block: 'start' });
};

const settled = computed(() => ({
  holdings: flow.value.maxStep > STEPS.indexOf('holdings'),
  tagSets: flow.value.maxStep > STEPS.indexOf('tagSets'),
}));
const committedPreview = computed(() => buildPreview({ answers: flow.value.answers, settled: settled.value }));
const shownPreview = computed(() => {
  const value = hovered.value;
  if (!question.value || !value || isSelected({ value })) return committedPreview.value;
  const { id } = question.value;
  return buildPreview({
    answers: { ...flow.value.answers, [id]: [...answerList({ id }), value] },
    settled: settled.value,
  });
});

const heading = computed(() => {
  if (isSummary.value) {
    return {
      kicker: t('auth.welcome.summary.kicker'),
      title: t('auth.welcome.summary.title'),
      subtitle: t('auth.welcome.summary.subtitle', { currency: currencyLabel.value }),
    };
  }
  let prefix = `auth.welcome.${stepId.value}`;
  if (question.value) prefix = `auth.welcome.questions.${question.value.id}`;
  return { kicker: t(`${prefix}.kicker`), title: t(`${prefix}.title`), subtitle: t(`${prefix}.subtitle`) };
});

const reasonFor = ({ value }: { value: string }) => {
  if (!question.value) return null;
  const key = suggestionReasonKey({ question: question.value.id, value, answers: flow.value.answers });
  return key ? t(key) : null;
};

// Touch taps leave hover and focus behind, so only a mouse or keyboard previews an option.
const isFocusVisible = ({ event }: { event: FocusEvent }) =>
  event.target instanceof HTMLElement && event.target.matches(':focus-visible');

const showSkip = computed(() => !!question.value && answerList({ id: question.value.id }).length === 0);
const canContinue = computed(() => !!flow.value.currency && !!flow.value.timezone && !isFinishing.value);

const openDashboard = async () => {
  const navigate = () => router.replace({ name: ROUTES_NAMES.home });
  if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    await navigate();
    return;
  }
  // The preview panel and the dashboard layout share a view-transition name, so the panel grows into the app.
  document.documentElement.classList.add('onboarding-handoff');
  const transition = document.startViewTransition(async () => {
    await navigate();
    await nextTick();
  });
  try {
    await transition.finished;
  } finally {
    document.documentElement.classList.remove('onboarding-handoff');
  }
};

const { mutateAsync: setBaseCurrency } = useSetBaseCurrency();

const finish = async () => {
  const code = flow.value.currency;
  if (!code) return;
  isFinishing.value = true;
  const fail = (error: unknown) => {
    captureException({ error, context: { scope: 'onboarding:finish' } });
    isFinishing.value = false;
    addErrorNotification(t('auth.welcome.summary.errors.apply'));
  };

  try {
    // Cached before the base currency exists, so app.vue never sees an onboarded user without a zone.
    queryClient.setQueryData(
      VUE_QUERY_CACHE_KEYS.userSettings,
      await patchUserSettings({
        ...(flow.value.timezone ? { timezone: flow.value.timezone } : {}),
        colorTheme: { light: flow.value.colorTheme },
      }),
    );
  } catch (error) {
    return fail(error);
  }

  try {
    await applyOnboardingSetup({ answers: flow.value.answers });
  } catch (error) {
    // A conflict means an earlier attempt already applied the setup.
    if (!isApiErrorWithCode(error, API_ERROR_CODES.conflict)) return fail(error);
  }

  if (!currenciesStore.isBaseCurrencyExists) {
    try {
      await setBaseCurrency(code);
    } catch (error) {
      return fail(error);
    }
    trackAnalyticsEvent({ event: 'onboarding_completed', properties: { base_currency: code } });
  }

  await Promise.allSettled([
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.userSettings }),
    categoriesStore.loadCategories({ force: true }),
    tagsStore.loadTags(),
    accountsStore.refetchAccounts(),
  ]);
  sessionStorage.removeItem(storageKey);
  await openDashboard().catch(fail);
};

const next = () => {
  if (!canContinue.value) return;
  if (isSummary.value) finish();
  else goTo({ step: flow.value.step + 1 });
};

watch(currencySuggestion, (suggestion) => (flow.value.currency ??= suggestion?.code ?? null), { immediate: true });
// Once the theme step is reached the pick previews live, and is reapplied after app.vue applies
// the loaded settings on a reload. Before that, an onboarded user being redirected keeps their theme.
const { data: userSettings } = useUserSettings();
watch(
  [() => flow.value.colorTheme, () => flow.value.maxStep, userSettings],
  ([light, maxStep, settings]) => {
    if (settings && maxStep >= STEPS.indexOf('theme')) applyColorTheme({ settings: { light } });
  },
  { immediate: true },
);
watch(isCurrenciesError, (isError) => isError && addErrorNotification(t('auth.welcome.currency.errors.load')));

// Someone who already has a base currency finished onboarding before; the setup runs once per user.
const { data: baseCurrency } = useBaseCurrency();
watch(
  baseCurrency,
  (value) => {
    if (value && !isFinishing.value) router.replace({ name: ROUTES_NAMES.home });
  },
  { immediate: true },
);

onMounted(() => trackAnalyticsEvent({ event: 'onboarding_visited' }));

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  const target = event.target instanceof HTMLElement ? event.target : null;
  if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="listbox"]')) return;

  const digit = Number.parseInt(event.key, 10);
  if (digit >= 1 && digit <= 9) {
    if (flow.value.step === 0) currencyStep.value?.select({ index: digit - 1 });
    if (stepId.value === 'theme') themeStep.value?.select({ index: digit - 1 });
    const option = question.value?.options[digit - 1];
    if (option) toggle({ value: option.value });
    return;
  }
  if (event.key === 'Enter' && !target?.closest('button, a')) {
    event.preventDefault();
    next();
  }
});
</script>

<template>
  <OnboardingShell
    ref="shell"
    :step="flow.step"
    :max-step="flow.maxStep"
    :step-names="stepNames"
    @go-to="(step) => goTo({ step })"
  >
    <template #action>
      <Button v-if="flow.step === 0" variant="link" class="text-muted-foreground" @click="logout">
        {{ $t('auth.welcome.logout') }}
      </Button>
      <Button
        v-else-if="!isSummary"
        variant="link"
        class="text-muted-foreground max-md:hidden"
        @click="goTo({ step: SUMMARY_STEP })"
      >
        {{ $t('auth.welcome.skipSetup') }}
      </Button>
    </template>

    <section :class="cn('flex min-w-0 flex-col gap-6 lg:shrink-0', isSummary ? 'lg:w-105' : 'lg:w-140')">
      <div class="flex flex-1 flex-col justify-center">
        <Transition :name="`step-${direction}`" mode="out-in">
          <div :key="flow.step" class="flex flex-col gap-4 md:gap-6">
            <div>
              <span class="text-primary-text text-sm font-semibold">{{ heading.kicker }}</span>
              <h1 id="onboarding-step-title" class="my-1 text-2xl font-bold tracking-tight md:my-2 md:text-3xl">
                {{ heading.title }}
              </h1>
              <p class="text-muted-foreground text-sm md:text-base">{{ heading.subtitle }}</p>
            </div>

            <CurrencyStep
              v-if="flow.step === 0"
              ref="currencyStep"
              v-model="flow.currency"
              :currencies="currencies"
              :suggestion="currencySuggestion"
              :time-zone="timeZone"
              :is-loading="isCurrenciesLoading"
            />

            <TimezoneStep v-else-if="stepId === 'timezone'" v-model="flow.timezone" :disabled="isFinishing" />

            <ThemeStep v-else-if="stepId === 'theme'" ref="themeStep" v-model="flow.colorTheme" />

            <div v-else-if="question" class="@container/options">
              <div
                role="group"
                aria-labelledby="onboarding-step-title"
                :class="
                  cn(
                    'grid gap-2 md:gap-2.5',
                    question.columns === 2 &&
                      '@md/options:auto-rows-fr @md/options:grid-cols-2 @md/options:**:data-[slot=reason]:hidden',
                  )
                "
              >
                <ChoiceTile
                  v-for="(option, index) in question.options"
                  :key="option.value"
                  :label="$t(`auth.welcome.questions.${question.id}.options.${option.value}.label`)"
                  :hint="$t(`auth.welcome.questions.${question.id}.options.${option.value}.hint`)"
                  :reason="reasonFor({ value: option.value })"
                  :tone="option.tone"
                  kind="checkbox"
                  :shortcut="index + 1"
                  :selected="isSelected({ value: option.value })"
                  @click="toggle({ value: option.value })"
                  @pointerenter="
                    (event: PointerEvent) => event.pointerType === 'mouse' && (pointerHovered = option.value)
                  "
                  @pointerleave="pointerHovered = null"
                  @focus="(event: FocusEvent) => (keyboardFocused = isFocusVisible({ event }) ? option.value : null)"
                  @blur="keyboardFocused === option.value && (keyboardFocused = null)"
                >
                  <template #icon><component :is="option.icon" class="size-5" /></template>
                </ChoiceTile>
              </div>
            </div>

            <SetupSummary
              v-else
              :answers="flow.answers"
              :preview="committedPreview"
              :catalog="catalog"
              :trial-days-left="canSeeBilling ? trialDaysLeft : null"
              @edit="(id) => goTo({ step: STEPS.indexOf(id) })"
            />
          </div>
        </Transition>
      </div>

      <div
        class="bg-background sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-3 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:-mx-10 md:px-10 lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:p-0"
      >
        <Button
          v-if="flow.step > 0"
          variant="secondary"
          size="lg"
          :disabled="isFinishing"
          @click="goTo({ step: flow.step - 1 })"
        >
          <ArrowLeftIcon class="size-4" />
          {{ $t('auth.welcome.back') }}
        </Button>
        <span v-else />
        <div class="flex items-center gap-4">
          <Button
            v-if="showSkip"
            variant="link"
            size="lg"
            class="text-muted-foreground"
            @click="goTo({ step: flow.step + 1 })"
          >
            {{ $t('auth.welcome.skip') }}
          </Button>
          <Button size="lg" :disabled="!canContinue" :loading="isFinishing" @click="next">
            {{ isSummary ? $t('auth.welcome.summary.finish') : $t('auth.welcome.continue') }}
            <ArrowRightIcon v-if="!isFinishing" class="size-4" />
          </Button>
        </div>
      </div>
    </section>

    <AppPreview
      v-if="isDesktop"
      class="aspect-[992/832] max-h-[calc(100dvh-9rem)] flex-1 self-center"
      :shown="shownPreview"
      :committed="committedPreview"
      :focus="question?.focus ?? 'all'"
      :currency-code="flow.currency"
      :catalog="catalog"
      :title="$t(`auth.welcome.preview.titles.${stepId}`)"
      :is-final="isSummary"
    />
  </OnboardingShell>
</template>

<style scoped>
.step-forward-enter-active,
.step-forward-leave-active,
.step-back-enter-active,
.step-back-leave-active {
  transition:
    opacity 160ms ease-out,
    transform 160ms ease-out;
}
.step-forward-enter-from,
.step-back-leave-to {
  opacity: 0;
  transform: translateX(16px);
}
.step-forward-leave-to,
.step-back-enter-from {
  opacity: 0;
  transform: translateX(-16px);
}
@media (prefers-reduced-motion: reduce) {
  .step-forward-enter-from,
  .step-forward-leave-to,
  .step-back-enter-from,
  .step-back-leave-to {
    transform: none;
  }
}
</style>
