<script setup lang="ts">
import SelectField from '@/components/fields/select-field.vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { LAST_DAY_OF_MONTH } from '@bt/shared/subscriptions/recurrence';

/** The two payment days of a twice-a-month schedule, side by side. 31 stands for the last day. */
defineProps<{
  errorMessage?: string;
}>();

const firstDay = defineModel<number>('firstDay', { required: true });
const secondDay = defineModel<number>('secondDay', { required: true });

const emit = defineEmits<{ daysChange: [] }>();

const { t } = useI18n();

const dayOptions = computed(() =>
  Array.from({ length: LAST_DAY_OF_MONTH }, (_, index) => {
    const value = index + 1;
    return {
      value,
      label: value === LAST_DAY_OF_MONTH ? t('planned.subscriptions.form.semiMonthly.lastDay') : String(value),
    };
  }),
);

const optionOf = ({ day }: { day: number }) => dayOptions.value.find((option) => option.value === day) ?? null;

const pick = ({ option, model }: { option: { value: number } | null; model: 'first' | 'second' }) => {
  if (!option) return;
  if (model === 'first') firstDay.value = option.value;
  else secondDay.value = option.value;
  emit('daysChange');
};
</script>

<template>
  <div class="@container/semi-monthly grid gap-1.5">
    <div class="grid grid-cols-1 items-start gap-3 @xs/semi-monthly:grid-cols-2">
      <SelectField
        :model-value="optionOf({ day: firstDay })"
        :values="dayOptions"
        label-key="label"
        value-key="value"
        :label="$t('planned.subscriptions.form.semiMonthly.firstDayLabel')"
        :placeholder="$t('planned.subscriptions.form.semiMonthly.dayPlaceholder')"
        data-testid="semi-monthly-first-day"
        @update:model-value="(v: { value: number } | null) => pick({ option: v, model: 'first' })"
      />
      <SelectField
        :model-value="optionOf({ day: secondDay })"
        :values="dayOptions"
        label-key="label"
        value-key="value"
        :label="$t('planned.subscriptions.form.semiMonthly.secondDayLabel')"
        :placeholder="$t('planned.subscriptions.form.semiMonthly.dayPlaceholder')"
        data-testid="semi-monthly-second-day"
        @update:model-value="(v: { value: number } | null) => pick({ option: v, model: 'second' })"
      />
    </div>
    <p v-if="errorMessage" class="text-destructive-text text-xs">{{ errorMessage }}</p>
  </div>
</template>
