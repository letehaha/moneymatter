import {
  CUSTOM_SECURITY_LIMITS,
  type CreateCustomSecurityBody,
  type CustomSecurityModel,
  type CustomSecurityPortfolio,
  type CustomSecurityType,
  SECURITY_PROVIDER,
  type UpdateCustomSecurityBody,
  getCustomSecurityAssetClass,
} from '@bt/shared/types';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { ConflictError, ValidationError } from '@js/errors';
import { connection } from '@models/connection';
import Holdings from '@models/investments/holdings.model';
import Securities from '@models/investments/securities.model';
import { serializeLogoFields } from '@root/serializers/logo-fields.serializer';
import { applyLogoWrite } from '@services/brand-logos';
import { LOGO_FIELD_KEYS } from '@services/brand-logos/apply-manual-logo-patch';
import { withTransaction } from '@services/common/with-transaction';
import { recalculateHolding } from '@services/investments/holdings/recalculation.service';
import { deleteLogoImage } from '@services/logo-images/logo-images.service';
import { QueryTypes, UniqueConstraintError } from 'sequelize';

import { writePrices } from './write-prices';

interface OwnedSecurityParams {
  userId: number;
  id: string;
}

/** `lock` keeps a holding or a price from being added or removed between a check and the write it guards. */
export const findOwnSecurity = ({ userId, id, lock = false }: OwnedSecurityParams & { lock?: boolean }) =>
  findOrThrowNotFound({
    query: Securities.findOne({ where: { id, ownerUserId: userId }, lock }),
    message: t({ key: 'investments.securityNotFound' }),
  });

const loadLatestPrices = async ({ securityIds }: { securityIds: string[] }) => {
  const rows = (await connection.sequelize.query(
    `SELECT DISTINCT ON ("securityId")
            "securityId", "priceClose", to_char("date" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS "date"
       FROM "SecurityPricings"
      WHERE "securityId" IN (:securityIds)
      ORDER BY "securityId", "SecurityPricings"."date" DESC`,
    { type: QueryTypes.SELECT, replacements: { securityIds } },
  )) as { securityId: string; priceClose: string; date: string }[];

  return new Map(rows.map((row) => [row.securityId, row]));
};

/** Trashed portfolios count too: restoring one brings its holdings back. */
const loadPortfolios = async ({ securityIds }: { securityIds: string[] }) => {
  const rows = (await connection.sequelize.query(
    `SELECT usage."securityId", p."id", p."name", p."portfolioType", p."deletedAt" IS NOT NULL AS "isTrashed",
            COALESCE(h."quantity", 0) <> 0 AS "isHeld",
            ${LOGO_FIELD_KEYS.map((key) => `p."${key}"`).join(', ')}
       FROM (
         SELECT "securityId", "portfolioId" FROM "Holdings" WHERE "securityId" IN (:securityIds)
         UNION
         SELECT "securityId", "portfolioId" FROM "InvestmentTransactions" WHERE "securityId" IN (:securityIds)
       ) usage
       JOIN "Portfolios" p ON p."id" = usage."portfolioId"
       LEFT JOIN "Holdings" h ON h."portfolioId" = usage."portfolioId" AND h."securityId" = usage."securityId"
      ORDER BY p."name"`,
    { type: QueryTypes.SELECT, replacements: { securityIds } },
  )) as ({ securityId: string } & CustomSecurityPortfolio)[];

  return Map.groupBy(rows, (row) => row.securityId);
};

const toModels = async ({ securities }: { securities: Securities[] }): Promise<CustomSecurityModel[]> => {
  if (!securities.length) return [];

  const securityIds = securities.map((security) => security.id);
  const [latestPrices, portfolios] = await Promise.all([
    loadLatestPrices({ securityIds }),
    loadPortfolios({ securityIds }),
  ]);

  return securities.map((security) => {
    const latest = latestPrices.get(security.id);

    return {
      id: security.id,
      symbol: security.symbol!,
      name: security.name!,
      currencyCode: security.currencyCode,
      securityType: security.securityType as CustomSecurityType,
      exchangeName: security.exchangeName,
      ...serializeLogoFields({ entity: security }),
      latestPrice: latest?.priceClose ?? null,
      latestPriceDate: latest?.date ?? null,
      portfolios: (portfolios.get(security.id) ?? []).map(({ securityId: _securityId, ...portfolio }) => portfolio),
    };
  });
};

export const toModel = async ({ security }: { security: Securities }) =>
  (await toModels({ securities: [security] }))[0]!;

const rethrowTakenSymbol =
  ({ symbol }: { symbol: string }) =>
  (error: unknown) => {
    if (error instanceof UniqueConstraintError) {
      throw new ConflictError({ message: t({ key: 'investments.customSecurity.symbolTaken', variables: { symbol } }) });
    }
    throw error;
  };

export const listCustomSecurities = async ({ userId }: { userId: number }): Promise<CustomSecurityModel[]> =>
  toModels({
    securities: await Securities.findAll({ where: { ownerUserId: userId }, order: [['symbol', 'ASC']] }),
  });

export const getCustomSecurity = async ({ userId, id }: OwnedSecurityParams): Promise<CustomSecurityModel> =>
  toModel({ security: await findOwnSecurity({ userId, id }) });

export const createCustomSecurity = withTransaction(
  async ({
    userId,
    symbol,
    name,
    currencyCode,
    securityType,
    exchangeName = null,
    price,
    logoDomain,
    logoInitials,
    logoColor,
    logoIcon,
    logoImage,
  }: CreateCustomSecurityBody & { userId: number }): Promise<CustomSecurityModel> => {
    if ((await Securities.count({ where: { ownerUserId: userId } })) >= CUSTOM_SECURITY_LIMITS.maxPerUser) {
      throw new ValidationError({
        message: t({
          key: 'investments.customSecurity.tooMany',
          variables: { max: CUSTOM_SECURITY_LIMITS.maxPerUser },
        }),
      });
    }

    const logoPatch = await applyLogoWrite({ write: { logoDomain, logoInitials, logoColor, logoIcon, logoImage } });
    const security = await Securities.create({
      ownerUserId: userId,
      providerName: SECURITY_PROVIDER.custom,
      symbol,
      providerSymbol: symbol,
      name,
      currencyCode,
      exchangeName,
      securityType,
      assetClass: getCustomSecurityAssetClass({ securityType }),
      isBrokerageCash: false,
      ...logoPatch,
    }).catch(rethrowTakenSymbol({ symbol }));

    if (price) await writePrices({ securityId: security.id, prices: [price] });

    return toModel({ security });
  },
);

export const updateCustomSecurity = withTransaction(
  async ({
    userId,
    id,
    symbol,
    name,
    securityType,
    exchangeName,
    logoDomain,
    logoInitials,
    logoColor,
    logoIcon,
    logoImage,
  }: UpdateCustomSecurityBody & OwnedSecurityParams): Promise<CustomSecurityModel> => {
    const security = await findOwnSecurity({ userId, id, lock: true });
    const assetClassBefore = security.assetClass;
    const nextSymbol = symbol ?? security.symbol!;
    const logoPatch = await applyLogoWrite({
      write: { logoDomain, logoInitials, logoColor, logoIcon, logoImage },
      stored: security,
    });

    await security
      .update({
        symbol: nextSymbol,
        providerSymbol: nextSymbol,
        ...(name !== undefined && { name }),
        ...(exchangeName !== undefined && { exchangeName }),
        ...(securityType !== undefined && { securityType, assetClass: getCustomSecurityAssetClass({ securityType }) }),
        ...logoPatch,
      })
      .catch(rethrowTakenSymbol({ symbol: nextSymbol }));

    // A stored quantity is floored at zero for everything but crypto.
    if (security.assetClass !== assetClassBefore) {
      const holdings = await Holdings.findAll({ where: { securityId: id }, attributes: ['portfolioId'] });
      for (const { portfolioId } of holdings) await recalculateHolding({ portfolioId, securityId: id });
    }

    return toModel({ security });
  },
);

export const deleteCustomSecurity = withTransaction(async ({ userId, id }: OwnedSecurityParams): Promise<void> => {
  const security = await findOwnSecurity({ userId, id, lock: true });

  // The foreign keys cascade: deleting a held security would drop its trades and leave the cash they moved.
  const portfolios = (await loadPortfolios({ securityIds: [id] })).get(id) ?? [];
  if (portfolios.length) {
    throw new ConflictError({
      message: t({
        key: 'investments.customSecurity.inUse',
        variables: { portfolios: portfolios.map(({ name }) => name).join(', ') },
      }),
    });
  }

  await deleteLogoImage({ id: security.logoImageId });
  await security.destroy();
});
