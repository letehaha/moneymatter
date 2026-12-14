import { useFormatCurrency } from '@/composable/formatters';
import type { LoanEventApi } from '@bt/shared/types';
import { CheckCircleIcon, MessageSquareIcon, PencilIcon, PercentIcon, RotateCcwIcon, WalletIcon } from '@lucide/vue';
import type { FunctionalComponent, MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useI18n } from 'vue-i18n';

const ICONS: Record<LoanEventApi['type'], FunctionalComponent> = {
  rate_change: PercentIcon,
  term_change: RotateCcwIcon,
  planned_payment_change: WalletIcon,
  balance_correction: PencilIcon,
  note: MessageSquareIcon,
  paid_off: CheckCircleIcon,
};

// `null` on term/planned-payment events means the field was cleared, not zero.
const NO_VALUE = '—';

export const useLoanEventLabel = ({ currencyCode }: { currencyCode: MaybeRefOrGetter<string> }) => {
  const { t } = useI18n();
  const { formatAmountByCurrencyCode } = useFormatCurrency();

  const money = (amount: number | null) =>
    amount === null ? NO_VALUE : formatAmountByCurrencyCode({ amount, currencyCode: toValue(currencyCode) });

  const describeEvent = ({ event }: { event: LoanEventApi }): string => {
    switch (event.type) {
      case 'rate_change':
        return t('loans.detail.events.rateChange', { from: event.from.toFixed(2), to: event.to.toFixed(2) });
      case 'term_change':
        return t('loans.detail.events.termChange', { from: event.from ?? NO_VALUE, to: event.to ?? NO_VALUE });
      case 'planned_payment_change':
        return t('loans.detail.events.plannedPaymentChange', { from: money(event.from), to: money(event.to) });
      case 'balance_correction':
        return t('loans.detail.events.balanceCorrection', { from: money(event.from), to: money(event.to) });
      case 'note':
        return event.text;
      case 'paid_off':
        return t('loans.detail.events.paidOff');
    }
  };

  const eventIcon = ({ event }: { event: LoanEventApi }) => ICONS[event.type];

  return { describeEvent, eventIcon };
};
