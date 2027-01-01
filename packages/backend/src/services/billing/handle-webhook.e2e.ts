import { FEATURES, PLAN_FEATURES, SEATS_BY_PLAN, STRIPE_PRICE_IDS, SUBSCRIPTION_STATUSES } from '@bt/shared/types';
import { IOS_APP_ORIGIN } from '@common/const/ios-app-origin';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as posthog from '@js/utils/posthog';
import BillingSubscriptions from '@models/billing-subscriptions.model';
import * as sendEmailModule from '@services/email/send-email';
import * as helpers from '@tests/helpers';
import { HttpResponse, http } from 'msw';

const DAY = 24 * 60 * 60 * 1000;

const getCurrentUserId = async () => (await helpers.getUserInfo({ raw: true })).id;
const getEntitlements = async () => (await helpers.getUserInfo({ raw: true })).entitlements!;

describe('Stripe billing webhook (POST /webhooks/billing)', () => {
  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
  });

  describe('signature verification', () => {
    it('rejects a payload signed with the wrong secret', async () => {
      const res = await helpers.sendBillingWebhook({
        payload: helpers.buildStripeSubscriptionEvent(),
        secret: 'whsec_not_the_secret',
      });
      expect(res.statusCode).toBe(401);
    });

    it('rejects a timestamp outside the allowed tolerance', async () => {
      const res = await helpers.sendBillingWebhook({
        payload: helpers.buildStripeSubscriptionEvent(),
        timestamp: Math.floor(Date.now() / 1000) - 10 * 60,
      });
      expect(res.statusCode).toBe(401);
    });

    it('answers 500 when the webhook secret is not configured', async () => {
      const secret = process.env.STRIPE_WEBHOOK_SECRET;
      delete process.env.STRIPE_WEBHOOK_SECRET;
      try {
        const res = await helpers.sendBillingWebhook({
          payload: helpers.buildStripeSubscriptionEvent(),
        });
        expect(res.statusCode).toBe(500);
      } finally {
        process.env.STRIPE_WEBHOOK_SECRET = secret;
      }
    });
  });

  it('mirrors a created subscription, drives entitlements from its tier, and ignores repeated and older events', async () => {
    const userId = await getCurrentUserId();
    // Stripe timestamps are whole seconds, so a date with milliseconds never round-trips.
    const currentPeriodEndsAt = new Date(Math.floor((Date.now() + 30 * DAY) / 1000) * 1000);

    const createdAt = new Date();
    const payload = helpers.buildStripeSubscriptionEvent({
      userId,
      createdAt,
      priceId: STRIPE_PRICE_IDS.test.essential.year,
      currentPeriodEndsAt,
    });
    const res = await helpers.sendBillingWebhook({ payload });

    expect(res.statusCode).toBe(200);
    expect(res.body.outcome).toBe('processed');

    const row = await BillingSubscriptions.findOne({ where: { userId } });
    expect(row).not.toBeNull();
    expect(row!.tier).toBe('essential');
    expect(row!.billingCycle).toBe('year');
    expect(row!.status).toBe(SUBSCRIPTION_STATUSES.active);
    expect(row!.externalCustomerId).toBe('cus_01test');

    const entitlements = await getEntitlements();
    expect(entitlements.readOnly).toBe(false);
    expect(entitlements.features.toSorted()).toEqual(PLAN_FEATURES.essential.toSorted());
    expect(entitlements.seats).toBe(SEATS_BY_PLAN.essential);
    expect(entitlements.subscriptions).toHaveLength(1);
    expect(entitlements.subscriptions[0]).toMatchObject({
      externalSubscriptionId: 'sub_01test',
      tier: 'essential',
      status: SUBSCRIPTION_STATUSES.active,
      currentPeriodEndsAt: currentPeriodEndsAt.toISOString(),
    });

    const repeated = await helpers.sendBillingWebhook({ payload });
    expect(repeated.statusCode).toBe(200);
    expect(repeated.body.outcome).toBe('duplicate');
    expect(await BillingSubscriptions.count({ where: { userId } })).toBe(1);

    const stale = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        createdAt: new Date(createdAt.getTime() - DAY),
        status: SUBSCRIPTION_STATUSES.paused,
      }),
    });
    expect(stale.body.outcome).toBe('stale');
    await row!.reload();
    expect(row!.status).toBe(SUBSCRIPTION_STATUSES.active);
  });

  it('mirrors Premium, shows it to iOS builds as Plus and tracks how its trial ends', async () => {
    const userId = await getCurrentUserId();
    await helpers.sendBillingWebhook({ payload: helpers.buildStripeSubscriptionEvent({ userId }) });
    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        eventType: 'customer.subscription.updated',
        priceId: STRIPE_PRICE_IDS.test.premium.year,
      }),
    });
    expect(res.body.outcome).toBe('processed');

    const web = await helpers.getUserInfo({ raw: true });
    expect(web.premiumOnSale).toBe(false);
    expect(web.entitlements!.subscriptions[0]).toMatchObject({ tier: 'premium', billingCycle: 'year' });
    expect(web.entitlements!.seats).toBe(SEATS_BY_PLAN.premium);
    expect(web.entitlements!.features.toSorted()).toEqual(PLAN_FEATURES.premium.toSorted());

    const iosHeaders: Record<string, string>[] = [
      { 'x-app-platform': 'ios', 'x-app-build': 'dev' },
      { 'expo-origin': IOS_APP_ORIGIN },
    ];
    for (const headers of iosHeaders) {
      const ios = await helpers.getUserInfo({ raw: true, headers });
      expect({ headers, sub: ios.entitlements!.subscriptions[0] }).toMatchObject({
        headers,
        sub: { tier: 'plus', billingCycle: 'year' },
      });
    }

    const android = await helpers.getUserInfo({
      raw: true,
      headers: { 'x-app-platform': 'android', 'expo-origin': IOS_APP_ORIGIN },
    });
    expect(android.entitlements!.subscriptions[0]).toMatchObject({ tier: 'premium', billingCycle: 'year' });

    process.env.PREMIUM_ENABLED = 'true';
    try {
      expect((await helpers.getUserInfo({ raw: true })).premiumOnSale).toBe(true);
    } finally {
      delete process.env.PREMIUM_ENABLED;
    }

    const trackSpy = jest.spyOn(posthog, 'trackEvent').mockReturnValue(undefined);
    const report = async ({ subscriptionId, statuses }: { subscriptionId: string; statuses: string[] }) => {
      trackSpy.mockClear();
      for (const status of statuses) {
        const { body } = await helpers.sendBillingWebhook({
          payload: helpers.buildStripeSubscriptionEvent({
            userId,
            subscriptionId,
            status,
            priceId: STRIPE_PRICE_IDS.test.premium.month,
            eventType: `customer.subscription.${status === 'canceled' ? 'deleted' : 'updated'}`,
          }),
        });
        expect(body.outcome).toBe('processed');
      }
      return trackSpy.mock.calls.map(([{ event, properties }]) => [event, properties?.is_trial ?? properties?.outcome]);
    };
    try {
      // A repeated status is not a second end or a second failure.
      expect(
        await report({
          subscriptionId: 'sub_trial_unpaid',
          statuses: ['trialing', 'trialing', 'active', 'past_due', 'past_due', 'canceled'],
        }),
      ).toEqual([
        ['subscription_started', true],
        ['subscription_trial_ended', 'active'],
        ['subscription_payment_failed', undefined],
      ]);
      expect(trackSpy).toHaveBeenLastCalledWith({
        userId,
        event: 'subscription_payment_failed',
        properties: { provider: 'stripe', tier: 'premium', billing_cycle: 'month' },
      });
      expect(await report({ subscriptionId: 'sub_trial_left', statuses: ['trialing', 'canceled'] })).toEqual([
        ['subscription_started', true],
        ['subscription_trial_ended', 'canceled'],
      ]);
      // The `active` before the charge can be missed, and a recovered payment can fail again.
      expect(
        await report({ subscriptionId: 'sub_trial_failed', statuses: ['trialing', 'past_due', 'active', 'past_due'] }),
      ).toEqual([
        ['subscription_started', true],
        ['subscription_trial_ended', 'past_due'],
        ['subscription_payment_failed', undefined],
        ['subscription_payment_failed', undefined],
      ]);
    } finally {
      trackSpy.mockRestore();
    }
  });

  describe('welcome email', () => {
    let sendSpy: jest.SpiedFunction<typeof sendEmailModule.sendEmail>;

    beforeEach(() => {
      sendSpy = jest.spyOn(sendEmailModule, 'sendEmail').mockResolvedValue(null);
    });

    afterEach(() => {
      sendSpy.mockRestore();
    });

    it('is sent once when the subscription starts, never for one first seen unpaid, past due or paused', async () => {
      const userId = await getCurrentUserId();

      for (const status of ['unpaid', SUBSCRIPTION_STATUSES.past_due, SUBSCRIPTION_STATUSES.paused]) {
        const res = await helpers.sendBillingWebhook({
          payload: helpers.buildStripeSubscriptionEvent({ userId, status, subscriptionId: `sub_${status}` }),
        });
        expect(res.body.outcome).toBe('processed');
      }
      expect(await BillingSubscriptions.count({ where: { userId } })).toBe(3);
      expect(sendSpy).not.toHaveBeenCalled();

      const created = helpers.buildStripeSubscriptionEvent({ userId });

      await helpers.sendBillingWebhook({ payload: created });
      await helpers.sendBillingWebhook({ payload: created });
      await helpers.sendBillingWebhook({
        payload: helpers.buildStripeSubscriptionEvent({ userId, eventType: 'customer.subscription.updated' }),
      });

      expect(sendSpy).toHaveBeenCalledTimes(1);
      expect(sendSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          subject: expect.stringContaining('Plus'),
          replyTo: 'support@moneymatter.app',
        }),
      );
      const html = sendSpy.mock.calls[0]![0].html;
      expect(html).toContain('· renews ');
      expect(html).not.toContain('· ends ');
    });

    it('is sent when an update activates an incomplete subscription', async () => {
      const userId = await getCurrentUserId();
      const createdAt = new Date();

      await helpers.sendBillingWebhook({
        payload: helpers.buildStripeSubscriptionEvent({ userId, createdAt, status: 'incomplete' }),
      });
      expect(sendSpy).not.toHaveBeenCalled();

      await helpers.sendBillingWebhook({
        payload: helpers.buildStripeSubscriptionEvent({
          userId,
          createdAt,
          eventType: 'customer.subscription.updated',
          status: SUBSCRIPTION_STATUSES.active,
        }),
      });
      expect(sendSpy).toHaveBeenCalledTimes(1);
    });

    it('leaves the webhook processed when the send fails', async () => {
      sendSpy.mockRejectedValue(new Error('Resend is down'));
      const userId = await getCurrentUserId();

      const res = await helpers.sendBillingWebhook({ payload: helpers.buildStripeSubscriptionEvent({ userId }) });

      expect(res.statusCode).toBe(200);
      expect(res.body.outcome).toBe('processed');
      expect(await BillingSubscriptions.count({ where: { userId } })).toBe(1);
    });
  });

  it('leaves a user with an expired trial read-only after deletion', async () => {
    const userId = await getCurrentUserId();
    await helpers.setUserBilling({ trialEndsAt: new Date(Date.now() - DAY) });

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        eventType: 'customer.subscription.deleted',
        status: SUBSCRIPTION_STATUSES.canceled,
        currentPeriodEndsAt: new Date(Date.now() - DAY),
      }),
    });
    expect(res.body.outcome).toBe('processed');

    const entitlements = await getEntitlements();
    expect(entitlements.readOnly).toBe(true);
    expect(entitlements.features).toEqual([FEATURES.data_export]);
  });

  it('mirrors unpaid as canceled and withholds entitlement', async () => {
    const userId = await getCurrentUserId();
    await helpers.setUserBilling({ trialEndsAt: new Date(Date.now() - DAY) });

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({ userId, status: 'unpaid' }),
    });
    expect(res.body.outcome).toBe('processed');

    const row = await BillingSubscriptions.findOne({ where: { userId } });
    expect(row!.status).toBe(SUBSCRIPTION_STATUSES.canceled);
    expect((await getEntitlements()).readOnly).toBe(true);
  });

  it('ignores an incomplete subscription that has never been paid', async () => {
    const userId = await getCurrentUserId();

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({ userId, status: 'incomplete' }),
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.outcome).toBe('ignored');
    expect(await BillingSubscriptions.count()).toBe(0);
  });

  it('applies the same-second activation that follows the incomplete subscription.created', async () => {
    const userId = await getCurrentUserId();
    const createdAt = new Date();

    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({ userId, createdAt, status: 'incomplete' }),
    });

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        createdAt,
        eventType: 'customer.subscription.updated',
        status: SUBSCRIPTION_STATUSES.active,
      }),
    });
    expect(res.body.outcome).toBe('processed');

    expect(await BillingSubscriptions.count({ where: { userId } })).toBe(1);
    const row = await BillingSubscriptions.findOne({ where: { userId } });
    expect(row!.status).toBe(SUBSCRIPTION_STATUSES.active);
    expect((await getEntitlements()).readOnly).toBe(false);
  });

  it('rejects a payload carrying no current period end', async () => {
    const userId = await getCurrentUserId();

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        status: SUBSCRIPTION_STATUSES.active,
        currentPeriodEndsAt: null,
      }),
    });
    expect(res.statusCode).toBe(500);
    expect(res.body.outcome).toBe('failed');
    expect(await BillingSubscriptions.count()).toBe(0);
  });

  it('acknowledges and ignores event types that are not subscription events', async () => {
    const res = await helpers.sendBillingWebhook({
      payload: {
        id: 'evt_invoice_1',
        object: 'event',
        type: 'invoice.paid',
        created: Math.floor(Date.now() / 1000),
        data: { object: { id: 'in_1', object: 'invoice' } },
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.outcome).toBe('ignored');
  });

  it('fails an event that maps to no user, then processes the retry once the customer is known', async () => {
    const payload = helpers.buildStripeSubscriptionEvent({
      subscriptionId: 'sub_orphan',
      customerId: 'cus_unknown',
    });

    const failed = await helpers.sendBillingWebhook({ payload });
    expect(failed.statusCode).toBe(500);
    expect(failed.body.outcome).toBe('failed');
    expect(await BillingSubscriptions.count()).toBe(0);

    const userId = await getCurrentUserId();
    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        subscriptionId: 'sub_known',
        customerId: 'cus_unknown',
      }),
    });

    const retried = await helpers.sendBillingWebhook({ payload });
    expect(retried.statusCode).toBe(200);
    expect(retried.body.outcome).toBe('processed');
    expect(await BillingSubscriptions.count({ where: { userId } })).toBe(2);
  });

  it('maps an event without metadata to the user who owns that customer id', async () => {
    const userId = await getCurrentUserId();
    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({ userId, customerId: 'cus_shared' }),
    });

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        subscriptionId: 'sub_from_dashboard',
        customerId: 'cus_shared',
      }),
    });
    expect(res.body.outcome).toBe('processed');

    const row = await BillingSubscriptions.findOne({ where: { externalSubscriptionId: 'sub_from_dashboard' } });
    expect(row!.userId).toBe(userId);
  });

  it('trusts metadata.userId over the user who owns the customer id', async () => {
    const ownerId = await getCurrentUserId();
    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({ userId: ownerId, customerId: 'cus_shared' }),
    });

    const signup = await helpers.makeAuthRequest({
      method: 'post',
      url: '/auth/sign-up/email',
      payload: { email: `metadata-owner-${Date.now()}@test.local`, password: 'testpassword123', name: 'Other' },
    });
    expect(signup.statusCode).toBe(200);
    const cookies = helpers.extractCookies(signup);
    const { id: otherId } = await helpers.asUser({ cookies, fn: () => helpers.getUserInfo({ raw: true }) });

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId: otherId,
        subscriptionId: 'sub_metadata_wins',
        customerId: 'cus_shared',
      }),
    });
    expect(res.body.outcome).toBe('processed');

    const row = await BillingSubscriptions.findOne({ where: { externalSubscriptionId: 'sub_metadata_wins' } });
    expect(row!.userId).toBe(otherId);
    expect(otherId).not.toBe(ownerId);
  });

  it('ignores a deleted event for a customer it never mirrored', async () => {
    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        eventType: 'customer.subscription.deleted',
        status: SUBSCRIPTION_STATUSES.canceled,
        customerId: 'cus_deleted_user',
      }),
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.outcome).toBe('ignored');
    expect(await BillingSubscriptions.count()).toBe(0);
  });

  it('keeps a past_due subscription entitled while its billing period is still running', async () => {
    const userId = await getCurrentUserId();
    await helpers.setUserBilling({ trialEndsAt: new Date(Date.now() - DAY) });

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        status: SUBSCRIPTION_STATUSES.past_due,
        currentPeriodEndsAt: new Date(Date.now() + DAY),
      }),
    });
    expect(res.body.outcome).toBe('processed');

    const entitlements = await getEntitlements();
    expect(entitlements.readOnly).toBe(false);
    expect(entitlements.features.toSorted()).toEqual(PLAN_FEATURES.plus.toSorted());
  });

  it('drops an active subscription whose billing period already ended to read-only', async () => {
    const userId = await getCurrentUserId();
    await helpers.setUserBilling({ trialEndsAt: new Date(Date.now() - DAY) });

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        status: SUBSCRIPTION_STATUSES.active,
        currentPeriodEndsAt: new Date(Date.now() - DAY),
      }),
    });
    expect(res.body.outcome).toBe('processed');

    expect((await getEntitlements()).readOnly).toBe(true);
  });

  it('mirrors a scheduled cancellation onto the subscription summary', async () => {
    const userId = await getCurrentUserId();
    const cancelAt = new Date(Math.floor((Date.now() + 15 * DAY) / 1000) * 1000);

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        eventType: 'customer.subscription.updated',
        cancelAt,
      }),
    });
    expect(res.body.outcome).toBe('processed');

    const entitlements = await getEntitlements();
    expect(entitlements.subscriptions[0]!.scheduledChange).toEqual({
      action: 'cancel',
      effectiveAt: cancelAt.toISOString(),
    });
  });

  it('mirrors a cancel_at set without cancel_at_period_end, as flexible billing mode sends it', async () => {
    const userId = await getCurrentUserId();
    const cancelAt = new Date(Math.floor((Date.now() + 15 * DAY) / 1000) * 1000);

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        eventType: 'customer.subscription.updated',
        cancelAt,
        cancelAtPeriodEnd: false,
      }),
    });
    expect(res.body.outcome).toBe('processed');

    const entitlements = await getEntitlements();
    expect(entitlements.subscriptions[0]!.scheduledChange).toEqual({
      action: 'cancel',
      effectiveAt: cancelAt.toISOString(),
    });
  });

  it('reads cancel_at_period_end without a cancel_at as a cancel at the period end', async () => {
    const userId = await getCurrentUserId();
    const currentPeriodEndsAt = new Date(Math.floor((Date.now() + 20 * DAY) / 1000) * 1000);

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        eventType: 'customer.subscription.updated',
        currentPeriodEndsAt,
        cancelAtPeriodEnd: true,
      }),
    });
    expect(res.body.outcome).toBe('processed');

    const entitlements = await getEntitlements();
    expect(entitlements.subscriptions[0]!.scheduledChange).toEqual({
      action: 'cancel',
      effectiveAt: currentPeriodEndsAt.toISOString(),
    });
  });

  it('pauses an active subscription whose collection Stripe paused, and mirrors the resume date', async () => {
    const userId = await getCurrentUserId();
    const resumesAt = new Date(Math.floor((Date.now() + 5 * DAY) / 1000) * 1000);

    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        eventType: 'customer.subscription.updated',
        status: SUBSCRIPTION_STATUSES.active,
        pauseCollection: { resumesAt },
      }),
    });

    const entitlements = await getEntitlements();
    expect(entitlements.subscriptions[0]!.status).toBe(SUBSCRIPTION_STATUSES.paused);
    expect(entitlements.subscriptions[0]!.scheduledChange).toEqual({
      action: 'resume',
      effectiveAt: resumesAt.toISOString(),
    });
  });

  it('withholds entitlement while collection is paused with no resume date', async () => {
    const userId = await getCurrentUserId();
    await helpers.setUserBilling({ trialEndsAt: new Date(Date.now() - DAY) });

    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        eventType: 'customer.subscription.updated',
        status: SUBSCRIPTION_STATUSES.active,
        pauseCollection: { resumesAt: null },
      }),
    });

    const entitlements = await getEntitlements();
    expect(entitlements.subscriptions[0]!.status).toBe(SUBSCRIPTION_STATUSES.paused);
    expect(entitlements.subscriptions[0]!.scheduledChange).toBeNull();
    expect(entitlements.readOnly).toBe(true);
    expect(entitlements.features).not.toContain(FEATURES.bank_providers);
  });

  it('mirrors a Stripe-reported paused status, which carries no resume date', async () => {
    const userId = await getCurrentUserId();

    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        eventType: 'customer.subscription.updated',
        status: SUBSCRIPTION_STATUSES.paused,
      }),
    });

    const entitlements = await getEntitlements();
    expect(entitlements.subscriptions[0]!.status).toBe(SUBSCRIPTION_STATUSES.paused);
    expect(entitlements.subscriptions[0]!.scheduledChange).toBeNull();
  });

  it('updates the existing mirror row in place when a newer event arrives', async () => {
    const userId = await getCurrentUserId();
    const createdAt = new Date();
    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        createdAt,
        priceId: STRIPE_PRICE_IDS.test.essential.month,
        currentPeriodEndsAt: new Date(Math.floor((Date.now() + 10 * DAY) / 1000) * 1000),
      }),
    });

    const nextPeriodEnd = new Date(Math.floor((Date.now() + 40 * DAY) / 1000) * 1000);
    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        eventType: 'customer.subscription.updated',
        createdAt: new Date(createdAt.getTime() + 60_000),
        priceId: STRIPE_PRICE_IDS.test.plus.year,
        status: SUBSCRIPTION_STATUSES.past_due,
        currentPeriodEndsAt: nextPeriodEnd,
      }),
    });
    expect(res.body.outcome).toBe('processed');

    expect(await BillingSubscriptions.count({ where: { userId } })).toBe(1);
    const row = await BillingSubscriptions.findOne({ where: { userId } });
    expect(row!.tier).toBe('plus');
    expect(row!.billingCycle).toBe('year');
    expect(row!.status).toBe(SUBSCRIPTION_STATUSES.past_due);
    expect(row!.currentPeriodEndsAt.toISOString()).toBe(nextPeriodEnd.toISOString());
  });

  it('keeps a same-second out-of-order update from resurrecting a canceled subscription', async () => {
    const userId = await getCurrentUserId();
    const createdAt = new Date();

    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({ userId, createdAt: new Date(createdAt.getTime() - 60_000) }),
    });
    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        createdAt,
        eventType: 'customer.subscription.deleted',
        status: SUBSCRIPTION_STATUSES.canceled,
      }),
    });

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        createdAt,
        eventType: 'customer.subscription.updated',
        status: SUBSCRIPTION_STATUSES.active,
      }),
    });
    expect(res.body.outcome).toBe('stale');

    const row = await BillingSubscriptions.findOne({ where: { userId } });
    expect(row!.status).toBe(SUBSCRIPTION_STATUSES.canceled);
  });

  it('ignores the cancel echo that arrives after the account was deleted', async () => {
    const userId = await getCurrentUserId();
    await helpers.sendBillingWebhook({ payload: helpers.buildStripeSubscriptionEvent({ userId }) });

    process.env.STRIPE_SECRET_KEY = 'sk_test_key';
    global.mswMockServer.use(
      http.get('https://api.stripe.com/v1/subscriptions/:id', () =>
        HttpResponse.json({ id: 'sub_01test', object: 'subscription', status: 'active' }),
      ),
      http.delete('https://api.stripe.com/v1/subscriptions/:id', () =>
        HttpResponse.json({ id: 'sub_01test', object: 'subscription', status: 'canceled' }),
      ),
    );
    expect((await helpers.deleteUserAccount()).statusCode).toBe(200);

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        eventType: 'customer.subscription.deleted',
        status: SUBSCRIPTION_STATUSES.canceled,
      }),
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.outcome).toBe('ignored');
    expect(await BillingSubscriptions.count()).toBe(0);
  });

  it('rejects a payload carrying an unknown price id', async () => {
    const userId = await getCurrentUserId();
    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId,
        priceId: 'price_unknown',
      }),
    });
    expect(res.statusCode).toBe(500);
    expect(res.body.outcome).toBe('failed');
    expect(await BillingSubscriptions.count()).toBe(0);
  });

  it('is not exposed on a self-hosted instance', async () => {
    const userId = await getCurrentUserId();
    const res = await helpers.withSelfHost(() =>
      helpers.sendBillingWebhook({
        payload: helpers.buildStripeSubscriptionEvent({ userId }),
      }),
    );
    expect(res.statusCode).toBe(404);
  });
});
