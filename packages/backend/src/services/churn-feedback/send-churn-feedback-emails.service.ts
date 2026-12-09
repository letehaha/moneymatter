import { isEntitledSubscription, USER_ROLES } from '@bt/shared/types';
import { authPool } from '@config/auth';
import { logger } from '@js/utils/logger';
import { trackChurnFeedbackEmailSent } from '@js/utils/posthog';
import BillingSubscriptions from '@models/billing-subscriptions.model';
import { connection } from '@models/index';
import UserFeedbackEmails, { FEEDBACK_EMAIL_TYPES, type FeedbackEmailType } from '@models/user-feedback-emails.model';
import { SUPPORT_EMAIL } from '@services/billing/send-subscription-welcome-email';
import { sendEmail } from '@services/email/send-email';
import { getEntitlementsByUserId } from '@services/entitlements/resolve-entitlements.service';
import { getUserSettings } from '@services/user-settings/get-user-settings';
import { differenceInCalendarDays, subDays } from 'date-fns';
import { Op, QueryTypes, UniqueConstraintError } from 'sequelize';

import { getFeedbackEmailCopy } from './copy';

const DAILY_EMAIL_CAP = 30;
const MIN_ACTIVE_DAYS = 3;
const QUIET_AFTER_DAYS = 14;
const TRIAL_ENDED_MIN_DAYS = 2;
const LOOKBACK_DAYS = 90;
const LATE_TRIAL_DAYS = 14;
const SENDER = `Dmytro from MoneyMatter <${SUPPORT_EMAIL}>`;

interface ActivityRow {
  userId: number;
  authUserId: string | null;
  trialEndsAt: Date | null;
  activeDays: number;
  lastActiveDay: string | null;
  trialActiveDays: number;
  lateTrialActiveDays: number;
  manualDays: number;
  lastManualAt: Date | null;
  trialManualDays: number;
  lateTrialManualTx: number;
}

interface Candidate {
  userId: number;
  authUserId: string | null;
  type: FeedbackEmailType;
  triggeredAt: Date;
  activeDays: number;
  /** Email A while UserActiveDays holds under 14 days of history: logged in dry-run, never sent. */
  gated: boolean;
}

/**
 * Activity per user who has an account and a transaction and was never emailed. Active days
 * come from UserActiveDays or from days with manual transactions, whichever is higher.
 */
const loadActivity = (): Promise<ActivityRow[]> =>
  connection.sequelize.query(
    `-- planned-ok: creating a planned transaction is activity like any other
    SELECT u.id AS "userId", u."authUserId", u."trialEndsAt",
            ua.days AS "activeDays", ua.last AS "lastActiveDay", ua.trial_days AS "trialActiveDays",
            ua.late_trial AS "lateTrialActiveDays",
            m.days AS "manualDays", m.last AS "lastManualAt", m.trial_days AS "trialManualDays",
            m.late_trial AS "lateTrialManualTx"
       FROM "Users" u
       CROSS JOIN LATERAL (
         SELECT count(*)::int AS days, max(d."date")::text AS last,
                count(*) FILTER (WHERE d."date" < u."trialEndsAt")::int AS trial_days,
                count(*) FILTER (WHERE d."date" >= u."trialEndsAt" - make_interval(days => :lateTrialDays)
                                   AND d."date" < u."trialEndsAt")::int AS late_trial
           FROM "UserActiveDays" d WHERE d."userId" = u.id
       ) ua
       CROSS JOIN LATERAL (
         SELECT count(DISTINCT (t."createdAt" AT TIME ZONE 'UTC')::date)::int AS days, max(t."createdAt") AS last,
                count(DISTINCT (t."createdAt" AT TIME ZONE 'UTC')::date) FILTER (WHERE t."createdAt" < u."trialEndsAt")::int AS trial_days,
                count(*) FILTER (WHERE t."createdAt" >= u."trialEndsAt" - make_interval(days => :lateTrialDays)
                                   AND t."createdAt" < u."trialEndsAt")::int AS late_trial
           FROM "Transactions" t WHERE t."userId" = u.id AND t."accountType" = 'system'
       ) m
      WHERE u.role <> :demoRole
        AND EXISTS (SELECT 1 FROM "Accounts" a WHERE a."userId" = u.id)
        AND EXISTS (SELECT 1 FROM "Transactions" t WHERE t."userId" = u.id)
        AND NOT EXISTS (SELECT 1 FROM "UserFeedbackEmails" f WHERE f."userId" = u.id)`,
    { replacements: { demoRole: USER_ROLES.demo, lateTrialDays: LATE_TRIAL_DAYS }, type: QueryTypes.SELECT },
  );

const isTrackingGateOpen = async ({ now }: { now: Date }): Promise<boolean> => {
  const [row]: { first: string | null }[] = await connection.sequelize.query(
    `SELECT min("date")::text AS first FROM "UserActiveDays"`,
    { type: QueryTypes.SELECT },
  );
  return !!row?.first && differenceInCalendarDays(now, new Date(`${row.first}T00:00:00Z`)) >= QUIET_AFTER_DAYS;
};

const classify = ({ row, now, gateOpen }: { row: ActivityRow; now: Date; gateOpen: boolean }): Candidate | null => {
  const base = { userId: row.userId, authUserId: row.authUserId };
  const lookbackStart = subDays(now, LOOKBACK_DAYS);

  const trialEndsAt = row.trialEndsAt ? new Date(row.trialEndsAt) : null;
  if (
    trialEndsAt &&
    trialEndsAt >= lookbackStart &&
    trialEndsAt <= subDays(now, TRIAL_ENDED_MIN_DAYS) &&
    Math.max(row.trialActiveDays, row.trialManualDays) >= MIN_ACTIVE_DAYS &&
    row.lateTrialActiveDays + row.lateTrialManualTx > 0
  ) {
    const activeDays = Math.max(row.trialActiveDays, row.trialManualDays);
    return { ...base, type: FEEDBACK_EMAIL_TYPES.trialEnded, triggeredAt: trialEndsAt, activeDays, gated: false };
  }

  const activeDays = Math.max(row.activeDays, row.manualDays);
  if (activeDays < MIN_ACTIVE_DAYS) return null;

  // Auto-recorded subscription transactions are created without the user, so tracked days win when present.
  const lastActive = row.lastActiveDay
    ? new Date(`${row.lastActiveDay}T00:00:00Z`)
    : row.lastManualAt
      ? new Date(row.lastManualAt)
      : null;
  if (!lastActive || lastActive < lookbackStart || lastActive > subDays(now, QUIET_AFTER_DAYS)) return null;

  return { ...base, type: FEEDBACK_EMAIL_TYPES.wentQuiet, triggeredAt: lastActive, activeDays, gated: !gateOpen };
};

const findPayingUserIds = async ({ userIds, now }: { userIds: number[]; now: Date }): Promise<Set<number>> => {
  const subscriptions = await BillingSubscriptions.findAll({
    where: { userId: { [Op.in]: userIds } },
    attributes: ['userId', 'status', 'currentPeriodEndsAt', 'currentPeriodStartsAt'],
  });
  return new Set(
    subscriptions
      .filter((s) => isEntitledSubscription({ ...s.get({ plain: true }), now: now.getTime() }))
      .map((s) => s.userId),
  );
};

/** A legacy user or a lifetime grant keeps access after the trial, so only read-only users get Email B. */
const confirmTrialEnded = async ({
  candidate,
  row,
  now,
  gateOpen,
}: {
  candidate: Candidate;
  row: ActivityRow;
  now: Date;
  gateOpen: boolean;
}) => {
  if (candidate.type !== FEEDBACK_EMAIL_TYPES.trialEnded) return candidate;
  const { readOnly } = await getEntitlementsByUserId({ userId: candidate.userId });
  if (readOnly) return candidate;
  return classify({ row: { ...row, trialEndsAt: null }, now, gateOpen });
};

const getVerifiedEmail = async ({ authUserId }: { authUserId: string | null }): Promise<string | null> => {
  if (!authUserId) return null;
  const { rows } = await authPool.query<{ email: string | null; emailVerified: boolean }>(
    'SELECT email, "emailVerified" FROM ba_user WHERE id = $1 LIMIT 1',
    [authUserId],
  );
  return rows[0]?.email && rows[0].emailVerified ? rows[0].email : null;
};

type SendOutcome = 'sent' | 'skipped' | 'failed';

const attemptSend = async ({
  payload,
}: {
  payload: Parameters<typeof sendEmail>[0];
}): Promise<{ outcome: SendOutcome; error?: unknown }> => {
  try {
    const result = await sendEmail(payload);
    if (result === null) return { outcome: 'skipped' };
    return result.error ? { outcome: 'failed', error: result.error } : { outcome: 'sent' };
  } catch (error) {
    return { outcome: 'failed', error };
  }
};

/** Same idempotency key on the retry, so Resend never delivers twice if the first attempt went through. */
const sendWithOneRetry = async ({
  payload,
  retryDelayMs,
}: {
  payload: Parameters<typeof sendEmail>[0];
  retryDelayMs: number;
}) => {
  const first = await attemptSend({ payload });
  if (first.outcome !== 'failed') return first;
  await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
  return attemptSend({ payload });
};

const startOfUtcDay = ({ now }: { now: Date }) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

export const sendChurnFeedbackEmails = async ({
  dryRun,
  now = new Date(),
  retryDelayMs = 5000,
  dailyCap = DAILY_EMAIL_CAP,
}: {
  dryRun: boolean;
  now?: Date;
  retryDelayMs?: number;
  dailyCap?: number;
}) => {
  const [rows, gateOpen] = await Promise.all([loadActivity(), isTrackingGateOpen({ now })]);
  const payingUserIds = await findPayingUserIds({ userIds: rows.map((r) => r.userId), now });

  const candidates: Candidate[] = [];
  for (const row of rows) {
    if (payingUserIds.has(row.userId)) continue;
    const classified = classify({ row, now, gateOpen });
    const candidate = classified && (await confirmTrialEnded({ candidate: classified, row, now, gateOpen }));
    if (candidate) candidates.push(candidate);
  }

  // Email B first, then the longest-waiting.
  candidates.sort(
    (a, b) =>
      Number(b.type === FEEDBACK_EMAIL_TYPES.trialEnded) - Number(a.type === FEEDBACK_EMAIL_TYPES.trialEnded) ||
      a.triggeredAt.getTime() - b.triggeredAt.getTime(),
  );

  if (dryRun) {
    for (const c of candidates) {
      logger.info('[Churn feedback] dry-run candidate', {
        userId: c.userId,
        type: c.type,
        activeDays: c.activeDays,
        triggeredAt: c.triggeredAt.toISOString(),
        gated: c.gated,
      });
    }
    return { dryRun: true, candidates: candidates.length, sent: 0, failed: 0 };
  }

  const claimedToday = await UserFeedbackEmails.count({ where: { createdAt: { [Op.gte]: startOfUtcDay({ now }) } } });
  let remaining = dailyCap - claimedToday;
  let sent = 0;
  let failed = 0;

  for (const candidate of candidates) {
    if (remaining <= 0) break;
    if (candidate.gated) continue;

    const email = await getVerifiedEmail({ authUserId: candidate.authUserId });
    if (!email) continue;

    const { locale } = await getUserSettings({ userId: candidate.userId });
    const { subject, body } = getFeedbackEmailCopy({ type: candidate.type, locale });
    if (!subject || !body) {
      logger.error({ message: `[Churn feedback] Copy for "${candidate.type}" (${locale}) is empty, not sending` });
      break;
    }

    try {
      await UserFeedbackEmails.create({ userId: candidate.userId, type: candidate.type });
    } catch (error) {
      if (error instanceof UniqueConstraintError) continue;
      throw error;
    }
    remaining -= 1;

    const { outcome, error } = await sendWithOneRetry({
      payload: {
        from: SENDER,
        replyTo: SUPPORT_EMAIL,
        to: email,
        subject,
        text: body,
        idempotencyKey: `churn-feedback/${candidate.userId}`,
      },
      retryDelayMs,
    });

    if (outcome === 'skipped') {
      await UserFeedbackEmails.destroy({ where: { userId: candidate.userId } });
      remaining += 1;
    } else if (outcome === 'failed') {
      failed += 1;
      logger.error(
        { message: '[Churn feedback] Send failed twice, user will not be retried', error: error as Error },
        { userId: candidate.userId },
      );
    } else {
      sent += 1;
      await UserFeedbackEmails.update({ sentAt: new Date() }, { where: { userId: candidate.userId } });
      trackChurnFeedbackEmailSent({
        userId: candidate.userId,
        type: candidate.type,
        locale,
        activeDays: candidate.activeDays,
        daysSinceTrigger: differenceInCalendarDays(now, candidate.triggeredAt),
      });
    }
  }

  return { dryRun: false, candidates: candidates.length, sent, failed };
};
