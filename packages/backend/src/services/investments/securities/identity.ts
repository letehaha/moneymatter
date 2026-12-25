import { ASSET_CLASS, type SecurityIdentity, securityIdentityKey } from '@bt/shared/types/investments';
import Securities from '@models/investments/securities.model';
import { Op, WhereOptions } from 'sequelize';

export { type SecurityIdentity, securityIdentityKey };

/** Sequelize WHERE resolving to the single existing Security matching `s`. */
const securityIdentityWhere = (s: SecurityIdentity): WhereOptions => {
  if (s.assetClass === ASSET_CLASS.crypto) {
    return { ownerUserId: null, providerName: s.providerName, providerSymbol: s.providerSymbol };
  }
  return {
    ownerUserId: null,
    symbol: s.symbol ?? s.providerSymbol,
    currencyCode: s.currencyCode.toUpperCase(),
    assetClass: { [Op.ne]: ASSET_CLASS.crypto },
  };
};

/**
 * Sequelize WHERE resolving to every existing Security matching ANY of the
 * given identities. Returns null when `shapes` is empty so the caller can
 * skip the query entirely.
 */
export const securityIdentityBatchWhere = (shapes: SecurityIdentity[]): WhereOptions | null => {
  if (shapes.length === 0) return null;

  const crypto = shapes.filter((s) => s.assetClass === ASSET_CLASS.crypto);
  const nonCrypto = shapes.filter((s) => s.assetClass !== ASSET_CLASS.crypto);

  const conditions: WhereOptions[] = [];
  if (crypto.length > 0) {
    conditions.push({
      assetClass: ASSET_CLASS.crypto,
      providerName: { [Op.in]: Array.from(new Set(crypto.map((s) => s.providerName))) },
      providerSymbol: { [Op.in]: Array.from(new Set(crypto.map((s) => s.providerSymbol))) },
    });
  }
  if (nonCrypto.length > 0) {
    conditions.push({
      assetClass: { [Op.ne]: ASSET_CLASS.crypto },
      symbol: { [Op.in]: Array.from(new Set(nonCrypto.map((s) => s.symbol ?? s.providerSymbol))) },
      currencyCode: { [Op.in]: Array.from(new Set(nonCrypto.map((s) => s.currencyCode.toUpperCase()))) },
    });
  }

  return { ownerUserId: null, [Op.or]: conditions };
};

/** Returns the existing Security row matching `s`, or null. */
export const findSecurityByIdentity = (s: SecurityIdentity) => Securities.findOne({ where: securityIdentityWhere(s) });
