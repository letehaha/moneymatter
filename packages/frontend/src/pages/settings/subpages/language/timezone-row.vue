<template>
  <SettingRow
    setting-id="timezone"
    :label="$t('settings.general.timezone.label')"
    :description="$t('settings.general.timezone.description')"
  >
    <TimezoneSelectField
      class="w-64 shrink-0"
      :model-value="userSettings?.timezone ?? null"
      :placeholder="$t('settings.general.timezone.placeholder')"
      :disabled="isPatching || !userSettings"
      @update:model-value="handleChange"
    />
  </SettingRow>
</template>

<script setup lang="ts">
import TimezoneSelectField from '@/components/fields/timezone-select-field.vue';
import { useNotificationCenter } from '@/components/notification-center';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { useQueryClient } from '@tanstack/vue-query';
import { useI18n } from 'vue-i18n';

import SettingRow from '@/pages/settings/components/setting-row.vue';

const { t } = useI18n();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const { data: userSettings, patch, isPatching } = useUserSettings();
const queryClient = useQueryClient();

const handleChange = (timezone: string) =>
  patch(
    { timezone },
    {
      onSuccess: () => {
        // Every day-bucketed query depends on the zone.
        queryClient.invalidateQueries();
        addSuccessNotification(t('settings.general.timezone.successNotification'));
      },
      onError: () => addErrorNotification(t('settings.general.timezone.errorNotification')),
    },
  );
</script>
