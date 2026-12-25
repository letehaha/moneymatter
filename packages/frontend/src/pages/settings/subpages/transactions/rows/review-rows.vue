<template>
  <SettingRow
    v-for="toggle in QUESTION_TOGGLES"
    :key="toggle.key"
    :setting-id="toggle.settingId"
    :label-id="`${toggle.settingId}-label`"
    :label="$t(`settings.general.review.${toggle.key}.label`)"
    :description="$t(`settings.general.review.${toggle.key}.description`)"
  >
    <Switch
      :model-value="userSettings?.review?.[toggle.key] ?? REVIEW_SETTINGS_DEFAULTS[toggle.key]"
      :aria-labelledby="`${toggle.settingId}-label`"
      :disabled="isPatching || !userSettings"
      @update:model-value="(value) => patchReview({ [toggle.key]: value })"
    />
  </SettingRow>

  <SettingRow
    setting-id="review-required-tags"
    label-id="review-required-tags-label"
    :label="$t('settings.general.review.requiredTags.label')"
    :description="$t('settings.general.review.requiredTags.description')"
  >
    <div class="w-64 shrink-0" role="group" aria-labelledby="review-required-tags-label">
      <TagSelectField
        :model-value="requiredTags.map((tag) => tag.id)"
        :placeholder="$t('settings.general.review.requiredTags.placeholder')"
        :disabled="isPatching || !userSettings || !tagsStore.isFetched"
        @update:model-value="(ids) => setRequiredTags({ ids })"
      />
    </div>
  </SettingRow>

  <SettingRow
    setting-id="review-check-all"
    label-id="review-check-all-label"
    :label="$t('settings.general.review.checkAll.label')"
    :description="$t('settings.general.review.checkAll.description')"
  />
  <SettingRow
    v-for="toggle in SOURCE_TOGGLES"
    :key="toggle.key"
    :setting-id="toggle.settingId"
    :label-id="`${toggle.settingId}-label`"
    class="pl-8"
    :label="$t(`settings.general.review.${toggle.key}.label`)"
  >
    <Switch
      :model-value="userSettings?.review?.[toggle.key] ?? REVIEW_SETTINGS_DEFAULTS[toggle.key]"
      :aria-labelledby="`review-check-all-label ${toggle.settingId}-label`"
      :disabled="isPatching || !userSettings"
      @update:model-value="(value) => patchReview({ [toggle.key]: value })"
    />
  </SettingRow>
</template>

<script setup lang="ts">
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import TagSelectField from '@/components/fields/tag-select-field.vue';
import { Switch } from '@/components/lib/ui/switch';
import { useNotificationCenter } from '@/components/notification-center';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { useRequiredReviewTags } from '@/composable/use-required-review-tags';
import SettingRow from '@/pages/settings/components/setting-row.vue';
import { useTagsStore } from '@/stores';
import { REVIEW_MAX_REQUIRED_TAGS, REVIEW_SETTINGS_DEFAULTS, type ReviewSettings } from '@bt/shared/types';
import { useQueryClient } from '@tanstack/vue-query';
import { useI18n } from 'vue-i18n';

const QUESTION_TOGGLES = [
  { key: 'uncategorized', settingId: 'review-uncategorized' },
  { key: 'newPayees', settingId: 'review-new-payees' },
  { key: 'transfers', settingId: 'review-transfers' },
  { key: 'assetPayments', settingId: 'review-asset-payments' },
] as const;
const SOURCE_TOGGLES = [
  { key: 'checkBankSync', settingId: 'review-check-bank-sync' },
  { key: 'checkImports', settingId: 'review-check-imports' },
  { key: 'checkMcp', settingId: 'review-check-mcp' },
] as const;

const { t } = useI18n();
const queryClient = useQueryClient();
const { addErrorNotification, addSuccessNotification } = useNotificationCenter();
const { data: userSettings, patchAsync, isPatching } = useUserSettings();
const tagsStore = useTagsStore();
const requiredTags = useRequiredReviewTags();

const patchReview = async (review: ReviewSettings) => {
  try {
    await patchAsync({ review });
  } catch {
    // `useUserSettings` already showed the error.
    return;
  }
  addSuccessNotification(t('settings.general.review.successNotification'));
  void queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.review });
};

const setRequiredTags = ({ ids }: { ids: string[] }) => {
  if (ids.length <= REVIEW_MAX_REQUIRED_TAGS) return patchReview({ requiredTagIds: ids });
  addErrorNotification(t('settings.general.review.requiredTags.tooMany', { count: REVIEW_MAX_REQUIRED_TAGS }));
};
</script>
