import { type AIAllowance, type Entitlements, PLANS } from '@bt/shared/types';
import { IOS_APP_ORIGIN } from '@common/const/ios-app-origin';
import type { Request } from 'express';

// The Android app sends the same expo-origin, so only builds that predate x-app-platform fall back to it.
export const isIosClient = ({ req }: { req: Request }): boolean => {
  const platform = req.get('x-app-platform');
  return platform ? platform === 'ios' : req.get('expo-origin') === IOS_APP_ORIGIN;
};

/** Shipped iOS builds fail to decode an unknown tier, so they see Premium as the Plus it includes (MM-232). */
export const entitlementsForClient = ({ req, entitlements }: { req: Request; entitlements: Entitlements }) =>
  isIosClient({ req })
    ? {
        ...entitlements,
        subscriptions: entitlements.subscriptions.map((s) =>
          s.tier === PLANS.premium ? { ...s, tier: PLANS.plus } : s,
        ),
      }
    : entitlements;

export const aiAllowanceForClient = ({ req, aiAllowance }: { req: Request; aiAllowance: AIAllowance | null }) =>
  aiAllowance?.plan === PLANS.premium && isIosClient({ req }) ? { ...aiAllowance, plan: PLANS.plus } : aiAllowance;
