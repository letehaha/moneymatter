<script setup lang="ts">
import SelectField from '@/components/fields/select-field.vue';
import { Switch } from '@/components/lib/ui/switch';
import { SUBSCRIPTION_WEEKEND_SHIFTS } from '@bt/shared/types';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

/** Off by default; switching it on moves weekend due dates to the Friday before unless the user picks Monday. */
const shift = defineModel<SUBSCRIPTION_WEEKEND_SHIFTS | null>({ required: true });

const { t } = useI18n();

const options = computed(() => [
  { value: SUBSCRIPTION_WEEKEND_SHIFTS.before, label: t('planned.subscriptions.form.weekendShift.before') },
  { value: SUBSCRIPTION_WEEKEND_SHIFTS.after, label: t('planned.subscriptions.form.weekendShift.after') },
]);

const selected = computed(() => options.value.find((option) => option.value === shift.value) ?? null);

const isOn = computed({
  get: () => shift.value !== null,
  set: (on: boolean) => {
    shift.value = on ? SUBSCRIPTION_WEEKEND_SHIFTS.before : null;
  },
});
</script>

<template>
  <div class="grid gap-2">
    <label class="flex cursor-pointer items-center justify-between gap-3">
      <span class="text-sm">{{ $t('planned.subscriptions.form.weekendShift.toggleLabel') }}</span>
      <Switch v-model="isOn" data-testid="weekend-shift-toggle" />
    </label>
    <SelectField
      v-if="isOn"
      :model-value="selected"
      :values="options"
      label-key="label"
      value-key="value"
      :label="$t('planned.subscriptions.form.weekendShift.directionLabel')"
      :placeholder="$t('planned.subscriptions.form.weekendShift.directionPlaceholder')"
      @update:model-value="(v: { value: SUBSCRIPTION_WEEKEND_SHIFTS } | null) => v && (shift = v.value)"
    />
    <p class="text-muted-foreground text-xs">{{ $t('planned.subscriptions.form.weekendShift.hint') }}</p>
  </div>
</template>
