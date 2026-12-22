<script setup lang="ts">
import AccountLogo from '@/components/common/account-logo.vue';
import { Button } from '@/components/lib/ui/button';
import {
  SidePanelSection,
  SidePanelSectionContent,
  SidePanelSectionTrigger,
  SidePanelSections,
} from '@/components/lib/ui/side-panel';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { useAccountsStore } from '@/stores';
import type { LowBalanceForecastEntry } from '@bt/shared/types';
import { ChevronRightIcon, TriangleAlertIcon } from '@lucide/vue';
import { createReusableTemplate } from '@vueuse/core';
import { parseISO } from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import type { CalendarItem } from '../calendar-items';

const props = defineProps<{
  overdueItems: CalendarItem[];
  lowBalanceEntries: LowBalanceForecastEntry[];
  /** Renders the lists without the collapsible card, for a host that owns the frame. */
  plain?: boolean;
}>();

const [DefineLists, Lists] = createReusableTemplate();

const emit = defineEmits<{
  'select-overdue': [item: CalendarItem];
  'select-low-balance': [entry: LowBalanceForecastEntry];
}>();

const isOpen = defineModel<boolean>('open', { default: true });

const { t } = useI18n();
const { format } = useDateLocale();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { accountsRecord } = storeToRefs(useAccountsStore());

const count = computed(() => props.overdueItems.length + props.lowBalanceEntries.length);

const formatDay = ({ dayKey }: { dayKey: string }) => format(parseISO(dayKey), 'd MMM');

const lowBalanceRows = computed(() =>
  props.lowBalanceEntries.map((entry) => ({
    entry,
    account: accountsRecord.value[entry.accountId] ?? null,
    date: formatDay({ dayKey: entry.date }),
    name: entry.causedBy.name ?? t('common.ui.other'),
    amount: formatAmountByCurrencyCode({ amount: entry.causedBy.amount, currencyCode: entry.currencyCode }),
  })),
);

const formatItemAmount = ({ item }: { item: CalendarItem }) =>
  item.amount === null || !item.currencyCode
    ? null
    : formatAmountByCurrencyCode({ amount: item.amount, currencyCode: item.currencyCode });
</script>

<template>
  <div>
    <DefineLists>
      <div class="-mx-1.5 flex flex-col gap-3">
        <section v-if="overdueItems.length" class="flex flex-col">
          <h3 class="text-destructive-text px-1.5 pb-1 text-xs font-semibold tracking-wide uppercase">
            {{ $t('calendar.groups.overdue') }}
          </h3>
          <Button
            v-for="item in overdueItems"
            :key="item.key"
            variant="ghost"
            class="h-auto justify-start gap-2 px-1.5 py-1.5 text-left font-normal whitespace-normal"
            @click="emit('select-overdue', item)"
          >
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="flex items-baseline justify-between gap-2">
                <span class="truncate font-medium">{{ item.name }}</span>
                <span
                  v-if="formatItemAmount({ item })"
                  class="text-destructive-text shrink-0 font-semibold tabular-nums"
                >
                  {{ formatItemAmount({ item }) }}
                </span>
              </span>
              <span class="text-muted-foreground text-xs">
                {{ $t('calendar.item.overdueSince', { date: formatDay({ dayKey: item.overdueSince! }) }) }}
              </span>
            </span>
            <ChevronRightIcon class="text-muted-foreground size-4 shrink-0" />
          </Button>
        </section>

        <section v-if="lowBalanceEntries.length" class="flex flex-col">
          <h3 class="text-muted-foreground px-1.5 pb-1 text-xs font-semibold tracking-wide uppercase">
            {{ $t('calendar.attention.lowBalanceTitle') }}
          </h3>
          <Button
            v-for="row in lowBalanceRows"
            :key="row.entry.accountId"
            variant="ghost"
            class="h-auto items-start justify-start gap-2.5 px-1.5 py-1.5 text-left font-normal whitespace-normal"
            @click="emit('select-low-balance', row.entry)"
          >
            <AccountLogo v-if="row.account" :account="row.account" class="mt-0.5 size-6 shrink-0" />
            <i18n-t keypath="calendar.attention.lowBalance" tag="span" class="min-w-0 flex-1 text-sm">
              <template #account>
                <span class="font-semibold">{{ row.account?.name ?? '' }}</span>
              </template>
              <template #date>{{ row.date }}</template>
              <template #name>{{ row.name }}</template>
              <template #amount>{{ row.amount }}</template>
            </i18n-t>
            <ChevronRightIcon class="text-muted-foreground size-4 shrink-0" />
          </Button>
        </section>
      </div>
    </DefineLists>

    <Lists v-if="plain" />
    <SidePanelSections v-else variant="cards">
      <SidePanelSection v-model:open="isOpen" class="border-destructive/30! bg-destructive/5!">
        <SidePanelSectionTrigger :icon="TriangleAlertIcon" icon-class="bg-destructive/15 text-destructive-text">
          {{ $t('calendar.attention.trigger', { count }, count) }}
        </SidePanelSectionTrigger>
        <SidePanelSectionContent>
          <Lists />
        </SidePanelSectionContent>
      </SidePanelSection>
    </SidePanelSections>
  </div>
</template>
