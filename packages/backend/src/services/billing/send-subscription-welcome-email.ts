import { type BillingTier, RESOURCE_TYPES, SEATS_BY_PLAN } from '@bt/shared/types';
import { logger } from '@js/utils/logger';
import ResourceShares from '@models/resource-shares.model';
import Users from '@models/users.model';
import { appName, fromEmail } from '@services/email';
import { sendEmail } from '@services/email/send-email';
import { getEmailForUser } from '@services/sharing/find-user-by-email.service';
import { Op } from 'sequelize';

import {
  type SeatsInfo,
  type WelcomeClosing,
  type WelcomeTrigger,
  buildSubscriptionWelcomeHtml,
  subscriptionWelcomeSubject,
} from './subscription-welcome-email-html';

export const SUPPORT_EMAIL = 'support@moneymatter.app';

export const planName = ({ tier }: { tier: string }) => `${appName} ${tier.charAt(0).toUpperCase()}${tier.slice(1)}`;

const loadSeats = async ({ userId, total }: { userId: number; total: number }) => {
  const [user, accepted] = await Promise.all([
    Users.findByPk(userId, { attributes: ['firstName', 'lastName'] }),
    ResourceShares.count({
      where: { resourceType: RESOURCE_TYPES.household, resourceId: String(userId), acceptedAt: { [Op.not]: null } },
    }),
  ]);
  return {
    initials: `${user?.firstName?.trim()[0] ?? ''}${user?.lastName?.trim()[0] ?? ''}`.toUpperCase(),
    used: Math.min(accepted, total),
  };
};

/** Best-effort: the subscription is already mirrored, so a failed send is only logged. */
export const sendSubscriptionWelcomeEmail = async ({
  userId,
  tier,
  closing,
  trigger = 'none',
}: {
  userId: number;
  tier: BillingTier;
  closing: WelcomeClosing;
  trigger?: WelcomeTrigger;
}): Promise<void> => {
  try {
    const total = SEATS_BY_PLAN[tier];
    const [to, loaded] = await Promise.all([
      getEmailForUser({ userId }),
      loadSeats({ userId, total }).catch((error) => {
        logger.warn('[SubscriptionWelcomeEmail] Seats failed to load; sending without them', {
          code: 'SUBSCRIPTION_WELCOME_SEATS_FAILED',
          userId,
          error: (error as Error).message,
        });
        return null;
      }),
    ]);
    if (!to) {
      logger.warn('[SubscriptionWelcomeEmail] Skipped: no email on record', { userId, tier });
      return;
    }

    const seats: SeatsInfo = {
      initials: loaded?.initials || to[0]?.toUpperCase() || '?',
      used: loaded?.used ?? 0,
      total,
    };
    const result = await sendEmail({
      from: `${appName} <${fromEmail}>`,
      to,
      replyTo: SUPPORT_EMAIL,
      subject: subscriptionWelcomeSubject({ tier, closing }),
      html: buildSubscriptionWelcomeHtml({ tier, closing, seats, trigger }),
    });
    if (result?.error) throw new Error(`${result.error.name}: ${result.error.message}`);
    if (result) logger.info(`[SubscriptionWelcomeEmail] Sent to user ${userId}, resendId: ${result.data?.id}`);
  } catch (error) {
    logger.error(
      { message: '[SubscriptionWelcomeEmail] Failed to send', error: error as Error },
      { code: 'SUBSCRIPTION_WELCOME_EMAIL_FAILED', userId, tier },
    );
  }
};
