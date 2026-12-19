import { isHolidayModeActive, isHolidayModeEnabled } from '@/composable/global-state/holiday-mode';
import type { ColorThemeSettings } from '@bt/shared/types';
import { computed, readonly, ref, watch } from 'vue';

import { buildColorThemeCss, parseColorThemeSettings } from './theme-palette';

const THEME_LS_KEY = 'preferred-theme';
const COLOR_THEME_LS_KEY = 'color-theme';
const COLOR_THEME_STYLE_ID = 'color-theme-vars';

export enum Themes {
  dark = 'dark',
  light = 'light',
}

export enum ThemePreference {
  light = 'light',
  dark = 'dark',
  system = 'system',
}

const _currentTheme = ref<Themes>(Themes.dark);
const _themePreference = ref<ThemePreference>(ThemePreference.system);

const appliedColorThemeCss = ref('');

export const currentTheme = readonly(_currentTheme);
export const themePreference = readonly(_themePreference);
/** Changes on a mode flip and on a color theme change: what charts re-read their colors on. */
export const themeSignature = computed(() => `${_currentTheme.value}|${appliedColorThemeCss.value}`);

const darkMediaQuery: MediaQueryList | null =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

const systemPrefersDark = (): boolean => darkMediaQuery?.matches ?? false;

const resolvePreference = (pref: ThemePreference): Themes => {
  if (pref === ThemePreference.system) {
    return systemPrefersDark() ? Themes.dark : Themes.light;
  }
  return pref === ThemePreference.dark ? Themes.dark : Themes.light;
};

const resolveTheme = (pref: ThemePreference): Themes =>
  isHolidayModeActive.value ? Themes.dark : resolvePreference(pref);

const applyTheme = (theme: Themes) => {
  _currentTheme.value = theme;
  document.documentElement.classList.remove(Themes.dark, Themes.light);
  document.documentElement.classList.add(theme);
};

const isValidPreference = (value: string | null): value is ThemePreference =>
  value !== null && Object.values(ThemePreference).includes(value as ThemePreference);

const readStoredPreference = (): string | null => {
  try {
    return localStorage.getItem(THEME_LS_KEY);
  } catch (error) {
    console.warn('[color-theme] Failed to read stored theme preference:', error);
    return null;
  }
};

const writeStoredPreference = (pref: ThemePreference): void => {
  try {
    localStorage.setItem(THEME_LS_KEY, pref);
  } catch (error) {
    console.warn('[color-theme] Failed to persist theme preference:', error);
  }
};

const applyColorThemeCss = ({ css }: { css: string }) => {
  if (css === appliedColorThemeCss.value) return;
  let style = document.getElementById(COLOR_THEME_STYLE_ID);
  if (!style) {
    style = document.createElement('style');
    style.id = COLOR_THEME_STYLE_ID;
    document.head.appendChild(style);
  }
  style.textContent = css;
  appliedColorThemeCss.value = css;
};

/** Applies the account's color theme and caches it so the next load paints it before settings arrive. */
export const applyColorTheme = ({ settings: raw }: { settings: ColorThemeSettings | undefined }) => {
  const settings = parseColorThemeSettings({ value: raw });
  applyColorThemeCss({ css: buildColorThemeCss({ settings }) });
  try {
    if (settings) localStorage.setItem(COLOR_THEME_LS_KEY, JSON.stringify(settings));
    else localStorage.removeItem(COLOR_THEME_LS_KEY);
  } catch (error) {
    console.warn('[color-theme] Failed to persist color theme:', error);
  }
};

const readCachedColorTheme = (): ColorThemeSettings | undefined => {
  try {
    const raw = localStorage.getItem(COLOR_THEME_LS_KEY);
    return raw ? parseColorThemeSettings({ value: JSON.parse(raw) }) : undefined;
  } catch {
    return undefined;
  }
};

export const setThemePreference = (pref: ThemePreference) => {
  _themePreference.value = pref;
  writeStoredPreference(pref);
  // Holiday mode forces dark, so picking a light theme would otherwise do nothing.
  if (resolvePreference(pref) === Themes.light) isHolidayModeEnabled.value = false;
  applyTheme(resolveTheme(pref));
};

const onSystemPreferenceChange = () => {
  if (_themePreference.value === ThemePreference.system) {
    applyTheme(resolveTheme(ThemePreference.system));
  }
};

watch(isHolidayModeActive, () => applyTheme(resolveTheme(_themePreference.value)), { flush: 'sync' });

let systemListenerAttached = false;

export const identifyCurrentTheme = () => {
  const stored = readStoredPreference();
  if (stored !== null && !isValidPreference(stored)) {
    console.warn(`[color-theme] Ignoring invalid stored preference: ${stored}`);
  }
  const pref = isValidPreference(stored) ? stored : ThemePreference.system;
  _themePreference.value = pref;
  applyTheme(resolveTheme(pref));
  applyColorThemeCss({ css: buildColorThemeCss({ settings: readCachedColorTheme() }) });

  if (darkMediaQuery && !systemListenerAttached) {
    darkMediaQuery.addEventListener('change', onSystemPreferenceChange);
    systemListenerAttached = true;
  }
};
