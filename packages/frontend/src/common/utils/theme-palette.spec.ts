import type { CustomColorTheme } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import {
  CUSTOM_ACCENT_SWATCHES,
  THEME_PRESETS,
  buildColorThemeCss,
  buildThemeVars,
  contrastRatio,
  hexToOklch,
  parseColorThemeSettings,
  resolveDarkAccent,
} from './theme-palette';

const parseRgb = ({ css }: { css: string }) =>
  /^rgb\((\d+),? (\d+),? (\d+)/.exec(css)!.slice(1, 4).map(Number) as [number, number, number];
const WHITE: [number, number, number] = [255, 255, 255];
const NEAR_BLACK_PAGE: [number, number, number] = [11, 9, 8];
/** Minimum WCAG contrast the white-or-dark label choice can always reach on any fill. */
const MIN_LABEL_CONTRAST = 4.1;

const custom = (overrides: Partial<CustomColorTheme> = {}): CustomColorTheme => ({
  accent: '#2a6f6a',
  darkAccent: null,
  background: 'plain',
  strength: 'medium',
  ...overrides,
});

describe('hexToOklch', () => {
  it('maps white and black to the ends of the lightness scale', () => {
    expect(hexToOklch({ hex: '#ffffff' })!.l).toBeCloseTo(1, 3);
    expect(hexToOklch({ hex: '#ffffff' })!.c).toBeCloseTo(0, 3);
    expect(hexToOklch({ hex: '#000000' })!.l).toBeCloseTo(0, 3);
  });

  it('rejects anything but #rrggbb', () => {
    expect(hexToOklch({ hex: 'red' })).toBeNull();
    expect(hexToOklch({ hex: '#fff' })).toBeNull();
  });
});

describe('buildThemeVars', () => {
  it('keeps a light accent dark enough for text on a white page', () => {
    const vars = buildThemeVars({ theme: custom({ accent: '#9fd3ff' }), mode: 'light' });
    expect(contrastRatio({ first: parseRgb({ css: vars['--primary-text']! }), second: WHITE })).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(vars['--primary-foreground']).toBe('rgb(23, 21, 31)');
  });

  it('lifts text and icons on a dark page', () => {
    const vars = buildThemeVars({ theme: custom({ accent: '#1c1c22' }), mode: 'dark' });
    expect(
      contrastRatio({ first: parseRgb({ css: vars['--primary-text']! }), second: NEAR_BLACK_PAGE }),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ...Object.entries(THEME_PRESETS).map(([name, theme]) => ({ name, theme })),
    ...CUSTOM_ACCENT_SWATCHES.map((swatch) => ({
      name: swatch.light,
      theme: custom({ accent: swatch.light, darkAccent: swatch.dark }),
    })),
  ])('gives $name a readable button label in both modes', ({ theme }) => {
    for (const mode of ['light', 'dark'] as const) {
      const vars = buildThemeVars({ theme, mode });
      const ratio = contrastRatio({
        first: parseRgb({ css: vars['--primary']! }),
        second: parseRgb({ css: vars['--primary-foreground']! }),
      });
      expect(ratio).toBeGreaterThanOrEqual(MIN_LABEL_CONTRAST);
    }
  });

  it('emits sRGB, which chart code can parse', () => {
    const vars = buildThemeVars({ theme: custom({ background: 'accent', strength: 'strong' }), mode: 'dark' });
    Object.values(vars).forEach((value) => expect(value).toMatch(/^rgb\(/));
  });

  it('tints surfaces only when a background is chosen', () => {
    expect(buildThemeVars({ theme: custom(), mode: 'light' })['--background']).toBeUndefined();
    expect(buildThemeVars({ theme: custom({ background: 'warm' }), mode: 'light' })['--background']).toMatch(/^rgb\(/);
  });
});

describe('resolveDarkAccent', () => {
  it('uses the chosen dark accent', () => {
    expect(resolveDarkAccent({ theme: custom({ darkAccent: '#ffffff' }) }).l).toBeCloseTo(1, 3);
  });

  it('derives one within the readable range otherwise', () => {
    const { l } = resolveDarkAccent({ theme: custom({ accent: '#000000' }) });
    expect(l).toBeGreaterThanOrEqual(0.55);
  });
});

describe('buildColorThemeCss', () => {
  it('is empty for the default theme', () => {
    expect(buildColorThemeCss({ settings: undefined })).toBe('');
    expect(buildColorThemeCss({ settings: { light: 'violet' } })).toBe('');
  });

  it('covers both modes with one theme', () => {
    const css = buildColorThemeCss({ settings: { light: 'teal' } });
    expect(css).toContain(':root:not(.dark){');
    expect(css).toContain(':root.dark{');
  });

  it('uses the separate dark theme only while it is on', () => {
    expect(buildColorThemeCss({ settings: { light: 'teal', dark: 'violet', separateDark: true } })).not.toContain(
      ':root.dark{',
    );
    expect(buildColorThemeCss({ settings: { light: 'teal', dark: 'violet', separateDark: false } })).toContain(
      ':root.dark{',
    );
  });

  it('falls back to the light theme for dark when no dark theme is set', () => {
    expect(buildColorThemeCss({ settings: { light: 'teal', separateDark: true } })).toContain(':root.dark{');
  });

  it('is empty for a theme id that no longer exists', () => {
    expect(buildColorThemeCss({ settings: parseColorThemeSettings({ value: { light: 'ember' } }) })).toBe('');
  });

  it('skips a custom theme that was never saved', () => {
    expect(buildColorThemeCss({ settings: { light: 'custom' } })).toBe('');
  });
});

describe('parseColorThemeSettings', () => {
  it('drops values that could break out of the stylesheet', () => {
    const parsed = parseColorThemeSettings({
      value: {
        light: 'custom',
        dark: 'nope',
        custom: { accent: 'red;}body{display:none', darkAccent: null, background: 'warm', strength: 'subtle' },
      },
    });
    expect(parsed).toEqual({ light: 'custom', dark: undefined, separateDark: false, custom: undefined });
  });

  it('keeps a valid custom theme', () => {
    const theme = custom({ darkAccent: '#aabbcc' });
    const parsed = parseColorThemeSettings({ value: { light: 'custom', separateDark: true, custom: theme } });
    expect(parsed?.custom).toEqual(theme);
    expect(parsed?.separateDark).toBe(true);
  });

  it('ignores non-objects', () => {
    expect(parseColorThemeSettings({ value: 'teal' })).toBeUndefined();
  });
});
