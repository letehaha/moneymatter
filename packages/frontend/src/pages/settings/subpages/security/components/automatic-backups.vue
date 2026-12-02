<script setup lang="ts">
import { formatBytes } from '@/common/utils/format-bytes';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/common/dropdown-menu';
import { Button } from '@/components/lib/ui/button';
import { StatusBadge } from '@/components/lib/ui/status-badge';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useNotificationCenter } from '@/components/notification-center';
import { BackupDownloadFailedError, useStoredBackupDownload, useStoredBackups } from '@/composable/data-queries/backup';
import { useDateLocale } from '@/composable/use-date-locale';
import { isApiErrorWithCode } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { useUserStore } from '@/stores';
import { API_ERROR_CODES, FEATURES, STORED_BACKUP_RETENTION, type StoredBackup } from '@bt/shared/types';
import { DatabaseBackupIcon, DownloadIcon, EllipsisIcon, RotateCcwIcon } from '@lucide/vue';
import { useI18n } from 'vue-i18n';

const emit = defineEmits<{ restore: [payload: { backup: StoredBackup }] }>();

const SKELETON_ROW_COUNT = 3;

const { t } = useI18n();
const { format } = useDateLocale();
const { addErrorNotification } = useNotificationCenter();
const userStore = useUserStore();
const { isFeatureGated } = userStore;

const { data: backups, isLoading, isError } = useStoredBackups();
const { mutate: download, isPending: isDownloading } = useStoredBackupDownload();

const handleDownload = ({ id }: { id: string }) => {
  download(
    { id },
    {
      onError: (e) => {
        // The API client already toasted the 402 with a "See plans" action.
        if (isApiErrorWithCode(e, API_ERROR_CODES.planRequired)) return;
        addErrorNotification(t('settings.security.backup.automatic.downloadFailed'));
        if (!(e instanceof BackupDownloadFailedError)) {
          captureException({ error: e, context: { feature: 'data-backup-download' } });
        }
      },
    },
  );
};
</script>

<template>
  <section class="@container/auto-backups flex flex-col gap-3">
    <div>
      <h3 class="font-medium">{{ $t('settings.security.backup.automatic.title') }}</h3>
      <p class="text-muted-foreground mt-0.5 text-sm">
        {{ $t('settings.security.backup.automatic.description', { count: STORED_BACKUP_RETENTION.daily }) }}
      </p>
    </div>

    <div v-if="isLoading" class="divide-border divide-y overflow-hidden rounded-lg border">
      <div v-for="i in SKELETON_ROW_COUNT" :key="i" class="flex items-center gap-4 px-4 py-3.5">
        <div class="bg-muted h-4 w-40 animate-pulse rounded" />
        <div class="bg-muted ml-auto h-4 w-14 animate-pulse rounded" />
      </div>
    </div>

    <p v-else-if="isError && !backups" class="text-muted-foreground text-sm">
      {{ $t('settings.security.backup.automatic.loadFailed') }}
    </p>

    <div v-else-if="!backups?.length" class="flex flex-col items-center py-8 text-center">
      <div class="bg-muted mb-4 flex size-12 items-center justify-center rounded-full">
        <DatabaseBackupIcon class="text-muted-foreground size-6" aria-hidden="true" />
      </div>
      <p class="mb-1 font-medium">{{ $t('settings.security.backup.automatic.emptyTitle') }}</p>
      <p class="text-muted-foreground max-w-md text-sm">{{ $t('settings.security.backup.automatic.empty') }}</p>
    </div>

    <ul v-else class="divide-border divide-y overflow-hidden rounded-lg border">
      <li v-for="backup in backups" :key="backup.id" class="flex items-center gap-3 px-4 py-3">
        <div
          class="flex min-w-0 flex-1 flex-col gap-0.5 @sm/auto-backups:flex-row @sm/auto-backups:items-center @sm/auto-backups:justify-between @sm/auto-backups:gap-3"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span>{{ format(backup.createdAt, 'PPp') }}</span>
            <StatusBadge v-if="backup.kind === 'pre-restore'" variant="neutral">
              {{ $t('settings.security.backup.automatic.kinds.preRestore') }}
            </StatusBadge>
          </div>
          <span class="text-muted-foreground text-sm tabular-nums">{{ formatBytes({ bytes: backup.sizeBytes }) }}</span>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <span class="inline-flex shrink-0">
              <DesktopOnlyTooltip :content="$t('settings.security.backup.automatic.actions.menuLabel')">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  :aria-label="$t('settings.security.backup.automatic.actions.menuLabel')"
                >
                  <EllipsisIcon class="size-4" />
                </Button>
              </DesktopOnlyTooltip>
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem :disabled="isDownloading" @click="handleDownload({ id: backup.id })">
              <DownloadIcon class="size-4" />
              {{ $t('settings.security.backup.automatic.actions.download') }}
            </DropdownMenuItem>
            <DropdownMenuItem
              :disabled="userStore.isDemo || isFeatureGated(FEATURES.backup_restore)"
              @click="emit('restore', { backup })"
            >
              <RotateCcwIcon class="size-4" />
              {{ $t('settings.security.backup.automatic.actions.restore') }}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </li>
    </ul>
  </section>
</template>
