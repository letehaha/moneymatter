import { isEditableTarget } from '@/common/utils/clipboard-images';
import { useSafariDetection } from '@/composable/detect-safari';
import { useEventListener, useTimeoutFn } from '@vueuse/core';

const KEYBOARD_MIN_HEIGHT = 150;

const resetShiftedPage = () => {
  // iOS shifts the page on purpose to keep a focused field above the keyboard. A small keyboard or
  // accessory bar takes under 150px, and a field can stay focused after the keyboard closes.
  const coveredHeight = window.innerHeight - (window.visualViewport?.height ?? window.innerHeight);
  const isEditing = isEditableTarget({ target: document.activeElement });
  if (coveredHeight > (isEditing ? 1 : KEYBOARD_MIN_HEIGHT)) return;

  // Never check window.scrollY here: iOS reports 0 while the page is shifted.
  if (document.body.getBoundingClientRect().top > -1) return;

  window.scrollTo(0, 0);
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
};

/**
 * Rotating an installed iOS app to landscape and back leaves the page shifted up by the
 * status bar height, with the header under the Dynamic Island. Scrolls it back.
 */
export const useIosRotationOffsetReset = () => {
  const { isIOS, isPWA } = useSafariDetection();
  if (!isIOS || !isPWA) return;

  // The shift can land several frames after the rotation events.
  const { start: startEarlyRecheck } = useTimeoutFn(resetShiftedPage, 150, { immediate: false });
  const { start: startLateRecheck } = useTimeoutFn(resetShiftedPage, 600, { immediate: false });

  const scheduleReset = () => {
    resetShiftedPage();
    startEarlyRecheck();
    startLateRecheck();
  };

  useEventListener(window, ['resize', 'orientationchange'], scheduleReset);
  useEventListener(window.visualViewport, 'resize', scheduleReset);
};
