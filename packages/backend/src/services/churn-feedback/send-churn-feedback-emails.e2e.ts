import { until } from '@common/helpers';
import { afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { connection } from '@models/index';
import UserActiveDays from '@models/user-active-days.model';
import UserFeedbackEmails, { FEEDBACK_EMAIL_TYPES } from '@models/user-feedback-emails.model';
import { redisClient } from '@root/redis-client';
import * as sendEmailModule from '@services/email/send-email';
import * as helpers from '@tests/helpers';
import * as mcpHelpers from '@tests/helpers/mcp';
import { QueryTypes } from 'sequelize';

import { FEEDBACK_EMAIL_COPY } from './copy';
import { sendChurnFeedbackEmails } from './send-churn-feedback-emails.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = ({ days }: { days: number }) => new Date(Date.now() - days * DAY_MS);
const isoDay = ({ date }: { date: Date }) => date.toISOString().slice(0, 10);

type SendResult = Awaited<ReturnType<typeof sendEmailModule.sendEmail>>;
const okResult = { data: { id: 'email_1' }, error: null, headers: null } as SendResult;
const errorResult = {
  data: null,
  error: { name: 'internal_server_error', message: 'boom', statusCode: 500 },
  headers: null,
} as SendResult;

const run = () => sendChurnFeedbackEmails({ dryRun: false, retryDelayMs: 0 });

/**
 * Creates an account + transaction through the API, then replaces the user's activity with
 * the given active days and moves the manual transaction to `manualTxDaysAgo`.
 */
async function arrangeActivity({
  activeDaysAgo,
  manualTxDaysAgo,
}: {
  activeDaysAgo: number[];
  manualTxDaysAgo: number;
}) {
  await helpers.createTransaction();
  const { id: userId } = await helpers.getUserInfo({ raw: true });

  // The request-time write is fire-and-forget: wait for it before replacing the rows.
  await until(async () => (await UserActiveDays.count({ where: { userId } })) > 0, { timeout: 5000, interval: 50 });
  await UserActiveDays.destroy({ where: { userId } });
  if (activeDaysAgo.length) {
    await UserActiveDays.bulkCreate(
      activeDaysAgo.map((n) => ({ userId, date: isoDay({ date: daysAgo({ days: n }) }) })),
    );
  }
  await connection.sequelize.query(`UPDATE "Transactions" SET "createdAt" = :createdAt WHERE "userId" = :userId`, {
    replacements: { createdAt: daysAgo({ days: manualTxDaysAgo }), userId },
  });

  return { userId };
}

describe('Churn feedback emails', () => {
  beforeAll(() => {
    for (const type of Object.values(FEEDBACK_EMAIL_TYPES)) {
      FEEDBACK_EMAIL_COPY[type].en = { subject: `${type} subject`, body: `${type} body` };
      FEEDBACK_EMAIL_COPY[type].uk = { subject: `${type} uk subject`, body: `${type} uk body` };
    }
  });

  let sendSpy: jest.SpiedFunction<typeof sendEmailModule.sendEmail>;
  beforeEach(() => {
    sendSpy = jest.spyOn(sendEmailModule, 'sendEmail').mockResolvedValue(okResult);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('activity tracking', () => {
    it('records one active day per user per day, however many requests', async () => {
      const { id: userId } = await helpers.getUserInfo({ raw: true });
      await helpers.getAccounts();
      await helpers.getAccounts();

      await until(async () => (await UserActiveDays.count({ where: { userId } })) > 0, { timeout: 5000, interval: 50 });
      const rows = await UserActiveDays.findAll({ where: { userId } });
      expect(rows.map((r) => r.date)).toEqual([isoDay({ date: new Date() })]);
    });
    it('records activity from an MCP request', async () => {
      const { id: userId } = await helpers.getUserInfo({ raw: true });
      const token = await mcpHelpers.createTestMcpBearerToken({ scopes: ['finance:read'] });
      await until(async () => (await UserActiveDays.count({ where: { userId } })) > 0, { timeout: 5000, interval: 50 });
      await UserActiveDays.destroy({ where: { userId } });
      await redisClient.del(`active-day:${userId}:${isoDay({ date: new Date() })}`);

      await mcpHelpers.callMcpTool({ token, name: 'get_accounts' });

      await until(async () => (await UserActiveDays.count({ where: { userId } })) > 0, { timeout: 5000, interval: 50 });
      await mcpHelpers.cleanupTestOAuthData();
    });
  });

  describe('Email B: trial ended without paying', () => {
    it('emails a user who was active near the end of the trial', async () => {
      const { userId } = await arrangeActivity({ activeDaysAgo: [30, 10, 6, 5], manualTxDaysAgo: 5 });
      await helpers.setUserBilling({ trialEndsAt: daysAgo({ days: 3 }) });

      const result = await run();

      expect(result.sent).toBe(1);
      expect(sendSpy).toHaveBeenCalledTimes(1);
      expect(sendSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          from: 'Dmytro from MoneyMatter <support@moneymatter.app>',
          replyTo: 'support@moneymatter.app',
          subject: 'trial_ended subject',
          text: 'trial_ended body',
          idempotencyKey: `churn-feedback/${userId}`,
        }),
      );
      const row = await UserFeedbackEmails.findByPk(userId);
      expect(row!.type).toBe(FEEDBACK_EMAIL_TYPES.trialEnded);
      expect(row!.sentAt).not.toBeNull();
    });

    it('sends Email A instead when activity stopped long before the trial ended', async () => {
      await arrangeActivity({ activeDaysAgo: [60, 50, 45, 40], manualTxDaysAgo: 40 });
      await helpers.setUserBilling({ trialEndsAt: daysAgo({ days: 20 }) });

      await run();

      expect(sendSpy).toHaveBeenCalledWith(expect.objectContaining({ subject: 'went_quiet subject' }));
    });

    it('waits until the trial has been over for 2 days', async () => {
      await arrangeActivity({ activeDaysAgo: [10, 5, 2], manualTxDaysAgo: 2 });
      await helpers.setUserBilling({ trialEndsAt: daysAgo({ days: 1 }) });

      await run();

      expect(sendSpy).not.toHaveBeenCalled();
    });

    it('skips a paying user', async () => {
      const { userId } = await arrangeActivity({ activeDaysAgo: [10, 6, 5], manualTxDaysAgo: 5 });
      await helpers.setUserBilling({ trialEndsAt: daysAgo({ days: 3 }) });
      const webhook = await helpers.sendBillingWebhook({ payload: helpers.buildStripeSubscriptionEvent({ userId }) });
      expect(webhook.status).toBe(200);
      sendSpy.mockClear();

      await run();

      expect(sendSpy).not.toHaveBeenCalled();
    });
  });

  describe('Email A: used it, then went quiet', () => {
    it('emails an activated user quiet for 14+ days once tracking has 14 days of history', async () => {
      await arrangeActivity({ activeDaysAgo: [40, 25, 22, 20], manualTxDaysAgo: 20 });

      await run();

      expect(sendSpy).toHaveBeenCalledTimes(1);
      expect(sendSpy).toHaveBeenCalledWith(
        expect.objectContaining({ subject: 'went_quiet subject', text: 'went_quiet body' }),
      );
    });

    it('only logs Email A candidates while tracking has under 14 days of history', async () => {
      await helpers.createTransaction();
      await helpers.createTransaction();
      const { userId } = await arrangeActivity({ activeDaysAgo: [], manualTxDaysAgo: 20 });
      const txs: { id: string }[] = await connection.sequelize.query(
        `SELECT id FROM "Transactions" WHERE "userId" = :userId`,
        { replacements: { userId }, type: QueryTypes.SELECT },
      );
      for (const [index, tx] of txs.entries()) {
        await connection.sequelize.query(`UPDATE "Transactions" SET "createdAt" = :createdAt WHERE id = :id`, {
          replacements: { createdAt: daysAgo({ days: 20 + index }), id: tx.id },
        });
      }

      const dryRun = await sendChurnFeedbackEmails({ dryRun: true });
      await run();

      expect(dryRun.candidates).toBe(1);
      expect(sendSpy).not.toHaveBeenCalled();
    });

    it('skips a user with under 3 active days', async () => {
      await arrangeActivity({ activeDaysAgo: [40, 20], manualTxDaysAgo: 20 });

      await run();

      expect(sendSpy).not.toHaveBeenCalled();
    });

    it('skips a user active in the last 14 days', async () => {
      await arrangeActivity({ activeDaysAgo: [40, 25, 22, 3], manualTxDaysAgo: 20 });

      await run();

      expect(sendSpy).not.toHaveBeenCalled();
    });
  });

  describe('one email per user', () => {
    it('never emails the same user twice', async () => {
      await arrangeActivity({ activeDaysAgo: [40, 25, 22, 20], manualTxDaysAgo: 20 });

      await run();
      await run();

      expect(sendSpy).toHaveBeenCalledTimes(1);
    });

    it('retries a failed send once with the same idempotency key, then never again', async () => {
      const { userId } = await arrangeActivity({ activeDaysAgo: [40, 25, 22, 20], manualTxDaysAgo: 20 });
      sendSpy.mockResolvedValue(errorResult);

      const result = await run();
      await run();

      expect(result.failed).toBe(1);
      expect(sendSpy).toHaveBeenCalledTimes(2);
      expect(sendSpy.mock.calls.map(([payload]) => payload.idempotencyKey)).toEqual([
        `churn-feedback/${userId}`,
        `churn-feedback/${userId}`,
      ]);
      expect((await UserFeedbackEmails.findByPk(userId))!.sentAt).toBeNull();
    });

    it('records nothing when the recipient is skipped by sendEmail', async () => {
      const { userId } = await arrangeActivity({ activeDaysAgo: [40, 25, 22, 20], manualTxDaysAgo: 20 });
      sendSpy.mockResolvedValue(null);

      await run();

      expect(await UserFeedbackEmails.findByPk(userId)).toBeNull();
    });
  });

  it('sends at most the daily cap, counting emails already claimed today', async () => {
    await arrangeActivity({ activeDaysAgo: [40, 25, 22, 20], manualTxDaysAgo: 20 });
    const second = await helpers.signUpSecondUser();
    const { id: secondUserId } = await helpers.asUser({
      cookies: second.cookies,
      fn: () => helpers.getUserInfo({ raw: true }),
    });
    await UserFeedbackEmails.create({ userId: secondUserId, type: FEEDBACK_EMAIL_TYPES.wentQuiet, sentAt: new Date() });

    await sendChurnFeedbackEmails({ dryRun: false, retryDelayMs: 0, dailyCap: 1 });

    expect(sendSpy).not.toHaveBeenCalled();
  });

  it('dry-run sends nothing and writes nothing', async () => {
    const { userId } = await arrangeActivity({ activeDaysAgo: [40, 25, 22, 20], manualTxDaysAgo: 20 });

    const result = await sendChurnFeedbackEmails({ dryRun: true });

    expect(result.candidates).toBe(1);
    expect(sendSpy).not.toHaveBeenCalled();
    expect(await UserFeedbackEmails.findByPk(userId)).toBeNull();
  });
});
