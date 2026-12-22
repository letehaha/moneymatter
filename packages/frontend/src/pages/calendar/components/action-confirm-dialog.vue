<script setup lang="ts">
import { isBankAccount } from '@/common/utils/bank-row-permissions';
import { toDayKey } from '@/common/utils/date';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { useAccountsStore } from '@/stores';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { type CalendarConfirmation, itemDueDay } from '../calendar-items';

const props = defineProps<{ confirmation: CalendarConfirmation | null }>();
const open = defineModel<boolean>('open', { required: true });

const emit = defineEmits<{ confirm: [confirmation: CalendarConfirmation] }>();

const { t } = useI18n();
const { formatDay } = useDateLocale();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { accountsRecord } = storeToRefs(useAccountsStore());

const copy = computed(() => {
  const { confirmation } = props;
  if (!confirmation) return null;
  const { item } = confirmation;
  const { name } = item;
  const dueDate = formatDay({ day: itemDueDay({ item }) });

  if (confirmation.action === 'skip') {
    return {
      title: t('calendar.confirm.skip.title'),
      lines: [
        t('calendar.confirm.skip.description', { name, date: dueDate }),
        confirmation.isInstallment && t('calendar.confirm.skip.installment'),
        t('calendar.confirm.skip.undo'),
      ],
      confirmLabel: t('calendar.confirm.skip.action'),
    };
  }
  if (confirmation.action === 'link') {
    const { transaction } = confirmation;
    return {
      title: t('calendar.confirm.link.title'),
      lines: [
        t('calendar.confirm.link.description', {
          name,
          date: dueDate,
          amount: formatAmountByCurrencyCode({ amount: transaction.amount, currencyCode: transaction.currencyCode }),
          transactionDate: formatDay({ day: toDayKey({ date: transaction.time }) }),
        }),
        t('calendar.confirm.link.effect'),
      ],
      confirmLabel: t('calendar.actions.link'),
    };
  }
  const { transaction } = confirmation.item;
  const account = accountsRecord.value[transaction.accountId];
  return {
    title: t('calendar.confirm.markPaid.title'),
    lines: [
      t('calendar.confirm.markPaid.description', {
        name,
        amount: formatAmountByCurrencyCode({ amount: transaction.amount, currencyCode: transaction.currencyCode }),
      }),
      toDayKey({ date: transaction.time }) > toDayKey({ date: new Date() }) &&
        t('calendar.confirm.markPaid.dateChange'),
      account && !isBankAccount({ account }) && t('calendar.confirm.markPaid.balanceChange'),
    ],
    confirmLabel: t('calendar.actions.markPaid'),
  };
});

const lines = computed(() => copy.value?.lines.filter((line) => typeof line === 'string'));

const confirm = () => {
  // The button stays clickable while the dialog animates out.
  if (!open.value || !props.confirmation) return;
  open.value = false;
  emit('confirm', props.confirmation);
};
</script>

<template>
  <ResponsiveAlertDialog v-model:open="open" :confirm-label="copy?.confirmLabel" @confirm="confirm">
    <template #title>{{ copy?.title }}</template>
    <template #description>
      <p v-for="line in lines" :key="line" class="not-first:mt-2">{{ line }}</p>
    </template>
  </ResponsiveAlertDialog>
</template>
