import type { DashboardWidgetConfig } from '@/api/user-settings';
import { useConfigSaveError } from '@/components/widgets/use-include-planned-config';
import { type Ref, computed, inject } from 'vue';

/**
 * Reads and persists a dashboard widget's `excludedCategoryIds` through the shared
 * widget-config injections.
 */
export const useCategoryExclusionsConfig = () => {
  const widgetConfigRef = inject<Ref<DashboardWidgetConfig> | null>('dashboard-widget-config', null);
  const saveWidgetConfig =
    inject<(params: { id: string; config: Record<string, unknown> }) => Promise<void>>('dashboard-save-widget-config');
  const notifySaveError = useConfigSaveError({ fallbackKey: 'dialogs.categoryExclusions.saveError' });

  const excludedCategoryIds = computed<string[]>(() => {
    const ids = widgetConfigRef?.value?.config?.excludedCategoryIds;
    if (!Array.isArray(ids)) return [];
    return ids.filter((id): id is string => typeof id === 'string');
  });

  // The dialog closes before the save settles, so a failure must be surfaced here.
  const persistExcludedCategories = async ({ categoryIds }: { categoryIds: string[] }) => {
    if (!saveWidgetConfig || !widgetConfigRef?.value) return;

    try {
      await saveWidgetConfig({
        id: widgetConfigRef.value.id,
        config: { excludedCategoryIds: categoryIds },
      });
    } catch (error) {
      notifySaveError({ error });
    }
  };

  return { widgetConfigRef, saveWidgetConfig, excludedCategoryIds, persistExcludedCategories };
};
