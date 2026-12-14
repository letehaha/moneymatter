import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { isEqual, isSameYear } from 'date-fns';
import { useI18n } from 'vue-i18n';

import type { SplitGranularity, SplitHistory, SplitPart } from '../utils/split-history-buckets';
import type { SplitDrift } from '../utils/split-history-trends';

export const SPLIT_PART_COLORS: Record<SplitPart, { bg: string; stroke: string }> = {
  principal: { bg: 'bg-loan-principal', stroke: 'stroke-loan-principal' },
  interest: { bg: 'bg-loan-interest', stroke: 'stroke-loan-interest' },
  fees: { bg: 'bg-loan-charges', stroke: 'stroke-loan-charges' },
};

export const NOT_SPLIT_CLASS = 'bg-muted border-muted-foreground/50 border border-dashed';

const PERIOD_FORMAT: Record<SplitGranularity, string> = { month: 'MMM yyyy', quarter: 'QQQ yyyy', year: 'yyyy' };

export const useSplitHistoryLabels = ({ currencyCode }: { currencyCode: () => string }) => {
  const { t, locale } = useI18n();
  const { format } = useDateLocale();
  const { formatAmountByCurrencyCode, formatWholeOrCompactAmount, formatSignedWholeOrCompactAmount } =
    useFormatCurrency();

  const partLabel = ({ part }: { part: SplitPart }) =>
    ({
      principal: t('loans.detail.overview.principal'),
      interest: t('loans.detail.overview.interest'),
      fees: t('loans.detail.overview.otherCharges'),
    })[part];

  const money = ({ amount }: { amount: number }) =>
    formatAmountByCurrencyCode({ amount, currencyCode: currencyCode() });
  const compactMoney = ({ amount }: { amount: number }) =>
    formatWholeOrCompactAmount({ amount, currencyCode: currencyCode() });
  const signedCompactMoney = ({ amount }: { amount: number }) =>
    formatSignedWholeOrCompactAmount({ amount, currencyCode: currencyCode() });

  const periodLabel = ({ start, granularity }: { start: Date; granularity: SplitGranularity }) =>
    format(start, PERIOD_FORMAT[granularity]);

  const rangeLabel = ({ history }: { history: SplitHistory }) => {
    const first = history.buckets[0]!.start;
    const last = history.buckets.at(-1)!.start;
    const { granularity } = history;
    if (isEqual(first, last)) return periodLabel({ start: first, granularity });
    if (granularity === 'month' && isSameYear(first, last)) {
      return `${format(first, 'MMM')} – ${format(last, 'MMM yyyy')}`;
    }
    return `${periodLabel({ start: first, granularity })} – ${periodLabel({ start: last, granularity })}`;
  };

  const caption = ({ history }: { history: SplitHistory }) =>
    t(`loans.detail.history.caption.${history.granularity}`, { range: rangeLabel({ history }) });

  const percent = ({ value }: { value: number }) =>
    new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }).format(value);

  const changeText = ({ drift }: { drift: Extract<SplitDrift, { kind: 'change' }> }) => {
    const arrow = drift.direction === 'up' ? '↑' : '↓';
    if (drift.pct === null) return arrow;
    const pct = new Intl.NumberFormat(locale.value, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(
      drift.pct,
    );
    return `${arrow} ${pct}%`;
  };

  /** Falling interest or fees is good news; principal has no good direction. */
  const driftClass = ({ drift, part }: { drift: SplitDrift; part: SplitPart }) => {
    if (drift.kind !== 'change' || part === 'principal') return 'text-foreground';
    return drift.direction === 'down' ? 'text-success-text' : 'text-destructive-text';
  };

  return {
    partLabel,
    money,
    compactMoney,
    signedCompactMoney,
    periodLabel,
    rangeLabel,
    caption,
    percent,
    changeText,
    driftClass,
  };
};
