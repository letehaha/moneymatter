<script setup lang="ts">
import { useStoredBackupRestorePreview } from '@/composable/data-queries/backup';
import { BACKUP_PREVIEW_TABLES, type BackupPreviewTable, type BackupPreviewTableDiff } from '@bt/shared/types';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{ backupId: string }>();

const SKELETON_ROW_COUNT = 2;

const { t } = useI18n();

const TABLE_LABEL_KEYS: Record<BackupPreviewTable, string> = {
  transactions: 'settings.security.backup.restore.preview.tables.transactions',
  accounts: 'settings.security.backup.restore.preview.tables.accounts',
  payees: 'settings.security.backup.restore.preview.tables.payees',
  tags: 'settings.security.backup.restore.preview.tables.tags',
};

const DIFF_KEYS: [keyof BackupPreviewTableDiff, string][] = [
  ['addedSinceBackup', 'settings.security.backup.restore.preview.added'],
  ['removedSinceBackup', 'settings.security.backup.restore.preview.removed'],
  ['changedSinceBackup', 'settings.security.backup.restore.preview.changed'],
];

const { data: preview, isLoading, isError } = useStoredBackupRestorePreview({ id: () => props.backupId });

const changedTables = computed(() => {
  const data = preview.value;
  if (!data) return [];
  return BACKUP_PREVIEW_TABLES.map((table) => {
    const diff = data[table];
    const parts = DIFF_KEYS.filter(([field]) => diff[field] > 0).map(([field, key]) =>
      t(key, { count: diff[field] }, diff[field]),
    );
    return { table, label: t(TABLE_LABEL_KEYS[table]), parts };
  }).filter(({ parts }) => parts.length > 0);
});
</script>

<template>
  <div class="flex flex-col gap-2 text-sm">
    <p class="font-medium">{{ $t('settings.security.backup.restore.preview.title') }}</p>
    <div v-if="isLoading" role="status" aria-busy="true">
      <span class="sr-only">{{ $t('settings.security.backup.restore.preview.loading') }}</span>
      <div class="divide-border divide-y rounded-lg border" aria-hidden="true">
        <div v-for="i in SKELETON_ROW_COUNT" :key="i" class="flex justify-between gap-x-3 px-3 py-2">
          <div class="bg-muted h-5 w-24 animate-pulse rounded" />
          <div class="bg-muted h-5 w-32 animate-pulse rounded" />
        </div>
      </div>
    </div>
    <p v-else-if="isError" class="text-muted-foreground">{{ $t('settings.security.backup.restore.preview.failed') }}</p>
    <template v-else-if="preview">
      <p v-if="!changedTables.length" class="text-muted-foreground">
        {{ $t('settings.security.backup.restore.preview.match') }}
      </p>
      <template v-else>
        <ul class="divide-border divide-y rounded-lg border">
          <li v-for="row in changedTables" :key="row.table" class="flex flex-wrap justify-between gap-x-3 px-3 py-2">
            <span>{{ row.label }}</span>
            <span class="text-muted-foreground">{{ row.parts.join(', ') }}</span>
          </li>
        </ul>
        <p class="text-muted-foreground text-xs">{{ $t('settings.security.backup.restore.preview.other') }}</p>
      </template>
    </template>
  </div>
</template>
