<template>
  <Popover>
    <PopoverTrigger as-child>
      <Button size="icon-sm" variant="ghost" :disabled="!userSettings" :aria-label="$t('common.actions.settings')">
        <SettingsIcon class="text-muted-foreground size-4" />
      </Button>
    </PopoverTrigger>
    <PopoverContent class="w-80 overflow-hidden p-0" align="end">
      <header class="border-b px-3 py-2 text-sm font-medium">
        {{ $t('common.actions.settings') }}
      </header>

      <div class="p-4">
        <AccountMultiSelectField
          :label="$t('dashboard.widgets.cashAccounts.settings.hiddenAccountsLabel')"
          :placeholder="$t('dashboard.widgets.cashAccounts.settings.hiddenAccountsPlaceholder')"
          :filter-accounts="(account) => isCashAccount({ account })"
          :model-value="selectedIds"
          @update:model-value="(ids) => onSelect({ ids })"
        />
      </div>
    </PopoverContent>
  </Popover>
</template>

<script lang="ts" setup>
import type { DashboardWidgetConfig } from '@/api/user-settings';
import AccountMultiSelectField from '@/components/fields/account-multi-select-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/lib/ui/popover';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { captureException } from '@/lib/sentry';
import { useAccountsStore } from '@/stores';
import { SettingsIcon } from '@lucide/vue';
import { storeToRefs } from 'pinia';
import { type Ref, computed, inject, ref } from 'vue';

import { isCashAccount, mergeHiddenAccountIds, readHiddenAccountIds } from './helpers';

const { activeAccounts } = storeToRefs(useAccountsStore());
// The dashboard drops config saves without an error until the settings load.
const { data: userSettings } = useUserSettings();

const widgetConfigRef = inject<Ref<DashboardWidgetConfig> | null>('dashboard-widget-config', null);
const saveWidgetConfig =
  inject<(params: { widgetId: string; config: Record<string, unknown> }) => Promise<void>>(
    'dashboard-save-widget-config',
  );

// The saved config updates only after the request succeeds, so quick toggles build on an unsaved draft.
const draftIds = ref<string[] | null>(null);
const storedIds = computed(() => draftIds.value ?? readHiddenAccountIds({ widgetConfig: widgetConfigRef?.value }));

const offeredIds = computed(
  () =>
    new Set<string>(activeAccounts.value.filter((account) => isCashAccount({ account })).map((account) => account.id)),
);
const selectedIds = computed(() => storedIds.value.filter((id) => offeredIds.value.has(id)));

let isSaving = false;

const onSelect = async ({ ids }: { ids: string[] }) => {
  if (!saveWidgetConfig || !widgetConfigRef?.value) return;

  draftIds.value = mergeHiddenAccountIds({
    storedIds: storedIds.value,
    offeredIds: offeredIds.value,
    selectedIds: ids,
  });

  // Saves run one at a time: overlapping requests could finish out of order and keep the older list.
  if (isSaving) return;
  isSaving = true;

  try {
    while (draftIds.value) {
      const hiddenAccountIds: string[] = draftIds.value;
      await saveWidgetConfig({ widgetId: widgetConfigRef.value.widgetId, config: { hiddenAccountIds } });
      if (draftIds.value === hiddenAccountIds) draftIds.value = null;
    }
  } catch (error) {
    // No toast here: the settings mutation shows one, and a second would duplicate it.
    captureException({ error, context: { scope: 'cash-accounts-widget:save-hidden-accounts' } });
    draftIds.value = null;
  } finally {
    isSaving = false;
  }
};
</script>
