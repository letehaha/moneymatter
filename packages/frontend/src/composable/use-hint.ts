import { useLocalStorage } from '@vueuse/core';
import { computed, type MaybeRefOrGetter, toValue } from 'vue';

const dismissedHints = useLocalStorage<string[]>('hints:dismissed', []);

/** A hint shows in full until dismissed, per device; callers keep a compact form for later. */
export const useHint = ({ id }: { id: MaybeRefOrGetter<string> }) => ({
  isNew: computed(() => !dismissedHints.value.includes(toValue(id))),
  dismiss: () => {
    const hintId = toValue(id);
    if (!dismissedHints.value.includes(hintId)) dismissedHints.value = [...dismissedHints.value, hintId];
  },
});
