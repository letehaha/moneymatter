import { GIFT_CODE_VALID_MONTHS } from '@bt/shared/types';
import { logger } from '@js/utils/logger';
import Gifts from '@models/gifts.model';
import { appName, fromEmail } from '@services/email';
import { sendEmail } from '@services/email/send-email';
import { addMonths } from 'date-fns';
import { Op } from 'sequelize';

import { SUPPORT_EMAIL, planName } from '../send-subscription-welcome-email';
import { buildGiftBuyerHtml, buildGiftRecipientHtml, giftRecipientSubject } from './gift-email-html';

export const giftCodeExpiresAt = ({ sentAt }: { sentAt: Date }) => addMonths(sentAt, GIFT_CODE_VALID_MONTHS);

/** Best-effort: the purchase already stands, so a failed send is only logged. */
export async function sendGiftBuyerConfirmation({ gift }: { gift: Gifts }): Promise<void> {
  try {
    const result = await sendEmail({
      from: `${appName} <${fromEmail}>`,
      to: gift.buyerEmail,
      replyTo: SUPPORT_EMAIL,
      subject: `Your ${planName({ tier: gift.tier })} gift for ${gift.recipientName}`,
      html: buildGiftBuyerHtml({ gift }),
    });
    if (result?.error) throw new Error(`${result.error.name}: ${result.error.message}`);
  } catch (error) {
    logger.error({ message: '[GiftBuyerEmail] Failed to send', error: error as Error }, { giftId: gift.id });
  }
}

/**
 * Claims the gift by stamping `sentAt` before sending, so two runs never both email it.
 * A failed send clears the stamp again and the next run retries.
 */
export async function deliverGift({ giftId }: { giftId: string }): Promise<boolean> {
  const now = new Date();
  const [, rows] = await Gifts.update(
    { sentAt: now },
    {
      where: { id: giftId, sentAt: null, refundedAt: null, deliverAt: { [Op.lte]: now } },
      returning: true,
    },
  );
  const gift = rows[0];
  if (!gift) return false;

  try {
    const result = await sendEmail({
      from: `${appName} <${fromEmail}>`,
      to: gift.recipientEmail,
      replyTo: SUPPORT_EMAIL,
      subject: giftRecipientSubject({ gift }),
      html: buildGiftRecipientHtml({ gift, expiresAt: giftCodeExpiresAt({ sentAt: gift.sentAt ?? now }) }),
    });
    if (result?.error) throw new Error(`${result.error.name}: ${result.error.message}`);
    return true;
  } catch (error) {
    logger.error(
      { message: '[GiftEmail] Failed to send, will retry', error: error as Error },
      { code: 'GIFT_DELIVERY_EMAIL_FAILED', giftId },
    );
    try {
      await Gifts.update({ sentAt: null }, { where: { id: giftId } });
    } catch (resetError) {
      logger.error(
        {
          message: '[GiftEmail] Failed to release the claim, the gift will not be retried',
          error: resetError as Error,
        },
        { code: 'GIFT_DELIVERY_RESET_FAILED', giftId },
      );
    }
    return false;
  }
}

export async function deliverDueGifts(): Promise<{ sent: number; failed: number }> {
  const due = await Gifts.findAll({
    where: { sentAt: null, refundedAt: null, deliverAt: { [Op.lte]: new Date() } },
    attributes: ['id'],
  });
  let sent = 0;
  for (const { id } of due) {
    if (await deliverGift({ giftId: id })) sent += 1;
  }
  return { sent, failed: due.length - sent };
}
