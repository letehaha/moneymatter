import { localDayStart } from '@/common/utils/date';
import { helpers } from '@/js/helpers/validators';
import { CUSTOM_SECURITY_LIMITS } from '@bt/shared/types/investments';
import { startOfDay } from 'date-fns';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

/** Decimals the price column keeps. */
export const CUSTOM_PRICE_DECIMALS = 10;
const MIN_DATE = localDayStart({ day: CUSTOM_SECURITY_LIMITS.minPriceDate });

export const useCustomPriceRules = ({ isOptional = false }: { isOptional?: boolean } = {}) => {
  const { t } = useI18n();

  return computed(() => ({
    price: {
      inRange: helpers.withMessage(t('dialogs.customInvestment.errors.price'), (value: number | null) =>
        value === null ? isOptional : Number.isFinite(value) && value >= 0 && value <= CUSTOM_SECURITY_LIMITS.maxPrice,
      ),
    },
    date: {
      inRange: helpers.withMessage(
        t('dialogs.customInvestment.errors.date'),
        (value: Date) => value >= MIN_DATE && startOfDay(value) <= new Date(),
      ),
    },
  }));
};

export const customPriceCalendarOptions = () => ({ minDate: MIN_DATE, maxDate: new Date() });
