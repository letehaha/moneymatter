import {
  type RecordId,
  TRACKED_SECURITIES_LIMIT,
  type TrackSecurityBody,
  type TrackedSecurityModel,
} from '@bt/shared/types';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import { logger } from '@js/utils';
import Securities from '@models/investments/securities.model';
import TrackedSecurities from '@models/investments/tracked-securities.model';
import { withTransaction } from '@services/common/with-transaction';
import { syncHistoricalPrices } from '@services/investments/securities-price/historical-sync.service';
import { addSecurityFromSearch } from '@services/investments/securities/add-from-search.service';
import { dailyChangePercent } from '@services/investments/watchlist/alert-condition';
import { getDailyCloses } from '@services/investments/watchlist/daily-closes';
import { serializeSecurity } from '@services/investments/watchlist/get-watchlist.service';
import { Op } from 'sequelize';

/** In the order given, each with its last daily close. */
const buildTrackedSecurities = async ({
  securityIds,
}: {
  securityIds: RecordId[];
}): Promise<TrackedSecurityModel[]> => {
  if (!securityIds.length) return [];

  const [securities, closes] = await Promise.all([
    Securities.findAll({ where: { id: { [Op.in]: securityIds } } }),
    getDailyCloses({ securityIds }),
  ]);
  const securitiesById = new Map(securities.map((security) => [security.id, security]));

  return securityIds.map((securityId) => {
    const security = securitiesById.get(securityId)!;
    const close = closes.get(securityId);
    return {
      security: {
        ...serializeSecurity({ security }),
        providerName: security.providerName,
        providerSymbol: security.providerSymbol,
      },
      lastClose: close?.last.price ?? null,
      lastCloseDate: close?.last.day ?? null,
      changePercent: close ? dailyChangePercent({ closes: close }) : null,
    };
  });
};

export const listTrackedSecurities = async ({ userId }: { userId: number }): Promise<TrackedSecurityModel[]> => {
  // Ids are UUIDv7, so id order is the order the securities were added in.
  const rows = await TrackedSecurities.findAll({ where: { userId }, order: [['id', 'ASC']] });
  return buildTrackedSecurities({ securityIds: rows.map((row) => row.securityId) });
};

/** Tracking an already tracked security changes nothing, at the cap too. */
const trackSecurityImpl = async ({ userId, securityId }: { userId: number; securityId: RecordId }) => {
  await findOrThrowNotFound({
    // Custom securities can't be tracked: closes rely on daily provider prices.
    query: Securities.findOne({ where: { id: securityId, ownerUserId: null } }),
    message: t({ key: 'investments.securityNotFound' }),
  });

  const where = { userId, securityId };
  const isTracked = !!(await TrackedSecurities.findOne({ where }));
  if (!isTracked && (await TrackedSecurities.count({ where: { userId } })) >= TRACKED_SECURITIES_LIMIT) {
    throw new ValidationError({
      message: t({ key: 'investments.trackedSecurities.tooMany', variables: { max: TRACKED_SECURITIES_LIMIT } }),
    });
  }

  const [, created] = await TrackedSecurities.findOrCreate({ where });
  return { created };
};

export const trackSecurity = async ({
  userId,
  ...source
}: { userId: number } & TrackSecurityBody): Promise<TrackedSecurityModel> => {
  const securityId =
    'searchResult' in source
      ? // Only completed days' closes are shown, so the provider's live quote isn't worth the wait.
        (await addSecurityFromSearch({ searchResult: source.searchResult, skipPriceFetch: true })).security.id
      : source.securityId;
  const { created } = await withTransaction(trackSecurityImpl)({ userId, securityId });

  if (created) {
    syncHistoricalPrices(securityId).catch((error) => {
      logger.error(
        { message: 'Background historical price sync failed for a tracked security', error: error as Error },
        { code: 'TRACKED_SECURITY_PRICE_SYNC_FAILED', securityId },
      );
    });
  }

  return (await buildTrackedSecurities({ securityIds: [securityId] }))[0]!;
};

export const untrackSecurity = withTransaction(
  async ({ userId, securityId }: { userId: number; securityId: RecordId }): Promise<void> => {
    await TrackedSecurities.destroy({ where: { userId, securityId } });
  },
);
