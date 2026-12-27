<template>
  <SettingsSection>
    <SettingRow
      :label="$t('settings.categories.defaultCategory.label')"
      :description="$t('settings.categories.defaultCategory.description')"
    >
      <div class="w-64 max-w-full">
        <CategorySelectField
          :key="fieldKey"
          :model-value="selectedCategory"
          :values="formattedCategories"
          label-key="name"
          :clearable="false"
          :disabled="isSaving"
          :placeholder="$t('settings.categories.defaultCategory.placeholder')"
          @update:model-value="save"
        />
      </div>
    </SettingRow>
  </SettingsSection>
</template>

<script setup lang="ts">
import { type FormattedCategory } from '@/common/types';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import CategorySelectField from '@/components/fields/category-select-field.vue';
import { useNotificationCenter } from '@/components/notification-center';
import { isSubscriptionChangeQuery } from '@/composable/data-queries/subscriptions';
import { notifyMutationError } from '@/composable/data-queries/use-invalidating-mutation';
import { ApiErrorResponseError } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import SettingRow from '@/pages/settings/components/setting-row.vue';
import SettingsSection from '@/pages/settings/components/settings-section.vue';
import { useCategoriesStore, useUserStore } from '@/stores';
import { findFormattedCategoryById } from '@/stores/categories/helpers';
import { type RecordId } from '@bt/shared/types';
import { useQueryClient } from '@tanstack/vue-query';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

const { t } = useI18n();
const queryClient = useQueryClient();
const { addSuccessNotification } = useNotificationCenter();
const userStore = useUserStore();
const { user } = storeToRefs(userStore);
const { formattedCategories } = storeToRefs(useCategoriesStore());

const isSaving = ref(false);
// Remounts the field after a failed save so it shows the stored category again.
const fieldKey = ref(0);
const selectedCategory = computed(() =>
  user.value?.defaultCategoryId
    ? findFormattedCategoryById(formattedCategories.value, user.value.defaultCategoryId)
    : null,
);

const save = async (category: FormattedCategory | null) => {
  if (!category || category.id === user.value?.defaultCategoryId) return;
  isSaving.value = true;
  try {
    await userStore.setDefaultCategory({ categoryId: category.id as RecordId });
    // Loans, and their projected payments, use the effective default category.
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.loansList });
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.loanDetail });
    queryClient.invalidateQueries({ predicate: isSubscriptionChangeQuery });
    addSuccessNotification(t('settings.categories.defaultCategory.saveSuccess'));
  } catch (error) {
    fieldKey.value += 1;
    notifyMutationError({ error, fallbackKey: 'settings.categories.defaultCategory.saveError' });
    if (!(error instanceof ApiErrorResponseError)) {
      captureException({ error, context: { source: 'defaultCategorySection' } });
    }
  } finally {
    isSaving.value = false;
  }
};
</script>
