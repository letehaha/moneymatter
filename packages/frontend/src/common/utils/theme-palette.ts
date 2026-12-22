import {
  COLOR_THEME_BACKGROUNDS,
  COLOR_THEME_HEX_PATTERN,
  COLOR_THEME_IDS,
  COLOR_THEME_STRENGTHS,
  type ColorThemeId,
  type ColorThemePreset,
  type ColorThemeSettings,
  type ColorThemeStrength,
  type CustomColorTheme,
  DEFAULT_COLOR_THEME,
} from '@bt/shared/types';
import { clamp } from 'lodash-es';

import type { Themes } from './color-theme';

interface Oklch {
  l: number;
  c: number;
  h: number;
}

type ThemeVars = Record<string, string>;
export type ThemeMode = `${Themes}`;

export const THEME_PRESETS: Record<ColorThemePreset, CustomColorTheme> = {
  violet: { accent: '#7355be', darkAccent: '#8264cd', background: 'plain', strength: 'subtle' },
  midnight: { accent: '#2456b8', darkAccent: '#3d6fd6', background: 'plain', strength: 'subtle' },
  iris: { accent: '#4f46e5', darkAccent: '#6366f1', background: 'cool', strength: 'subtle' },
  ink: { accent: '#1c1c22', darkAccent: '#e4e4e9', background: 'plain', strength: 'subtle' },
  slate: { accent: '#3e5f8a', darkAccent: '#5b7eaa', background: 'cool', strength: 'medium' },
  teal: { accent: '#0f766e', darkAccent: '#14857b', background: 'warm', strength: 'subtle' },
  sunset: { accent: '#e0603a', darkAccent: '#f4845f', background: 'warm', strength: 'subtle' },
  ruby: { accent: '#c0264b', darkAccent: '#e8506f', background: 'plain', strength: 'subtle' },
  amber: { accent: '#f5b000', darkAccent: '#f5bd30', background: 'warm', strength: 'subtle' },
};

/** Accents offered when building a custom theme, light and dark versions. */
export const CUSTOM_ACCENT_SWATCHES: { light: string; dark: string }[] = [
  { light: '#3b3fce', dark: '#7c8cf8' },
  { light: '#7139c4', dark: '#a98bf5' },
  { light: '#8e4a6e', dark: '#eba4c8' },
  { light: '#a3246b', dark: '#ec6aab' },
  { light: '#2a6f6a', dark: '#5fb8b0' },
  { light: '#2563c4', dark: '#6ea2f5' },
  { light: '#45464f', dark: '#c4c5ce' },
];

type Rgb = [number, number, number];

const DARK_FOREGROUND: Rgb = [23, 21, 31];
const LIGHT_FOREGROUND: Rgb = [255, 255, 255];
const GAMUT_SEARCH_STEPS = 16;
/** Text on a light page stays at or below this lightness to keep contrast. */
const LIGHT_MODE_TEXT_MAX_LIGHTNESS = 0.5;
/** Text and icons on a dark page start at this lightness. */
const DARK_MODE_TEXT_MIN_LIGHTNESS = 0.74;
const AUTO_DARK_LIGHTNESS = { lift: 0.06, min: 0.55, max: 0.8 };

const BACKGROUND_HUES = { warm: 75, cool: 255 } as const;
const BACKGROUND_CHROMA: Record<ColorThemeStrength, number> = { subtle: 0.007, medium: 0.014, strong: 0.026 };

const srgbToLinear = ({ channel }: { channel: number }) => {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
};

export const hexToOklch = ({ hex }: { hex: string }): Oklch | null => {
  if (!COLOR_THEME_HEX_PATTERN.test(hex)) return null;
  const value = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff].map((channel) =>
    srgbToLinear({ channel }),
  ) as Rgb;

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const hue = (Math.atan2(bb, a) * 180) / Math.PI;

  return { l: lightness, c: Math.hypot(a, bb), h: hue < 0 ? hue + 360 : hue };
};

const oklchToLinearRgb = ({ color }: { color: Oklch }): Rgb => {
  const hue = (color.h * Math.PI) / 180;
  const a = color.c * Math.cos(hue);
  const b = color.c * Math.sin(hue);
  const l = (color.l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (color.l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (color.l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
};

const isInGamut = ({ linear }: { linear: Rgb }) => linear.every((channel) => channel >= -1e-4 && channel <= 1 + 1e-4);

/** sRGB 0–255; an out-of-gamut color loses chroma until it fits, keeping its lightness and hue. */
const oklchToRgb = ({ color }: { color: Oklch }): Rgb => {
  let linear = oklchToLinearRgb({ color });
  if (!isInGamut({ linear })) {
    let [low, high] = [0, color.c];
    for (let step = 0; step < GAMUT_SEARCH_STEPS; step++) {
      const mid = (low + high) / 2;
      if (isInGamut({ linear: oklchToLinearRgb({ color: { ...color, c: mid } }) })) low = mid;
      else high = mid;
    }
    linear = oklchToLinearRgb({ color: { ...color, c: low } });
  }
  return linear.map((channel) => {
    const value = clamp(channel, 0, 1);
    const srgb = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
    return Math.round(srgb * 255);
  }) as Rgb;
};

const relativeLuminance = ({ rgb }: { rgb: Rgb }) => {
  const [r, g, b] = rgb.map((channel) => srgbToLinear({ channel })) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contrastRatio = ({ first, second }: { first: Rgb; second: Rgb }) => {
  const a = relativeLuminance({ rgb: first });
  const b = relativeLuminance({ rgb: second });
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

const rgbCss = ({ rgb, alpha }: { rgb: Rgb; alpha?: number }) =>
  alpha === undefined ? `rgb(${rgb.join(', ')})` : `rgb(${rgb.join(' ')} / ${alpha})`;

const toCss = ({ color, alpha }: { color: Oklch; alpha?: number }) => rgbCss({ rgb: oklchToRgb({ color }), alpha });

/** Whichever label, white or near-black, contrasts more with the fill. */
const foregroundFor = ({ fill }: { fill: Oklch }): Rgb => {
  const rgb = oklchToRgb({ color: fill });
  return contrastRatio({ first: rgb, second: LIGHT_FOREGROUND }) >=
    contrastRatio({ first: rgb, second: DARK_FOREGROUND })
    ? LIGHT_FOREGROUND
    : DARK_FOREGROUND;
};

export const resolveDarkAccent = ({ theme }: { theme: CustomColorTheme }): Oklch => {
  const explicit = theme.darkAccent ? hexToOklch({ hex: theme.darkAccent }) : null;
  if (explicit) return explicit;
  const accent = hexToOklch({ hex: theme.accent })!;
  return { ...accent, l: clamp(accent.l + AUTO_DARK_LIGHTNESS.lift, AUTO_DARK_LIGHTNESS.min, AUTO_DARK_LIGHTNESS.max) };
};

/** The accent a theme's dot shows in a picker. */
export const themeSwatch = ({ theme, mode }: { theme: CustomColorTheme; mode: ThemeMode }) =>
  mode === 'light' ? theme.accent : toCss({ color: resolveDarkAccent({ theme }) });

const surfaceVars = ({ theme, mode }: { theme: CustomColorTheme; mode: ThemeMode }): ThemeVars => {
  if (theme.background === 'plain') return {};
  const accent = hexToOklch({ hex: theme.accent })!;
  const strength = BACKGROUND_CHROMA[theme.strength];
  const chroma = theme.background === 'accent' ? Math.min(strength, accent.c) : strength;
  const hue = theme.background === 'accent' ? accent.h : BACKGROUND_HUES[theme.background];
  const tone = ({ lightness, scale = 1 }: { lightness: number; scale?: number }) =>
    toCss({ color: { l: lightness, c: chroma * scale, h: hue } });

  if (mode === 'light') {
    const surface = tone({ lightness: 0.997, scale: 0.4 });
    return {
      '--background': tone({ lightness: 0.983 }),
      '--card': surface,
      '--dialog': surface,
      '--popover': surface,
      '--input-background': surface,
      '--card-tooltip': surface,
      '--muted': tone({ lightness: 0.953, scale: 1.1 }),
      '--secondary': tone({ lightness: 0.953, scale: 1.1 }),
      '--accent': tone({ lightness: 0.94, scale: 1.1 }),
      '--secondary-hover': tone({ lightness: 0.93, scale: 1.2 }),
      '--field-well-background': tone({ lightness: 0.965 }),
      '--border': tone({ lightness: 0.915, scale: 1.3 }),
      '--muted-foreground': tone({ lightness: 0.5, scale: 1.5 }),
    };
  }

  const background = tone({ lightness: 0.15, scale: 0.8 });
  return {
    '--background': background,
    '--input-background': background,
    '--card': tone({ lightness: 0.205, scale: 0.8 }),
    '--dialog': tone({ lightness: 0.18, scale: 0.8 }),
    '--popover': tone({ lightness: 0.195, scale: 0.8 }),
    '--card-tooltip': tone({ lightness: 0.17, scale: 0.8 }),
    '--muted': tone({ lightness: 0.255 }),
    '--secondary': tone({ lightness: 0.265 }),
    '--accent': tone({ lightness: 0.26 }),
    '--secondary-hover': tone({ lightness: 0.29 }),
    '--border': tone({ lightness: 0.275 }),
    '--muted-foreground': tone({ lightness: 0.72 }),
  };
};

/** Every CSS variable a theme sets in one mode; the rest come from `global.css`. */
export const buildThemeVars = ({ theme, mode }: { theme: CustomColorTheme; mode: ThemeMode }): ThemeVars => {
  if (mode === 'light') {
    const accent = hexToOklch({ hex: theme.accent })!;
    return {
      '--primary': toCss({ color: accent }),
      '--primary-foreground': rgbCss({ rgb: foregroundFor({ fill: accent }) }),
      '--primary-text': toCss({ color: { ...accent, l: Math.min(accent.l, LIGHT_MODE_TEXT_MAX_LIGHTNESS) } }),
      '--ring': toCss({ color: accent, alpha: 0.6 }),
      ...surfaceVars({ theme, mode }),
    };
  }

  const accent = resolveDarkAccent({ theme });
  return {
    '--primary': toCss({ color: accent }),
    '--primary-foreground': rgbCss({ rgb: foregroundFor({ fill: accent }) }),
    '--primary-text': toCss({ color: { ...accent, l: Math.max(accent.l, DARK_MODE_TEXT_MIN_LIGHTNESS) } }),
    '--ring': toCss({ color: accent }),
    ...surfaceVars({ theme, mode }),
  };
};

/** `null` for the default theme, whose colors are `global.css` itself. */
const resolveColorTheme = ({
  id,
  custom,
}: {
  id: ColorThemeId | undefined;
  custom: CustomColorTheme | undefined;
}): CustomColorTheme | null => {
  if (id === 'custom') return custom ?? null;
  if (!id || id === DEFAULT_COLOR_THEME) return null;
  return THEME_PRESETS[id];
};

const themeIdForMode = ({ settings, mode }: { settings: ColorThemeSettings | undefined; mode: ThemeMode }) =>
  mode === 'dark' && settings?.separateDark ? (settings.dark ?? settings.light) : settings?.light;

const toRule = ({ selector, vars }: { selector: string; vars: ThemeVars }) => {
  const body = Object.entries(vars)
    .map(([name, value]) => `${name}:${value};`)
    .join('');
  return body ? `${selector}{${body}}` : '';
};

/** Unlayered, so it wins over the `@layer base` defaults in `global.css`. */
export const buildColorThemeCss = ({ settings }: { settings: ColorThemeSettings | undefined }): string =>
  (['light', 'dark'] as const)
    .map((mode) => {
      const theme = resolveColorTheme({ id: themeIdForMode({ settings, mode }), custom: settings?.custom });
      const vars = theme ? buildThemeVars({ theme, mode }) : {};
      return toRule({ selector: mode === 'light' ? ':root:not(.dark)' : ':root.dark', vars });
    })
    .join('');

const isHex = (value: unknown): value is string => typeof value === 'string' && COLOR_THEME_HEX_PATTERN.test(value);
const isOneOf = <T extends string>({ list, value }: { list: readonly T[]; value: unknown }): T | undefined =>
  list.find((item) => item === value);

/** Validates untrusted input (server settings, the localStorage cache) before its colors reach a stylesheet. */
export const parseColorThemeSettings = ({ value }: { value: unknown }): ColorThemeSettings | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const custom = (raw.custom ?? {}) as Record<string, unknown>;
  const { accent, darkAccent } = custom;
  const background = isOneOf({ list: COLOR_THEME_BACKGROUNDS, value: custom.background });
  const strength = isOneOf({ list: COLOR_THEME_STRENGTHS, value: custom.strength });

  return {
    light: isOneOf({ list: COLOR_THEME_IDS, value: raw.light }),
    dark: isOneOf({ list: COLOR_THEME_IDS, value: raw.dark }),
    separateDark: raw.separateDark === true,
    custom:
      isHex(accent) && (darkAccent === null || isHex(darkAccent)) && background && strength
        ? { accent, darkAccent, background, strength }
        : undefined,
  };
};
