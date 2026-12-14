<script setup lang="ts">
import { Switch } from '@/components/lib/ui/switch';
import { useNotificationCenter } from '@/components/notification-center';
import { useAccountAccess } from '@/composable/use-account-access';
import { useAccountsStore } from '@/stores';
import { AccountModel } from '@bt/shared/types';
import { debounce } from 'lodash-es';
import { reactive, toRef, watch, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';

const { t } = useI18n();

const props = defineProps<{
  account: AccountModel;
}>();

const { isOwner } = useAccountAccess(toRef(() => props.account));

const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const accountsStore = useAccountsStore();

const form = reactive({
  excludeFromStats: false,
});

const updateExcludeFromStats = async ({ id, excludeFromStats }: { id: string; excludeFromStats: boolean }) => {
  try {
    await accountsStore.editAccount({ id, excludeFromStats });

    addSuccessNotification(t('pages.account.visibility.updateSuccess'));
  } catch {
    addErrorNotification(t('pages.account.visibility.unexpectedError'));
    form.excludeFromStats = !form.excludeFromStats;
  }
};

const debouncedHandler = debounce(updateExcludeFromStats, 1000);

watchEffect(() => {
  if (props.account) {
    form.excludeFromStats = props.account.excludeFromStats;
  }
});

watch(
  () => form.excludeFromStats,
  (value) => {
    if (value !== props.account.excludeFromStats) {
      debouncedHandler({
        id: props.account.id,
        excludeFromStats: value,
      });
    }
  },
);
</script>

<template>
  <div class="flex items-center justify-between gap-4">
    <div class="min-w-0">
      <p class="font-medium">{{ $t('pages.account.excludeFromStats.label') }}</p>
      <p class="text-muted-foreground text-sm">
        {{
          isOwner ? $t('pages.account.excludeFromStats.tooltip') : $t('pages.account.excludeFromStats.recipientTooltip')
        }}
      </p>
    </div>

    <Switch
      v-model:model-value="form.excludeFromStats"
      :disabled="!isOwner"
      :aria-label="$t('pages.account.excludeFromStats.label')"
    />
  </div>
</template>
