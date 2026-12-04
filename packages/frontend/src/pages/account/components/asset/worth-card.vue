<script setup lang="ts">
import { formatShare } from '@/common/utils/percentage';
import { getTransactionRowDate } from '@/common/utils/valuation-dates';
import CurrencyAmount from '@/components/common/currency-amount.vue';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useFormatCurrency } from '@/composable';
import { useAccountValuations } from '@/composable/data-queries/account-valuations';
import { useDateLocale } from '@/composable/use-date-locale';
import { getCurrencyDecimals } from '@/js/helpers';
import { maskAmountText } from '@/js/helpers/formatters';
import { cn } from '@/lib/utils';
import { useCurrenciesStore } from '@/stores';
import type { AccountModel } from '@bt/shared/types';
import { PencilIcon } from '@lucide/vue';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { type GainTone, assetGain, assetGainRows } from '../../asset-gain';
import type { AssetPurchase } from '../../asset-purchase';
import AccountValueChart from '../account-value-chart.vue';

const props = defineProps<{
  account: AccountModel;
  purchase: AssetPurchase | null;
  canSetValue?: boolean;
  /** One column of divided sections, for a page too narrow for the side rail. */
  stacked?: boolean;
}>();
defineEmits<{ 'set-value': [] }>();

const { t } = useI18n();
const { baseCurrency } = storeToRefs(useCurrenciesStore());
const { formatBaseCurrency, formatAccountAmount } = useFormatCurrency();
const { format } = useDateLocale();

const isForeignCurrency = computed(
  () => !!baseCurrency.value && props.account.currencyCode !== baseCurrency.value.currencyCode,
);

const {
  valuations,
  isLoading: isChartLoading,
  isError: isChartError,
} = useAccountValuations({
  accountId: () => props.account.id,
});
const hasChart = computed(() => isChartLoading.value || isChartError.value || valuations.value.length > 0);
const lastValuationDate = computed(() => {
  const last = valuations.value.at(-1);
  return last ? getTransactionRowDate({ transaction: last }) : null;
});

const gain = computed(() =>
  assetGain({
    value: props.account.currentBalance,
    purchasePrice: props.account.purchasePrice,
    otherPurchaseCosts: props.account.otherPurchaseCosts,
    decimals: getCurrencyDecimals({ code: props.account.currencyCode, meta: props.account.currencyMeta }),
  }),
);
const gainRows = computed(() => assetGainRows({ gain: gain.value }));

const costLine = computed(() => {
  if (!gain.value) return null;
  const { onTotalCost, onPrice } = gain.value;
  return onTotalCost
    ? { value: onTotalCost.cost, label: t('pages.account.asset.purchase.totalCost') }
    : { value: onPrice.cost, label: t('pages.account.asset.purchase.price') };
});

const TONE_SIGN: Record<GainTone, string> = { up: '+', down: '−', flat: '' };
const TONE_CLASS: Record<GainTone, string> = {
  up: 'text-success-text',
  down: 'text-destructive-text',
  flat: 'text-muted-foreground',
};
const formatAmount = ({ amount }: { amount: number }) => formatAccountAmount({ amount, account: props.account });
const formatSigned = ({ amount, tone }: { amount: number; tone: GainTone }) =>
  maskAmountText({ text: `${TONE_SIGN[tone]}${formatAmount({ amount: Math.abs(amount) })}` });
const formatSignedShare = ({ fraction, tone }: { fraction: number; tone: GainTone }) =>
  `${TONE_SIGN[tone]}${formatShare({ fraction: Math.abs(fraction) })}`;
</script>

<template>
  <section
    :class="
      cn(
        'bg-card @container/worth flex flex-col rounded-2xl border shadow-xs',
        stacked ? 'overflow-hidden' : 'gap-5 p-5',
      )
    "
  >
    <div :class="stacked ? 'contents' : 'flex flex-wrap items-start justify-between gap-x-8 gap-y-4'">
      <div :class="stacked && 'p-4'">
        <div class="text-muted-foreground text-sm">{{ $t('pages.account.asset.worth.title') }}</div>
        <div class="flex items-center gap-1">
          <div class="text-amount text-4xl">
            <CurrencyAmount bare responsive :amount="account.currentBalance" :owner="account" />
            {{ account.currencyCode }}
          </div>
          <DesktopOnlyTooltip v-if="canSetValue" :content="$t('pages.account.header.setValue')">
            <Button
              variant="ghost"
              size="icon-sm"
              :aria-label="$t('pages.account.header.setValue')"
              @click="$emit('set-value')"
            >
              <PencilIcon class="size-4" />
            </Button>
          </DesktopOnlyTooltip>
        </div>
        <div v-if="isForeignCurrency" class="text-muted-foreground text-sm tabular-nums">
          ≈ {{ formatBaseCurrency(account.refCurrentBalance) }}
        </div>
        <div v-if="lastValuationDate" class="text-muted-foreground text-sm">
          {{ $t('pages.account.asset.worth.asOf', { date: format(lastValuationDate, 'PP') }) }}
        </div>
      </div>

      <div v-if="$slots.equity" class="border-t p-4">
        <slot name="equity" />
      </div>

      <div v-if="gainRows.length > 0" :class="stacked ? 'border-t p-4' : 'min-w-0 flex-[0_1_22rem]'">
        <div class="text-muted-foreground text-sm">
          {{
            purchase
              ? $t('pages.account.asset.gain.since', { date: format(purchase.date, 'PP') })
              : $t('pages.account.asset.gain.title')
          }}
        </div>
        <div
          class="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 tabular-nums @sm/worth:grid-cols-[minmax(0,1fr)_auto_auto]"
        >
          <template v-for="(row, index) in gainRows" :key="row.labelKey">
            <span class="text-sm font-medium">
              {{ $t(row.labelKey) }}
              <span v-if="stacked" class="text-muted-foreground block font-normal">
                {{ formatAmount({ amount: row.cost }) }}
              </span>
            </span>
            <span :class="cn('text-right font-semibold', index === 0 ? 'text-xl' : 'text-base', TONE_CLASS[row.tone])">
              {{ formatSigned({ amount: row.gain, tone: row.tone }) }}
            </span>
            <span
              :class="cn('col-start-2 text-right text-sm font-semibold @sm/worth:col-start-auto', TONE_CLASS[row.tone])"
            >
              {{ row.fraction === null ? '' : formatSignedShare({ fraction: row.fraction, tone: row.tone }) }}
            </span>
          </template>
        </div>
      </div>
    </div>

    <div v-if="hasChart" :class="stacked && 'border-t p-4'">
      <AccountValueChart :account="account" :purchase="purchase" :cost-line="costLine" />
    </div>

    <slot name="purchase" />
  </section>
</template>
