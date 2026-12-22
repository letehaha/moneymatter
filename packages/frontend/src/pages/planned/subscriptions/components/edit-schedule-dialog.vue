<script setup lang="ts">
import { type SubscriptionDetail, updateSubscription } from '@/api/subscriptions';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import DateField from '@/components/fields/date-field.vue';
import InputField from '@/components/fields/input-field.vue';
import SelectField from '@/components/fields/select-field.vue';
import Button from '@/components/lib/ui/button/Button.vue';
import { Callout } from '@/components/lib/ui/callout';
import { Label } from '@/components/lib/ui/label';
import { Switch } from '@/components/lib/ui/switch';
import { useNotificationCenter } from '@/components/notification-center';
import { useInvalidateSubscriptionQueries } from '@/composable/data-queries/subscriptions';
import { useFormValidation } from '@/composable/form-validator';
import { ApiErrorResponseError } from '@/js/errors';
import { helpers } from '@/js/helpers/validators';
import { cn } from '@/lib/utils';
import { LAST_DAY_OF_MONTH } from '@bt/shared/subscriptions/recurrence';
import {
  MAX_REMIND_BEFORE_PRESETS,
  REMIND_BEFORE_DAYS,
  REMIND_BEFORE_PRESETS,
  type RemindBeforePreset,
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_INTERVAL_LIMITS,
  SUBSCRIPTION_INTERVAL_UNITS,
  SUBSCRIPTION_TYPES,
  type SUBSCRIPTION_WEEKEND_SHIFTS,
} from '@bt/shared/types';
import { useMutation } from '@tanstack/vue-query';
import { format, getDate, parseISO } from 'date-fns';
import { XIcon } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { canPayOnLastDay, previewScheduleDates } from '../period-schedule';
import { DEFAULT_SEMI_MONTHLY_DAYS, isIntervalCountValid, semiMonthlyGapRule } from '../utils';
import CustomIntervalFields from './custom-interval-fields.vue';
import SemiMonthlyDaysFields from './semi-monthly-days-fields.vue';
import WeekendShiftField from './weekend-shift-field.vue';

const props = defineProps<{ subscription: SubscriptionDetail }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const { addSuccessNotification } = useNotificationCenter();
const invalidateSubscriptionQueries = useInvalidateSubscriptionQueries();

const FREQUENCY_OPTIONS = computed(() => [
  { label: t('planned.subscriptions.frequency.weekly'), value: SUBSCRIPTION_FREQUENCIES.weekly },
  { label: t('planned.subscriptions.frequency.biweekly'), value: SUBSCRIPTION_FREQUENCIES.biweekly },
  { label: t('planned.subscriptions.frequency.semiMonthly'), value: SUBSCRIPTION_FREQUENCIES.semiMonthly },
  { label: t('planned.subscriptions.frequency.monthly'), value: SUBSCRIPTION_FREQUENCIES.monthly },
  { label: t('planned.subscriptions.frequency.quarterly'), value: SUBSCRIPTION_FREQUENCIES.quarterly },
  { label: t('planned.subscriptions.frequency.semiAnnual'), value: SUBSCRIPTION_FREQUENCIES.semiAnnual },
  { label: t('planned.subscriptions.frequency.annual'), value: SUBSCRIPTION_FREQUENCIES.annual },
  { label: t('planned.subscriptions.frequency.custom'), value: SUBSCRIPTION_FREQUENCIES.custom },
]);

// Nearest-to-due first, so the pill row reads as an escalating timeline.
const REMIND_BEFORE_OPTIONS = (Object.values(REMIND_BEFORE_PRESETS) as RemindBeforePreset[]).sort(
  (a, b) => REMIND_BEFORE_DAYS[a] - REMIND_BEFORE_DAYS[b],
);

interface ScheduleForm {
  frequency: SUBSCRIPTION_FREQUENCIES;
  /** Step of a custom frequency; sent only while `frequency` is custom. */
  intervalUnit: SUBSCRIPTION_INTERVAL_UNITS;
  intervalCount: number | null;
  /** The two days of a semi-monthly frequency; sent only while `frequency` is semi-monthly. */
  semiMonthlyFirstDay: number;
  semiMonthlySecondDay: number;
  /** Pay on every month's last day, for a due date that ends a short month (Feb 28). */
  paysOnLastDay: boolean;
  weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS | null;
  dueDate: Date | null;
  maxOccurrences: number | null;
  startDate: Date | null;
  endDate: Date | null;
  remindBefore: RemindBeforePreset[];
  notifyEmail: boolean;
}

const buildFormState = (): ScheduleForm => {
  const stored = props.subscription.frequency === SUBSCRIPTION_FREQUENCIES.semiMonthly ? props.subscription : null;
  return {
    frequency: props.subscription.frequency,
    intervalUnit: props.subscription.intervalUnit ?? SUBSCRIPTION_INTERVAL_UNITS.day,
    intervalCount: props.subscription.intervalCount ?? null,
    semiMonthlyFirstDay: stored?.anchorDay ?? DEFAULT_SEMI_MONTHLY_DAYS.firstDay,
    semiMonthlySecondDay: stored?.secondAnchorDay ?? DEFAULT_SEMI_MONTHLY_DAYS.secondDay,
    paysOnLastDay: !stored && props.subscription.anchorDay === LAST_DAY_OF_MONTH,
    weekendShift: props.subscription.weekendShift ?? null,
    // parseISO reads date-only strings as local midnight, so re-formatting with
    // 'yyyy-MM-dd' round-trips exactly; new Date() would parse them as UTC and
    // shift a day west of UTC, which the backend reads as a real reschedule.
    dueDate: props.subscription.dueDate ? parseISO(props.subscription.dueDate) : null,
    maxOccurrences: props.subscription.maxOccurrences ?? null,
    startDate: props.subscription.startDate ? parseISO(props.subscription.startDate) : new Date(),
    endDate: props.subscription.endDate ? parseISO(props.subscription.endDate) : null,
    remindBefore: [...(props.subscription.remindBefore ?? [])],
    notifyEmail: props.subscription.notifyEmail ?? false,
  };
};

const form = ref<ScheduleForm>(buildFormState());
const formError = ref<string | null>(null);

watch(open, (isOpen) => {
  if (!isOpen) return;
  form.value = buildFormState();
  formError.value = null;
  resetValidation();
});

const isInstallment = computed(() => props.subscription.type === SUBSCRIPTION_TYPES.installment);
const isCustom = computed(() => form.value.frequency === SUBSCRIPTION_FREQUENCIES.custom);
const isSemiMonthly = computed(() => form.value.frequency === SUBSCRIPTION_FREQUENCIES.semiMonthly);

const selectedFrequency = computed(() => FREQUENCY_OPTIONS.value.find((f) => f.value === form.value.frequency) ?? null);

const rule = computed(() => {
  const { frequency, intervalUnit, intervalCount, weekendShift, semiMonthlyFirstDay, semiMonthlySecondDay } =
    form.value;
  const step = isCustom.value ? { intervalUnit, intervalCount } : { intervalUnit: null, intervalCount: null };
  const days = isSemiMonthly.value ? { anchorDay: semiMonthlyFirstDay, secondAnchorDay: semiMonthlySecondDay } : {};
  return { frequency, ...step, ...days, weekendShift };
});

const showLastDayToggle = computed(() => canPayOnLastDay({ rule: rule.value, dueDate: form.value.dueDate }));

const paysOnLastDay = computed(() => showLastDayToggle.value && form.value.paysOnLastDay);

const previewDates = computed(() =>
  previewScheduleDates({
    rule: paysOnLastDay.value ? { ...rule.value, anchorDay: LAST_DAY_OF_MONTH } : rule.value,
    dueDate: form.value.dueDate,
    endDate: form.value.endDate,
    maxOccurrences: form.value.maxOccurrences,
    subscription: props.subscription,
    now: new Date(),
  }),
);

/** The last-day choice to save, or nothing when it didn't change: the API then keeps or derives the day itself. */
const lastDayPayload = computed(() => {
  if (!showLastDayToggle.value) return {};
  if (paysOnLastDay.value) return { anchorDay: LAST_DAY_OF_MONTH };
  return props.subscription.anchorDay === LAST_DAY_OF_MONTH ? { anchorDay: null } : {};
});

const toggleRemindBefore = ({ preset }: { preset: RemindBeforePreset }) => {
  const selected = form.value.remindBefore;
  if (selected.includes(preset)) {
    form.value.remindBefore = selected.filter((p) => p !== preset);
  } else if (selected.length < MAX_REMIND_BEFORE_PRESETS) {
    form.value.remindBefore = [...selected, preset];
  }
};

const validationRules = computed(() => ({
  intervalCount: {
    validForCustom: helpers.withMessage(
      () =>
        t('planned.subscriptions.form.validationIntervalCount', {
          max: SUBSCRIPTION_INTERVAL_LIMITS.max[form.value.intervalUnit],
        }),
      (value: number | null) =>
        !isCustom.value || isIntervalCountValid({ unit: form.value.intervalUnit, count: value }),
    ),
  },
  semiMonthlySecondDay: { farEnoughApart: semiMonthlyGapRule({ t }) },
  dueDate: {
    requiredForInstallment: helpers.withMessage(
      t('planned.subscriptions.form.validationInstallmentRequiresSchedule'),
      (value: Date | null) => {
        if (!isInstallment.value) return true;
        return value != null;
      },
    ),
  },
  maxOccurrences: {
    requiredForInstallment: helpers.withMessage(
      t('planned.subscriptions.form.validationInstallmentRequiresCount'),
      (value: number | null) => {
        if (!isInstallment.value) return true;
        return value != null && value > 0;
      },
    ),
  },
}));

const { isFormValid, getFieldErrorMessage, touchField, resetValidation } = useFormValidation(
  { form },
  computed(() => ({ form: validationRules.value })),
);

const { mutate, isPending } = useMutation({
  mutationFn: (payload: Parameters<typeof updateSubscription>[0]['payload']) =>
    updateSubscription({ id: props.subscription.id, payload }),
  onSuccess: () => {
    invalidateSubscriptionQueries();
    addSuccessNotification(t('planned.subscriptions.updateSuccess'));
    open.value = false;
  },
  onError: (err) => {
    formError.value =
      err instanceof ApiErrorResponseError
        ? (err.data.message ?? t('planned.subscriptions.updateError'))
        : t('planned.subscriptions.updateError');
  },
});

const toIsoDate = ({ date }: { date: Date }) => format(date, 'yyyy-MM-dd');

const handleSubmit = () => {
  if (!isFormValid()) return;
  formError.value = null;

  mutate({
    frequency: form.value.frequency,
    ...(isCustom.value ? { intervalUnit: form.value.intervalUnit, intervalCount: form.value.intervalCount } : {}),
    ...(isSemiMonthly.value
      ? { anchorDay: form.value.semiMonthlyFirstDay, secondAnchorDay: form.value.semiMonthlySecondDay }
      : lastDayPayload.value),
    weekendShift: form.value.weekendShift,
    dueDate: form.value.dueDate ? toIsoDate({ date: form.value.dueDate }) : null,
    maxOccurrences: form.value.maxOccurrences ?? null,
    startDate: form.value.startDate ? toIsoDate({ date: form.value.startDate }) : toIsoDate({ date: new Date() }),
    endDate: form.value.endDate ? toIsoDate({ date: form.value.endDate }) : null,
    remindBefore: form.value.remindBefore,
    notifyEmail: form.value.notifyEmail,
  });
};
</script>

<template>
  <ResponsiveDialog v-model:open="open" dialog-content-class="max-w-lg">
    <template #title>{{ $t('planned.subscriptions.editors.schedule.title') }}</template>
    <template #description>{{ $t('planned.subscriptions.editors.schedule.description') }}</template>

    <form id="edit-subscription-schedule" class="grid gap-4" @submit.prevent="handleSubmit">
      <SelectField
        :model-value="selectedFrequency"
        :values="FREQUENCY_OPTIONS"
        label-key="label"
        value-key="value"
        :label="$t('planned.subscriptions.form.frequencyLabel')"
        :placeholder="$t('planned.subscriptions.editors.schedule.frequencyPlaceholder')"
        @update:model-value="(v: any) => v && (form.frequency = v.value)"
      />

      <CustomIntervalFields
        v-if="isCustom"
        v-model:count="form.intervalCount"
        v-model:unit="form.intervalUnit"
        :count-error-message="getFieldErrorMessage('form.intervalCount')"
        @count-blur="touchField('form.intervalCount')"
      />

      <SemiMonthlyDaysFields
        v-if="isSemiMonthly"
        v-model:first-day="form.semiMonthlyFirstDay"
        v-model:second-day="form.semiMonthlySecondDay"
        :error-message="getFieldErrorMessage('form.semiMonthlySecondDay')"
        @days-change="touchField('form.semiMonthlySecondDay')"
      />

      <div class="grid gap-1.5">
        <div class="flex items-end gap-2">
          <DateField
            :model-value="form.dueDate ?? undefined"
            :label="$t('planned.subscriptions.form.dueDateLabel')"
            :error-message="getFieldErrorMessage('form.dueDate')"
            class="min-w-0 flex-1"
            @update:model-value="(v: Date | null) => (form.dueDate = v)"
          />
          <Button
            v-if="form.dueDate && !isInstallment"
            type="button"
            variant="ghost"
            class="px-3"
            @click="form.dueDate = null"
          >
            <XIcon class="size-4" />
            {{ $t('planned.subscriptions.editors.schedule.clearDueDate') }}
          </Button>
        </div>
        <p class="text-muted-foreground text-xs">
          {{
            isInstallment
              ? $t('planned.subscriptions.form.installmentScheduleHint')
              : form.dueDate
                ? $t('planned.subscriptions.form.dueDateDescription')
                : $t('planned.subscriptions.editors.schedule.detectionOnlyHint')
          }}
        </p>
      </div>

      <div v-if="showLastDayToggle && form.dueDate" class="grid gap-1.5">
        <label class="flex cursor-pointer items-center justify-between gap-3">
          <span class="text-sm">{{ $t('planned.subscriptions.form.lastDay.toggleLabel') }}</span>
          <Switch v-model="form.paysOnLastDay" data-testid="last-day-toggle" />
        </label>
        <p class="text-muted-foreground text-xs">
          {{ $t('planned.subscriptions.form.lastDay.hint', { day: getDate(form.dueDate) }) }}
        </p>
      </div>

      <WeekendShiftField v-model="form.weekendShift" />

      <div v-if="previewDates.length" class="grid gap-1.5 border-t pt-4">
        <p class="text-muted-foreground text-xs font-medium uppercase">
          {{ $t('planned.subscriptions.form.schedulePreview.label') }}
        </p>
        <ul class="flex flex-wrap gap-x-6 gap-y-1 text-sm font-medium">
          <li v-for="date in previewDates" :key="date">{{ format(parseISO(date), 'EEE, MMM d') }}</li>
        </ul>
      </div>

      <InputField
        :model-value="form.maxOccurrences ?? undefined"
        type="number"
        :label="$t('planned.subscriptions.form.maxOccurrencesLabel')"
        :placeholder="
          isInstallment
            ? $t('planned.subscriptions.form.maxOccurrencesInstallmentPlaceholder')
            : $t('planned.subscriptions.form.maxOccurrencesPlaceholder')
        "
        :error-message="getFieldErrorMessage('form.maxOccurrences')"
        only-positive
        @update:model-value="(v: string | number | null) => (form.maxOccurrences = v ? Number(v) : null)"
        @blur="touchField('form.maxOccurrences')"
      />

      <div class="grid grid-cols-2 gap-3">
        <DateField
          :model-value="form.startDate ?? undefined"
          :calendar-options="{ maxDate: form.endDate ?? undefined }"
          :label="$t('planned.subscriptions.form.startDateLabel')"
          @update:model-value="(v: Date | null) => (form.startDate = v)"
        />
        <DateField
          :model-value="form.endDate ?? undefined"
          :label="$t('planned.subscriptions.form.endDateLabel')"
          @update:model-value="(v: Date | null) => (form.endDate = v)"
        />
      </div>

      <!-- Advance reminders only fire against generated periods, which exist only once a due date is set. -->
      <div v-if="form.dueDate" class="grid gap-2">
        <Label class="text-sm font-medium">{{ $t('planned.subscriptions.form.remindBeforeLabel') }}</Label>
        <div class="flex flex-wrap gap-2">
          <Label
            v-for="preset in REMIND_BEFORE_OPTIONS"
            :key="preset"
            :class="
              cn(
                'border-input flex cursor-pointer items-center rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                form.remindBefore.includes(preset) ? 'border-primary bg-primary/5' : 'hover:bg-hover',
                !form.remindBefore.includes(preset) &&
                  form.remindBefore.length >= MAX_REMIND_BEFORE_PRESETS &&
                  'pointer-events-none cursor-not-allowed opacity-50',
              )
            "
          >
            <input
              type="checkbox"
              class="sr-only"
              :checked="form.remindBefore.includes(preset)"
              :disabled="!form.remindBefore.includes(preset) && form.remindBefore.length >= MAX_REMIND_BEFORE_PRESETS"
              @change="toggleRemindBefore({ preset })"
            />
            {{ $t(`planned.subscriptions.form.remindPresets.${preset}`) }}
          </Label>
        </div>
        <p class="text-muted-foreground text-xs">{{ $t('planned.subscriptions.form.remindBeforeHelper') }}</p>

        <label class="mt-1 flex cursor-pointer items-center justify-between gap-3">
          <span class="text-sm">{{ $t('planned.subscriptions.form.notifyEmailLabel') }}</span>
          <Switch v-model="form.notifyEmail" />
        </label>
      </div>

      <Callout v-if="formError" variant="destructive">
        <span>{{ formError }}</span>
      </Callout>
    </form>

    <template #footer>
      <div class="flex justify-end gap-2">
        <Button type="button" variant="outline" :disabled="isPending" @click="open = false">
          {{ $t('planned.subscriptions.cancel') }}
        </Button>
        <Button type="submit" form="edit-subscription-schedule" :disabled="isPending">
          {{ $t('planned.subscriptions.form.update') }}
        </Button>
      </div>
    </template>
  </ResponsiveDialog>
</template>
