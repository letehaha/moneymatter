<template>
  <div class="flex flex-col gap-4">
    <SettingsSection>
      <DataSourceRow
        data-setting-id="export-data"
        :icon="DownloadIcon"
        :title="$t('settings.dataManagement.export.cardTitle')"
        :description="$t('settings.dataManagement.export.listDescription')"
        :to="{ name: ROUTES_NAMES.settingsDataManagementExportConfigure }"
        accent
      />
    </SettingsSection>

    <p class="text-sm">
      <DocsLink path="/settings/security-and-account/#backup-or-export">
        {{ $t('settings.dataManagement.export.backupOrExportHint') }}
      </DocsLink>
    </p>
  </div>
</template>

<script setup lang="ts">
import DocsLink from '@/components/common/docs-link.vue';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import { ROUTES_NAMES } from '@/routes';
import { DownloadIcon } from '@lucide/vue';

import DataSourceRow from '../components/data-source-row.vue';

defineOptions({
  name: 'settings-data-management-export',
});
</script>
