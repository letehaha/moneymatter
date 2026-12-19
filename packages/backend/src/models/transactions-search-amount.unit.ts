import { parseSearchAmount } from './transactions-search-amount';

describe('parseSearchAmount', () => {
  it('parses plain decimals, integers, currency symbols, signs, and thousands separators', () => {
    expect(parseSearchAmount({ term: '468.87' })?.toDecimalString(2)).toBe('468.87');
    expect(parseSearchAmount({ term: '$468.87' })?.toDecimalString(2)).toBe('468.87');
    expect(parseSearchAmount({ term: '-$468.87' })?.toDecimalString(2)).toBe('468.87');
    expect(parseSearchAmount({ term: '$-468.87' })?.toDecimalString(2)).toBe('468.87');
    expect(parseSearchAmount({ term: '+468.87' })?.toDecimalString(2)).toBe('468.87');
    expect(parseSearchAmount({ term: '€12.50' })?.toDecimalString(2)).toBe('12.50');
    expect(parseSearchAmount({ term: '468.87€' })?.toDecimalString(2)).toBe('468.87');
    expect(parseSearchAmount({ term: '$1,234.56' })?.toDecimalString(2)).toBe('1234.56');
    expect(parseSearchAmount({ term: '1,000' })?.toDecimalString(2)).toBe('1000.00');
    expect(parseSearchAmount({ term: '50' })?.toDecimalString(2)).toBe('50.00');
  });

  it('parses European decimal comma notation when 1 or 2 fractional digits are given', () => {
    expect(parseSearchAmount({ term: '468,87' })?.toDecimalString(2)).toBe('468.87');
    expect(parseSearchAmount({ term: '€468,5' })?.toDecimalString(2)).toBe('468.50');
  });

  it('returns null for non-numeric terms, malformed numbers, and zero', () => {
    for (const term of ['', '   ', 'coffee', '2026-12-17', '#468', '0', '-0', '0.00', '12.34.56', '1,23,45', '468.87abc', '1e5', '$']) {
      expect(parseSearchAmount({ term })).toBeNull();
    }
  });
});
