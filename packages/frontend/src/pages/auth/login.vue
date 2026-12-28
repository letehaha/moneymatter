<template>
  <div class="flex h-dvh items-center justify-center px-6">
    <TwoFactorStep
      v-if="twoFactorMethods"
      :methods="twoFactorMethods"
      @verified="navigateAfterLogin()"
      @cancel="twoFactorMethods = null"
    />
    <Card v-else class="w-full max-w-112.5" as="form" @submit.prevent="submit()">
      <card-header>
        <h1 class="text-center text-2xl font-semibold tracking-tight">{{ $t('auth.login.title') }}</h1>
      </card-header>
      <card-content class="grid gap-5">
        <div class="grid gap-3">
          <OAuthButton
            v-if="oidcProvider"
            :provider="OAUTH_PROVIDER.oidc"
            :provider-name="oidcProvider.name"
            mode="signin"
            :is-loading="isOAuthLoading"
            :is-last-used="lastLoginMethod === OAUTH_PROVIDER.oidc"
            @click="handleOAuthLogin({ provider: OAUTH_PROVIDER.oidc })"
          >
            <template #icon>
              <ShieldUserIcon class="size-5" />
            </template>
          </OAuthButton>
          <OAuthButton
            v-if="isProviderEnabled({ provider: OAUTH_PROVIDER.google })"
            :provider="OAUTH_PROVIDER.google"
            mode="signin"
            :is-loading="isOAuthLoading"
            :is-last-used="lastLoginMethod === OAUTH_PROVIDER.google"
            @click="handleOAuthLogin({ provider: OAUTH_PROVIDER.google })"
          >
            <template #icon>
              <GoogleIcon />
            </template>
          </OAuthButton>
          <OAuthButton
            v-if="isProviderEnabled({ provider: OAUTH_PROVIDER.github })"
            :provider="OAUTH_PROVIDER.github"
            mode="signin"
            :is-loading="isOAuthLoading"
            :is-last-used="lastLoginMethod === OAUTH_PROVIDER.github"
            @click="handleOAuthLogin({ provider: OAUTH_PROVIDER.github })"
          >
            <template #icon>
              <GithubIcon />
            </template>
          </OAuthButton>
          <OAuthButton
            v-if="isProviderEnabled({ provider: OAUTH_PROVIDER.apple })"
            :provider="OAUTH_PROVIDER.apple"
            mode="signin"
            :is-loading="isOAuthLoading"
            :is-last-used="lastLoginMethod === OAUTH_PROVIDER.apple"
            @click="handleOAuthLogin({ provider: OAUTH_PROVIDER.apple })"
          >
            <template #icon>
              <AppleIcon />
            </template>
          </OAuthButton>
          <PasskeyButton
            mode="signin"
            :is-loading="isPasskeyLoading"
            :is-last-used="lastLoginMethod === 'passkey'"
            @click="handlePasskeyLogin"
          />
        </div>

        <AuthDivider :text="$t('auth.login.divider')" />

        <Callout v-if="showDemoExpiredNotice" variant="info">
          {{ $t('demo.sessionExpiredNotice') }}
        </Callout>

        <form-wrapper :error="formError" class="grid gap-5">
          <input-field
            v-model="form.email"
            name="email"
            :label="$t('common.labels.email')"
            type="email"
            :placeholder="$t('common.placeholders.email')"
            :disabled="isFormLoading"
            :error-message="getFieldErrorMessage('form.email')"
            trailing-icon-css-class="-top-2.25 right-2.5 h-auto px-0"
          >
            <template v-if="lastLoginMethod === 'email'" #iconTrailing>
              <LastUsedBadge />
            </template>
          </input-field>
          <input-field
            v-model="form.password"
            :label="$t('common.labels.password')"
            :placeholder="$t('common.placeholders.password')"
            type="password"
            :disabled="isFormLoading"
            :error-message="getFieldErrorMessage('form.password')"
            :non-label-wrapper="isEmailEnabled"
          >
            <template v-if="isEmailEnabled" #label-right>
              <router-link
                :to="{ name: ROUTES_NAMES.forgotPassword }"
                class="text-muted-foreground hover:text-primary-text focus-visible:text-primary-text text-sm transition-colors hover:underline"
              >
                {{ $t('auth.login.forgotPassword') }}
              </router-link>
            </template>
          </input-field>
        </form-wrapper>

        <div class="flex justify-center">
          <Button type="submit" :disabled="isFormLoading" class="w-full">
            {{ isFormLoading ? $t('common.actions.loading') : $t('auth.login.submitButton') }}
          </Button>
        </div>
      </card-content>
      <card-footer class="text-center text-sm">
        {{ $t('auth.login.noAccount') }}

        <ResponsiveTooltip v-if="!signupsOpen" :content="$t('auth.login.signupsDisabledTooltip')">
          <span tabindex="0">
            <Button variant="link" disabled> {{ $t('common.actions.signUp') }} </Button>
          </span>
        </ResponsiveTooltip>
        <Button v-else as-child variant="link">
          <router-link :to="{ name: ROUTES_NAMES.signUp }"> {{ $t('common.actions.signUp') }} </router-link>
        </Button>
      </card-footer>
    </Card>
  </div>
</template>

<script lang="ts" setup>
import { getSignupsOpen } from '@/api/auth';
import { getOAuthAuthorizeUrl } from '@/api/mcp';
import { DEMO_SESSION_EXPIRED_REASON } from '@/common/const';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const/vue-query';
import ResponsiveTooltip from '@/components/common/responsive-tooltip.vue';
import {
  AppleIcon,
  AuthDivider,
  GithubIcon,
  GoogleIcon,
  LastUsedBadge,
  OAuthButton,
  PasskeyButton,
} from '@/components/auth';
import InputField from '@/components/fields/input-field.vue';
import FormWrapper from '@/components/fields/form-wrapper.vue';
import { Button } from '@/components/lib/ui/button';
import { Callout } from '@/components/lib/ui/callout';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/lib/ui/card';
import { useNotificationCenter } from '@/components/notification-center';
import { useAuthFeatures, useFormValidation } from '@/composable';
import { OAuthProviderNotConfiguredError, getAuthErrorMessage } from '@/js/errors';
import { email, required } from '@/js/helpers/validators';
import { getLastLoginMethod } from '@/lib/last-login-method';
import { ROUTES_NAMES } from '@/routes/constants';
import { useAuthStore } from '@/stores';
import type { OfferedTwoFactorMethod } from '@/stores/auth';
import { OAUTH_PROVIDER } from '@bt/shared/types';
import { ShieldUserIcon } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';
import { Ref, computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import TwoFactorStep from './components/two-factor-step.vue';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();
const { login, loginWithOAuth, loginWithPasskey } = authStore;
const { addErrorNotification } = useNotificationCenter();
const { t } = useI18n();

const LOGIN_ERROR_KEYS: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'auth.login.errors.incorrectEmailOrPassword',
  INVALID_EMAIL: 'validation.emailInvalid',
  INVALID_PASSWORD: 'auth.login.errors.incorrectPassword',
  USER_NOT_FOUND: 'auth.login.errors.userNotFound',
  EMAIL_NOT_VERIFIED: 'auth.login.errors.emailNotVerified',
};

const form = ref({
  email: '',
  password: '',
});
const isFormLoading = ref(false);
const twoFactorMethods = ref<OfferedTwoFactorMethod[] | null>(null);
const formError: Ref<string | null> = ref(null);

const isOAuthLoading = ref(false);
const isPasskeyLoading = ref(false);
const lastLoginMethod = getLastLoginMethod();

// Optimistic default (open) so the link doesn't flash disabled while loading.
const { data: signupsStatus } = useQuery({
  queryKey: VUE_QUERY_CACHE_KEYS.signupsOpen,
  queryFn: getSignupsOpen,
});
const signupsOpen = computed(() => signupsStatus.value?.signupsOpen ?? true);

const { isEmailEnabled, oidcProvider, isProviderEnabled, getProviderName } = useAuthFeatures();

// Check for OAuth error from callback redirect
const oauthError = route.query.oauth_error as string | undefined;
if (oauthError) {
  formError.value = oauthError;
  // Clean up the URL without triggering a navigation
  router.replace({ name: ROUTES_NAMES.signIn });
}

// Demo auto-logout redirects here with this reason, so the user sees why sign-in replaced the app.
const showDemoExpiredNotice = ref(route.query.reason === DEMO_SESSION_EXPIRED_REASON);
if (showDemoExpiredNotice.value) {
  router.replace({ name: ROUTES_NAMES.signIn });
}

const { isFormValid, getFieldErrorMessage } = useFormValidation(
  { form },
  {
    form: {
      email: { required, email },
      password: { required },
    },
  },
  undefined,
  {
    customValidationMessages: {
      email: t('validation.emailInvalid'),
    },
  },
);

watch(form.value, () => {
  formError.value = null;
});

const navigateAfterLogin = () => {
  // If this login was triggered by an OAuth authorization flow, redirect back
  // to the authorize endpoint so better-auth can continue with consent.
  if (route.query.response_type && route.query.client_id) {
    const queryParams: Record<string, string> = {};
    for (const [key, value] of Object.entries(route.query)) {
      if (value) queryParams[key] = String(value);
    }
    window.location.href = getOAuthAuthorizeUrl({ queryParams });
    return;
  }

  const redirectPath = route.query.redirect?.toString() || ROUTES_NAMES.home;

  if (redirectPath.startsWith('/')) {
    router.push(redirectPath);
  } else {
    router.push({ name: ROUTES_NAMES.home });
  }
};

const submit = async () => {
  if (!isFormValid()) return;

  const { email: userEmail, password } = form.value;

  try {
    isFormLoading.value = true;
    const challenge = await login({ email: userEmail, password });
    if (challenge) {
      twoFactorMethods.value = challenge.twoFactorMethods;
      return;
    }
    navigateAfterLogin();
  } catch (error) {
    formError.value = await getAuthErrorMessage({
      error,
      codeKeys: LOGIN_ERROR_KEYS,
      fallbackKey: 'auth.login.errors.genericErrorRetry',
    });
  } finally {
    isFormLoading.value = false;
  }
};

const handleOAuthLogin = async ({ provider }: { provider: OAUTH_PROVIDER }) => {
  try {
    isOAuthLoading.value = true;
    await loginWithOAuth({ provider, from: 'signin' });
  } catch (error) {
    addErrorNotification(
      error instanceof OAuthProviderNotConfiguredError
        ? t('auth.login.errors.oauthNotConfigured', { provider: getProviderName({ provider }) })
        : await getAuthErrorMessage({
            error,
            fallbackKey: 'auth.login.errors.oauthFailed',
            params: { provider: getProviderName({ provider }) },
          }),
    );
  } finally {
    isOAuthLoading.value = false;
  }
};

const handlePasskeyLogin = async () => {
  try {
    isPasskeyLoading.value = true;
    await loginWithPasskey();
    navigateAfterLogin();
  } catch (error) {
    addErrorNotification(await getAuthErrorMessage({ error, fallbackKey: 'auth.login.errors.passkeyFailed' }));
  } finally {
    isPasskeyLoading.value = false;
  }
};
</script>
