<template>
  <div v-if="hasContent" class="text-muted-foreground flex flex-col gap-1.5 border-t pt-4 text-sm">
    <template v-if="showDrift">
      <i18n-t v-for="line in driftLines" :key="line.part" :keypath="line.keypath" tag="div">
        <template #part>{{ partLabel({ part: line.part }) }}</template>
        <template #value>
          <span class="text-foreground font-semibold tabular-nums">{{ line.value }}</span>
        </template>
        <template #change>
          <span :class="cn('font-semibold', line.class)">{{ line.change }}</span>
        </template>
        <template #period>{{ line.period }}</template>
      </i18n-t>
    </template>

    <div v-for="(note, index) in notes" :key="index">{{ note }}</div>

    <div v-if="history.unsplit.length === 1" class="flex flex-wrap items-center gap-x-2">
      <span :class="cn('size-2 shrink-0 rounded-xs', NOT_SPLIT_CLASS)" aria-hidden="true" />
      {{
        $t('loans.detail.history.unsplit.one', {
          period: periodLabel({ start: new Date(history.unsplit[0]!.time), granularity: 'month' }),
        })
      }}
      <UiButton
        variant="link"
        size="sm"
        class="h-auto p-0"
        @click="emit('split-payment', { payment: history.unsplit[0]! })"
      >
        {{ $t('loans.detail.history.unsplit.splitIt') }}
      </UiButton>
    </div>
    <div v-else-if="history.unsplit.length > 1" class="flex flex-wrap items-center gap-x-2">
      <span :class="cn('size-2 shrink-0 rounded-xs', NOT_SPLIT_CLASS)" aria-hidden="true" />
      {{ $t('loans.detail.history.unsplit.many', unsplitCounts, unsplitCounts.count) }}
      <UiButton variant="link" size="sm" class="h-auto p-0" @click="emit('review-unsplit')">
        {{ $t('loans.detail.history.unsplit.showNotSplit') }}
      </UiButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import UiButton from '@/components/lib/ui/button/Button.vue';
import { cn } from '@/lib/utils';
import type { LoanPaymentSplitApi } from '@bt/shared/types';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { NOT_SPLIT_CLASS, useSplitHistoryLabels } from '../../../composables/use-split-history-labels';
import { type SplitHistory, buildSplitNotes } from '../../../utils/split-history-buckets';
import { getSplitDrift } from '../../../utils/split-history-trends';

const DRIFT_KEYPATHS = {
  single: 'loans.detail.history.drift.single',
  constant: 'loans.detail.history.drift.everyMonth',
  same: 'loans.detail.history.drift.sameAs',
  change: 'loans.detail.history.drift.since',
} as const;

const props = defineProps<{ history: SplitHistory; currencyCode: string; showDrift: boolean }>();
const emit = defineEmits<{ 'split-payment': [{ payment: LoanPaymentSplitApi }]; 'review-unsplit': [] }>();

const { t } = useI18n();
const { partLabel, money, periodLabel, percent, changeText, driftClass } = useSplitHistoryLabels({
  currencyCode: () => props.currencyCode,
});

const period = ({ start }: { start: Date }) => periodLabel({ start, granularity: props.history.granularity });

const driftLines = computed(() =>
  props.history.parts.flatMap((part) => {
    const drift = getSplitDrift({ buckets: props.history.buckets, part });
    if (!drift) return [];
    return [
      {
        part,
        keypath: DRIFT_KEYPATHS[drift.kind],
        value: drift.kind === 'change' ? '' : money({ amount: drift.value }),
        change: drift.kind === 'change' ? changeText({ drift }) : '',
        class: driftClass({ drift, part }),
        period: drift.kind === 'change' || drift.kind === 'same' ? period({ start: drift.since }) : '',
      },
    ];
  }),
);

const notes = computed(() => [
  ...buildSplitNotes({ history: props.history }).map((note) =>
    t('loans.detail.history.notes.rateChange', {
      period: period({ start: note.start }),
      from: percent({ value: note.from }),
      to: percent({ value: note.to }),
    }),
  ),
  ...(props.history.payments.length === 1 ? [t('loans.detail.history.notes.singlePayment')] : []),
  ...(props.history.noInterest ? [t('loans.detail.history.notes.noInterest')] : []),
]);

const unsplitCounts = computed(() => {
  const count = props.history.unsplit.length;
  const total = props.history.payments.length;
  return { count, total, rest: total - count };
});

const hasContent = computed(
  () => (props.showDrift && driftLines.value.length > 0) || notes.value.length > 0 || props.history.unsplit.length > 0,
);
</script>
