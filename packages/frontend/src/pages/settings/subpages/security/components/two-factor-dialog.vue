<template>
  <ResponsiveDialog
    v-model:open="isOpen"
    :dismissible="step !== 'codes' && !isSubmitting"
    :custom-close="step === 'codes'"
  >
    <template #title>{{ title }}</template>

    <form :id="FORM_ID" class="grid gap-4" @submit.prevent="submit()">
      <template v-if="step === 'password'">
        <Callout v-if="mode === 'enable'" variant="warning">
          {{ $t('settings.security.twoFactor.setup.iosNote') }}
        </Callout>
        <p v-else-if="mode === 'backupCodes'" class="text-muted-foreground text-sm">
          {{ $t('settings.security.twoFactor.backupCodes.replaceNote') }}
        </p>
        <InputField
          v-model="password"
          type="password"
          autofocus
          :label="$t('common.labels.password')"
          :placeholder="$t('common.placeholders.password')"
          :disabled="isSubmitting"
          :error-message="errorMessage"
        />
      </template>

      <template v-else-if="step === 'scan'">
        <ol class="flex flex-col">
          <li v-for="(setupStep, index) in SETUP_STEPS" :key="setupStep.id" class="flex gap-3">
            <div class="flex w-5 shrink-0 flex-col items-center">
              <span class="text-muted-foreground text-sm font-semibold">{{ index + 1 }}.</span>
              <span v-if="index < SETUP_STEPS.length - 1" class="bg-border my-1 w-px flex-1" aria-hidden="true" />
            </div>
            <div :class="cn('grid min-w-0 flex-1 gap-2', index < SETUP_STEPS.length - 1 && 'pb-4')">
              <p class="text-sm font-medium">{{ $t(setupStep.label) }}</p>
              <div v-if="setupStep.id === 'scan' && !isQrFailed" class="bg-muted flex justify-center rounded-md p-4">
                <img
                  v-if="qrCodeUrl"
                  :src="qrCodeUrl"
                  :alt="$t('settings.security.twoFactor.setup.qrAlt')"
                  class="size-40 rounded-md"
                />
                <div v-else class="bg-card size-40 animate-pulse rounded-md" />
              </div>
              <OtpField
                v-else-if="setupStep.id === 'code'"
                v-model="code"
                autofocus
                :label="$t('settings.security.twoFactor.setup.codeLabel')"
                :disabled="isSubmitting"
                :error-message="errorMessage"
              />
            </div>
          </li>
        </ol>

        <div class="grid gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            class="-ml-3 justify-self-start"
            :aria-expanded="isManualOpen"
            @click="isManualOpen = !isManualOpen"
          >
            {{ $t('settings.security.twoFactor.setup.cantScan') }}
            <ChevronDownIcon :class="cn('size-4 transition-transform', isManualOpen && 'rotate-180')" />
          </Button>
          <template v-if="isManualOpen">
            <p class="text-muted-foreground text-sm">{{ $t('settings.security.twoFactor.setup.manualHint') }}</p>
            <div class="bg-muted flex items-start gap-2 rounded-md py-2 pr-2 pl-3">
              <span data-testid="two-factor-secret" class="min-w-0 flex-1 py-1 font-mono text-sm break-all">
                {{ secret }}
              </span>
              <DesktopOnlyTooltip :content="$t('settings.security.twoFactor.setup.copyKey')">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  :aria-label="$t('settings.security.twoFactor.setup.copyKey')"
                  @click="copyText({ text: secret })"
                >
                  <CheckIcon v-if="copiedText === secret" class="text-success-text size-4" />
                  <CopyIcon v-else class="size-4" />
                </Button>
              </DesktopOnlyTooltip>
            </div>
          </template>
        </div>
      </template>

      <template v-else>
        <p class="text-sm">{{ $t('settings.security.twoFactor.backupCodes.hint') }}</p>
        <ul class="bg-muted grid grid-cols-2 gap-2 rounded-md p-4 font-mono text-sm">
          <li v-for="backupCode in backupCodes" :key="backupCode">{{ backupCode }}</li>
        </ul>
        <div class="flex flex-wrap gap-2">
          <Button type="button" variant="outline" @click="copyText({ text: backupCodesText })">
            <CheckIcon v-if="copiedText === backupCodesText" class="text-success-text size-4" />
            <CopyIcon v-else class="size-4" />
            {{ $t('settings.security.twoFactor.backupCodes.copy') }}
          </Button>
          <Button type="button" variant="outline" @click="downloadBackupCodes()">
            <DownloadIcon class="size-4" /> {{ $t('settings.security.twoFactor.backupCodes.download') }}
          </Button>
        </div>
      </template>
    </form>

    <template #footer>
      <Button v-if="step === 'codes'" variant="destructive" class="w-full" @click="isOpen = false">
        <CheckIcon class="size-4" />
        {{ $t('settings.security.twoFactor.buttons.savedCodes') }}
      </Button>
      <template v-else>
        <Button type="button" variant="outline" :disabled="isSubmitting" @click="isOpen = false">
          {{ $t('common.actions.cancel') }}
        </Button>
        <Button
          type="submit"
          :form="FORM_ID"
          :variant="mode === 'disable' ? 'destructive' : 'default'"
          :disabled="isSubmitting || !canSubmit"
        >
          <Loader2Icon v-if="isSubmitting" class="size-4 animate-spin" />
          {{ submitLabel }}
        </Button>
      </template>
    </template>
  </ResponsiveDialog>
</template>

<script lang="ts">
export type TwoFactorDialogMode = 'enable' | 'backupCodes' | 'disable';
</script>

<script setup lang="ts">
import { downloadBlob } from '@/common/utils/download-file';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import InputField from '@/components/fields/input-field.vue';
import OtpField, { OTP_LENGTH } from '@/components/fields/otp-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Callout } from '@/components/lib/ui/callout';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useNotificationCenter } from '@/components/notification-center';
import { getAuthErrorMessage } from '@/js/errors';
import { authClient } from '@/lib/auth-client';
import { cn } from '@/lib/utils';
import { API_ERROR_CODES } from '@bt/shared/types';
import { CheckIcon, ChevronDownIcon, CopyIcon, DownloadIcon, Loader2Icon } from '@lucide/vue';
import { refAutoReset } from '@vueuse/core';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{ mode: TwoFactorDialogMode }>();
const emit = defineEmits<{ changed: [] }>();
const isOpen = defineModel<boolean>('open', { default: false });

const ERROR_KEYS: Record<string, string> = {
  INVALID_PASSWORD: 'settings.security.twoFactor.errors.incorrectPassword',
  INVALID_CODE: 'settings.security.twoFactor.errors.invalidCode',
  [API_ERROR_CODES.planRequired]: 'billing.planRequired.essential',
};

const FORM_ID = 'two-factor-form';
const SETUP_STEPS = [
  { id: 'install', label: 'settings.security.twoFactor.setup.steps.install' },
  { id: 'scan', label: 'settings.security.twoFactor.setup.steps.scan' },
  { id: 'code', label: 'settings.security.twoFactor.setup.steps.code' },
] as const;

const { t } = useI18n();
const { addErrorNotification, addSuccessNotification } = useNotificationCenter();

const step = ref<'password' | 'scan' | 'codes'>('password');
const password = ref('');
const code = ref('');
const secret = ref('');
const qrCodeUrl = ref('');
const backupCodes = ref<string[]>([]);
const errorMessage = ref('');
const isSubmitting = ref(false);
const isManualOpen = ref(false);
const isQrFailed = ref(false);

const copiedText = refAutoReset('', 2000);
const copyText = async ({ text }: { text: string }) => {
  try {
    await navigator.clipboard.writeText(text);
    copiedText.value = text;
  } catch {
    addErrorNotification(t('common.errors.copyToClipboardFailed'));
  }
};

const backupCodesText = computed(() => backupCodes.value.join('\n'));
const downloadBackupCodes = () =>
  downloadBlob({
    blob: new Blob([backupCodesText.value], { type: 'text/plain' }),
    filename: 'moneymatter-backup-codes.txt',
  });

watch(isOpen, (open) => {
  if (!open) return;
  step.value = 'password';
  password.value = '';
  code.value = '';
  secret.value = '';
  qrCodeUrl.value = '';
  backupCodes.value = [];
  errorMessage.value = '';
  isManualOpen.value = false;
  isQrFailed.value = false;
});

watch(
  () => (step.value === 'password' ? password.value : code.value),
  (value) => {
    if (value) errorMessage.value = '';
  },
);

const title = computed(() => {
  if (step.value === 'codes') return t('settings.security.twoFactor.backupCodes.title');
  if (props.mode === 'backupCodes') return t('settings.security.twoFactor.backupCodes.newTitle');
  if (props.mode === 'disable') return t('settings.security.twoFactor.disable.title');
  return step.value === 'scan'
    ? t('settings.security.twoFactor.setup.title')
    : t('settings.security.twoFactor.setup.passwordTitle');
});

const submitLabel = computed(() => {
  if (props.mode === 'backupCodes') return t('settings.security.twoFactor.buttons.regenerate');
  if (props.mode === 'disable') return t('settings.security.twoFactor.buttons.turnOff');
  return step.value === 'scan' ? t('settings.security.twoFactor.buttons.turnOn') : t('common.actions.continue');
});

const canSubmit = computed(() =>
  step.value === 'password' ? password.value.length > 0 : code.value.length === OTP_LENGTH,
);

const showQrCode = async ({ totpURI }: { totpURI: string }) => {
  secret.value = new URL(totpURI).searchParams.get('secret') ?? '';
  try {
    const { renderSVG } = await import('uqr');
    qrCodeUrl.value = `data:image/svg+xml,${encodeURIComponent(renderSVG(totpURI))}`;
  } catch {
    isQrFailed.value = true;
    isManualOpen.value = true;
  }
};

const submitPassword = async () => {
  if (props.mode === 'enable') {
    const { data, error } = await authClient.twoFactor.enable({ password: password.value });
    if (error) throw error;
    if (data.method !== 'totp') throw new Error('Authenticator setup was not started');
    backupCodes.value = data.backupCodes;
    step.value = 'scan';
    await showQrCode({ totpURI: data.totpURI });
    return;
  }
  if (props.mode === 'backupCodes') {
    const { data, error } = await authClient.twoFactor.generateBackupCodes({ password: password.value });
    if (error) throw error;
    backupCodes.value = data.backupCodes;
    step.value = 'codes';
    return;
  }
  const { error } = await authClient.twoFactor.disable({ password: password.value });
  if (error) throw error;
  addSuccessNotification(t('settings.security.twoFactor.notifications.turnedOff'));
  emit('changed');
  isOpen.value = false;
};

const submitCode = async () => {
  const { error } = await authClient.twoFactor.verifyTotp({ code: code.value });
  if (error) {
    // A code pasted over a full field lands in its last cell.
    code.value = '';
    throw error;
  }
  addSuccessNotification(t('settings.security.twoFactor.notifications.turnedOn'));
  emit('changed');
  step.value = 'codes';
};

const submit = async () => {
  errorMessage.value = '';
  try {
    isSubmitting.value = true;
    await (step.value === 'password' ? submitPassword() : submitCode());
  } catch (error) {
    errorMessage.value = await getAuthErrorMessage({
      error,
      codeKeys: ERROR_KEYS,
      fallbackKey: 'settings.security.twoFactor.errors.generic',
    });
  } finally {
    isSubmitting.value = false;
  }
};
</script>
