<script setup lang="ts">
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { CheckIcon, ChevronRightIcon, LinkIcon, SkipForwardIcon } from '@lucide/vue';
import { parseISO } from 'date-fns';
import { computed } from 'vue';

import { type CalendarItem, getItemActions, itemDueDay } from '../calendar-items';

const props = defineProps<{
  open: boolean;
  item: CalendarItem | null;
  isActionPending: boolean;
}>();

const emit = defineEmits<{
  'update:open': [value: boolean];
  'mark-paid': [item: CalendarItem];
  skip: [item: CalendarItem];
  link: [item: CalendarItem];
  'open-details': [item: CalendarItem];
}>();

const { format } = useDateLocale();
const { formatAmountByCurrencyCode } = useFormatCurrency();

const actions = computed(() => (props.item ? getItemActions({ item: props.item }) : null));

const description = computed(() => {
  const { item } = props;
  if (!item) return '';
  const parts = [format(parseISO(itemDueDay({ item })), 'EEEE, d MMMM')];
  if (item.amount !== null && item.currencyCode) {
    parts.push(formatAmountByCurrencyCode({ amount: item.amount, currencyCode: item.currencyCode }));
  }
  return parts.join(' · ');
});

const run = ({ event }: { event: 'mark-paid' | 'skip' | 'link' | 'open-details' }) => {
  if (!props.item) return;
  const { item } = props;
  emit('update:open', false);
  if (event === 'mark-paid') emit('mark-paid', item);
  else if (event === 'skip') emit('skip', item);
  else if (event === 'link') emit('link', item);
  else emit('open-details', item);
};
</script>

<template>
  <ResponsiveDialog :open="open" @update:open="emit('update:open', $event)">
    <template #title>{{ item?.name }}</template>
    <template #description>{{ description }}</template>

    <div v-if="item && actions" class="flex flex-col gap-2">
      <Button
        v-if="actions.canMarkPaid"
        variant="soft-success"
        :disabled="isActionPending"
        @click="run({ event: 'mark-paid' })"
      >
        <CheckIcon class="size-4" />
        {{ $t('calendar.actions.markPaid') }}
      </Button>
      <Button v-if="actions.canLink" variant="outline" :disabled="isActionPending" @click="run({ event: 'link' })">
        <LinkIcon class="size-4" />
        {{ $t('calendar.actions.link') }}
      </Button>
      <Button v-if="actions.canSkip" variant="outline" :disabled="isActionPending" @click="run({ event: 'skip' })">
        <SkipForwardIcon class="size-4" />
        {{ $t('calendar.actions.skip') }}
      </Button>
      <Button variant="ghost" @click="run({ event: 'open-details' })">
        {{ $t(item.kind === 'recurring' ? 'calendar.actions.openRecurring' : 'calendar.actions.openDetails') }}
        <ChevronRightIcon class="size-4" />
      </Button>
    </div>
  </ResponsiveDialog>
</template>
