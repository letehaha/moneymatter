import { Money } from '@common/types/money';

const CURRENCY_SYMBOLS = /^[$€£¥₴₹₩₽₪₺]+|[$€£¥₴₹₩₽₪₺]+$/g;
const STANDARD_DECIMAL = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/;
const EUROPEAN_DECIMAL = /^\d+,\d{1,2}$/;

/**
 * Parses a single free-text search token as an exact positive transaction amount.
 * Accepts plain decimals (`468.87`), optional leading/trailing currency symbols
 * (`$468.87`, `€12.50`), optional signs (`-$468.87`), thousands separators
 * (`1,234.56`), and 1-2 decimal European comma notation (`468,87`).
 * Returns `null` for non-numeric tokens or non-positive values.
 */
export function parseSearchAmount({ term }: { term: string }): Money | null {
  let cleaned = term.trim();
  if (!cleaned) return null;

  // Strip optional leading sign, then currency symbols, then sign again (handles both `-$468.87` and `$-468.87`).
  cleaned = cleaned.replace(/^[+-]/, '').replace(CURRENCY_SYMBOLS, '').replace(/^[+-]/, '').trim();
  if (!cleaned) return null;

  let normalized: string;
  if (STANDARD_DECIMAL.test(cleaned)) {
    normalized = cleaned.replace(/,/g, '');
  } else if (EUROPEAN_DECIMAL.test(cleaned)) {
    normalized = cleaned.replace(',', '.');
  } else {
    return null;
  }

  const numeric = Number(normalized);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;

  try {
    const money = Money.fromDecimal(normalized);
    return money.isPositive() ? money : null;
  } catch {
    return null;
  }
}
