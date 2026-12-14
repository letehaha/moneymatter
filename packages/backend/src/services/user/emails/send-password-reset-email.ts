import { logger } from '@js/utils/logger';
import {
  appName,
  button,
  buildEmailShell,
  callout,
  fromEmail,
  heading,
  linkFallback,
  paragraph,
  smallPrint,
} from '@services/email';
import { sendEmail } from '@services/email/send-email';

export const buildPasswordResetHtml = ({ url }: { url: string }): string =>
  buildEmailShell({
    innerHtml:
      heading({ text: 'Reset your password' }) +
      paragraph({ text: `We got a request to reset the password for your ${appName} account.` }) +
      button({ label: 'Reset password', href: url }) +
      smallPrint({ text: 'The link expires in 1 hour. Resetting your password signs you out of all devices.' }) +
      callout({
        lead: "Didn't ask for this?",
        text: 'Ignore this email. Your password stays the same, and nobody can change it without this link.',
      }) +
      linkFallback({ url }),
    reason: `You get this email because you have a ${appName} account.`,
  });

export const sendPasswordResetEmail = async ({
  email,
  url,
  userId,
}: {
  email: string;
  url: string;
  userId: string;
}): Promise<void> => {
  try {
    const result = await sendEmail({
      from: `${appName} <${fromEmail}>`,
      to: email,
      subject: `Reset your ${appName} password`,
      html: buildPasswordResetHtml({ url }),
    });
    if (result?.error) {
      logger.error(`[PasswordResetEmail] Failed to send: ${result.error.name}: ${result.error.message}`, { userId });
      return;
    }
    if (result) logger.info(`[PasswordResetEmail] Sent to user ${userId}, resendId: ${result.data?.id}`);
  } catch (error) {
    logger.error({ message: '[PasswordResetEmail] Failed to send', error: error as Error }, { userId });
  }
};
