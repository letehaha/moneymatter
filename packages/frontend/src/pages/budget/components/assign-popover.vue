<script setup lang="ts">
import ResponsivePopover from '@/components/common/responsive-popover.vue';
import FormattedAmountField from '@/components/fields/formatted-amount-field.vue';
import SelectField from '@/components/fields/select-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Checkbox } from '@/components/lib/ui/checkbox';
import { Label } from '@/components/lib/ui/label';
import { useFormatCurrency } from '@/composable/formatters';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { Separator } from '@/components/lib/ui/separator';
import {
  type BudgetAssignmentScope,
  type BudgetPlanCarryPolicy,
  type BudgetPlanPeriod,
  type BudgetPlanPeriodViewLine,
  type SetBudgetPlanAssignmentPayload,
} from '@bt/shared/types';
import { ArrowRightIcon } from '@lucide/vue';
import { computed, nextTick, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { useSetAssignment } from '../composables/use-set-assignment';
import {
  CARRY_POLICY_OPTIONS,
  amountToneClass,
  availableAfterAssign,
  buildAssignmentPayload,
  defaultAssignmentScope,
  isPastPeriod,
} from '../helpers';

const props = defineProps<{
  planId: string;
  period: BudgetPlanPeriod;
  line: BudgetPlanPeriodViewLine;
  /** Auto-cover takes its money from Ready to Assign, so it is offered only with a pool. */
  hasPool: boolean;
}>();

const { t } = useI18n();
const { baseCurrencyDecimals, formatBaseCurrency } = useFormatCurrency();

const isOpen = ref(false);
const contentRef = ref<HTMLElement | null>(null);

const amount = ref<number | null>(null);
const scope = ref<BudgetAssignmentScope>('from_here');
const carryPolicy = ref<BudgetPlanCarryPolicy>('floor');
const autoCover = ref(false);
const autoCoverHintId = useId();

// The setting applies from the viewed period on, so a change made in a past period would rewrite closed periods.
const isPast = computed(() => isPastPeriod({ period: props.period }));

const scopeItems = computed(() => [
  { value: 'this_period', label: t('budgetPlans.assign.scopeThisPeriod') },
  { value: 'from_here', label: t('budgetPlans.assign.scopeFromNow') },
]);

watch(isOpen, async (open) => {
  if (!open) return;
  amount.value = props.line.assigned;
  scope.value = defaultAssignmentScope({ line: props.line });
  carryPolicy.value = props.line.carryPolicy;
  autoCover.value = props.line.autoCover;
  await nextTick();
  contentRef.value?.querySelector('input')?.focus();
});

const availableAfter = computed(() => {
  if (amount.value === null) return null;
  if (amount.value === props.line.assigned && autoCover.value === props.line.autoCover) return null;
  return availableAfterAssign({
    line: props.line,
    assigned: amount.value,
    autoCover: autoCover.value,
    period: props.period,
    decimals: baseCurrencyDecimals.value,
  });
});

const { isPending, mutate } = useSetAssignment({
  onSuccess: () => {
    isOpen.value = false;
  },
});

const submit = ({ payload }: { payload: SetBudgetPlanAssignmentPayload | null }) => {
  if (isPending.value) return;
  if (!payload) {
    isOpen.value = false;
    return;
  }
  mutate({ planId: props.planId, periodId: props.period.id, lineId: props.line.lineId, payload });
};

const save = () =>
  submit({
    payload: buildAssignmentPayload({
      line: props.line,
      amount: amount.value,
      scope: scope.value,
      carryPolicy: carryPolicy.value,
      autoCover: autoCover.value,
    }),
  });

const resetToBaseline = () => submit({ payload: { scope: 'this_period', amount: null } });
</script>

<template>
  <ResponsivePopover align="end" v-model:open="isOpen" :title="line.name" content-class="w-80">
    <template #trigger>
      <slot />
    </template>

    <div ref="contentRef" class="grid grid-cols-1 gap-3">
      <FormattedAmountField
        :decimals="baseCurrencyDecimals"
        :model-value="amount"
        :label="$t('budgetPlans.assign.amountLabel')"
        :placeholder="$t('budgetPlans.assign.amountPlaceholder')"
        @update:model-value="(value) => (amount = value)"
        @keydown.enter.prevent="save"
      />

      <div v-if="availableAfter !== null" class="bg-muted/50 flex justify-between gap-3 rounded-md p-3 text-sm">
        <span class="text-muted-foreground min-w-0 truncate">
          {{ $t('budgetPlans.pool.line.previewAvailable', { line: line.name }) }}
        </span>
        <span class="flex shrink-0 items-center gap-1 tabular-nums">
          {{ formatBaseCurrency(line.available) }}
          <ArrowRightIcon class="text-muted-foreground size-3.5" />
          <span :class="amountToneClass({ amount: availableAfter })">{{ formatBaseCurrency(availableAfter) }}</span>
        </span>
      </div>

      <div class="grid gap-1.5">
        <Label>{{ $t('budgetPlans.assign.scopeLabel') }}</Label>
        <PillTabs
          :model-value="scope"
          :items="scopeItems"
          size="sm"
          full-width
          @update:model-value="(value) => (scope = value as BudgetAssignmentScope)"
        />
        <Button
          v-if="line.assignedSource === 'override'"
          variant="link"
          size="sm"
          class="h-auto justify-self-start p-0 text-xs"
          :disabled="isPending"
          @click="resetToBaseline"
        >
          {{ $t('budgetPlans.assign.useBaseline') }}
        </Button>
      </div>

      <Separator />

      <div class="grid gap-1.5">
        <SelectField
          :model-value="CARRY_POLICY_OPTIONS.find((option) => option.value === carryPolicy) ?? null"
          :values="CARRY_POLICY_OPTIONS"
          :label-key="(option) => $t(option.labelKey)"
          :label="$t('budgetPlans.assign.rolloverLabel')"
          :placeholder="$t('budgetPlans.assign.rolloverPlaceholder')"
          @update:model-value="(option) => option && (carryPolicy = option.value)"
        />
        <p class="text-muted-foreground text-xs">{{ $t('budgetPlans.assign.rolloverHint') }}</p>
      </div>

      <div v-if="hasPool || line.autoCover" class="grid gap-1.5">
        <label class="flex items-center gap-2 text-sm">
          <Checkbox v-model="autoCover" :disabled="isPast" :aria-describedby="autoCoverHintId" />
          {{ $t('budgetPlans.assign.autoCoverLabel') }}
        </label>
        <p :id="autoCoverHintId" class="text-muted-foreground text-xs">
          {{ $t(isPast ? 'budgetPlans.assign.autoCoverPastHint' : 'budgetPlans.assign.autoCoverHint') }}
        </p>
      </div>

      <div class="flex items-center justify-between gap-2 pt-1">
        <span class="text-muted-foreground text-xs">{{ $t('budgetPlans.assign.enterHint') }}</span>
        <div class="flex gap-2">
          <Button variant="ghost" size="sm" @click="isOpen = false">{{ $t('common.actions.cancel') }}</Button>
          <Button size="sm" :disabled="isPending" @click="save">{{ $t('common.actions.save') }}</Button>
        </div>
      </div>
    </div>
  </ResponsivePopover>
</template>
