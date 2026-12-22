<template>
  <ResponsiveDialog v-model:open="open" dialog-content-class="max-w-lg" :dismissible="!isPending">
    <template #title>{{ $t('settings.customInvestments.csv.title') }}</template>
    <template #description>{{ $t('settings.customInvestments.csv.description') }}</template>

    <div class="grid gap-4">
      <FileDropzone
        v-model="file"
        accept=".csv,text/csv"
        height="h-32"
        :max-size="MAX_FILE_BYTES"
        :disabled="isPending"
        @error="addErrorNotification"
      >
        <template #hint>{{ $t('settings.customInvestments.csv.formatHint') }}</template>
      </FileDropzone>

      <template v-if="result">
        <p v-if="result.header" class="text-muted-foreground text-sm">
          {{ $t('settings.customInvestments.csv.headerNote', { header: result.header }) }}
        </p>

        <div v-if="result.prices.length" class="text-sm">
          <p class="font-medium">
            {{
              $t(
                'settings.customInvestments.csv.summary',
                {
                  count: result.prices.length,
                  from: formatDay({ day: result.prices[0]!.date }),
                  to: formatDay({ day: result.prices.at(-1)!.date }),
                },
                result.prices.length,
              )
            }}
          </p>
          <p>
            {{
              $t('settings.customInvestments.csv.latestPrice', {
                price: formatSecurityPrice({
                  price: result.prices.at(-1)!.price,
                  currencyCode: security.currencyCode,
                }),
                date: formatDay({ day: result.prices.at(-1)!.date }),
              })
            }}
          </p>
          <p class="text-muted-foreground">{{ $t('settings.customInvestments.csv.replaceNote') }}</p>
        </div>

        <Callout
          v-if="result.errors.length"
          variant="destructive"
          :title="
            $t('settings.customInvestments.csv.errorsTitle', { count: result.errors.length }, result.errors.length)
          "
        >
          <ScrollArea class="max-h-48" viewport-class="max-h-48">
            <ul class="grid gap-1.5 pr-3">
              <li v-for="error in result.errors.slice(0, MAX_LISTED_ERRORS)" :key="error.line">
                {{
                  $t('settings.customInvestments.csv.errorLine', {
                    line: error.line,
                    reason: $t(`settings.customInvestments.csv.errors.${error.reason}`),
                  })
                }}
                <code class="text-muted-foreground block truncate text-xs">{{ error.text }}</code>
              </li>
              <li v-if="result.errors.length > MAX_LISTED_ERRORS">
                {{
                  $t('settings.customInvestments.csv.moreErrors', { count: result.errors.length - MAX_LISTED_ERRORS })
                }}
              </li>
            </ul>
          </ScrollArea>
        </Callout>
        <p v-else-if="!result.prices.length" class="text-destructive-text text-sm">
          {{ $t('settings.customInvestments.csv.noPrices') }}
        </p>
      </template>

      <Callout v-if="isUploadFailed">{{ $t('settings.customInvestments.csv.retryNote') }}</Callout>
    </div>

    <template #footer>
      <div class="flex justify-end gap-2">
        <Button variant="outline" :disabled="isPending" @click="open = false">
          {{ $t('common.actions.cancel') }}
        </Button>
        <Button :disabled="!canSubmit" :loading="isPending" @click="submit">
          {{ $t('settings.customInvestments.csv.submit') }}
        </Button>
      </div>
    </template>
  </ResponsiveDialog>
</template>

<script setup lang="ts">
import { toDayKey } from '@/common/utils/date';
import { formatSecurityPrice } from '@/common/utils/format-security-price';
import { FileDropzone } from '@/components/common/dropzone';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { Callout } from '@/components/lib/ui/callout';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { useNotificationCenter } from '@/components/notification-center';
import { useSaveCustomSecurityPrices } from '@/composable/data-queries/custom-securities';
import { useDateLocale } from '@/composable/use-date-locale';
import type { CustomSecurityModel } from '@bt/shared/types/investments';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { type PriceCsvResult, parsePriceCsv } from './parse-price-csv';

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_LISTED_ERRORS = 100;

const props = defineProps<{ security: Pick<CustomSecurityModel, 'id' | 'currencyCode'> }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const { formatDay } = useDateLocale();
const { addErrorNotification } = useNotificationCenter();
const { mutateAsync: savePrices, isPending, isError: isUploadFailed, reset } = useSaveCustomSecurityPrices();

const file = ref<File | null>(null);
const result = ref<PriceCsvResult | null>(null);

const canSubmit = computed(() => !!result.value?.prices.length && !result.value.errors.length && !isPending.value);

watch(open, (isOpen) => {
  if (isOpen) file.value = null;
});

watch(file, async (picked) => {
  result.value = null;
  reset();
  if (!picked) return;
  try {
    const parsed = await parsePriceCsv({ text: await picked.text(), today: toDayKey({ date: new Date() }) });
    if (file.value === picked) result.value = parsed;
  } catch {
    if (file.value !== picked) return;
    file.value = null;
    addErrorNotification(t('settings.customInvestments.csv.readError'));
  }
});

const submit = async () => {
  if (!canSubmit.value || !result.value) return;
  try {
    await savePrices({ id: props.security.id, prices: result.value.prices });
    open.value = false;
  } catch {
    // The mutation shows the error; the dialog stays open for another try.
  }
};
</script>
