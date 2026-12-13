<template>
  <WidgetSettingsPopover v-model:open="isOpen" test-id="lr-settings-btn">
    <SlidingPanels v-model="view" :panels="['main', 'exclusions']">
      <template #main>
        <div class="flex flex-col">
          <header class="border-b px-3 py-2 text-sm font-medium">
            {{ $t('common.actions.settings') }}
          </header>

          <div class="flex flex-col p-2">
            <button
              type="button"
              class="hover:bg-hover flex items-center justify-between gap-2 rounded-md px-2 py-2 text-left transition-colors"
              @click="goTo('exclusions')"
            >
              <span class="flex flex-col">
                <span class="text-sm font-medium">
                  {{ $t('widgets.latestRecords.settings.excludeTitle') }}
                </span>
                <span class="text-muted-foreground text-xs">
                  {{ exclusionsSummary }}
                </span>
              </span>
              <ChevronRightIcon class="text-muted-foreground size-4" />
            </button>

            <button
              type="button"
              class="hover:bg-hover flex items-center justify-between gap-2 rounded-md px-2 py-2 text-left transition-colors"
              data-testid="lr-exclude-categories-btn"
              @click="openCategoryExclusions"
            >
              <span class="flex flex-col">
                <span class="text-sm font-medium">
                  {{ $t('dialogs.categoryExclusions.menuItem') }}
                </span>
                <span class="text-muted-foreground text-xs">
                  {{
                    excludedCategoryIds.length > 0
                      ? $t('dialogs.categoryExclusions.countExcluded', excludedCategoryIds.length)
                      : $t('widgets.latestRecords.settings.nothingExcluded')
                  }}
                </span>
              </span>
              <CircleOffIcon class="text-muted-foreground size-4 shrink-0" />
            </button>

            <div class="flex items-center justify-between gap-2 rounded-md px-2 py-2">
              <span class="text-sm font-medium">{{ $t('widgets.latestRecords.settings.tagsStyleTitle') }}</span>
              <PillTabs
                size="sm"
                :items="tagsVariantItems"
                :model-value="tagsVariant"
                :disabled="isUpdating"
                @update:model-value="onTagsVariantChange"
              />
            </div>

            <div class="flex items-center justify-between gap-2 rounded-md px-2 py-2">
              <span class="flex flex-col">
                <span class="text-sm font-medium">{{ $t('widgets.latestRecords.settings.showAccountTitle') }}</span>
                <span class="text-muted-foreground text-xs">
                  {{ $t('widgets.latestRecords.settings.showAccountDescription') }}
                </span>
              </span>
              <Switch
                data-testid="lr-show-account-switch"
                :model-value="showAccount"
                :disabled="isUpdating"
                @update:model-value="(value) => setShowAccount({ value: !!value })"
              />
            </div>
          </div>
        </div>
      </template>

      <template #exclusions>
        <div class="flex flex-col">
          <header class="flex items-center gap-2 border-b px-2 py-2">
            <Button
              size="icon-sm"
              variant="ghost"
              type="button"
              :aria-label="$t('common.actions.back')"
              @click="goTo('main')"
            >
              <ArrowLeftIcon class="size-4" />
            </Button>
            <span class="text-sm font-medium">
              {{ $t('widgets.latestRecords.settings.excludeTitle') }}
            </span>
          </header>

          <div class="flex flex-col p-2">
            <div class="flex items-center justify-between gap-2 rounded-md px-2 py-2">
              <span class="flex flex-col">
                <span class="text-sm font-medium">{{ $t('transactions.filters.transferNature.commonTransfer') }}</span>
                <span class="text-muted-foreground text-xs">
                  {{ $t('widgets.latestRecords.settings.excludeTransfersDescription') }}
                </span>
              </span>
              <Switch
                :model-value="exclusions.excludeTransfers"
                :disabled="isUpdating"
                @update:model-value="(value) => persistConfig({ excludeTransfers: !!value })"
              />
            </div>

            <div class="flex items-center justify-between gap-2 rounded-md px-2 py-2">
              <span class="flex flex-col">
                <span class="text-sm font-medium">{{ $t('transactions.filters.transferNature.outOfWallet') }}</span>
                <span class="text-muted-foreground text-xs">
                  {{ $t('widgets.latestRecords.settings.excludeOutOfWalletDescription') }}
                </span>
              </span>
              <Switch
                :model-value="exclusions.excludeOutOfWallet"
                :disabled="isUpdating"
                @update:model-value="(value) => persistConfig({ excludeOutOfWallet: !!value })"
              />
            </div>

            <div class="flex items-center justify-between gap-2 rounded-md px-2 py-2">
              <span class="flex flex-col">
                <span class="text-sm font-medium">{{
                  $t('widgets.latestRecords.settings.balanceAdjustmentsTitle')
                }}</span>
                <span class="text-muted-foreground text-xs">
                  {{ $t('widgets.latestRecords.settings.excludeBalanceAdjustmentsDescription') }}
                </span>
              </span>
              <Switch
                :model-value="exclusions.excludeBalanceAdjustments"
                :disabled="isUpdating"
                @update:model-value="(value) => persistConfig({ excludeBalanceAdjustments: !!value })"
              />
            </div>

            <div class="flex items-center justify-between gap-2 rounded-md px-2 py-2">
              <span class="flex flex-col">
                <span class="text-sm font-medium">{{ $t('widgets.latestRecords.settings.plannedTitle') }}</span>
                <span class="text-muted-foreground text-xs">
                  {{ $t('widgets.latestRecords.settings.excludePlannedDescription') }}
                </span>
              </span>
              <Switch
                data-testid="lr-exclude-planned-switch"
                :model-value="!includePlanned"
                :disabled="isUpdating"
                @update:model-value="onExcludePlannedToggle"
              />
            </div>

            <div class="flex items-center justify-between gap-2 rounded-md px-2 py-2">
              <span class="flex flex-col">
                <span class="text-sm font-medium">{{ $t('widgets.latestRecords.settings.scheduledTitle') }}</span>
                <span class="text-muted-foreground text-xs">
                  {{ $t('widgets.latestRecords.settings.excludeScheduledDescription') }}
                </span>
              </span>
              <Switch
                data-testid="lr-exclude-scheduled-switch"
                :model-value="!includeScheduled"
                :disabled="isUpdating"
                @update:model-value="(value) => setIncludeScheduled({ value: !value })"
              />
            </div>
          </div>
        </div>
      </template>
    </SlidingPanels>
  </WidgetSettingsPopover>

  <ExcludeCategoriesDialog
    v-model:open="isCategoryExclusionsOpen"
    :excluded-category-ids="excludedCategoryIds"
    :description="$t('widgets.latestRecords.settings.excludeCategoriesDescription')"
    @save="persistExcludedCategories"
  />
</template>

<script lang="ts" setup>
import ExcludeCategoriesDialog from '@/components/common/category-exclusions/exclude-categories-dialog.vue';
import { useCategoryExclusionsConfig } from '@/components/common/category-exclusions/use-category-exclusions-config';
import SlidingPanels from '@/components/common/sliding-panels.vue';
import { Button } from '@/components/lib/ui/button';
import { PillTabs, type PillTabItem } from '@/components/lib/ui/pill-tabs';
import WidgetSettingsPopover from './widget-settings-popover.vue';
import { Switch } from '@/components/lib/ui/switch';
import { useNotificationCenter } from '@/components/notification-center';
import {
  useIncludePlannedConfig,
  useIncludePlannedSaveError,
  useWidgetConfigFlag,
} from '@/components/widgets/use-include-planned-config';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { ArrowLeftIcon, ChevronRightIcon, CircleOffIcon } from '@lucide/vue';
import { computed, inject, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import {
  readLatestRecordsExclusions,
  readLatestRecordsIncludeScheduled,
  readLatestRecordsTagsVariant,
} from '../latest-records-config';

const PANEL_TRANSITION_DURATION = 320;

const { t } = useI18n({ useScope: 'global' });
const { widgetConfigRef, excludedCategoryIds, persistExcludedCategories } = useCategoryExclusionsConfig();
const { isUpdating } = useUserSettings();
const saveWidgetConfig =
  inject<(params: { id: string; config: Record<string, unknown> }) => Promise<void>>('dashboard-save-widget-config');

const isOpen = ref(false);
const isCategoryExclusionsOpen = ref(false);
type View = 'main' | 'exclusions';
const view = ref<View>('main');

const exclusions = computed(() => readLatestRecordsExclusions({ widgetConfig: widgetConfigRef?.value }));
const tagsVariant = computed(() => readLatestRecordsTagsVariant({ widgetConfig: widgetConfigRef?.value }));
const includeScheduled = computed(() => readLatestRecordsIncludeScheduled({ widgetConfig: widgetConfigRef?.value }));
const { setFlag: setIncludeScheduled } = useWidgetConfigFlag({
  key: 'includeScheduled',
  saveErrorKey: 'widgets.latestRecords.settings.scheduledSaveError',
});
const { isOn: showAccount, setFlag: setShowAccount } = useWidgetConfigFlag({
  key: 'showAccount',
  saveErrorKey: 'widgets.latestRecords.settings.showAccountSaveError',
});
const tagsVariantItems = computed<PillTabItem[]>(() => [
  { value: 'chips', label: t('widgets.latestRecords.settings.tagsStyleNames') },
  { value: 'rails', label: t('widgets.latestRecords.settings.tagsStyleBars') },
]);
const { includePlanned } = useIncludePlannedConfig();
const notifyIncludePlannedSaveError = useIncludePlannedSaveError();
const { addErrorNotification } = useNotificationCenter();

const exclusionsSummary = computed(() => {
  const excluded: string[] = [];
  if (exclusions.value.excludeTransfers) {
    excluded.push(t('transactions.filters.transferNature.commonTransfer'));
  }
  if (exclusions.value.excludeOutOfWallet) {
    excluded.push(t('transactions.filters.transferNature.outOfWallet'));
  }
  if (exclusions.value.excludeBalanceAdjustments) {
    excluded.push(t('widgets.latestRecords.settings.balanceAdjustmentsTitle'));
  }
  if (!includePlanned.value) {
    excluded.push(t('widgets.latestRecords.settings.plannedTitle'));
  }
  if (!includeScheduled.value) {
    excluded.push(t('widgets.latestRecords.settings.scheduledTitle'));
  }
  return excluded.length === 0 ? t('widgets.latestRecords.settings.nothingExcluded') : excluded.join(', ');
});

// Reset to the main view after the popover finishes closing.
watch(isOpen, (open) => {
  if (!open) {
    setTimeout(() => {
      view.value = 'main';
    }, PANEL_TRANSITION_DURATION);
  }
});

function goTo(target: View) {
  view.value = target;
}

function openCategoryExclusions() {
  isOpen.value = false;
  isCategoryExclusionsOpen.value = true;
}

async function persistConfig(patch: Record<string, unknown>) {
  if (!saveWidgetConfig || !widgetConfigRef?.value) return;
  await saveWidgetConfig({ id: widgetConfigRef.value.id, config: patch });
}

async function onTagsVariantChange(value: string) {
  try {
    await persistConfig({ tagsVariant: value });
  } catch {
    addErrorNotification(t('widgets.latestRecords.settings.tagsStyleSaveError'));
  }
}

async function onExcludePlannedToggle(value: boolean) {
  try {
    await persistConfig({ includePlanned: !value });
  } catch (error) {
    notifyIncludePlannedSaveError({ error });
  }
}
</script>
