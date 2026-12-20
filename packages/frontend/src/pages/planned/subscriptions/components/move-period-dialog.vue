<script setup lang="ts">
import { type SubscriptionDetail, moveSubscriptionPeriod } from '@/api/subscriptions';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { Calendar } from '@/components/lib/ui/calendar';
import { useNotificationCenter } from '@/components/notification-center';
import { useInvalidateSubscriptionQueries } from '@/composable/data-queries/subscriptions';
import { notifyMutationError } from '@/composable/data-queries/use-invalidating-mutation';
import type { SubscriptionPeriodModel } from '@bt/shared/types';
import { useMutation } from '@tanstack/vue-query';
import { format, parseISO } from 'date-fns';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { getPeriodMoveWindow } from '../period-schedule';

const props = defineProps<{
  subscription: SubscriptionDetail;
  period: SubscriptionPeriodModel;
  now: Date;
}>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const { addSuccessNotification } = useNotificationCenter();
const invalidateSubscriptionQueries = useInvalidateSubscriptionQueries();

const picked = ref(props.period.dueDate);
watch(open, (isOpen) => {
  if (isOpen) picked.value = props.period.dueDate;
});

const moveWindow = computed(() =>
  getPeriodMoveWindow({ subscription: props.subscription, period: props.period, now: props.now }),
);

const pickedDate = computed(() => parseISO(picked.value));
const plannedMarker = computed(() => [
  {
    key: 'planned',
    content: { class: 'ring-primary text-primary-text font-semibold ring-1 ring-inset' },
    dates: parseISO(moveWindow.value.planned),
  },
]);

const formatDay = ({ date }: { date: string }) => format(parseISO(date), 'EEE, MMM d');

/** Remounts the calendar: it ignores a new value outside its min and max, which a past planned date is. */
const calendarKey = ref(0);
const resetToPlannedDate = () => {
  picked.value = moveWindow.value.planned;
  calendarKey.value += 1;
};

const pick = (value: unknown) => {
  if (value instanceof Date) picked.value = format(value, 'yyyy-MM-dd');
};

// A payment settled elsewhere hands the dialog the next one, which the picked day isn't for.
watch(
  () => props.period.id,
  () => {
    open.value = false;
  },
);

const { mutate, isPending } = useMutation({
  mutationFn: moveSubscriptionPeriod,
  onSuccess: (period) => {
    invalidateSubscriptionQueries();
    addSuccessNotification(
      t('planned.subscriptions.periods.notifications.periodMoved', {
        date: format(parseISO(period.dueDate), 'MMM d, yyyy'),
      }),
    );
    open.value = false;
  },
  onError: (error) =>
    notifyMutationError({ error, fallbackKey: 'planned.subscriptions.periods.notifications.moveFailed' }),
});

const submit = () => mutate({ id: props.subscription.id, periodId: props.period.id, dueDate: picked.value });
</script>

<template>
  <ResponsiveDialog v-model:open="open" dialog-content-class="max-w-md">
    <template #title>{{ $t('planned.subscriptions.periods.moveDialog.title') }}</template>
    <template #description>{{ $t('planned.subscriptions.periods.moveDialog.description') }}</template>

    <div class="grid gap-4">
      <div class="mx-auto w-full max-w-87.5 rounded-lg border">
        <Calendar
          :key="calendarKey"
          :model-value="pickedDate"
          :min-date="parseISO(moveWindow.min)"
          :max-date="parseISO(moveWindow.max)"
          :attributes="plannedMarker"
          mode="date"
          is-required
          @update:model-value="pick"
        />
      </div>

      <dl class="grid gap-1.5 text-sm" aria-live="polite">
        <div class="flex items-baseline justify-between gap-3">
          <dt class="text-muted-foreground">{{ $t('planned.subscriptions.periods.moveDialog.thisPayment') }}</dt>
          <dd class="text-right font-medium">
            <s v-if="picked !== moveWindow.planned" class="text-muted-foreground mr-2 font-normal">{{
              formatDay({ date: moveWindow.planned })
            }}</s>
            {{ formatDay({ date: picked }) }}
          </dd>
        </div>
        <div v-if="moveWindow.next" class="flex items-baseline justify-between gap-3">
          <dt class="text-muted-foreground">{{ $t('planned.subscriptions.periods.moveDialog.nextPayment') }}</dt>
          <dd class="text-right font-medium">{{ formatDay({ date: moveWindow.next }) }}</dd>
        </div>
      </dl>

      <p v-if="moveWindow.next" class="text-muted-foreground text-xs">
        {{ $t('planned.subscriptions.periods.moveDialog.hint') }}
      </p>
    </div>

    <template #footer>
      <div class="flex w-full flex-wrap items-center gap-2">
        <Button
          v-if="picked !== moveWindow.planned"
          type="button"
          variant="ghost-primary"
          class="px-2"
          :disabled="isPending"
          @click="resetToPlannedDate"
        >
          {{ $t('planned.subscriptions.periods.moveDialog.usePlanned') }}
        </Button>
        <div class="ml-auto flex gap-2">
          <Button type="button" variant="outline" :disabled="isPending" @click="open = false">
            {{ $t('planned.subscriptions.cancel') }}
          </Button>
          <Button type="button" :disabled="isPending || picked === period.dueDate" @click="submit">
            {{ $t('planned.subscriptions.periods.moveDialog.submit') }}
          </Button>
        </div>
      </div>
    </template>
  </ResponsiveDialog>
</template>
