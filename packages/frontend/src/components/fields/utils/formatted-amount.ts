/**
 * Helpers behind `formatted-amount-field.vue`: parse typed text into a numeric
 * value + display fragment, and keep the caret anchored through reformatting.
 * All parsing uses a canonical '.'; the component normalizes locale separators in/out.
 */

import { DEFAULT_CURRENCY_DECIMALS } from '@/js/helpers/currency-decimals';

interface AmountSeparators {
  decimal: string;
  group: string;
}

/** Resolves the runtime locale's number separators so typing and display agree. */
export const getAmountSeparators = (): AmountSeparators => {
  const parts = new Intl.NumberFormat(undefined).formatToParts(12345.6);
  return {
    decimal: parts.find((part) => part.type === 'decimal')?.value ?? '.',
    group: parts.find((part) => part.type === 'group')?.value ?? ',',
  };
};

/**
 * Splits typed input into a numeric value + fragment (the decimal tail a Number
 * round-trip would lose, e.g. "1234." or "2.00"). Decimals cap at `decimals` digits —
 * extra typed precision is dropped rather than letting model and display diverge. With
 * `decimals` 0 the decimal separator and everything after it is dropped.
 *
 * `groupSeparator`, when given, is stripped before the decimal separator gets
 * canonicalized to '.'. This matters for locales (de-DE, es-ES, ...) whose
 * group separator IS '.' — without stripping it first, canonicalizing the
 * decimal separator produces a string with two dots and the "collapse extra
 * dots" step below keeps the wrong one, truncating the value (e.g. typed
 * "1.234,56" would parse as 1.23 instead of 1234.56).
 */
export const parseAmountInput = ({
  raw,
  decimalSeparator,
  groupSeparator = '',
  decimals: maxDecimals = DEFAULT_CURRENCY_DECIMALS,
}: {
  raw: string;
  decimalSeparator: string;
  groupSeparator?: string;
  decimals?: number;
}): { fragment: string; numeric: number | null } => {
  const withoutGroups = groupSeparator ? raw.split(groupSeparator).join('') : raw;
  const canonical = decimalSeparator === '.' ? withoutGroups : withoutGroups.split(decimalSeparator).join('.');
  const stripped = canonical.replace(/[^\d.]/g, '');
  const firstDot = stripped.indexOf('.');
  // Collapse any extra decimal points after the first — pasting "1.2.3" lands on "1.23".
  const collapsed =
    firstDot === -1 ? stripped : stripped.slice(0, firstDot + 1) + stripped.slice(firstDot + 1).replace(/\./g, '');

  if (collapsed === '' || collapsed === '.') return { fragment: '', numeric: null };

  const hasDot = maxDecimals > 0 && collapsed.includes('.');
  const [intPart = '', decRaw = ''] = collapsed.split('.');
  const decimalDigits = decRaw.slice(0, maxDecimals);
  const normalized = hasDot ? `${intPart}.${decimalDigits}` : intPart;

  // Zero decimals leave nothing of a pasted ".5" once the fraction is dropped.
  if (normalized === '') return { fragment: '', numeric: null };

  let fragment = '';
  if (hasDot) {
    if (decimalDigits === '') {
      fragment = '.';
    } else {
      const significant = decimalDigits.replace(/0+$/, '');
      if (significant === '') {
        // All-zero decimals ("2.00"): the numeric value drops the dot too.
        fragment = `.${decimalDigits}`;
      } else if (significant.length < decimalDigits.length) {
        fragment = decimalDigits.slice(significant.length);
      }
    }
  }

  const numeric = Number(normalized);
  return { fragment, numeric: Number.isNaN(numeric) ? null : numeric };
};

const EXPONENT_NUMBER = /^-?(\d+\.?\d*|\.\d+)e[+-]?\d+$/i;

/**
 * Canonicalizes typed or pasted number text to '.' decimals, whatever the user's locale.
 * '.' and ',' both act as the decimal point; later separators are dropped, as is any '-' but a leading one.
 * With `detectGroups` (a paste), separators that only split 3-digit groups ("1,234,567", "1.234,56") are
 * thousands; it stays off for typing, where a stray separator after "0.123" must not make it 123.
 */
export const normalizeNumberInput = ({
  raw,
  allowNegative,
  detectGroups,
}: {
  raw: string;
  allowNegative: boolean;
  detectGroups: boolean;
}): string => {
  const trimmed = raw.trim().replace(/\u2212/g, '-');
  const sign = allowNegative && trimmed.startsWith('-') ? '-' : '';
  if (EXPONENT_NUMBER.test(trimmed)) return sign + trimmed.replace(/^-/, '');

  const stripped = trimmed.replace(/[^\d.,]/g, '');
  const separators = stripped.replace(/\d/g, '');

  if (detectGroups && separators.length > 1) {
    const chunks = stripped.split(/[.,]/);
    const group = separators[0]!;
    const lastIsDecimal = separators.at(-1) !== group;
    const groupCount = lastIsDecimal ? separators.length - 1 : separators.length;
    const isGrouped =
      [...separators.slice(0, groupCount)].every((separator) => separator === group) &&
      chunks.slice(1, groupCount + 1).every((chunk) => chunk.length === 3);
    if (isGrouped) {
      const integer = chunks.slice(0, groupCount + 1).join('');
      return sign + (lastIsDecimal ? `${integer}.${chunks.at(-1)}` : integer);
    }
  }

  const first = stripped.search(/[.,]/);
  return (
    sign + (first === -1 ? stripped : `${stripped.slice(0, first)}.${stripped.slice(first + 1).replace(/[.,]/g, '')}`)
  );
};

/**
 * Keeps at most `decimals` digits after the '.' of a plain number string; 0 drops the '.'
 * as well. Exponent notation ("1.5e3") comes back unchanged: slicing it would cut the exponent.
 */
export const limitDecimalDigits = ({ raw, decimals }: { raw: string; decimals: number }): string => {
  const dot = raw.indexOf('.');
  if (dot === -1 || /e/i.test(raw)) return raw;
  return decimals === 0 ? raw.slice(0, dot) : raw.slice(0, dot + 1 + decimals);
};

/**
 * Cuts a number to `decimals` digits the way typing does: extra digits are dropped, not
 * rounded. A value only `String` writes in exponent notation (below 1e-6) is rounded instead.
 */
export const limitAmountDecimals = ({ value, decimals }: { value: number; decimals: number }): number => {
  const raw = String(value);
  if (/e/i.test(raw)) return Number(value.toFixed(decimals));
  return Number(limitDecimalDigits({ raw, decimals }));
};

const isCaretAnchorChar = ({ char, decimalSeparator }: { char: string; decimalSeparator: string }): boolean =>
  /\d/.test(char) || char === decimalSeparator || char === '.';

/**
 * Counts digits/decimal points at or before `caret`. Anchors the cursor after
 * reformatting so mid-number typing stays stable when group separators shift.
 */
export const countDigitsBeforeCaret = ({
  text,
  caret,
  decimalSeparator,
}: {
  text: string;
  caret: number;
  decimalSeparator: string;
}): number => {
  let count = 0;
  for (let i = 0; i < caret && i < text.length; i += 1) {
    if (isCaretAnchorChar({ char: text[i]!, decimalSeparator })) count += 1;
  }
  return count;
};

/** Offset just past the `digitCount`-th anchor char — the same digit the user was on before reformatting. */
export const caretOffsetAfterDigits = ({
  text,
  digitCount,
  decimalSeparator,
}: {
  text: string;
  digitCount: number;
  decimalSeparator: string;
}): number => {
  if (digitCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (isCaretAnchorChar({ char: text[i]!, decimalSeparator })) {
      seen += 1;
      if (seen === digitCount) return i + 1;
    }
  }
  return text.length;
};
