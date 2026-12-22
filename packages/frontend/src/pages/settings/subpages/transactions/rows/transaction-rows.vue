<template>
  <SettingRow
    setting-id="show-upcoming-transactions"
    :label="$t('settings.general.showUpcomingTransactions.label')"
    :description="$t('settings.general.showUpcomingTransactions.description')"
  >
    <Switch
      :model-value="showUpcomingTransactions"
      :disabled="isPatching"
      @update:model-value="handleShowUpcomingToggle"
    />
  </SettingRow>

  <SettingRow
    setting-id="force-include-scheduled"
    :label="$t('settings.general.forceIncludeScheduled.label')"
    :description="$t('settings.general.forceIncludeScheduled.description')"
  >
    <Switch
      :model-value="userSettings?.forceIncludeScheduled === true"
      :disabled="isPatching || !userSettings"
      data-testid="force-include-scheduled-switch"
      @update:model-value="handleForceIncludeScheduledToggle"
    />
  </SettingRow>

  <SettingRow
    setting-id="default-payment-type"
    :label="$t('settings.general.defaultPaymentType.label')"
    :description="$t('settings.general.defaultPaymentType.description')"
  >
    <div class="w-64 shrink-0">
      <SelectField
        :model-value="defaultPaymentType"
        :values="VERBOSE_PAYMENT_TYPES"
        :label-key="(item) => $t(item.label)"
        :placeholder="$t('settings.general.defaultPaymentType.placeholder')"
        :disabled="isDefaultPaymentTypeUpdating || !userSettings"
        @update:model-value="handleDefaultPaymentTypeChange"
      />
    </div>
  </SettingRow>
</template>

<script setup lang="ts">
import { VERBOSE_PAYMENT_TYPES, type VerbosePaymentType } from '@/common/const';
import { useDefaultPaymentType } from '@/components/dialogs/manage-transaction/composables/use-default-payment-type';
import SelectField from '@/components/fields/select-field.vue';
import { Switch } from '@/components/lib/ui/switch';
import { useNotificationCenter } from '@/components/notification-center';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import SettingRow from '@/pages/settings/components/setting-row.vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const { data: userSettings, patch, patchAsync, isPatching } = useUserSettings();

const { defaultPaymentType, setDefaultPaymentType, isUpdating: isDefaultPaymentTypeUpdating } = useDefaultPaymentType();

const showUpcomingTransactions = computed(() => !userSettings.value?.ui?.transactionsList?.hideUpcoming);

const handleShowUpcomingToggle = async (value: boolean) => {
  try {
    await patchAsync({ ui: { transactionsList: { hideUpcoming: !value } } });
    addSuccessNotification(t('settings.general.showUpcomingTransactions.successNotification'));
  } catch {
    addErrorNotification(t('settings.general.showUpcomingTransactions.errorNotification'));
  }
};

const handleForceIncludeScheduledToggle = (value: boolean) => {
  patch(
    { forceIncludeScheduled: value },
    { onSuccess: () => addSuccessNotification(t('settings.general.forceIncludeScheduled.successNotification')) },
  );
};

const handleDefaultPaymentTypeChange = async (item: VerbosePaymentType | null) => {
  if (!item) return;
  try {
    await setDefaultPaymentType({ value: item.value });
    addSuccessNotification(t('settings.general.defaultPaymentType.successNotification'));
  } catch {
    addErrorNotification(t('settings.general.defaultPaymentType.errorNotification'));
  }
};
</script>
