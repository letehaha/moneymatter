<script setup lang="ts">
import { LogoImageTooLargeError, LogoImageUnreadableError, cropLogoImage } from '@/common/utils/crop-logo-image';
import { FileDropzone } from '@/components/common/dropzone';
import { captureException } from '@/lib/sentry';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';

const ACCEPTED_IMAGE_TYPES = 'image/png,image/jpeg,image/webp,image/gif';

const dataUrl = defineModel<string | null>('dataUrl', { required: true });

const { t } = useI18n({ useScope: 'global' });

const errorMessage = ref<string | null>(null);
const isProcessing = ref(false);

async function handleFile(file: File | null) {
  if (!file) return;

  isProcessing.value = true;
  errorMessage.value = null;
  try {
    dataUrl.value = await cropLogoImage({ file });
  } catch (error) {
    dataUrl.value = null;
    if (error instanceof LogoImageTooLargeError) {
      errorMessage.value = t('common.logo.imageTooLarge');
    } else {
      errorMessage.value = t('common.logo.imageUnreadable');
      if (!(error instanceof LogoImageUnreadableError)) {
        captureException({ error, context: { flow: 'logo-image-crop' } });
      }
    }
  } finally {
    isProcessing.value = false;
  }
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <FileDropzone
      :model-value="null"
      :accept="ACCEPTED_IMAGE_TYPES"
      :disabled="isProcessing"
      height="h-56"
      @update:model-value="handleFile"
      @error="errorMessage = $event"
    >
      <template #hint>{{ $t('common.logo.imageHint') }}</template>
      <template #selected />
    </FileDropzone>

    <p v-if="errorMessage" role="alert" class="text-destructive-text text-sm" data-test="logo-image-error">
      {{ errorMessage }}
    </p>
  </div>
</template>
