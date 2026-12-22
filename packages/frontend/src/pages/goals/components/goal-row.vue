<script setup lang="ts">
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { useFormatCurrency } from '@/composable';
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes/constants';
import { useAccountsStore } from '@/stores';
import { FULL_SHARE } from '@bt/shared/goals/goal-math';
import type { GoalModel } from '@bt/shared/types';
import { compact } from 'lodash-es';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { useGoalStatusText } from '../composables/use-goal-status-text';
import {
  GOAL_DISPLAY_TONES,
  formatGoalLinkLabel,
  getGoalDisplayKind,
  getGoalProgress,
  toGoalCurrency,
} from '../helpers';
import GoalLogo from './goal-logo.vue';
import GoalProgressBar from './goal-progress-bar.vue';
import { GOAL_ROW_GRID } from './goal-row-grid';
import GoalRowMenu from './goal-row-menu.vue';

const props = defineProps<{ goal: GoalModel; canWrite: boolean }>();
const emit = defineEmits<{ edit: [] }>();

const { t } = useI18n();
const { format } = useDateLocale();
const { formatWholeOrCompactAmount } = useFormatCurrency();
const { statusText: getStatusText, targetDateText, formatMonth } = useGoalStatusText();
const { accountsRecord } = storeToRefs(useAccountsStore());

const formatAmount = (amount: number) => formatWholeOrCompactAmount({ amount, currencyCode: props.goal.currencyCode });

const kind = computed(() => getGoalDisplayKind({ goal: props.goal }));
const tone = computed(() => GOAL_DISPLAY_TONES[kind.value]);
const progress = computed(() => getGoalProgress({ goal: props.goal }));
const isArchived = computed(() => props.goal.status === 'archived');

const statusText = computed(() => getStatusText({ goal: props.goal }));

const accountsText = computed(() => {
  const { accounts } = props.goal;
  const names = accounts.flatMap((share) => {
    const account = accountsRecord.value[share.accountId];
    if (!account) return [];
    const { name } = account;
    if (share.fixedAmount !== null) {
      const amount = formatGoalLinkLabel({
        share,
        currencyCode: account.currencyCode,
        formatAmount: formatWholeOrCompactAmount,
      });
      return [t('goals.list.row.accountFixed', { name, amount })];
    }
    const { sharePercent } = share;
    return [sharePercent! < FULL_SHARE ? t('goals.list.row.accountShare', { name, share: sharePercent }) : name];
  });
  if (names.length === accounts.length) return names.join(' · ');
  return t('goals.details.accounts.count', { count: accounts.length }, accounts.length);
});

const timingText = computed(() =>
  props.goal.achievedAt && kind.value === 'reached'
    ? t('goals.list.row.reachedOn', { date: format(new Date(props.goal.achievedAt), 'd MMM yyyy') })
    : targetDateText(props.goal),
);

const neededAmount = computed(() => {
  const insights = props.goal.insights;
  if (!insights?.neededMonthly || kind.value === 'reached' || isArchived.value) return null;
  return formatAmount(toGoalCurrency({ amount: insights.neededMonthly, insights }));
});

const neededText = computed(() =>
  neededAmount.value ? t('goals.list.row.neededMonthly', { amount: neededAmount.value }) : null,
);

const targetMonth = computed(() =>
  props.goal.targetDate ? formatMonth(props.goal.targetDate) : t('goals.status.noDate'),
);

const desktopCaption = computed(() => compact([accountsText.value, timingText.value, neededText.value]).join(' · '));
const wideCaption = computed(() =>
  kind.value === 'reached' ? compact([accountsText.value, timingText.value]).join(' · ') : accountsText.value,
);

const phoneStatusText = computed(() => (kind.value === 'reached' ? timingText.value : statusText.value));

const showStatusPill = computed(() => kind.value !== 'reached' && !isArchived.value);
</script>

<template>
  <div
    :class="
      cn(
        GOAL_ROW_GRID,
        'hover:bg-hover has-[a:focus-visible]:bg-hover relative transition-colors',
        isArchived && 'opacity-60',
      )
    "
  >
    <GoalLogo :goal="goal" class="size-8 justify-self-end rounded-lg" />

    <div class="min-w-0">
      <RouterLink
        :to="{ name: ROUTES_NAMES.goalDetails, params: { goalId: goal.id } }"
        class="block truncate font-medium outline-none after:absolute after:inset-0"
      >
        {{ goal.name }}
      </RouterLink>
      <div class="text-muted-foreground mt-0.5 hidden truncate text-xs @2xl/goals:block @6xl/goals:hidden">
        {{ desktopCaption }}
      </div>
      <div class="text-muted-foreground mt-0.5 hidden truncate text-xs @6xl/goals:block">
        {{ wideCaption }}
      </div>
      <div class="text-muted-foreground mt-0.5 truncate text-xs @2xl/goals:hidden">
        <span v-if="progress" :class="cn('font-medium', tone.textClass)">{{ progress.percent }}%</span>
        <template v-if="progress"> · </template>{{ phoneStatusText }}
      </div>
    </div>

    <div class="hidden min-w-0 @2xl/goals:block">
      <div v-if="progress" class="grid gap-1">
        <div class="text-muted-foreground flex justify-between text-sm">
          <span>{{ $t('goals.list.row.saved') }}</span>
          <span :class="cn('font-semibold tabular-nums', tone.textClass)">{{ progress.percent }}%</span>
        </div>
        <GoalProgressBar
          :percent="progress.percent"
          :bar-class="tone.barClass"
          :aria-label="$t('goals.list.row.saved')"
          class="h-1.25"
        />
      </div>
      <span v-else class="text-muted-foreground text-sm">—</span>
    </div>

    <div class="hidden text-right text-sm whitespace-nowrap tabular-nums @6xl/goals:block">
      {{ neededAmount ?? '—' }}
    </div>

    <div class="text-muted-foreground hidden text-sm whitespace-nowrap @6xl/goals:block">
      {{ targetMonth }}
    </div>

    <div class="hidden min-w-0 @2xl/goals:block @6xl/goals:pl-4">
      <DesktopOnlyTooltip v-if="showStatusPill" :content="statusText" only-when-truncated>
        <span
          :class="
            cn(
              'relative z-10 inline-block max-w-full truncate rounded-full px-2 py-0.5 align-middle text-xs font-medium',
              tone.pillClass,
            )
          "
        >
          {{ statusText }}
        </span>
      </DesktopOnlyTooltip>
    </div>

    <div class="min-w-0 text-right tabular-nums">
      <div class="truncate text-sm font-medium">{{ progress ? formatAmount(progress.saved) : '—' }}</div>
      <div class="text-muted-foreground truncate text-xs">
        {{ $t('goals.list.row.ofTarget', { amount: formatAmount(goal.targetAmount) }) }}
      </div>
    </div>

    <GoalRowMenu v-if="canWrite" :goal="goal" class="relative z-10 justify-self-start" @edit="emit('edit')" />
    <div v-else />
  </div>
</template>
