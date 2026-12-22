import type { UserSettingsSchema } from '@/api/user-settings';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const/vue-query';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { CALENDAR_LAYERS, type CalendarLayer } from '@bt/shared/types';
import { useQueryClient } from '@tanstack/vue-query';
import { computed } from 'vue';

export const useCalendarLayers = () => {
  const queryClient = useQueryClient();
  const { data: userSettings, patch, isError, refetch } = useUserSettings();

  const layers = computed(
    () =>
      Object.fromEntries(
        CALENDAR_LAYERS.map((layer) => [layer, userSettings.value?.calendarLayers?.[layer] ?? true]),
      ) as Record<CalendarLayer, boolean>,
  );

  // Optimistic: a failed patch notifies and refetches the settings, which rolls the switch back.
  const setLayer = ({ layer, isShown }: { layer: CalendarLayer; isShown: boolean }) => {
    queryClient.setQueryData<UserSettingsSchema>(
      VUE_QUERY_CACHE_KEYS.userSettings,
      (settings) => settings && { ...settings, calendarLayers: { ...settings.calendarLayers, [layer]: isShown } },
    );
    patch({ calendarLayers: { [layer]: isShown } });
  };

  return { layers, setLayer, isError, refetch };
};
