<template>
  <div class="flex max-w-3xl flex-col gap-6">
    <SettingsSection :title="$t('payees.settings.title')">
      <template #description>
        {{ $t('payees.settings.description') }}
        <DocsLink path="/transactions/payees/#automatic-payee-detection">
          {{ $t('payees.settings.howDetectionWorks') }}
        </DocsLink>
      </template>

      <SettingRow
        setting-id="payees-from-description"
        :label="$t('payees.settings.payeeFromDescription.label')"
        :description="$t('payees.settings.payeeFromDescription.description')"
      >
        <Switch
          :model-value="payeeExtractionUsesDescription"
          :disabled="isUpdating"
          @update:model-value="handleToggle"
        />
      </SettingRow>

      <SettingRow
        setting-id="payees-promotion-threshold"
        :label="$t('payees.settings.promotionThreshold.label')"
        :description="$t('payees.settings.promotionThreshold.description')"
      >
        <SelectField
          :model-value="promotionThreshold"
          :values="promotionThresholdOptions"
          :disabled="isUpdating"
          size="sm"
          class="w-24 shrink-0"
          @update:model-value="handleThresholdChange"
        />
      </SettingRow>

      <SettingRow
        setting-id="payees-bulk-categorization-mode"
        class="@container/bulk-row"
        :label="$t('payees.settings.bulkCategorizationMode.label')"
        :description="$t('payees.settings.bulkCategorizationMode.description')"
      >
        <div class="flex w-full flex-col gap-1">
          <div class="flex flex-col gap-2 @[440px]/bulk-row:flex-row @[440px]/bulk-row:items-end">
            <SelectField
              v-model="bulkMode"
              :values="bulkModeOptions"
              label-key="label"
              value-key="value"
              :label="$t('payees.form.categorizationMode.label')"
              size="sm"
              class="min-w-0 flex-1"
            />
            <Button size="sm" class="shrink-0" :disabled="bulkMut.isPending.value" @click="openBulkConfirm">
              {{ $t('payees.settings.bulkCategorizationMode.applyButton') }}
            </Button>
          </div>
          <p class="text-muted-foreground text-xs">{{ bulkMode.hint }}</p>
        </div>
      </SettingRow>
    </SettingsSection>

    <IgnoredNamesSection />

    <ResponsiveAlertDialog
      v-model:open="bulkConfirmOpen"
      :confirm-label="$t('common.actions.apply')"
      confirm-variant="destructive"
      @confirm="handleBulkApply"
    >
      <template #title>{{ $t('payees.settings.bulkCategorizationMode.confirmTitle') }}</template>
      <template #description>
        {{ $t('payees.settings.bulkCategorizationMode.confirmDescription', { mode: bulkMode.label }) }}
      </template>
    </ResponsiveAlertDialog>
  </div>
</template>

<script setup lang="ts">
import { useBulkUpdateCategorizationMode } from '@/composable/data-queries/payees';
import { useNotificationCenter } from '@/components/notification-center';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import DocsLink from '@/components/common/docs-link.vue';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import SelectField from '@/components/fields/select-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Switch } from '@/components/lib/ui/switch';
import SettingRow from '@/pages/settings/components/setting-row.vue';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import { CATEGORIZATION_MODE } from '@bt/shared/types';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import IgnoredNamesSection from './ignored-names-section.vue';

const { t } = useI18n();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const { data: userSettings, mutateAsync, isUpdating } = useUserSettings();

const payeeExtractionUsesDescription = computed(() => userSettings.value?.payeeExtractionUsesDescription ?? false);

const handleToggle = async (value: boolean) => {
  try {
    await mutateAsync({
      ...userSettings.value,
      payeeExtractionUsesDescription: value,
    });
    addSuccessNotification(t('payees.settings.payeeFromDescription.successNotification'));
  } catch {
    addErrorNotification(t('payees.settings.payeeFromDescription.errorNotification'));
  }
};

const promotionThresholdOptions = [1, 2, 3].map((value) => ({ value, label: String(value) }));
const promotionThreshold = computed(
  () => promotionThresholdOptions.find((o) => o.value === (userSettings.value?.payeePromotionThreshold ?? 2)) ?? null,
);

const handleThresholdChange = async (option: (typeof promotionThresholdOptions)[number] | null) => {
  if (!option) return;
  try {
    await mutateAsync({
      ...userSettings.value,
      payeePromotionThreshold: option.value as 1 | 2 | 3,
    });
    addSuccessNotification(t('payees.settings.promotionThreshold.successNotification'));
  } catch {
    addErrorNotification(t('payees.settings.promotionThreshold.errorNotification'));
  }
};

interface BulkModeOption {
  value: CATEGORIZATION_MODE;
  label: string;
  hint: string;
}

const bulkModeOptions = computed<BulkModeOption[]>(() => [
  {
    value: CATEGORIZATION_MODE.enforce,
    label: t('payees.form.categorizationMode.enforce.label'),
    hint: t('payees.form.categorizationMode.enforce.hint'),
  },
  {
    value: CATEGORIZATION_MODE.hint,
    label: t('payees.form.categorizationMode.hint.label'),
    hint: t('payees.form.categorizationMode.hint.hint'),
  },
  {
    value: CATEGORIZATION_MODE.off,
    label: t('payees.form.categorizationMode.off.label'),
    hint: t('payees.form.categorizationMode.off.hint'),
  },
]);

const bulkMode = ref<BulkModeOption>(bulkModeOptions.value[0]!);
const bulkConfirmOpen = ref(false);
const openBulkConfirm = () => (bulkConfirmOpen.value = true);

const bulkMut = useBulkUpdateCategorizationMode();
async function handleBulkApply() {
  try {
    const result = await bulkMut.mutateAsync({ mode: bulkMode.value.value });
    addSuccessNotification(
      t('payees.settings.bulkCategorizationMode.successNotification', { count: result.updatedCount }),
    );
  } catch {
    addErrorNotification(t('payees.settings.bulkCategorizationMode.errorNotification'));
  }
}
</script>
