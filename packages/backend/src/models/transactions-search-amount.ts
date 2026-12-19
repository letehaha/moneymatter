import { Money } from '@common/types/money';

// Sign and symbol come in either order, and a symbol may carry a letter prefix: `-$5`, `$-5`, `CA$5`, `5€`.
const AMOUNT_WORD = /^[+-]?(?:[A-Z]{0,3}\p{Sc})?[+-]?([\d.,]+)\p{Sc}?$/u;
// Fraction digits stop at the money column scale, so a longer one is never rounded into a match.
const POINT_DECIMAL = /^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{1,18})?$/;
const COMMA_DECIMAL = /^(?:0,\d{1,18}|(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+),\d{1,2})$/;

/** Reads one search word as a positive amount. A comma before three digits groups thousands: `1,000` is 1000. */
export function parseSearchAmount({ term }: { term: string }): Money | null {
  const digits = AMOUNT_WORD.exec(term)?.[1] ?? '';

  let normalized: string;
  if (POINT_DECIMAL.test(digits)) {
    normalized = digits.replaceAll(',', '');
  } else if (COMMA_DECIMAL.test(digits)) {
    normalized = digits.replaceAll('.', '').replace(',', '.');
  } else {
    return null;
  }

  const money = Money.fromDecimal(normalized);
  return money.isPositive() ? money : null;
}
