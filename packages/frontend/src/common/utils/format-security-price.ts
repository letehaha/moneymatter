import { formatUIAmount, getCurrencyDecimals } from '@/js/helpers';

const countDecimals = ({ value }: { value: number }) => {
  // Small numbers print with an exponent: 1e-7 has seven decimals.
  const [mantissa, exponent = '0'] = String(value).split('e');
  return Math.max(0, (mantissa!.split('.')[1]?.length ?? 0) - Number(exponent));
};

/** Shows every decimal the price carries: unit prices often have more than their currency does. */
export const formatSecurityPrice = ({ price, currencyCode }: { price: string | number; currencyCode: string }) =>
  formatUIAmount(Number(price), {
    currency: currencyCode,
    fractionDigits: Math.max(getCurrencyDecimals({ code: currencyCode }), countDecimals({ value: Number(price) })),
  });
