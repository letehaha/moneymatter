import { notifyMutationError } from '@/composable/data-queries/use-invalidating-mutation';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { useTagsStore } from '@/stores';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';

/** Ids of deleted tags stay in the settings, so they are left out here. */
export const useRequiredReviewTags = () => {
  const { data: userSettings } = useUserSettings();
  const tagsStore = useTagsStore();
  const { tagsMap } = storeToRefs(tagsStore);
  if (!tagsStore.isFetched && !tagsStore.isLoading) {
    tagsStore.loadTags().catch((error) => notifyMutationError({ error, fallbackKey: 'errors.api.unexpectedError' }));
  }

  return computed(() => (userSettings.value?.review?.requiredTagIds ?? []).flatMap((id) => tagsMap.value[id] ?? []));
};
