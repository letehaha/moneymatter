<template>
  <Card class="w-full max-w-112.5" as="form" @submit.prevent="submit()">
    <CardHeader class="text-center">
      <h1 class="text-2xl font-semibold tracking-tight">{{ $t(copy.title) }}</h1>
      <p class="text-muted-foreground text-sm">{{ $t(copy.subtitle) }}</p>
    </CardHeader>

    <CardContent class="grid gap-5">
      <InputField
        v-if="method === 'backupCode'"
        v-model="code"
        name="code"
        size="lg"
        class="text-center"
        :aria-label="$t(copy.label)"
        :placeholder="$t('auth.twoFactor.placeholders.backupCode')"
        autofocus
        :disabled="isLoading"
        :error-message="errorMessage"
      />
      <OtpField
        v-else
        :key="method"
        v-model="code"
        size="lg"
        centered
        autofocus
        :label="$t(copy.label)"
        :disabled="isLoading"
        :error-message="errorMessage"
      />

      <div class="flex items-center gap-2">
        <Checkbox
          id="two-factor-trust-device"
          :model-value="trustDevice"
          :disabled="isLoading"
          @update:model-value="(value) => (trustDevice = !!value)"
        />
        <Label for="two-factor-trust-device" class="text-sm font-normal">{{ $t('auth.twoFactor.trustDevice') }}</Label>
      </div>

      <div class="flex flex-col gap-3">
        <Button type="submit" size="lg" :disabled="isLoading || !canSubmit">
          {{ isLoading ? $t('common.actions.loading') : $t('auth.twoFactor.submitButton') }}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          :aria-expanded="isMoreOpen"
          aria-controls="two-factor-more-options"
          @click="isMoreOpen = !isMoreOpen"
        >
          {{ $t('auth.twoFactor.moreOptions') }}
          <ChevronDownIcon :class="cn('size-4 transition-transform', isMoreOpen && 'rotate-180')" />
        </Button>
      </div>

      <template v-if="isMoreOpen">
        <Separator />
        <div id="two-factor-more-options" class="flex flex-col gap-2">
          <Button
            v-if="method === 'backupCode'"
            type="button"
            variant="outline"
            size="lg"
            :disabled="isLoading"
            @click="useMethod({ next: 'totp' })"
          >
            {{ $t('auth.twoFactor.useAuthenticator') }}
          </Button>
          <Button
            v-if="canEmailCode"
            type="button"
            variant="outline"
            size="lg"
            :disabled="isLoading"
            @click="emailCode()"
          >
            {{ method === 'otp' ? $t('auth.twoFactor.resendEmailCode') : $t('auth.twoFactor.emailCode') }}
          </Button>
          <Button
            v-if="method === 'otp'"
            type="button"
            variant="outline"
            size="lg"
            :disabled="isLoading"
            @click="useMethod({ next: 'totp' })"
          >
            {{ $t('auth.twoFactor.useAuthenticator') }}
          </Button>
          <Button v-if="method === 'backupCode'" as-child variant="outline" size="lg">
            <a :href="backupCodesDocsUrl" target="_blank" rel="noopener noreferrer">
              {{ $t('auth.twoFactor.findBackupCodes') }}
              <ExternalLinkIcon class="size-4" />
            </a>
          </Button>
          <Button type="button" variant="outline" size="lg" :disabled="isLoading" @click="emit('cancel')">
            {{ $t('auth.twoFactor.backToSignIn') }}
          </Button>
          <Button
            v-if="method !== 'backupCode'"
            type="button"
            variant="outline-destructive"
            size="lg"
            :disabled="isLoading"
            @click="useMethod({ next: 'backupCode' })"
          >
            {{ $t('auth.twoFactor.useBackupCode') }}
          </Button>
        </div>
      </template>
    </CardContent>
  </Card>
</template>

<script lang="ts" setup>
import { config } from '@/common/config';
import InputField from '@/components/fields/input-field.vue';
import OtpField, { OTP_LENGTH } from '@/components/fields/otp-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Card, CardContent, CardHeader } from '@/components/lib/ui/card';
import { Checkbox } from '@/components/lib/ui/checkbox';
import { Label } from '@/components/lib/ui/label';
import { Separator } from '@/components/lib/ui/separator';
import { useNotificationCenter } from '@/components/notification-center';
import { getAuthErrorKey, getAuthErrorMessage } from '@/js/errors';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores';
import type { OfferedTwoFactorMethod, TwoFactorMethod } from '@/stores/auth';
import { ChevronDownIcon, ExternalLinkIcon } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{
  /** Second factors the server offers for this sign-in. */
  methods: OfferedTwoFactorMethod[];
}>();

const emit = defineEmits<{
  verified: [];
  cancel: [];
}>();

const CODE_ERROR_KEYS: Record<string, string> = {
  INVALID_CODE: 'auth.twoFactor.errors.invalidCode',
  INVALID_BACKUP_CODE: 'auth.twoFactor.errors.invalidBackupCode',
  OTP_HAS_EXPIRED: 'auth.twoFactor.errors.codeExpired',
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: 'auth.twoFactor.errors.tooManyAttempts',
  ACCOUNT_TEMPORARILY_LOCKED: 'auth.twoFactor.errors.locked',
  INVALID_TWO_FACTOR_COOKIE: 'auth.twoFactor.errors.signInExpired',
  EMAIL_CODE_NOT_SENT: 'auth.twoFactor.errors.emailCodeNotSent',
};

// Too many wrong authenticator or backup codes delete the sign-in on the server; wrong emailed
// codes only spend that code.
const SIGN_IN_CODE_ERROR_KEYS: Record<string, string> = {
  ...CODE_ERROR_KEYS,
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE: 'auth.twoFactor.errors.tooManyAttemptsSignInAgain',
};
const SIGN_IN_ENDED_KEYS = ['auth.twoFactor.errors.signInExpired', 'auth.twoFactor.errors.tooManyAttemptsSignInAgain'];

const COPY: Record<TwoFactorMethod, { title: string; subtitle: string; label: string }> = {
  totp: {
    title: 'auth.twoFactor.titles.totp',
    subtitle: 'auth.twoFactor.subtitles.totp',
    label: 'auth.twoFactor.labels.authenticator',
  },
  otp: {
    title: 'auth.twoFactor.titles.otp',
    subtitle: 'auth.twoFactor.subtitles.otp',
    label: 'auth.twoFactor.labels.emailCode',
  },
  backupCode: {
    title: 'auth.twoFactor.titles.backupCode',
    subtitle: 'auth.twoFactor.subtitles.backupCode',
    label: 'auth.twoFactor.labels.backupCode',
  },
};

const backupCodesDocsUrl = `${config.docsUrl}/settings/security-and-account/#backup-codes`;

const { verifyTwoFactor, sendTwoFactorEmailCode } = useAuthStore();
const { addErrorNotification, addSuccessNotification } = useNotificationCenter();
const { t } = useI18n();

const method = ref<TwoFactorMethod>('totp');
const code = ref('');
const trustDevice = ref(false);
const isLoading = ref(false);
const isMoreOpen = ref(false);
const errorMessage = ref('');

const copy = computed(() => COPY[method.value]);
const canEmailCode = computed(() => props.methods.includes('otp'));
const canSubmit = computed(() =>
  method.value === 'backupCode' ? code.value.trim().length > 0 : code.value.length === OTP_LENGTH,
);

watch(code, (value) => {
  if (value) errorMessage.value = '';
});

const useMethod = ({ next }: { next: TwoFactorMethod }) => {
  method.value = next;
  code.value = '';
  errorMessage.value = '';
};

const run = async ({ action }: { action: () => Promise<void> }) => {
  errorMessage.value = '';
  try {
    isLoading.value = true;
    await action();
  } catch (error) {
    const codeKeys = method.value === 'otp' ? CODE_ERROR_KEYS : SIGN_IN_CODE_ERROR_KEYS;
    const errorOptions = { error, codeKeys, fallbackKey: 'auth.twoFactor.errors.generic' };
    const errorKey = getAuthErrorKey(errorOptions);
    const message = await getAuthErrorMessage(errorOptions);

    if (SIGN_IN_ENDED_KEYS.includes(errorKey)) {
      addErrorNotification(message);
      emit('cancel');
      return;
    }

    // A code pasted over a full field lands in its last cell, so a refused one is cleared. After any
    // other failure (offline, account data not loaded) the code stays, or Verify could not be retried.
    if (method.value !== 'backupCode' && Object.values(codeKeys).includes(errorKey)) code.value = '';
    errorMessage.value = message;
  } finally {
    isLoading.value = false;
  }
};

const submit = () =>
  run({
    action: async () => {
      await verifyTwoFactor({ method: method.value, code: code.value.trim(), trustDevice: trustDevice.value });
      emit('verified');
    },
  });

const emailCode = () =>
  run({
    action: async () => {
      await sendTwoFactorEmailCode();
      useMethod({ next: 'otp' });
      addSuccessNotification(t('auth.twoFactor.emailCodeSent'));
    },
  });
</script>
