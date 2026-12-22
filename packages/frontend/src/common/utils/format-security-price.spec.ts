import { formatSecurityPrice } from './format-security-price';

describe('formatSecurityPrice', () => {
  it('keeps the currency decimals and every extra decimal the price carries', () => {
    expect(formatSecurityPrice({ price: '10.0000000000', currencyCode: 'USD' })).toBe('$10.00');
    expect(formatSecurityPrice({ price: '0.0042000000', currencyCode: 'USD' })).toBe('$0.0042');
    expect(formatSecurityPrice({ price: 11.5, currencyCode: 'USD' })).toBe('$11.50');
    expect(formatSecurityPrice({ price: 1e-7, currencyCode: 'USD' })).toBe('$0.0000001');
  });

  it('follows currencies with no or three decimals', () => {
    expect(formatSecurityPrice({ price: '1500.0000000000', currencyCode: 'JPY' })).toBe('¥1,500');
    expect(formatSecurityPrice({ price: '1500.2500000000', currencyCode: 'JPY' })).toBe('¥1,500.25');
    expect(formatSecurityPrice({ price: '10.5000000000', currencyCode: 'KWD' })).toContain('10.500');
    expect(formatSecurityPrice({ price: '10.5004000000', currencyCode: 'KWD' })).toContain('10.5004');
  });
});
