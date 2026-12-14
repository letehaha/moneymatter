<script setup lang="ts">
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import { Checkbox } from '@/components/lib/ui/checkbox';
import { Button } from '@/components/lib/ui/button';
import { useNotificationCenter } from '@/components/notification-center';
import { useAccountsStore } from '@/stores';
import { ACCOUNT_STATUSES, AccountModel } from '@bt/shared/types';
import { ArchiveIcon, ArchiveRestoreIcon } from '@lucide/vue';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{
  account: AccountModel;
}>();

const { t } = useI18n();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const accountsStore = useAccountsStore();

const isArchiveDialogOpen = ref(false);
const alsoExcludeFromStats = ref(true);
const isLoading = ref(false);

const isArchived = computed(() => props.account.status === ACCOUNT_STATUSES.archived);
const hasBankConnection = computed(() => Boolean(props.account.bankDataProviderConnectionId));

const archiveAccount = async () => {
  isLoading.value = true;
  try {
    await accountsStore.editAccount({
      id: props.account.id,
      status: ACCOUNT_STATUSES.archived,
      ...(alsoExcludeFromStats.value ? { excludeFromStats: true } : {}),
    });
    isArchiveDialogOpen.value = false;
    addSuccessNotification(t('pages.account.archive.success'));
  } catch {
    addErrorNotification(t('pages.account.archive.error'));
  } finally {
    isLoading.value = false;
  }
};

const unarchiveAccount = async () => {
  isLoading.value = true;
  try {
    await accountsStore.editAccount({
      id: props.account.id,
      status: ACCOUNT_STATUSES.active,
    });
    addSuccessNotification(t('pages.account.archive.unarchiveSuccess'));
  } catch {
    addErrorNotification(t('pages.account.archive.error'));
  } finally {
    isLoading.value = false;
  }
};
</script>

<template>
  <div class="@container/archive">
    <div class="flex flex-col gap-3 @[400px]/archive:flex-row @[400px]/archive:items-center @[400px]/archive:gap-4">
      <div class="min-w-0 flex-1">
        <p class="font-medium">
          {{ isArchived ? $t('pages.account.archive.archivedTitle') : $t('pages.account.archive.title') }}
        </p>
        <p class="text-muted-foreground text-sm">
          {{ isArchived ? $t('pages.account.archive.archivedDescription') : $t('pages.account.archive.description') }}
        </p>
      </div>

      <Button
        v-if="isArchived"
        variant="outline"
        class="w-full @[400px]/archive:w-auto"
        :disabled="isLoading"
        :loading="isLoading"
        @click="unarchiveAccount"
      >
        <ArchiveRestoreIcon class="size-4" /> {{ $t('pages.account.archive.unarchiveButton') }}
      </Button>
      <Button
        v-else
        variant="outline"
        class="w-full @[400px]/archive:w-auto"
        :disabled="isLoading"
        :loading="isLoading"
        @click="isArchiveDialogOpen = true"
      >
        <ArchiveIcon class="size-4" /> {{ $t('pages.account.archive.archiveButton') }}
      </Button>
    </div>

    <template v-if="!isArchived">
      <ResponsiveAlertDialog
        v-model:open="isArchiveDialogOpen"
        :confirm-label="$t('pages.account.archive.archiveButton')"
        :confirm-disabled="isLoading"
        @confirm="archiveAccount"
      >
        <template #title>{{ $t('pages.account.archive.confirmTitle', { name: account.name }) }}</template>
        <template #description>
          {{ $t('pages.account.archive.confirmDescription') }}
          <template v-if="hasBankConnection">{{ $t('pages.account.archive.effect.bankSync') }}</template>
        </template>

        <label class="hover:bg-hover flex cursor-pointer items-start gap-3 rounded-lg border p-3">
          <Checkbox v-model="alsoExcludeFromStats" class="mt-0.5" />
          <span class="text-sm">
            <span class="block font-medium">{{ $t('pages.account.archive.alsoExcludeFromStats') }}</span>
            <span class="text-muted-foreground block">{{ $t('pages.account.excludeFromStats.tooltip') }}</span>
          </span>
        </label>
      </ResponsiveAlertDialog>
    </template>
  </div>
</template>
