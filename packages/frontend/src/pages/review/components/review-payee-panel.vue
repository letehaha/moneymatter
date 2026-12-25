<script setup lang="ts">
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import CategorySelectField from '@/components/fields/category-select-field.vue';
import { Button } from '@/components/lib/ui/button';
import { useNotificationCenter } from '@/components/notification-center';
import { ROUTES_NAMES } from '@/routes/constants';
import { useCategoriesStore } from '@/stores';
import { findFormattedCategoryById } from '@/stores/categories/helpers/format-categories.helper';
import { REVIEW_ITEM_TYPE, type ReviewEntry } from '@bt/shared/types';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';

import { useReviewForm } from '../use-review-form';
import ReviewEntryRecord from './review-entry-record.vue';
import ReviewPanel from './review-panel.vue';
import ReviewQuestion from './review-question.vue';
import ReviewVerdict from './review-verdict.vue';

const props = defineProps<{
  entry: Extract<ReviewEntry, { kind: 'payee' }>;
  isOverlay: boolean;
}>();

const { t } = useI18n();
const { addSuccessNotification } = useNotificationCenter();
const { formattedCategories } = storeToRefs(useCategoriesStore());

const { answers, isBusy, skip, save } = useReviewForm({ entry: () => props.entry });
const isRejected = computed(() => answers.value.payee === 'reject');
const categoryId = computed(() => answers.value.categoryId ?? props.entry.payee.defaultCategoryId);

const isDeleteOpen = ref(false);
const submit = async () => {
  const { payee } = answers.value;
  try {
    await save();
  } catch {
    // `useReviewForm` already showed the error.
    return;
  }
  isDeleteOpen.value = false;
  if (payee === 'reject') addSuccessNotification(t('payees.toasts.deletedAndIgnored'));
  // The item stays in the list, so nothing else tells that the category was saved.
  if (!payee) addSuccessNotification(t('payees.toasts.updated'));
};
</script>

<template>
  <ReviewPanel
    :is-overlay="isOverlay"
    has-questions
    :can-save="!!(answers.payee || answers.categoryId)"
    :is-busy="isBusy"
    @skip="skip"
    @save="isRejected ? (isDeleteOpen = true) : submit()"
  >
    <template #record>
      <Button as-child variant="ghost" class="h-auto min-w-0 flex-1 p-2">
        <RouterLink :to="{ name: ROUTES_NAMES.settingsPayeeDetail, params: { id: entry.payee.id } }">
          <ReviewEntryRecord :entry="entry" is-large />
        </RouterLink>
      </Button>
    </template>

    <ReviewQuestion
      :type="REVIEW_ITEM_TYPE.newPayee"
      :question="$t('review.payee.question')"
      :hints="{ confirm: 'review.payee.confirmHint', reject: 'review.payee.rejectHint' }"
    >
      <ReviewVerdict v-model="answers.payee" :label="$t('review.payee.question')" :disabled="isBusy" />
    </ReviewQuestion>
    <ReviewQuestion :type="REVIEW_ITEM_TYPE.uncategorized" :question="$t('review.payee.categoryQuestion')">
      <CategorySelectField
        :model-value="categoryId ? findFormattedCategoryById(formattedCategories, categoryId) : null"
        :values="formattedCategories"
        label-key="name"
        :clearable="false"
        :disabled="isBusy || isRejected"
        :placeholder="$t('review.category')"
        @update:model-value="(category) => (answers.categoryId = category?.id)"
      />
    </ReviewQuestion>
  </ReviewPanel>

  <ResponsiveAlertDialog
    v-model:open="isDeleteOpen"
    :confirm-label="$t('payees.actions.deleteAndIgnore')"
    confirm-variant="destructive"
    :confirm-disabled="isBusy"
    @confirm="submit"
  >
    <template #title>{{ $t('payees.detail.deleteAndIgnoreTitle') }}</template>
    <template #description>{{ $t('payees.detail.deleteAndIgnoreDescription') }}</template>
  </ResponsiveAlertDialog>
</template>
