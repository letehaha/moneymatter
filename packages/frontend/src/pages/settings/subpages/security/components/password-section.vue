<template>
  <SettingsSection
    setting-id="change-password"
    :title="$t('settings.security.passwordSection.title')"
    :description="
      hasPassword
        ? $t('settings.security.passwordSection.descriptionChange')
        : $t('settings.security.passwordSection.descriptionSet')
    "
  >
    <div v-if="isLoading" class="flex items-center justify-center py-8">
      <Loader2Icon class="text-muted-foreground size-6 animate-spin" />
    </div>

    <div v-else-if="loadFailed" class="flex flex-col items-center gap-3 px-4 py-8 text-center">
      <p class="text-destructive-text text-sm">{{ $t('settings.security.loadError') }}</p>
      <Button variant="outline" size="sm" @click="accountsQuery.refetch()">{{ $t('common.actions.retry') }}</Button>
    </div>

    <template v-else>
      <div v-if="isDemo" class="text-muted-foreground flex items-center gap-3 px-4 py-3">
        <AlertCircleIcon class="size-5 shrink-0" />
        <p class="text-sm">
          {{ $t('demo.passwordChangeRestricted') }}
        </p>
      </div>

      <form class="max-w-md space-y-4 p-4" @submit.prevent="handleSubmit">
        <!-- Current password (only when changing) -->
        <InputField
          v-if="hasPassword"
          v-model="form.currentPassword"
          :label="$t('settings.security.passwordSection.labels.currentPassword')"
          type="password"
          :disabled="isSubmitting || isDemo"
          :placeholder="$t('settings.security.passwordSection.placeholders.currentPassword')"
          :error-message="getFieldErrorMessage('form.currentPassword')"
        />

        <!-- New password -->
        <div class="space-y-2">
          <InputField
            v-model="form.newPassword"
            :label="
              hasPassword
                ? $t('settings.security.passwordSection.labels.newPassword')
                : $t('settings.security.passwordSection.labels.password')
            "
            type="password"
            :disabled="isSubmitting || isDemo"
            :placeholder="$t('settings.security.passwordSection.placeholders.newPassword')"
            :error-message="getFieldErrorMessage('form.newPassword')"
          />
          <!-- Password strength indicator -->
          <div v-if="form.newPassword" class="space-y-1">
            <div class="flex gap-1">
              <div
                v-for="i in 4"
                :key="i"
                :class="[
                  'h-1 flex-1 rounded-full',
                  i <= passwordStrength ? strengthColors[passwordStrength] : 'bg-muted',
                ]"
              />
            </div>
            <p :class="['text-xs', strengthTextColors[passwordStrength]]">
              {{ strengthLabels[passwordStrength] }}
            </p>
          </div>
        </div>

        <!-- Confirm password -->
        <InputField
          v-model="form.confirmPassword"
          :label="$t('settings.security.passwordSection.labels.confirmPassword')"
          type="password"
          :disabled="isSubmitting || isDemo"
          :placeholder="$t('settings.security.passwordSection.placeholders.confirmPassword')"
          :error-message="getFieldErrorMessage('form.confirmPassword')"
        />

        <!-- Error message -->
        <p v-if="errorMessage" class="text-destructive-text text-sm">{{ errorMessage }}</p>

        <!-- Submit button -->
        <DemoRestricted feature="change_password">
          <Button type="submit" :disabled="isSubmitting || isDemo">
            <Loader2Icon v-if="isSubmitting" class="size-4 animate-spin" />
            {{
              hasPassword
                ? $t('settings.security.passwordSection.buttons.change')
                : $t('settings.security.passwordSection.buttons.set')
            }}
          </Button>
        </DemoRestricted>
      </form>

      <div class="px-4 py-3">
        <h4 class="mb-2 text-sm font-medium">{{ $t('settings.security.passwordSection.requirements.title') }}</h4>
        <ul class="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
          <li>{{ $t('settings.security.passwordSection.requirements.minLength') }}</li>
          <li>{{ $t('settings.security.passwordSection.requirements.mixedCase') }}</li>
          <li>{{ $t('settings.security.passwordSection.requirements.specialChars') }}</li>
        </ul>
      </div>
    </template>
  </SettingsSection>
</template>

<script setup lang="ts">
import DemoRestricted from '@/components/demo/demo-restricted.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { useNotificationCenter } from '@/components/notification-center';
import { useFormValidation } from '@/composable';
import { getAuthErrorMessage } from '@/js/errors';
import { minLength, required, sameAs } from '@/js/helpers/validators';
import { PASSWORD_MIN_LENGTH } from '@bt/shared/const/auth';
import { authClient, setPassword } from '@/lib/auth-client';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import { useUserStore } from '@/stores';
import { AlertCircleIcon, Loader2Icon } from '@lucide/vue';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { useAuthAccounts } from '../use-auth-accounts';

const { addErrorNotification, addSuccessNotification } = useNotificationCenter();
const { t } = useI18n();
const userStore = useUserStore();
const { isDemo } = storeToRefs(userStore);

const { query: accountsQuery, hasPassword: hasCredentialAccount } = useAuthAccounts();
const loadFailed = computed(() => accountsQuery.isError.value && !accountsQuery.data.value);
const isLoading = computed(() => accountsQuery.isPending.value || (loadFailed.value && accountsQuery.isFetching.value));
const isSubmitting = ref(false);
// Set from the server's answer at once, before the accounts refetch lands.
const passwordJustSet = ref(false);
const hasPassword = computed(() => passwordJustSet.value || hasCredentialAccount.value);
const errorMessage = ref('');

const form = ref({
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
});

const { isFormValid, getFieldErrorMessage, resetValidation } = useFormValidation(
  { form },
  {
    form: {
      currentPassword: { required },
      newPassword: {
        required,
        minLength: minLength(PASSWORD_MIN_LENGTH),
      },
      confirmPassword: {
        required,
        sameAsPassword: sameAs(computed(() => form.value.newPassword)),
      },
    },
  },
  undefined,
  {
    customValidationMessages: {
      minLength: t('settings.security.passwordSection.validation.minLength'),
      sameAsPassword: t('settings.security.passwordSection.validation.passwordsNoMatch'),
    },
  },
);

const strengthColors: Record<number, string> = {
  0: 'bg-destructive',
  1: 'bg-destructive',
  2: 'bg-yellow-500',
  3: 'bg-green-400',
  4: 'bg-green-500',
};

const strengthTextColors: Record<number, string> = {
  0: 'text-destructive-text',
  1: 'text-destructive-text',
  2: 'text-yellow-600',
  3: 'text-green-600',
  4: 'text-green-600',
};

const strengthLabels = computed<Record<number, string>>(() => ({
  0: t('settings.security.passwordSection.strength.veryWeak'),
  1: t('settings.security.passwordSection.strength.weak'),
  2: t('settings.security.passwordSection.strength.fair'),
  3: t('settings.security.passwordSection.strength.strong'),
  4: t('settings.security.passwordSection.strength.veryStrong'),
}));

const passwordStrength = computed(() => {
  const password = form.value.newPassword;
  if (!password) return 0;

  let score = 0;

  // Length
  if (password.length >= 8) score++;
  if (password.length >= 12) score++;

  // Character types
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^a-zA-Z0-9]/.test(password)) score++;

  return Math.min(score, 4);
});

const PASSWORD_ERROR_KEYS: Record<string, string> = {
  INVALID_PASSWORD: 'settings.security.passwordSection.errors.incorrectCurrentPassword',
  PASSWORD_ALREADY_SET: 'settings.security.passwordSection.errors.passwordAlreadySet',
};

const handleSubmit = async () => {
  // Skip current password validation for OAuth-only users
  if (!isFormValid(hasPassword.value ? 'form' : 'form.newPassword') || !isFormValid('form.confirmPassword')) {
    return;
  }

  errorMessage.value = '';

  try {
    isSubmitting.value = true;

    if (hasPassword.value) {
      // Change password
      const result = await authClient.changePassword({
        currentPassword: form.value.currentPassword,
        newPassword: form.value.newPassword,
      });

      if (result.error) {
        errorMessage.value = await getAuthErrorMessage({
          error: result.error,
          codeKeys: PASSWORD_ERROR_KEYS,
          fallbackKey: 'settings.security.passwordSection.notifications.changeFailed',
        });
        return;
      }

      addSuccessNotification(t('settings.security.passwordSection.notifications.changeSuccess'));
    } else {
      // Set password for OAuth-only accounts
      const result = await setPassword({ newPassword: form.value.newPassword });

      if (result.error) {
        errorMessage.value = await getAuthErrorMessage({
          error: result.error,
          codeKeys: PASSWORD_ERROR_KEYS,
          fallbackKey: 'settings.security.passwordSection.notifications.setFailed',
        });
        // The mount-time provider probe can be stale or have failed, so trust the server
        // over `hasPassword` and switch the form to its change-password variant.
        if ((result.error.code ?? result.error.response?.code) === 'PASSWORD_ALREADY_SET') {
          passwordJustSet.value = true;
          void accountsQuery.refetch();
        }
        return;
      }

      passwordJustSet.value = true;
      void accountsQuery.refetch();
      addSuccessNotification(t('settings.security.passwordSection.notifications.setSuccess'));
    }

    // Clear form and reset validation
    form.value.currentPassword = '';
    form.value.newPassword = '';
    form.value.confirmPassword = '';
    resetValidation();
  } catch (error) {
    errorMessage.value = await getAuthErrorMessage({
      error,
      fallbackKey: 'settings.security.passwordSection.notifications.unexpectedError',
    });
    addErrorNotification(t('settings.security.passwordSection.notifications.updateFailed'));
  } finally {
    isSubmitting.value = false;
  }
};
</script>
