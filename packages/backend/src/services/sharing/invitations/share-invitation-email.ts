import {
  RESOURCE_TYPES,
  ResourceType,
  SHARE_PERMISSIONS,
  ShareInvitationEmailOutcome,
  SharePermission,
  SharePolicy,
  TRANSACTIONS_WRITE_SCOPES,
  isTestEmail,
} from '@bt/shared/types';
import { logger } from '@js/utils/logger';
import {
  appName,
  appUrl,
  button,
  buildEmailShell,
  detailsTable,
  firstWord,
  formatEmailDate,
  fromEmail,
  heading,
  paragraph,
  resend,
  smallPrint,
} from '@services/email';

const PERMISSION_LABELS: Record<SharePermission, string> = {
  [SHARE_PERMISSIONS.read]: 'View only',
  [SHARE_PERMISSIONS.write]: 'Can edit',
  [SHARE_PERMISSIONS.manage]: 'Can manage',
};

const TRACKER_PERMISSION_LABELS: Record<SharePermission, string> = {
  [SHARE_PERMISSIONS.read]: 'View only',
  [SHARE_PERMISSIONS.write]: 'Attach own transactions',
  [SHARE_PERMISSIONS.manage]: 'Manage',
};

// Household invitations have their own email template — this map is only hit
// for per-resource invitations. Keep the household entry for type
// exhaustiveness; if it ever appears in copy, the wording is reasonable.
const RESOURCE_TYPE_LABELS: Record<ResourceType, string> = {
  account: 'account',
  household: 'household',
  tracker: 'tracker',
};

const policySummary = ({ permission, policy }: { permission: SharePermission; policy: SharePolicy | null }) => {
  if (permission === SHARE_PERMISSIONS.read) return null;
  const scope = policy?.transactionsWriteScope ?? TRANSACTIONS_WRITE_SCOPES.all;
  return scope === TRANSACTIONS_WRITE_SCOPES.own
    ? 'Only transactions you add yourself'
    : 'Any transaction on the account';
};

export const invitationAccess = ({
  resourceType,
  permission,
  policy,
}: {
  resourceType: ResourceType;
  permission: SharePermission;
  policy: SharePolicy | null;
}) => {
  const isTracker = resourceType === RESOURCE_TYPES.tracker;
  return {
    permissionLabel: (isTracker ? TRACKER_PERMISSION_LABELS : PERMISSION_LABELS)[permission],
    summaryLine: isTracker ? null : policySummary({ permission, policy }),
  };
};

interface SendInvitationEmailParams {
  toEmail: string;
  ownerDisplayName: string;
  resourceType: ResourceType;
  resourceName: string;
  permission: SharePermission;
  policy: SharePolicy | null;
  token: string;
  expiresAt: Date;
  /** Drives the "create an account with this email to accept" hint for invitees who
   *  don't have an account yet. */
  recipientIsRegistered: boolean;
}

/**
 * Outcome of an inline send. Callers surface each case differently: `'sent'` and
 * `'skipped'` (no email provider configured) are silent, `'failed'` warns the inviter that
 * the row exists but nothing was delivered.
 */
type SendInvitationEmailOutcome =
  | { status: 'sent'; messageId: string | null }
  | { status: Exclude<ShareInvitationEmailOutcome, 'sent'> };

/**
 * Sends an invitation email via Resend. Inline send (no queue) — failures are logged but
 * don't block the API response, since the in-app notification is the secondary fallback.
 *
 * Returns a tagged outcome so callers can distinguish "Resend isn't configured" from
 * "Resend tried and failed".
 */
export const sendInvitationEmail = async ({
  toEmail,
  ownerDisplayName,
  resourceType,
  resourceName,
  permission,
  policy,
  token,
  expiresAt,
  recipientIsRegistered,
}: SendInvitationEmailParams): Promise<SendInvitationEmailOutcome> => {
  if (!resend) {
    logger.warn('[ShareInvitationEmail] Resend not configured; skipping send');
    return { status: 'skipped' };
  }

  if (isTestEmail(toEmail)) {
    logger.info(`[ShareInvitationEmail] Skipped (test recipient): ${toEmail}`);
    return { status: 'skipped' };
  }

  // Query-param deep-link — dashboard layout watches for `invitation_token` and pops
  // the share-invitation dialog. The landing path matches the resource flavour so the
  // recipient lands somewhere they expect to see this share even before opening the
  // dialog; the dialog itself overlays whatever route the user ended up on.
  const isTracker = resourceType === RESOURCE_TYPES.tracker;
  const landingPath = isTracker ? '/planned/trackers' : '/accounts';
  const acceptUrl = `${appUrl}${landingPath}?invitation_token=${encodeURIComponent(token)}`;
  const html = buildEmailHtml({
    ownerDisplayName,
    resourceTypeLabel: RESOURCE_TYPE_LABELS[resourceType],
    resourceName,
    ...invitationAccess({ resourceType, permission, policy }),
    acceptUrl,
    expiresAt,
    recipientIsRegistered,
  });

  try {
    const result = await resend.emails.send({
      from: `${appName} <${fromEmail}>`,
      to: toEmail,
      subject: `${ownerDisplayName} shared "${resourceName}" with you`,
      html,
    });
    logger.info(`[ShareInvitationEmail] Sent to ${toEmail}, resendId: ${result.data?.id}`);
    return { status: 'sent', messageId: result.data?.id ?? null };
  } catch (error) {
    // Stable `code` lets ops dashboards group/alert on email-delivery failures without
    // depending on the dynamic message text or error class. logger.error already auto-captures
    // to Sentry (see logger.ts), so this is enrichment, not double-reporting.
    logger.error(
      {
        message: '[ShareInvitationEmail] Failed to send invitation email',
        error: error as Error,
      },
      { code: 'SHARE_INVITATION_EMAIL_FAILED', resourceType, resourceName },
    );
    return { status: 'failed' };
  }
};

export const buildEmailHtml = ({
  ownerDisplayName,
  resourceTypeLabel,
  resourceName,
  permissionLabel,
  summaryLine,
  acceptUrl,
  expiresAt,
  recipientIsRegistered,
}: {
  ownerDisplayName: string;
  resourceTypeLabel: string;
  resourceName: string;
  permissionLabel: string;
  summaryLine: string | null;
  acceptUrl: string;
  expiresAt: Date;
  recipientIsRegistered: boolean;
}) => {
  const article = /^[aeiou]/i.test(resourceTypeLabel) ? 'an' : 'a';
  const signupHint = recipientIsRegistered ? '' : `New to ${appName}? Sign up with this email address to accept. `;

  return buildEmailShell({
    innerHtml:
      heading({
        text: `${firstWord({ text: ownerDisplayName })} shared ${article} ${resourceTypeLabel} with you`,
      }) +
      paragraph({ text: `${ownerDisplayName} invited you to ${article} ${resourceTypeLabel} on ${appName}.` }) +
      detailsTable({
        rows: [
          { label: `${resourceTypeLabel.charAt(0).toUpperCase()}${resourceTypeLabel.slice(1)}`, value: resourceName },
          { label: 'Access', value: permissionLabel, sub: summaryLine },
          { label: 'Accept by', value: formatEmailDate({ date: expiresAt }) },
        ],
      }) +
      button({ label: 'View invitation', href: acceptUrl }) +
      smallPrint({ text: `${signupHint}Not expecting this? Ignore this email and the invitation lapses.` }),
    reason: `You get this email because someone invited this address on ${appName}.`,
  });
};
