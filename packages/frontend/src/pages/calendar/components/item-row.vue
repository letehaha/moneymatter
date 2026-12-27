<script setup lang="ts">
import BrandLogo from '@/components/common/brand-logo.vue';
import CategoryCircle from '@/components/common/category-circle.vue';
import LoanLogo from '@/components/common/loan-logo.vue';
import { Button } from '@/components/lib/ui/button';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import TransactionRecord from '@/components/transactions-list/transaction-record.vue';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { cn } from '@/lib/utils';
import { useAccountsStore, useCategoriesStore } from '@/stores';
import { CheckIcon, LinkIcon, Loader2Icon, RepeatIcon, SkipForwardIcon } from '@lucide/vue';
import { parseISO } from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { type CalendarItem, type CalendarItemAction, getItemActions } from '../calendar-items';
import { useItemLogo } from '../use-item-logo';

const props = defineProps<{
  item: CalendarItem;
  showActions: boolean;
  /** The running action, of any row; it disables every row's actions and spins this row's button. */
  pendingAction?: { key: string; action: CalendarItemAction } | null;
}>();

const emit = defineEmits<{
  select: [];
  'mark-paid': [];
  skip: [];
  link: [];
}>();

const { t } = useI18n();
const { format } = useDateLocale();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { accountsRecord } = storeToRefs(useAccountsStore());
const { categoriesMap } = storeToRefs(useCategoriesStore());
const { getItemLogo, getItemLoan } = useItemLogo();

const actions = computed(() => getItemActions({ item: props.item }));
const isActionPending = computed(() => !!props.pendingAction);
const rowPendingAction = computed(() =>
  props.pendingAction?.key === props.item.key ? props.pendingAction.action : null,
);
const hasActions = computed(() => props.showActions && Object.values(actions.value).some(Boolean));
const hasFooter = computed(
  () => ('transaction' in props.item && !!props.item.overdueSince) || hasActions.value || !!rowPendingAction.value,
);
const overdueLabel = computed(() =>
  props.item.overdueSince
    ? t('calendar.item.overdueSince', { date: format(parseISO(props.item.overdueSince), 'd MMM') })
    : null,
);
const loan = computed(() => getItemLoan({ item: props.item }));
const logo = computed(() => ('transaction' in props.item ? null : getItemLogo({ item: props.item })));

const caption = computed(() =>
  [
    props.item.categoryId && categoriesMap.value[props.item.categoryId]?.name,
    props.item.accountId && accountsRecord.value[props.item.accountId]?.name,
  ]
    .filter(Boolean)
    .join(' · '),
);

const formattedAmount = computed(() =>
  props.item.amount === null || !props.item.currencyCode
    ? null
    : formatAmountByCurrencyCode({ amount: props.item.amount, currencyCode: props.item.currencyCode }),
);
</script>

<template>
  <div class="flex flex-col">
    <TransactionRecord
      v-if="'transaction' in item"
      :tx="item.transaction"
      hide-date
      show-account
      tags-variant="rails"
      @record-click="emit('select')"
    />
    <Button
      v-else
      variant="ghost"
      class="h-auto w-full justify-start gap-2 rounded-md px-2 py-1 text-left font-normal whitespace-normal"
      @click="emit('select')"
    >
      <LoanLogo v-if="loan" :loan="loan" class="size-6 rounded-full" />
      <BrandLogo v-else-if="logo" v-bind="logo" class="size-6 shrink-0 rounded-full" />
      <CategoryCircle v-else-if="item.categoryId" :category-id="item.categoryId" />
      <span v-else class="bg-muted flex size-6 shrink-0 items-center justify-center rounded-full">
        <RepeatIcon class="text-muted-foreground size-3.5" />
      </span>
      <span class="flex min-w-0 flex-1 flex-col">
        <span class="truncate text-sm tracking-wider">{{ item.name }}</span>
        <span v-if="overdueLabel" class="text-destructive-text truncate text-sm">{{ overdueLabel }}</span>
        <span v-else-if="caption" class="text-muted-foreground truncate text-sm">{{ caption }}</span>
      </span>
      <span
        v-if="formattedAmount"
        :class="
          cn('text-amount shrink-0 text-base', item.amount! >= 0 ? 'text-app-income-color' : 'text-app-expense-color')
        "
      >
        {{ formattedAmount }}
      </span>
    </Button>

    <div v-if="hasFooter" class="flex flex-wrap items-center gap-x-1 gap-y-0.5 pr-2 pb-1 pl-10">
      <span v-if="'transaction' in item && overdueLabel" class="text-destructive-text mr-1 text-sm">
        {{ overdueLabel }}
      </span>
      <template v-if="hasActions">
        <Button
          v-if="actions.canMarkPaid"
          variant="soft-success"
          size="xs"
          :disabled="isActionPending"
          @click="emit('mark-paid')"
        >
          <Loader2Icon v-if="rowPendingAction === 'mark-paid'" class="size-3.5 animate-spin" />
          <CheckIcon v-else class="size-3.5" />
          {{ $t('calendar.actions.markPaid') }}
        </Button>
        <DesktopOnlyTooltip v-if="actions.canLink" :content="$t('calendar.actions.link')">
          <Button
            variant="ghost"
            size="icon-sm"
            :disabled="isActionPending"
            :aria-label="$t('calendar.actions.link')"
            @click="emit('link')"
          >
            <Loader2Icon v-if="rowPendingAction === 'link'" class="size-4 animate-spin" />
            <LinkIcon v-else class="size-4" />
          </Button>
        </DesktopOnlyTooltip>
        <DesktopOnlyTooltip v-if="actions.canSkip" :content="$t('calendar.actions.skip')">
          <Button
            variant="ghost"
            size="icon-sm"
            :disabled="isActionPending"
            :aria-label="$t('calendar.actions.skip')"
            @click="emit('skip')"
          >
            <Loader2Icon v-if="rowPendingAction === 'skip'" class="size-4 animate-spin" />
            <SkipForwardIcon v-else class="size-4" />
          </Button>
        </DesktopOnlyTooltip>
      </template>
      <Loader2Icon v-else-if="rowPendingAction" class="text-muted-foreground size-3.5 animate-spin" />
    </div>
  </div>
</template>
