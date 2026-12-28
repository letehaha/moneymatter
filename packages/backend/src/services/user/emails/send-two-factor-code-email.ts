import { logger } from '@js/utils/logger';
import {
  MONO_FONT,
  appName,
  buildEmailShell,
  callout,
  escapeHtml,
  fromEmail,
  heading,
  layoutRow,
  paragraph,
  smallPrint,
} from '@services/email';
import { sendEmail } from '@services/email/send-email';

export const buildTwoFactorCodeHtml = ({ code }: { code: string }): string =>
  buildEmailShell({
    innerHtml:
      heading({ text: 'Your sign-in code' }) +
      paragraph({ text: `Enter this code to finish signing in to ${appName}.` }) +
      layoutRow({
        inner: `<p class="tint t1" style="margin: 0; display: inline-block; padding: 14px 16px 14px 22px; background-color: #f7f5fd; border: 1px solid #ece8f8; border-radius: 8px; font-family: ${MONO_FONT}; font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #18181b">${escapeHtml(code)}</p>`,
        style: 'padding: 28px 40px 0 40px',
      }) +
      smallPrint({ text: 'The code expires in 3 minutes.' }) +
      callout({
        lead: "Didn't try to sign in?",
        text: 'Someone entered your password. Change it now.',
      }),
    reason: `You get this email because two-factor authentication is on for your ${appName} account.`,
  });

/** False when the send failed. A skipped send (no mail provider, test recipient) counts as sent. */
export const sendTwoFactorCodeEmail = async ({
  email,
  code,
  userId,
}: {
  email: string;
  code: string;
  userId: string;
}): Promise<boolean> => {
  try {
    const result = await sendEmail({
      from: `${appName} <${fromEmail}>`,
      to: email,
      subject: `Your ${appName} sign-in code`,
      html: buildTwoFactorCodeHtml({ code }),
    });
    if (result?.error) {
      logger.error(`[TwoFactorCodeEmail] Failed to send: ${result.error.name}: ${result.error.message}`, { userId });
      return false;
    }
    if (result) logger.info(`[TwoFactorCodeEmail] Sent to user ${userId}, resendId: ${result.data?.id}`);
    return true;
  } catch (error) {
    logger.error({ message: '[TwoFactorCodeEmail] Failed to send', error: error as Error }, { userId });
    return false;
  }
};
