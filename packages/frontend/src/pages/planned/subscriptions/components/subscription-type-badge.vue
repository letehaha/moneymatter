<script setup lang="ts">
import { SUBSCRIPTION_TYPES } from '@bt/shared/types';
import { computed } from 'vue';

import { LOANS_FILTER, type RecurringType } from '../utils';

const props = defineProps<{
  type: RecurringType;
  size?: 'sm' | 'md';
}>();

const TYPE_COLOR_CLASS: Record<RecurringType, string> = {
  [SUBSCRIPTION_TYPES.subscription]: 'bg-subscription-type-subscription/10 text-subscription-type-subscription',
  [SUBSCRIPTION_TYPES.bill]: 'bg-subscription-type-bill/10 text-subscription-type-bill',
  [SUBSCRIPTION_TYPES.installment]: 'bg-subscription-type-installment/10 text-subscription-type-installment',
  [LOANS_FILTER]: 'bg-account-loan/10 text-account-loan',
};

const TYPE_LABEL_KEY: Record<RecurringType, string> = {
  [SUBSCRIPTION_TYPES.subscription]: 'planned.subscriptions.typeSubscription',
  [SUBSCRIPTION_TYPES.bill]: 'planned.subscriptions.typeBill',
  [SUBSCRIPTION_TYPES.installment]: 'planned.subscriptions.typeInstallment',
  [LOANS_FILTER]: 'common.accountCategories.loan',
};

const colorClass = computed(() => TYPE_COLOR_CLASS[props.type]);
const labelKey = computed(() => TYPE_LABEL_KEY[props.type]);
</script>

<template>
  <span
    :class="[
      'inline-flex items-center rounded-full font-medium',
      size === 'md' ? 'px-2.5 py-0.5 text-xs' : 'px-2 py-0.5 text-xs',
      colorClass,
    ]"
  >
    {{ $t(labelKey) }}
  </span>
</template>
