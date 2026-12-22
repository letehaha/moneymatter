import { localDayStart } from '@/common/utils/date';
import { CUSTOM_PRICE_STALE_DAYS } from '@/components/holdings/utils/holding-display';
import type { CustomSecurityModel, CustomSecurityType } from '@bt/shared/types/investments';
import { differenceInCalendarDays, intlFormatDistance, min } from 'date-fns';

export type UsageFilter = 'all' | 'needsPrice' | 'used' | 'unused';
export type TypeFilter = 'all' | CustomSecurityType;
export type SortOrder = 'name' | 'oldestPrice' | 'newestPrice';

const getPriceAgeDays = ({ day, now }: { day: string; now: Date }) =>
  differenceInCalendarDays(now, localDayStart({ day }));

/** Only investments held in a live portfolio: an old price elsewhere changes no totals. */
export const needsPrice = ({
  security,
  now,
}: {
  security: Pick<CustomSecurityModel, 'latestPriceDate' | 'portfolios'>;
  now: Date;
}) =>
  security.portfolios.some(({ isTrashed, isHeld }) => !isTrashed && isHeld) &&
  (security.latestPriceDate === null ||
    getPriceAgeDays({ day: security.latestPriceDate, now }) > CUSTOM_PRICE_STALE_DAYS);

/** "today", "5 days ago", "3 weeks ago", "4 months ago", "2 years ago" */
export const formatPriceAge = ({ day, now, locale }: { day: string; now: Date; locale: string }) => {
  const days = getPriceAgeDays({ day, now });
  const unit = days < 14 ? 'day' : days < 60 ? 'week' : days < 730 ? 'month' : 'year';
  // A price can be dated tomorrow after a move to an earlier timezone.
  return intlFormatDistance(min([localDayStart({ day }), now]), now, { unit, locale });
};

export const matchesUsage = ({
  security,
  usage,
  now,
}: {
  security: CustomSecurityModel;
  usage: UsageFilter;
  now: Date;
}) => {
  if (usage === 'needsPrice') return needsPrice({ security, now });
  if (usage === 'used') return security.portfolios.length > 0;
  if (usage === 'unused') return security.portfolios.length === 0;
  return true;
};

export const filterAndSortSecurities = ({
  securities,
  query,
  type,
  usage,
  sort,
  now,
}: {
  securities: CustomSecurityModel[];
  query: string;
  type: TypeFilter;
  usage: UsageFilter;
  sort: SortOrder;
  now: Date;
}) => {
  const needle = query.trim().toLowerCase();

  return securities
    .filter(
      (security) =>
        (type === 'all' || security.securityType === type) &&
        `${security.name}\n${security.symbol}`.toLowerCase().includes(needle) &&
        matchesUsage({ security, usage, now }),
    )
    .sort((a, b) => {
      const byName = a.name.localeCompare(b.name);
      if (sort === 'name') return byName;
      // An empty day sorts as the oldest.
      const byDay = (a.latestPriceDate ?? '').localeCompare(b.latestPriceDate ?? '');
      return (sort === 'oldestPrice' ? byDay : -byDay) || byName;
    });
};
