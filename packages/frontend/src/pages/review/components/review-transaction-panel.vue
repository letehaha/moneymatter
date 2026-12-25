<script setup lang="ts">
import { getTransactionRowDate } from '@/common/utils/valuation-dates';
import { outstandingAmount } from '@/common/utils/loan-outstanding-amount';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import CategorySelectField from '@/components/fields/category-select-field.vue';
import SelectField from '@/components/fields/select-field.vue';
import { Button } from '@/components/lib/ui/button';
import TransactionRecordSkeleton from '@/components/transactions-list/transaction-record-skeleton.vue';
import { useOppositeTxRecord } from '@/composable/data-queries/opposite-tx-record';
import { useFormatCurrency } from '@/composable/formatters';
import { useAccountName } from '@/composable/use-account-name';
import { isApiErrorWithCode } from '@/js/errors';
import { useAccountsStore, useCategoriesStore } from '@/stores';
import { findFormattedCategoryById } from '@/stores/categories/helpers/format-categories.helper';
import {
  ACCOUNT_CATEGORIES,
  API_ERROR_CODES,
  type LoanPaymentOverpayDetails,
  REVIEW_ITEM_TYPE,
  type ReviewEntry,
  type TagModel,
  type TransactionModel,
} from '@bt/shared/types';
import { differenceInCalendarDays } from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { getReviewQuestions } from '../review-questions';
import { useReviewForm } from '../use-review-form';
import ReviewAccountRecord from './review-account-record.vue';
import ReviewEntryRecord from './review-entry-record.vue';
import ReviewPanel from './review-panel.vue';
import ReviewQuestion from './review-question.vue';
import ReviewTagOption from './review-tag-option.vue';
import ReviewVerdict from './review-verdict.vue';

const props = defineProps<{
  entry: Extract<ReviewEntry, { kind: 'transaction' }>;
  requiredTags: TagModel[];
  isOverlay: boolean;
}>();

const emit = defineEmits<{ open: [[tx: TransactionModel, oppositeTx: TransactionModel | undefined]] }>();

const { t } = useI18n();
const getAccountName = useAccountName();
const { accountsRecord } = storeToRefs(useAccountsStore());
const { formattedCategories } = storeToRefs(useCategoriesStore());
const { formatAmountByCurrencyCode } = useFormatCurrency();

const { answers, isBusy, skip, save } = useReviewForm({ entry: () => props.entry });
const questions = computed(() => getReviewQuestions({ items: props.entry.items }));

const {
  data: oppositeTx,
  isError: isOppositeError,
  refetch: refetchOpposite,
} = useOppositeTxRecord(() => props.entry.transaction);
const daysApart = computed(() => {
  if (!oppositeTx.value) return undefined;
  return Math.abs(
    differenceInCalendarDays(
      getTransactionRowDate({ transaction: props.entry.transaction }),
      getTransactionRowDate({ transaction: oppositeTx.value }),
    ),
  );
});

const paymentAccount = computed(() => {
  const item = props.entry.items.find((candidate) => candidate.type === REVIEW_ITEM_TYPE.assetPayment);
  return item && accountsRecord.value[item.suggestedAccountId];
});
const isLoan = computed(() => paymentAccount.value?.accountCategory === ACCOUNT_CATEGORIES.loan);
const leftToPay = computed(() => {
  if (!isLoan.value || !paymentAccount.value) return undefined;
  const { currentBalance, currencyCode } = paymentAccount.value;
  return t('review.payment.leftToPay', {
    amount: formatAmountByCurrencyCode({ amount: outstandingAmount({ balance: currentBalance }), currencyCode }),
  });
});
const paymentQuestion = computed(() =>
  t('review.payment.question', { name: getAccountName({ accountId: paymentAccount.value?.id }) }),
);

const overpay = ref<LoanPaymentOverpayDetails | null>(null);
const isOverpayOpen = ref(false);

const submit = async ({ confirmOverpay }: { confirmOverpay?: boolean } = {}) => {
  try {
    await save({ confirmOverpay });
    isOverpayOpen.value = false;
  } catch (error) {
    // `useReviewForm` already showed every other error.
    if (!isApiErrorWithCode(error, API_ERROR_CODES.loanPaymentOverpayConfirmationRequired)) return;
    overpay.value = error.data.details as unknown as LoanPaymentOverpayDetails;
    isOverpayOpen.value = true;
  }
};
</script>

<template>
  <ReviewPanel
    :is-overlay="isOverlay"
    :has-questions="questions.length > 0"
    :can-save="questions.some((question) => answers[question])"
    :is-busy="isBusy"
    @skip="skip"
    @save="submit()"
  >
    <template #record>
      <Button
        variant="ghost"
        class="h-auto min-w-0 flex-1 p-2"
        @click="emit('open', [entry.transaction, oppositeTx ?? undefined])"
      >
        <ReviewAccountRecord v-if="questions.includes('transfer')" :tx="entry.transaction" is-large />
        <ReviewEntryRecord v-else :entry="entry" is-large />
      </Button>
    </template>

    <ReviewQuestion
      v-if="questions.includes('transfer')"
      :type="REVIEW_ITEM_TYPE.transferMatch"
      :question="$t('review.transfer.question')"
      :hints="{ confirm: 'review.transfer.confirmHint', reject: 'review.transfer.rejectHint' }"
    >
      <ReviewVerdict
        v-model="answers.transfer"
        :label="$t('review.transfer.question')"
        :disabled="isBusy || oppositeTx === undefined"
      />
      <template #record>
        <div v-if="isOppositeError" class="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1">
          {{ $t('review.errors.otherSide') }}
          <Button variant="outline" size="xs" type="button" @click="refetchOpposite()">
            {{ $t('common.actions.retry') }}
          </Button>
        </div>
        <TransactionRecordSkeleton v-else-if="oppositeTx === undefined" class="h-10 flex-1" />
        <ReviewAccountRecord v-else :tx="oppositeTx ?? undefined">
          <template #meta>
            <span v-if="daysApart" class="text-warning-text font-medium">
              {{ $t('review.transfer.daysApart', { count: daysApart }, daysApart) }}
            </span>
          </template>
        </ReviewAccountRecord>
      </template>
    </ReviewQuestion>

    <ReviewQuestion
      v-if="questions.includes('payment')"
      :type="REVIEW_ITEM_TYPE.assetPayment"
      :question="paymentQuestion"
      :hints="{
        confirm: isLoan ? 'review.payment.confirmLoanHint' : 'review.payment.confirmAssetHint',
        reject: 'review.payment.rejectHint',
      }"
    >
      <ReviewVerdict v-model="answers.payment" :label="paymentQuestion" :disabled="isBusy || !paymentAccount" />
      <template v-if="leftToPay" #record>
        <span class="text-muted-foreground">{{ leftToPay }}</span>
      </template>
    </ReviewQuestion>

    <ReviewQuestion
      v-if="questions.includes('categoryId')"
      :type="REVIEW_ITEM_TYPE.uncategorized"
      :question="$t('review.categoryQuestion')"
    >
      <CategorySelectField
        :model-value="answers.categoryId ? findFormattedCategoryById(formattedCategories, answers.categoryId) : null"
        :values="formattedCategories"
        label-key="name"
        :disabled="isBusy"
        :placeholder="$t('review.category')"
        @update:model-value="(category) => (answers.categoryId = category?.id)"
      />
    </ReviewQuestion>

    <ReviewQuestion
      v-if="questions.includes('tagId')"
      :type="REVIEW_ITEM_TYPE.missingTags"
      :question="$t('review.tagQuestion')"
    >
      <SelectField
        :model-value="requiredTags.find((tag) => tag.id === answers.tagId) ?? null"
        :values="requiredTags"
        label-key="name"
        value-key="id"
        clearable
        :disabled="isBusy || !requiredTags.length"
        :placeholder="$t('review.tagPlaceholder')"
        :trigger-aria-label="$t('review.tagQuestion')"
        @update:model-value="(tag) => (answers.tagId = tag?.id)"
      >
        <template #trigger="{ item }"><ReviewTagOption :tag="item" /></template>
        <template #item="{ item }"><ReviewTagOption :tag="item" /></template>
      </SelectField>
    </ReviewQuestion>
  </ReviewPanel>

  <ResponsiveAlertDialog
    v-model:open="isOverpayOpen"
    :confirm-label="$t('loans.linkPayments.overpayConfirmButton')"
    :confirm-disabled="isBusy"
    @confirm="submit({ confirmOverpay: true })"
  >
    <template #title>{{ $t('loans.linkPayments.overpayTitle') }}</template>
    <template #description>
      <template v-if="overpay && paymentAccount">
        {{
          $t('loans.linkPayments.overpayDescription', {
            amount: formatAmountByCurrencyCode({
              amount: overpay.overpayBy,
              currencyCode: paymentAccount.currencyCode,
            }),
          })
        }}
      </template>
    </template>
  </ResponsiveAlertDialog>
</template>
