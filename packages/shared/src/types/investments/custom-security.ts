import type { EntityLogoFields, EntityLogoWritePayload } from '../entity-logo';
import type { RecordId } from '../record-id';
import { ASSET_CLASS, type PORTFOLIO_TYPE, SECURITY_TYPE } from './enums';

/** Instrument types a user can give a security they define themselves. */
export const CUSTOM_SECURITY_TYPES = [
  SECURITY_TYPE.stock,
  SECURITY_TYPE.etf,
  SECURITY_TYPE.mutual_fund,
  SECURITY_TYPE.bond,
  SECURITY_TYPE.crypto,
  SECURITY_TYPE.other,
] as const;
export type CustomSecurityType = (typeof CUSTOM_SECURITY_TYPES)[number];

/**
 * Every type but crypto is valued and traded like a stock. Crypto differs: its position may go
 * negative.
 */
export const getCustomSecurityAssetClass = ({ securityType }: { securityType: CustomSecurityType }) =>
  securityType === SECURITY_TYPE.crypto ? ASSET_CLASS.crypto : ASSET_CLASS.stocks;

export const CUSTOM_SECURITY_LIMITS = {
  maxPerUser: 200,
  symbolMaxLength: 20,
  nameMaxLength: 150,
  exchangeNameMaxLength: 100,
  /** Prices one request can carry; more would outgrow the default JSON body limit. */
  maxPricesPerRequest: 1500,
  /** The price column is DECIMAL(20, 10): ten digits before the point. */
  maxPrice: 9_999_999_999,
  /** Its ten digits after the point: a smaller price would be stored as 0. Zero itself is allowed. */
  minPositivePrice: 1e-10,
  minPriceDate: '1970-01-01',
} as const;

export interface CustomSecurityPriceInput {
  /** YYYY-MM-DD. */
  date: string;
  /** Per unit, in the security's currency. */
  price: number;
}

export interface CustomSecurityPortfolio extends EntityLogoFields {
  id: RecordId;
  name: string;
  portfolioType: PORTFOLIO_TYPE;
  isTrashed: boolean;
  /** False once everything is sold and only the trades remain. */
  isHeld: boolean;
}

export interface CustomSecurityModel extends EntityLogoFields {
  id: RecordId;
  symbol: string;
  name: string;
  currencyCode: string;
  securityType: CustomSecurityType;
  exchangeName: string | null;
  /** Decimal string, in the security's currency. Null while it has no price. */
  latestPrice: string | null;
  /** YYYY-MM-DD. */
  latestPriceDate: string | null;
  /** Portfolios that hold or traded it. While any exist, the security cannot be deleted. */
  portfolios: CustomSecurityPortfolio[];
}

export interface CreateCustomSecurityBody extends EntityLogoWritePayload {
  symbol: string;
  name: string;
  currencyCode: string;
  securityType: CustomSecurityType;
  exchangeName?: string | null;
  /** The first price. Until there is one, holdings are valued at cost. */
  price?: CustomSecurityPriceInput;
}

/** The currency is fixed at creation: stored prices and trades are in it. */
export type UpdateCustomSecurityBody = Partial<
  Pick<CreateCustomSecurityBody, 'symbol' | 'name' | 'securityType' | 'exchangeName'>
> &
  EntityLogoWritePayload;
