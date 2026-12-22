import { CUSTOM_SECURITY_LIMITS, type CustomSecurityPriceInput } from '@bt/shared/types/investments';
import { isValid, parseISO } from 'date-fns';

type PriceCsvErrorReason =
  | 'malformed'
  | 'columns'
  | 'date'
  | 'dateTooEarly'
  | 'dateInFuture'
  | 'duplicateDate'
  | 'price'
  | 'ambiguousPrice'
  | 'priceTooLow'
  | 'priceTooHigh';

interface PriceCsvError {
  line: number;
  text: string;
  reason: PriceCsvErrorReason;
}

export interface PriceCsvResult {
  /** The first line, when it was read as a header. */
  header: string | null;
  /** Oldest first. */
  prices: CustomSecurityPriceInput[];
  errors: PriceCsvError[];
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const PLAIN_NUMBER = /^\d+(?:[.,]\d+)?$/;
/** "1,234" can mean 1234 or 1.234. */
const MAYBE_THOUSANDS = /^[1-9]\d{0,2}[.,]\d{3}$/;
const HAS_LETTER = /\p{L}/u;
const HAS_DIGIT = /\d/;

const isHeader = ({ cells }: { cells: string[] }) => {
  const [first = '', second = ''] = cells;
  // Letters of a file that isn't UTF-8 arrive as replacement characters, so a cell without digits counts too.
  return !!first && !HAS_DIGIT.test(first) && !!second && (HAS_LETTER.test(second) || !HAS_DIGIT.test(second));
};

/** Reads `date,price` lines. Anything that is not certain becomes an error, never a guess. */
export const parsePriceCsv = async ({
  text,
  today,
}: {
  text: string;
  /** YYYY-MM-DD. */
  today: string;
}): Promise<PriceCsvResult> => {
  const Papa = (await import('papaparse')).default;

  const firstLine = text.split(/\r\n|\r|\n/).find((line) => line.trim()) ?? '';
  const delimiter = firstLine.includes(';') ? ';' : ',';
  const parsed = Papa.parse<string[]>(text, { delimiter });
  const malformedRows = new Set(parsed.errors.map((error) => error.row));

  const rows = parsed.data
    .map((row, index) => ({
      line: index + 1,
      cells: row.map((cell) => cell.trim()),
      isMalformed: malformedRows.has(index),
    }))
    .filter(({ cells }) => cells.some(Boolean));

  const header =
    rows[0] && !rows[0].isMalformed && isHeader(rows[0]) ? rows.shift()!.cells.join(`${delimiter} `) : null;

  // Prices like "12.5" show which decimal separator the file uses, and so how to read "1.234".
  const usesDecimal = ({ separator }: { separator: string }) =>
    rows.some(({ cells: [, price = ''] }) => {
      return PLAIN_NUMBER.test(price) && price.includes(separator) && !MAYBE_THOUSANDS.test(price);
    });
  const usesPoint = usesDecimal({ separator: '.' });
  const usesComma = usesDecimal({ separator: ',' });
  const isPointDecimal = !usesComma && (usesPoint || delimiter === ',');
  const isCommaDecimal = usesComma && !usesPoint;

  const seenDates = new Set<string>();

  const findError = ({ cells, isMalformed }: (typeof rows)[number]): PriceCsvErrorReason | null => {
    if (isMalformed) return 'malformed';
    if (cells.length !== 2) return 'columns';

    const [date, price] = cells as [string, string];
    if (!ISO_DAY.test(date) || !isValid(parseISO(date))) return 'date';
    if (date < CUSTOM_SECURITY_LIMITS.minPriceDate) return 'dateTooEarly';
    if (date > today) return 'dateInFuture';
    if (seenDates.has(date)) return 'duplicateDate';
    seenDates.add(date);

    if (!PLAIN_NUMBER.test(price)) return 'price';
    if (MAYBE_THOUSANDS.test(price) && !(price.includes('.') ? isPointDecimal : isCommaDecimal)) {
      return 'ambiguousPrice';
    }
    const value = Number(price.replace(',', '.'));
    if (value > 0 && value < CUSTOM_SECURITY_LIMITS.minPositivePrice) return 'priceTooLow';
    return value > CUSTOM_SECURITY_LIMITS.maxPrice ? 'priceTooHigh' : null;
  };

  const prices: CustomSecurityPriceInput[] = [];
  const errors: PriceCsvError[] = [];
  for (const row of rows) {
    const reason = findError(row);
    if (reason) {
      errors.push({ line: row.line, text: row.cells.join(`${delimiter} `), reason });
    } else {
      const [date, price] = row.cells as [string, string];
      prices.push({ date, price: Number(price.replace(',', '.')) });
    }
  }

  return { header, prices: prices.sort((a, b) => a.date.localeCompare(b.date)), errors };
};
