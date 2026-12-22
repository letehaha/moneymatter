import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type EffectScope, effectScope } from 'vue';

import { useIosRotationOffsetReset } from './use-ios-rotation-offset-reset';

const detection = vi.hoisted(() => ({ isIOS: true, isPWA: true }));
vi.mock('@/composable/detect-safari', () => ({ useSafariDetection: () => detection }));

const STATUS_BAR_HEIGHT = 59;
const PORTRAIT_HEIGHT = 793;

describe('useIosRotationOffsetReset', () => {
  let bodyTop = 0;
  let visualViewport: EventTarget & { height: number };
  let scrollTo: ReturnType<typeof vi.fn>;
  let scope: EffectScope;

  const start = () => scope.run(() => useIosRotationOffsetReset());

  beforeEach(() => {
    vi.useFakeTimers();
    scope = effectScope();
    Object.assign(detection, { isIOS: true, isPWA: true });
    bodyTop = 0;
    visualViewport = Object.assign(new EventTarget(), { height: PORTRAIT_HEIGHT });
    scrollTo = vi.fn(() => {
      bodyTop = 0;
    });
    vi.stubGlobal('visualViewport', visualViewport);
    vi.stubGlobal('innerHeight', PORTRAIT_HEIGHT);
    vi.stubGlobal('scrollTo', scrollTo);
    vi.spyOn(document.body, 'getBoundingClientRect').mockImplementation(() => ({ top: bodyTop }) as DOMRect);
  });

  afterEach(() => {
    scope.stop();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each(['resize', 'orientationchange'])('scrolls a shifted page back on window %s', (event) => {
    start();
    bodyTop = -STATUS_BAR_HEIGHT;

    window.dispatchEvent(new Event(event));

    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0);
  });

  it('catches a shift that lands after the rotation event', () => {
    start();

    window.dispatchEvent(new Event('orientationchange'));
    expect(scrollTo).not.toHaveBeenCalled();

    bodyTop = -STATUS_BAR_HEIGHT;
    vi.advanceTimersByTime(200);
    expect(scrollTo).toHaveBeenCalledTimes(1);

    bodyTop = -STATUS_BAR_HEIGHT;
    vi.runAllTimers();
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it('leaves an unshifted page alone', () => {
    start();

    window.dispatchEvent(new Event('resize'));
    vi.runAllTimers();

    expect(scrollTo).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'full keyboard', coveredHeight: 336, isFieldFocused: false },
    { name: 'accessory bar under a focused field', coveredHeight: 50, isFieldFocused: true },
  ])('waits for the keyboard to close: $name', ({ coveredHeight, isFieldFocused }) => {
    start();
    if (isFieldFocused) document.body.appendChild(document.createElement('input')).focus();
    bodyTop = -STATUS_BAR_HEIGHT;
    visualViewport.height = PORTRAIT_HEIGHT - coveredHeight;

    visualViewport.dispatchEvent(new Event('resize'));
    vi.runAllTimers();
    expect(scrollTo).not.toHaveBeenCalled();

    visualViewport.height = PORTRAIT_HEIGHT;
    visualViewport.dispatchEvent(new Event('resize'));
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0);
  });

  it.each([
    { isIOS: true, isPWA: false },
    { isIOS: false, isPWA: true },
  ])('does nothing outside an installed iOS app: %o', (environment) => {
    Object.assign(detection, environment);
    start();
    bodyTop = -STATUS_BAR_HEIGHT;

    window.dispatchEvent(new Event('resize'));
    vi.runAllTimers();

    expect(scrollTo).not.toHaveBeenCalled();
  });
});
