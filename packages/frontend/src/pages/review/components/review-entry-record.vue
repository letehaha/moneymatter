<script setup lang="ts">
import AccountLogo from '@/components/common/account-logo.vue';
import BrandLogo from '@/components/common/brand-logo.vue';
import { toEntityLogoDisplayProps } from '@/components/common/logo-selection';
import { useOppositeTxRecord } from '@/composable/data-queries/opposite-tx-record';
import { useAccountName } from '@/composable/use-account-name';
import { usePayeeLogos } from '@/composable/use-payee-logos';
import { useAccountsStore } from '@/stores';
import { isTwoLegTransfer, type ReviewEntry, TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { getTransactionText } from '../get-transaction-text';
import { getReviewTypes } from '../review-types';
import ReviewRecord from './review-record.vue';
import ReviewTypeIcon from './review-type-icon.vue';

const props = defineProps<{
  entry: ReviewEntry;
  /** Icons of what there is to review, in place of the date. */
  withTypes?: boolean;
  isLarge?: boolean;
}>();

const NO_TRANSFER = { id: '', transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer, transferId: null };

const { t } = useI18n();
const getAccountName = useAccountName();
const { accountsRecord } = storeToRefs(useAccountsStore());
const { getPayeeLogo, payeesById } = usePayeeLogos();

const tx = computed(() => (props.entry.kind === 'transaction' ? props.entry.transaction : undefined));
const isTransfer = computed(() => !!tx.value && isTwoLegTransfer(tx.value.transferNature));
const { data: oppositeTx } = useOppositeTxRecord(() => tx.value ?? NO_TRANSFER);

const logo = computed(() => {
  if (props.entry.kind === 'payee') {
    return { ...toEntityLogoDisplayProps(props.entry.payee), name: props.entry.payee.name };
  }
  const { payeeId } = props.entry.transaction;
  const payee = !isTransfer.value && payeeId ? payeesById.value.get(payeeId) : undefined;
  return payee && (getPayeeLogo({ payeeId }) ?? { domain: null, name: payee.name });
});

const text = computed(() => {
  if (props.entry.kind === 'payee') {
    const { name, stats } = props.entry.payee;
    const count = stats?.transactionCount;
    return { title: name, subtitle: count === undefined ? '' : t('review.payee.transactions', { count }, count) };
  }
  const { accountId, note } = props.entry.transaction;
  const accountName = getAccountName({ accountId });
  if (!isTransfer.value) return getTransactionText({ payeeName: logo.value?.name, note, accountName });
  const to = oppositeTx.value === undefined ? '…' : getAccountName({ accountId: oppositeTx.value?.accountId });
  return { title: `${accountName} → ${to}`, subtitle: note };
});
</script>

<template>
  <ReviewRecord v-bind="text" :tx="tx" :is-large="isLarge">
    <template #icon>
      <slot name="icon">
        <BrandLogo v-if="logo" v-bind="logo" class="size-full rounded-full" />
        <AccountLogo
          v-else-if="tx && accountsRecord[tx.accountId]"
          :account="accountsRecord[tx.accountId]!"
          class="size-full rounded-full"
        />
        <span v-else class="bg-muted size-full rounded-full" />
      </slot>
    </template>
    <template v-if="withTypes" #icons>
      <span class="flex -space-x-0.5">
        <ReviewTypeIcon
          v-for="type in getReviewTypes({ items: entry.items })"
          :key="type"
          :type="type"
          class="not-last:mask-[radial-gradient(circle_12px_at_28px_50%,transparent_98%,black)]"
        />
      </span>
    </template>
  </ReviewRecord>
</template>
