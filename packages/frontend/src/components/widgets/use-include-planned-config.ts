import type { DashboardWidgetConfig } from '@/api/user-settings';
import { useNotificationCenter } from '@/components/notification-center';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { i18n } from '@/i18n';
import { ApiErrorResponseError } from '@/js/errors';
import { type Ref, computed, inject, ref } from 'vue';

/**
 * Older Latest records configs store the recurring flag as `includeScheduled`, sometimes as the
 * string `'false'`; `includeRecurring` wins once it is saved.
 */
export const readIncludeRecurring = ({
  config,
  defaultValue,
}: {
  config: Record<string, unknown> | undefined;
  defaultValue: boolean;
}): boolean => {
  const value = config?.includeRecurring ?? config?.includeScheduled;
  if (typeof value === 'boolean') return value;
  if (value === 'false') return false;
  if (value === 'true') return true;
  return defaultValue;
};

export const readScheduledFlags = ({
  config,
  isForcedGlobally,
  plannedDefault,
  recurringDefault,
}: {
  config: Record<string, unknown> | undefined;
  isForcedGlobally: boolean;
  plannedDefault: boolean;
  recurringDefault: boolean;
}): { includePlanned: boolean; includeRecurring: boolean } =>
  isForcedGlobally
    ? { includePlanned: true, includeRecurring: true }
    : {
        includePlanned: readWidgetConfigFlag({ config, key: 'includePlanned', defaultValue: plannedDefault }),
        includeRecurring: readIncludeRecurring({ config, defaultValue: recurringDefault }),
      };

/**
 * A failed save leaves the switch snapped back to the persisted value, which reads as the
 * toggle being ignored unless the failure is surfaced.
 */
export const useConfigSaveError = ({ fallbackKey }: { fallbackKey: string }) => {
  const { addErrorNotification } = useNotificationCenter();

  return ({ error }: { error: unknown }) => {
    if (error instanceof ApiErrorResponseError) {
      addErrorNotification(error.data.message ?? error.message);
    } else {
      // eslint-disable-next-line no-console
      console.error(error);
      addErrorNotification(i18n.global.t(fallbackKey));
    }
  };
};

/** A missing or non-boolean stored value reads as `defaultValue`. */
export const readWidgetConfigFlag = ({
  config,
  key,
  defaultValue,
}: {
  config: Record<string, unknown> | undefined;
  key: string;
  defaultValue: boolean;
}): boolean => {
  const value = config?.[key];
  return typeof value === 'boolean' ? value : defaultValue;
};

/**
 * Reads and persists one boolean of a dashboard widget's config through the shared
 * widget-config injections.
 */
export const useWidgetConfigFlag = ({
  key,
  saveErrorKey,
  defaultValue = true,
}: {
  key: string;
  saveErrorKey: string;
  defaultValue?: boolean;
}) => {
  const widgetConfigRef = inject<Ref<DashboardWidgetConfig> | null>('dashboard-widget-config', null);
  const saveWidgetConfig =
    inject<(params: { id: string; config: Record<string, unknown> }) => Promise<void>>('dashboard-save-widget-config');

  const notifySaveError = useConfigSaveError({ fallbackKey: saveErrorKey });

  const isOn = computed<boolean>(() =>
    readWidgetConfigFlag({ config: widgetConfigRef?.value?.config, key, defaultValue }),
  );

  const isSaving = ref(false);

  const setFlag = async ({ value }: { value: boolean }) => {
    if (!saveWidgetConfig || !widgetConfigRef?.value) return;

    isSaving.value = true;
    try {
      await saveWidgetConfig({
        id: widgetConfigRef.value.id,
        config: { [key]: value },
      });
    } catch (error) {
      notifySaveError({ error });
    } finally {
      isSaving.value = false;
    }
  };

  return { widgetConfigRef, isOn, setFlag, isSaving };
};

export const useIncludePlannedConfig = ({ defaultValue = true }: { defaultValue?: boolean } = {}) => {
  const { widgetConfigRef, isOn, setFlag, isSaving } = useWidgetConfigFlag({
    key: 'includePlanned',
    saveErrorKey: 'dashboard.widgets.common.includePlannedSaveError',
    defaultValue,
  });

  return { widgetConfigRef, includePlanned: isOn, setIncludePlanned: setFlag, isSaving };
};

/**
 * Both scheduled sources a widget can count: pending planned transactions and recurring payments.
 * The global `forceIncludeScheduled` user setting turns both on and makes the setters no-ops.
 * Queries should wait for `isReady`: until user settings load, the global override is unknown.
 */
export const useScheduledConfig = ({
  plannedDefault = true,
  recurringDefault = false,
}: { plannedDefault?: boolean; recurringDefault?: boolean } = {}) => {
  const {
    widgetConfigRef,
    setFlag: setIncludePlannedFlag,
    isSaving: isSavingPlanned,
  } = useWidgetConfigFlag({
    key: 'includePlanned',
    saveErrorKey: 'dashboard.widgets.common.includePlannedSaveError',
    defaultValue: plannedDefault,
  });
  const { setFlag: setIncludeRecurringFlag, isSaving: isSavingRecurring } = useWidgetConfigFlag({
    key: 'includeRecurring',
    saveErrorKey: 'dashboard.widgets.common.includeRecurringSaveError',
    defaultValue: recurringDefault,
  });
  const { data: userSettings, isPending: isSettingsPending } = useUserSettings();

  const isForcedGlobally = computed(() => userSettings.value?.forceIncludeScheduled === true);
  const flags = computed(() =>
    readScheduledFlags({
      config: widgetConfigRef?.value?.config,
      isForcedGlobally: isForcedGlobally.value,
      plannedDefault,
      recurringDefault,
    }),
  );

  const setIncludePlanned = async ({ value }: { value: boolean }) => {
    if (!isForcedGlobally.value) await setIncludePlannedFlag({ value });
  };
  const setIncludeRecurring = async ({ value }: { value: boolean }) => {
    if (!isForcedGlobally.value) await setIncludeRecurringFlag({ value });
  };

  return {
    includePlanned: computed(() => flags.value.includePlanned),
    includeRecurring: computed(() => flags.value.includeRecurring),
    isForcedGlobally,
    isReady: computed(() => !isSettingsPending.value),
    isSaving: computed(() => isSavingPlanned.value || isSavingRecurring.value),
    setIncludePlanned,
    setIncludeRecurring,
  };
};
