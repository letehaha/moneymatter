<template>
  <template v-for="field in TRANSACTION_OPTIONAL_FIELDS" :key="field">
    <SettingRow
      :label="$t(`settings.general.transactionFields.fields.${field}.label`)"
      :description="$t(`settings.general.transactionFields.fields.${field}.description`)"
    >
      <Switch
        :model-value="isOptionalFieldEnabled(field)"
        :disabled="isOptionalFieldsUpdating || !userSettings"
        @update:model-value="(value) => handleOptionalFieldToggle({ field, value })"
      />
    </SettingRow>

    <SettingRow
      v-if="field === 'location'"
      setting-id="map-picker"
      class="pl-8"
      :class="{ 'opacity-60': !isOptionalFieldEnabled('location') }"
      :label="$t('settings.general.transactionFields.mapPicker.label')"
      :description="$t('settings.general.transactionFields.mapPicker.description')"
    >
      <Switch
        :model-value="isMapPickerEnabled"
        :disabled="isMapPickerUpdating || !userSettings || !isOptionalFieldEnabled('location')"
        @update:model-value="handleMapPickerToggle"
      />
    </SettingRow>
  </template>
</template>

<script setup lang="ts">
import { useMapPickerSetting } from '@/components/dialogs/manage-transaction/composables/use-map-picker-setting';
import { useOptionalFields } from '@/components/dialogs/manage-transaction/composables/use-optional-fields';
import { Switch } from '@/components/lib/ui/switch';
import { useNotificationCenter } from '@/components/notification-center';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import SettingRow from '@/pages/settings/components/setting-row.vue';
import { TRANSACTION_OPTIONAL_FIELDS, type TransactionOptionalField } from '@bt/shared/types';
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const { data: userSettings } = useUserSettings();

const {
  isEnabled: isOptionalFieldEnabled,
  setEnabled: setOptionalField,
  isUpdating: isOptionalFieldsUpdating,
} = useOptionalFields();

const {
  enabled: isMapPickerEnabled,
  setEnabled: setMapPicker,
  isUpdating: isMapPickerUpdating,
} = useMapPickerSetting();

const handleOptionalFieldToggle = async ({ field, value }: { field: TransactionOptionalField; value: boolean }) => {
  try {
    await setOptionalField({ field, value });
    addSuccessNotification(t('settings.general.transactionFields.successNotification'));
  } catch {
    addErrorNotification(t('settings.general.transactionFields.errorNotification'));
  }
};

const handleMapPickerToggle = async (value: boolean) => {
  try {
    await setMapPicker({ value });
    addSuccessNotification(t('settings.general.transactionFields.successNotification'));
  } catch {
    addErrorNotification(t('settings.general.transactionFields.errorNotification'));
  }
};
</script>
