import { useResizeObserver } from '@vueuse/core';
import { type ComponentPublicInstance, type MaybeRefOrGetter, computed, ref, toValue, watch } from 'vue';

/**
 * Counts chips past the first line of their list, for a "+N", and narrows the list to the chips that
 * fit. The list must wrap, be clipped to one chip's height and have a bounded width; its direct
 * children are the chips.
 */
export function useFittingChips({ items }: { items: MaybeRefOrGetter<readonly unknown[]> }) {
  const listEl = ref<HTMLElement | null>(null);
  const visibleCount = ref(toValue(items).length);

  function measure() {
    const list = listEl.value;
    if (!list) return;
    list.style.maxWidth = '';

    const chips = Array.from(list.children).filter((child): child is HTMLElement => child instanceof HTMLElement);
    const [first] = chips;
    if (!first) return;
    const visible = chips.filter((chip) => chip.offsetTop === first.offsetTop);
    visibleCount.value = visible.length;

    const last = visible.at(-1);
    if (last && visible.length < chips.length) {
      // Offsets are rounded, so 1px of slack keeps the last chip from wrapping.
      list.style.maxWidth = `${last.offsetLeft - first.offsetLeft + last.offsetWidth + 1}px`;
    }
  }

  // A narrowed list doesn't grow with its row, so the elements around it are observed too.
  useResizeObserver(
    [listEl, () => listEl.value?.parentElement, () => listEl.value?.parentElement?.parentElement],
    measure,
  );
  watch(() => toValue(items), measure, { flush: 'post' });

  const setListRef = (el: Element | ComponentPublicInstance | null) => {
    listEl.value = el instanceof HTMLElement ? el : null;
  };
  const hiddenCount = computed(() => Math.max(0, toValue(items).length - visibleCount.value));

  return { setListRef, hiddenCount };
}
