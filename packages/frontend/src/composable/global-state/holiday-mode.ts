import { isHolidaySeason } from '@/common/utils/is-holiday-season';
import { useLocalStorage } from '@vueuse/core';
import { computed } from 'vue';

export const isHolidayModeAvailable = isHolidaySeason({ date: new Date() });
export const isHolidayModeEnabled = useLocalStorage('holiday-mode:enabled', false);
/** The stored flag outlives the season, so check this one before applying any effect. */
export const isHolidayModeActive = computed(() => isHolidayModeAvailable && isHolidayModeEnabled.value);
