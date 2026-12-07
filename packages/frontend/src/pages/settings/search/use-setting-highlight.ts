import { nextTick, onBeforeUnmount, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { SETTING_QUERY_PARAM } from './use-settings-search';

/** Rows render after their data loads, so keep looking for a while before giving up. */
const FIND_TIMEOUT_MS = 10000;

/**
 * Scrolls to the element whose `data-setting-id` is in the `setting` query param, highlights it
 * for a moment and drops the param, so a reload or back navigation does not flash it again.
 */
export const useSettingHighlight = () => {
  const route = useRoute();
  const router = useRouter();
  let frame = 0;

  // The layout resets its scroll on every URL change, so the param goes first and the scroll after.
  const dropParam = async () => {
    const { [SETTING_QUERY_PARAM]: _dropped, ...query } = route.query;
    await router.replace({ query });
    await nextTick();
  };

  const reveal = async ({ element }: { element: HTMLElement }) => {
    await dropParam();
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });

    // Re-adding the attribute after a reflow restarts the animation when the same row is opened again.
    delete element.dataset.searchHighlight;
    void element.offsetWidth;
    element.dataset.searchHighlight = '';
    // animationend bubbles, so a child's animation must not end the highlight early.
    const onEnd = (event: AnimationEvent) => {
      if (event.target !== element) return;
      delete element.dataset.searchHighlight;
      element.removeEventListener('animationend', onEnd);
    };
    element.addEventListener('animationend', onEnd);
  };

  watch(
    () => route.query[SETTING_QUERY_PARAM],
    (settingId) => {
      cancelAnimationFrame(frame);
      if (typeof settingId !== 'string' || !settingId) return;

      const startedAt = performance.now();
      const find = () => {
        const element = document.querySelector<HTMLElement>(`[data-setting-id="${CSS.escape(settingId)}"]`);
        // Hidden ancestors (v-show while search results are up) report no boxes.
        if (element?.getClientRects().length) {
          reveal({ element });
        } else if (performance.now() - startedAt < FIND_TIMEOUT_MS) {
          frame = requestAnimationFrame(find);
        } else {
          dropParam();
        }
      };
      frame = requestAnimationFrame(find);
    },
    { immediate: true },
  );

  onBeforeUnmount(() => cancelAnimationFrame(frame));
};
