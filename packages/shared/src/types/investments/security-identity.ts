import { ASSET_CLASS } from './enums';

/**
 * Canonical identity of a Security across providers.
 *
 * For non-crypto assets the same ticker on the same exchange is the SAME
 * logical security regardless of which provider sourced this particular hit –
 * Yahoo MSFT/USD, FMP MSFT/USD and Polygon MSFT/USD all describe the one
 * stock. Keying by `providerName:providerSymbol` would let the same row exist
 * once per provider, breaking portfolio duplicate detection.
 *
 * Crypto stays keyed by `providerName:providerSymbol` because the ticker alone
 * is ambiguous (CoinGecko uses slugs like `bitcoin`; other providers may use
 * `BTC` directly).
 *
 * Only catalog rows have an identity: a custom security belongs to one user, so a lookup from a
 * search result must never resolve to it.
 */
export type SecurityIdentity = {
  assetClass: ASSET_CLASS;
  providerName: string;
  providerSymbol: string;
  symbol: string | null;
  currencyCode: string;
};

/** Stable in-memory key – use to dedupe across sets or build lookup maps. */
export const securityIdentityKey = (s: SecurityIdentity): string => {
  if (s.assetClass === ASSET_CLASS.crypto) {
    return `crypto:${s.providerName}:${s.providerSymbol}`;
  }
  return `stock:${(s.symbol ?? s.providerSymbol).toUpperCase()}:${s.currencyCode.toUpperCase()}`;
};
