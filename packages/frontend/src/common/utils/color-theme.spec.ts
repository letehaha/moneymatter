import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const IN_SEASON = new Date(2026, 11, 20);
const OFF_SEASON = new Date(2026, 5, 20);

const loadModules = async ({ date, holidayModeEnabled }: { date: Date; holidayModeEnabled: boolean }) => {
  vi.setSystemTime(date);
  localStorage.setItem('preferred-theme', 'light');
  localStorage.setItem('holiday-mode:enabled', String(holidayModeEnabled));
  vi.resetModules();

  const colorTheme = await import('./color-theme');
  const holidayMode = await import('@/composable/global-state/holiday-mode');
  colorTheme.identifyCurrentTheme();
  return { ...colorTheme, ...holidayMode };
};

const isDarkApplied = () => document.documentElement.classList.contains('dark');

describe('color theme in holiday mode', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('forces dark while on, keeps the saved preference and restores it when off', async () => {
    const { isHolidayModeEnabled, themePreference } = await loadModules({ date: IN_SEASON, holidayModeEnabled: false });
    expect(isDarkApplied()).toBe(false);

    isHolidayModeEnabled.value = true;
    expect(isDarkApplied()).toBe(true);
    expect(themePreference.value).toBe('light');
    expect(localStorage.getItem('preferred-theme')).toBe('light');

    isHolidayModeEnabled.value = false;
    expect(isDarkApplied()).toBe(false);
  });

  it('starts dark when the mode was left on, and picking a light theme ends the mode', async () => {
    const { isHolidayModeEnabled, setThemePreference, ThemePreference } = await loadModules({
      date: IN_SEASON,
      holidayModeEnabled: true,
    });
    expect(isDarkApplied()).toBe(true);

    setThemePreference(ThemePreference.dark);
    expect(isHolidayModeEnabled.value).toBe(true);

    setThemePreference(ThemePreference.light);
    expect(isHolidayModeEnabled.value).toBe(false);
    expect(isDarkApplied()).toBe(false);
  });

  it('ignores a leftover enabled flag outside the season', async () => {
    await loadModules({ date: OFF_SEASON, holidayModeEnabled: true });
    expect(isDarkApplied()).toBe(false);
  });
});
