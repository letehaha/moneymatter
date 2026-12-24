import type { UserSettingsSchema } from '@/api/user-settings';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { createSharedComposable } from '@vueuse/core';
import { computed, ref, shallowRef } from 'vue';

export type SidebarSettings = Pick<
  UserSettingsSchema,
  'sidebarNav' | 'sidebarNavLayout' | 'sidebarSections' | 'sidebarSectionsOrder'
>;

export const useSidebarEditor = createSharedComposable(() => {
  const isOpen = ref(false);
  const isSaving = ref(false);
  /** Unsaved arrangement the sidebar shows instead of the stored one. Kept out of the settings cache, which other settings writes send whole. */
  const preview = shallowRef<SidebarSettings | null>(null);

  const toggle = () => {
    if (!isSaving.value) isOpen.value = !isOpen.value;
  };

  return { isOpen, isSaving, preview, toggle };
});

/** The settings the sidebar renders: the unsaved arrangement while it is being edited, the stored one otherwise. */
export const useShownSidebarSettings = () => {
  const { data: userSettings } = useUserSettings();
  const { preview } = useSidebarEditor();

  return computed(() => preview.value ?? userSettings.value);
};
