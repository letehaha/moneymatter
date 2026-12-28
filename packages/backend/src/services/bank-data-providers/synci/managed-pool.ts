import { DEACTIVATION_REASON, MANAGED_SYNC_BANK_LIMIT, PLANS, isEntitledSubscription } from '@bt/shared/types';
import BankDataProviderConnections from '@models/bank-data-provider-connections.model';
import BillingSubscriptions from '@models/billing-subscriptions.model';
import Users from '@models/users.model';
import { Op } from 'sequelize';

import { MANAGED_CONNECTIONS_WHERE } from './is-managed-connection';
import type { SynciMetadata } from './types';

/** Bank connections bought from Synci, shared by every Premium user. Synci's API doesn't report it; unset means no cap. */
const getManagedPoolSize = (): number | null => {
  const raw = process.env.SYNCI_MANAGED_POOL_SIZE?.trim();
  if (!raw) return null;
  const size = Number(raw);
  // A typo closes Premium instead of lifting the cap.
  return Number.isInteger(size) && size > 0 ? size : 0;
};

/** Lapsed connections count until they are deleted at Synci. A restored one has no Synci user. */
const findConnectedUserIds = async (): Promise<number[]> => {
  const rows = await BankDataProviderConnections.findAll({
    where: MANAGED_CONNECTIONS_WHERE,
    attributes: ['userId', 'metadata'],
  });
  return rows
    .filter(({ metadata }) => (metadata as SynciMetadata).deactivationReason !== DEACTIVATION_REASON.RESTORED)
    .map(({ userId }) => userId);
};

const findPremiumUserIds = async (): Promise<number[]> => {
  const [granted, subscriptions] = await Promise.all([
    Users.findAll({
      where: { [Op.or]: [{ plan: PLANS.premium }, { lifetimePlan: PLANS.premium }] },
      attributes: ['id'],
    }),
    BillingSubscriptions.findAll({
      where: { tier: PLANS.premium, currentPeriodEndsAt: { [Op.gt]: new Date() } },
      attributes: ['userId', 'status', 'currentPeriodEndsAt', 'currentPeriodStartsAt'],
    }),
  ]);
  return [...granted.map(({ id }) => id), ...subscriptions.filter(isEntitledSubscription).map(({ userId }) => userId)];
};

/** Every holder may connect the plan's full bank limit, so a user gets in only while that many slots are free. */
const isTakenByOthers = ({ holders, userId, size }: { holders: number[]; userId: number; size: number }) =>
  (new Set(holders.filter((id) => id !== userId)).size + 1) * MANAGED_SYNC_BANK_LIMIT.plan > size;

/** Whether other users' Premium plans and banks already reserve the whole pool, so Premium isn't sold. */
export const isPremiumPoolFull = async ({ userId }: { userId: number }): Promise<boolean> => {
  const size = getManagedPoolSize();
  if (size === null) return false;
  const [premium, connected] = await Promise.all([findPremiumUserIds(), findConnectedUserIds()]);
  return isTakenByOthers({ holders: [...premium, ...connected], userId, size });
};

/**
 * Only users who connected count, so Premium sold past a full pool (a race, a gift, a Stripe portal
 * upgrade) goes to whoever connects first.
 */
export const isBankPoolFull = async ({ userId }: { userId: number }): Promise<boolean> => {
  const size = getManagedPoolSize();
  if (size === null) return false;
  return isTakenByOthers({ holders: await findConnectedUserIds(), userId, size });
};
