import { ResourceType, isTestEmail } from '@bt/shared/types';
import { logger } from '@js/utils/logger';
import {
  appName,
  appUrl,
  button,
  buildEmailShell,
  firstWord,
  fromEmail,
  heading,
  paragraph,
  resend,
  smallPrint,
} from '@services/email';

// Household revocation has its own email template — this map is only hit for
// per-resource revokes. Keep the household entry for type exhaustiveness; if it
// ever appears in copy, the wording is reasonable.
const RESOURCE_TYPE_LABELS: Record<ResourceType, string> = {
  account: 'account',
  household: 'household',
  tracker: 'tracker',
};

// Owners managing a resource land on the dashboard surface that lists that
// resource type. Mirrors the deep-link strategy in share-invitation-email.ts.
const RESOURCE_OWNER_MANAGE_PATHS: Record<ResourceType, string> = {
  account: '/accounts',
  tracker: '/planned/trackers',
  household: '/settings/sharing',
};

interface SendShareRevokedEmailParams {
  toEmail: string;
  ownerDisplayName: string;
  resourceType: ResourceType;
  resourceName: string;
}

/**
 * Notifies a recipient that their access to a shared resource was revoked. Inline send;
 * failures are logged (with stable `code` for ops dashboards) but do not fail the request
 * — the in-app notification is the durable record.
 */
export const sendShareRevokedEmail = async ({
  toEmail,
  ownerDisplayName,
  resourceType,
  resourceName,
}: SendShareRevokedEmailParams): Promise<string | null> => {
  if (!resend) {
    logger.warn('[ShareRevokedEmail] Resend not configured; skipping send');
    return null;
  }

  if (isTestEmail(toEmail)) {
    logger.info(`[ShareRevokedEmail] Skipped (test recipient): ${toEmail}`);
    return null;
  }

  const sharedWithMeUrl = `${appUrl}/settings/sharing`;
  const html = buildShareRevokedHtml({
    ownerDisplayName,
    resourceTypeLabel: RESOURCE_TYPE_LABELS[resourceType],
    resourceName,
    sharedWithMeUrl,
  });

  try {
    const result = await resend.emails.send({
      from: `${appName} <${fromEmail}>`,
      to: toEmail,
      subject: `Your access to "${resourceName}" ended`,
      html,
    });
    logger.info(`[ShareRevokedEmail] Sent to ${toEmail}, resendId: ${result.data?.id}`);
    return result.data?.id ?? null;
  } catch (error) {
    logger.error(
      {
        message: '[ShareRevokedEmail] Failed to send revocation email',
        error: error as Error,
      },
      { code: 'SHARE_REVOKED_EMAIL_FAILED', resourceType, resourceName },
    );
    return null;
  }
};

interface SendShareLeftEmailParams {
  toEmail: string;
  recipientDisplayName: string;
  resourceType: ResourceType;
  resourceName: string;
}

/**
 * Notifies an owner that a recipient voluntarily left their share. Same delivery semantics
 * as `sendShareRevokedEmail` — best-effort, logged on failure.
 */
export const sendShareLeftEmail = async ({
  toEmail,
  recipientDisplayName,
  resourceType,
  resourceName,
}: SendShareLeftEmailParams): Promise<string | null> => {
  if (!resend) {
    logger.warn('[ShareLeftEmail] Resend not configured; skipping send');
    return null;
  }

  if (isTestEmail(toEmail)) {
    logger.info(`[ShareLeftEmail] Skipped (test recipient): ${toEmail}`);
    return null;
  }

  const manageUrl = `${appUrl}${RESOURCE_OWNER_MANAGE_PATHS[resourceType]}`;
  const html = buildShareLeftHtml({
    recipientDisplayName,
    resourceTypeLabel: RESOURCE_TYPE_LABELS[resourceType],
    resourceName,
    manageUrl,
  });

  try {
    const result = await resend.emails.send({
      from: `${appName} <${fromEmail}>`,
      to: toEmail,
      subject: `${recipientDisplayName} left "${resourceName}"`,
      html,
    });
    logger.info(`[ShareLeftEmail] Sent to ${toEmail}, resendId: ${result.data?.id}`);
    return result.data?.id ?? null;
  } catch (error) {
    logger.error(
      {
        message: '[ShareLeftEmail] Failed to send share-left email',
        error: error as Error,
      },
      { code: 'SHARE_LEFT_EMAIL_FAILED', resourceType, resourceName },
    );
    return null;
  }
};

const article = ({ label }: { label: string }) => (/^[aeiou]/i.test(label) ? 'an' : 'a');

export const buildShareRevokedHtml = ({
  ownerDisplayName,
  resourceTypeLabel,
  resourceName,
  sharedWithMeUrl,
}: {
  ownerDisplayName: string;
  resourceTypeLabel: string;
  resourceName: string;
  sharedWithMeUrl: string;
}) =>
  buildEmailShell({
    innerHtml:
      heading({ text: `Your access to ${resourceName} ended` }) +
      paragraph({
        text: `${ownerDisplayName} removed your access to the ${resourceTypeLabel} ${resourceName}. It no longer shows in your shared list.`,
      }) +
      button({ label: 'View shared with me', href: sharedWithMeUrl }) +
      smallPrint({ text: `Think this is a mistake? Ask ${firstWord({ text: ownerDisplayName })} directly.` }),
    reason: `You get this email because someone shared ${article({ label: resourceTypeLabel })} ${resourceTypeLabel} with you on ${appName}.`,
  });

export const buildShareLeftHtml = ({
  recipientDisplayName,
  resourceTypeLabel,
  resourceName,
  manageUrl,
}: {
  recipientDisplayName: string;
  resourceTypeLabel: string;
  resourceName: string;
  manageUrl: string;
}) =>
  buildEmailShell({
    innerHtml:
      heading({ text: `${firstWord({ text: recipientDisplayName })} left ${resourceName}` }) +
      paragraph({
        text: `${recipientDisplayName} no longer sees the ${resourceTypeLabel} ${resourceName} you shared with them.`,
      }) +
      button({ label: 'Manage sharing', href: manageUrl }) +
      smallPrint({ text: 'Nothing to do. You can invite them again any time.' }),
    reason: `You get this email because you share ${article({ label: resourceTypeLabel })} ${resourceTypeLabel} on ${appName}.`,
  });
