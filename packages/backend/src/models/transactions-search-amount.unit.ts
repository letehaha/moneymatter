import { parseSearchAmount } from './transactions-search-amount';

describe('parseSearchAmount', () => {
  it('reads plain, signed, symbol-marked, grouped and comma-decimal amounts', () => {
    const cases: [term: string, expected: number][] = [
      ['468.87', 468.87],
      ['50', 50],
      ['0.00040641', 0.00040641],
      ['$468.87', 468.87],
      ['-$468.87', 468.87],
      ['$-468.87', 468.87],
      ['+468.87', 468.87],
      ['468.87€', 468.87],
      ['CA$468.87', 468.87],
      ['₱468.87', 468.87],
      ['$1,234.56', 1234.56],
      ['1,000', 1000],
      ['1,23', 1.23],
      ['468,87', 468.87],
      ['€468,5', 468.5],
      ['1.234,56', 1234.56],
      ['0,125', 0.125],
    ];
    for (const [term, expected] of cases) {
      expect({ term, amount: parseSearchAmount({ term })?.toNumber() }).toEqual({ term, amount: expected });
    }
  });

  it('returns null for text, malformed numbers, zero and more decimals than a money column holds', () => {
    const terms = ['', 'coffee', '2026-12-17', '#468', '100%', '0', '-0', '0.00', '12.34.56', '1,23,45', '468.87abc'];
    for (const term of [...terms, '1e5', '$', 'USD', `0.${'0'.repeat(18)}1`]) {
      expect({ term, amount: parseSearchAmount({ term }) }).toEqual({ term, amount: null });
    }
  });
});
