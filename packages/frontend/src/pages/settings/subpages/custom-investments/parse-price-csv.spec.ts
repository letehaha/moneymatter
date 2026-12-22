import { parsePriceCsv } from './parse-price-csv';

const parse = ({ lines, eol = '\n' }: { lines: string[]; eol?: string }) =>
  parsePriceCsv({ text: lines.join(eol), today: '2025-06-15' });

const reasons = async ({ lines }: { lines: string[] }) =>
  (await parse({ lines })).errors.map(({ line, reason }) => [line, reason]);

describe('parsePriceCsv', () => {
  it('reads a file with a header, oldest price first', async () => {
    expect(await parse({ lines: ['Date,Price', '2025-01-03,10.5', '2025-01-02,0', ''] })).toEqual({
      header: 'Date, Price',
      prices: [
        { date: '2025-01-02', price: 0 },
        { date: '2025-01-03', price: 10.5 },
      ],
      errors: [],
    });
  });

  it('skips a header whose letters were lost to another encoding', async () => {
    const result = await parse({ lines: ['\uFFFD\uFFFD;\uFFFD\uFFFD', '2025-01-02;10'] });
    expect(result.errors).toEqual([]);
    expect(result.prices).toHaveLength(1);
  });

  it('reads a file without a header', async () => {
    const result = await parse({ lines: ['2025-01-02,10', '2025-01-03,11'] });
    expect(result.header).toBeNull();
    expect(result.prices).toHaveLength(2);
  });

  it('reads semicolons, decimal commas, a byte order mark and Windows line ends', async () => {
    const result = await parse({ lines: ['\uFEFFДата;Ціна', '2025-01-02;10,5', '2025-01-03;1,234'], eol: '\r\n' });
    expect(result.errors).toEqual([]);
    expect(result.prices.map(({ price }) => price)).toEqual([10.5, 1.234]);
  });

  it('reads the first price after a byte order mark', async () => {
    expect((await parse({ lines: ['\uFEFF2025-01-02,10'] })).prices).toEqual([{ date: '2025-01-02', price: 10 }]);
  });

  it('reads a quoted decimal comma in a comma-separated file', async () => {
    expect((await parse({ lines: ['2025-01-02,"10,5"'] })).prices).toEqual([{ date: '2025-01-02', price: 10.5 }]);
  });

  it('reports the first line instead of taking it for a header when it holds data', async () => {
    expect(await reasons({ lines: ['03/04/2025,10', '2025-01-02,10'] })).toEqual([[1, 'date']]);
    expect(await reasons({ lines: ['Jan fifth,10'] })).toEqual([[1, 'date']]);
  });

  it('reports every bad row with its line in the file', async () => {
    expect(
      await reasons({
        lines: [
          'Date,Price',
          '',
          '03/04/2025,10',
          '2025-02-30,10',
          '1969-12-31,10',
          '2025-06-16,10',
          '2025-01-02,10',
          '2025-01-02,11',
          '2025-01-03,1,5',
          '2025-01-04',
          '2025-01-05,',
          '2025-01-06,-1',
          '2025-01-07,$10',
          '2025-01-08,"1,234.5"',
          '2025-01-09,10000000000',
        ],
      }),
    ).toEqual([
      [3, 'date'],
      [4, 'date'],
      [5, 'dateTooEarly'],
      [6, 'dateInFuture'],
      [8, 'duplicateDate'],
      [9, 'columns'],
      [10, 'columns'],
      [11, 'price'],
      [12, 'price'],
      [13, 'price'],
      [14, 'price'],
      [15, 'priceTooHigh'],
    ]);
  });

  it('reports an unclosed quote, which would otherwise swallow the lines after it', async () => {
    const result = await parse({ lines: ['2025-01-02,10', '2025-01-03,"11', '2025-01-04,12'] });
    expect(result.errors.map(({ reason }) => reason)).toEqual(['malformed']);
  });

  it('reports an unclosed quote in the header line', async () => {
    const result = await parse({ lines: ['Date,"Price', '2025-01-02,10'] });
    expect(result.header).toBeNull();
    expect(result.prices).toEqual([]);
    expect(result.errors.map(({ line, reason }) => [line, reason])).toEqual([[1, 'malformed']]);
  });

  it('refuses a price too small to store, but not zero', async () => {
    const result = await parse({
      lines: ['2025-01-02,0.00000000009', '2025-01-03,0.0000000001', '2025-01-04,0'],
    });
    expect(result.errors.map(({ line, reason }) => [line, reason])).toEqual([[1, 'priceTooLow']]);
    expect(result.prices.map(({ price }) => price)).toEqual([1e-10, 0]);
  });

  it.each([
    { name: 'a comma in a comma-separated file', lines: ['2025-01-02,"1,234"'] },
    { name: 'a comma next to decimal points', lines: ['2025-01-02,"1,234"', '2025-01-03,999.5'] },
    { name: 'a comma in a semicolon file', lines: ['2025-01-02;1,234'] },
    { name: 'a point in a semicolon file', lines: ['2025-01-02;1.234'] },
    { name: 'a point next to decimal commas', lines: ['2025-01-02;1.234', '2025-01-03;999,5'] },
  ])('refuses to guess between thousands and decimals: $name', async ({ lines }) => {
    expect(await reasons({ lines })).toEqual([[1, 'ambiguousPrice']]);
  });

  it('reads three decimals when the rest of the file settles the separator', async () => {
    const withPoint = await parse({ lines: ['2025-01-02;1.234', '2025-01-03;99.5'] });
    expect(withPoint.prices.map(({ price }) => price)).toEqual([1.234, 99.5]);

    const commaSeparated = await parse({ lines: ['2025-01-02,1.234'] });
    expect(commaSeparated.prices.map(({ price }) => price)).toEqual([1.234]);
  });

  it('returns nothing for an empty file', async () => {
    expect(await parse({ lines: ['', ' '] })).toEqual({ header: null, prices: [], errors: [] });
  });
});
