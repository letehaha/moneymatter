<script setup lang="ts">
import { config } from '@/common/config';
import ResponsivePopover from '@/components/common/responsive-popover.vue';
import { Button } from '@/components/lib/ui/button';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { useFormatCurrency } from '@/composable';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes/constants';
import type { GoalModel } from '@bt/shared/types';
import { AlertTriangleIcon, ChevronDownIcon, InfoIcon } from '@lucide/vue';
import { computed } from 'vue';

import { useGoalsFeasibility } from '../composables/use-goals-feasibility';
import { GOAL_DISPLAY_TONES } from '../helpers';

const props = defineProps<{ goals: GoalModel[] }>();

const { formatWholeOrCompactAmount } = useFormatCurrency();
const { feasibility } = useGoalsFeasibility({ goals: () => props.goals });
// The drawer already pads its content; the rows below bring their own inset.
const isMobile = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);

const ready = computed(() =>
  feasibility.value?.state === 'ready' && !feasibility.value.fits ? feasibility.value : null,
);
const formatAmount = (amount: number) =>
  formatWholeOrCompactAmount({ amount, currencyCode: ready.value!.baseCurrencyCode });

const notFitting = computed(() => ready.value?.items.filter((item) => !item.fits) ?? []);
const fitting = computed(() => ready.value?.items.filter((item) => item.fits) ?? []);

const docsUrl = `${config.docsUrl}/goals/what-if-and-feasibility/#how-the-check-works`;
const sectionLabelClass = 'text-muted-foreground px-4 pt-3 pb-1 text-xs font-bold tracking-[0.08em] uppercase';
const itemClass = 'flex items-center gap-3 px-4 py-1.5 text-sm';
const nameClass = 'text-foreground min-w-0 flex-1 truncate hover:underline';
</script>

<template>
  <ResponsivePopover v-if="ready" :title="$t('goals.feasibility.title')" align="end" content-class="w-96 p-0">
    <template #trigger>
      <Button
        variant="outline"
        size="sm"
        class="border-warning-text/40 bg-warning-text/10 text-warning-text hover:bg-warning-text/15 hover:text-warning-text rounded-full tabular-nums"
      >
        <AlertTriangleIcon class="size-4" />
        {{ $t('goals.feasibility.pill', { amount: formatAmount(ready.needed - ready.saving) }) }}
        <ChevronDownIcon class="size-4" />
      </Button>
    </template>

    <div :class="cn('tabular-nums', isMobile && '-mx-4')">
      <div class="border-b px-4 pt-3 pb-3 text-sm">
        <p class="text-warning-text font-semibold">
          {{ $t('goals.feasibility.shortBy', { amount: formatAmount(ready.needed - ready.saving) }) }}
        </p>
        <p class="text-muted-foreground mt-0.5">
          {{
            $t('goals.feasibility.needVsSave', {
              needed: formatAmount(ready.needed),
              saving: formatAmount(ready.saving),
            })
          }}
        </p>
      </div>

      <ScrollArea class="max-h-80" viewport-class="max-h-80">
        <div class="pb-2">
          <template v-if="notFitting.length">
            <p :class="sectionLabelClass">{{ $t('goals.feasibility.goalDoesNotFit') }} · {{ notFitting.length }}</p>
            <div v-for="item in notFitting" :key="item.goal.id" :class="itemClass">
              <RouterLink :to="{ name: ROUTES_NAMES.goalDetails, params: { goalId: item.goal.id } }" :class="nameClass">
                {{ item.goal.name }}
              </RouterLink>
              <span class="text-warning-text shrink-0">
                {{ $t('goals.feasibility.perMonth', { amount: formatAmount(item.monthly) }) }}
              </span>
            </div>
          </template>

          <template v-if="fitting.length">
            <p :class="sectionLabelClass">{{ $t('goals.feasibility.goalFits') }} · {{ fitting.length }}</p>
            <div v-for="item in fitting" :key="item.goal.id" :class="itemClass">
              <RouterLink :to="{ name: ROUTES_NAMES.goalDetails, params: { goalId: item.goal.id } }" :class="nameClass">
                {{ item.goal.name }}
              </RouterLink>
              <span class="text-muted-foreground shrink-0">
                {{ $t('goals.feasibility.perMonth', { amount: formatAmount(item.monthly) }) }}
              </span>
            </div>
          </template>

          <template v-if="ready.due.length">
            <p :class="sectionLabelClass">{{ $t('goals.feasibility.dueSection') }} · {{ ready.due.length }}</p>
            <div v-for="item in ready.due" :key="item.goal.id" :class="itemClass">
              <RouterLink :to="{ name: ROUTES_NAMES.goalDetails, params: { goalId: item.goal.id } }" :class="nameClass">
                {{ item.goal.name }}
              </RouterLink>
              <span
                :class="
                  cn(
                    'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium',
                    GOAL_DISPLAY_TONES[item.goal.insights.status].pillClass,
                  )
                "
              >
                {{
                  item.daysLeft < 0
                    ? $t('goals.status.overdue')
                    : $t('goals.feasibility.dueIn', { count: item.daysLeft }, item.daysLeft)
                }}
              </span>
            </div>
            <p class="text-muted-foreground px-4 pt-1 text-xs">{{ $t('goals.feasibility.dueNote') }}</p>
          </template>
        </div>
      </ScrollArea>

      <div class="border-t px-4 py-2.5">
        <a
          :href="docsUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm"
        >
          <InfoIcon class="size-4" />
          {{ $t('goals.feasibility.howCalculated') }}
        </a>
      </div>
    </div>
  </ResponsivePopover>
</template>
