import { MAX_CURRENCY_DECIMALS } from '@bt/shared/types';
import { createUserReadThroughCache } from '@common/lib/user-read-through-cache';

export interface BaseCurrencyPrecision {
  code: string;
  decimals: number;
}

const isValidPrecision = ({ value }: { value: unknown }): boolean => {
  if (!value || typeof value !== 'object') return false;
  const { code, decimals } = value as Record<string, unknown>;
  return (
    typeof code === 'string' &&
    code.length > 0 &&
    typeof decimals === 'number' &&
    Number.isInteger(decimals) &&
    decimals >= 0 &&
    decimals <= MAX_CURRENCY_DECIMALS
  );
};

export const baseCurrencyCache = createUserReadThroughCache<BaseCurrencyPrecision>({
  namespace: 'user_base_currency:v1',
  logPrefix: 'BaseCurrencyCache',
  ttl: 300,
  validate: isValidPrecision,
});

export const invalidateBaseCurrencyCache = baseCurrencyCache.invalidate;
