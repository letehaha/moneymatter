import { createSharedComposable, useLocalStorage } from '@vueuse/core';

export const useSidebarNavCollapse = createSharedComposable(() => {
  const openSection = useLocalStorage<string | null>('sidebar:nav-open-section', null);

  return {
    isSectionOpen: ({ id }: { id: string }) => openSection.value === id,
    setSectionOpen: ({ id, open }: { id: string; open: boolean }) => {
      if (open) openSection.value = id;
      else if (openSection.value === id) openSection.value = null;
    },
    collapseAll: () => {
      openSection.value = null;
    },
  };
});
