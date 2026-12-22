import type { LoanApi } from '@/api/loans';
import { parseISO } from 'date-fns';
import { type MaybeRefOrGetter, computed, toValue } from 'vue';
import { useI18n } from 'vue-i18n';

import { getClosedDate, getLoanDurationParts, getMonthsEarly } from '../utils/paid-off-stats';

export const usePaidOffSummary = ({ loan }: { loan: MaybeRefOrGetter<LoanApi> }) => {
  const { t } = useI18n();

  const startDate = computed(() => parseISO(toValue(loan).loanDetails.startDate));

  const closedDate = computed(() => getClosedDate({ events: toValue(loan).loanDetails.events }));

  const durationDisplay = computed(() => {
    const { years, months } = getLoanDurationParts({ start: startDate.value, end: closedDate.value ?? new Date() });
    if (years > 0 && months > 0) return t('loans.detail.paidOff.duration.full', { years, months });
    if (years > 0) return t('loans.detail.paidOff.duration.years', { years });
    return t('loans.detail.paidOff.duration.months', { months });
  });

  const monthsEarly = computed(() =>
    closedDate.value
      ? getMonthsEarly({
          startDate: startDate.value,
          termMonths: toValue(loan).loanDetails.termMonths,
          closedDate: closedDate.value,
        })
      : null,
  );

  return { closedDate, durationDisplay, monthsEarly };
};
