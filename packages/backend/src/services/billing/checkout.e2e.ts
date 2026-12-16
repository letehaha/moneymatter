import { Status } from '@apple/app-store-server-library';
import { PLANS, PROMOTIONS, STRIPE_PRICE_IDS } from '@bt/shared/types';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { STRIPE_LIFETIME_PRICE_IDS } from '@services/billing/checkout.service';
import * as helpers from '@tests/helpers';
import type { ErrorResponse } from '@tests/helpers/common';
import { HttpResponse, http } from 'msw';

const CHECKOUT_URL = 'https://checkout.stripe.com/c/pay/cs_test_01';
const RETURN_PATH = '/settings/plan-billing';
const DAY = 24 * 60 * 60 * 1000;

const payload = { tier: 'plus', cycle: 'year' };

const BLACK_FRIDAY = PROMOTIONS.find((promotion) => promotion.id === 'blackFriday2026')!;
const BEFORE_SALE = new Date(Date.parse(BLACK_FRIDAY.startsAt) - DAY);
const DURING_SALE = new Date(Date.parse(BLACK_FRIDAY.startsAt) + DAY);

/** Only `Date` is faked, so requests and the DB keep working. */
const atInstant = async <T>({ now, fn }: { now: Date; fn: () => Promise<T> }): Promise<T> => {
  jest.useFakeTimers({
    now,
    doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'nextTick', 'performance'],
  });
  try {
    return await fn();
  } finally {
    jest.useRealTimers();
  }
};

/** Captures the form body Stripe receives for the checkout session. */
const captureCheckoutParams = () => {
  const captured = { params: new URLSearchParams() };
  global.mswMockServer.use(
    http.post('https://api.stripe.com/v1/checkout/sessions', async ({ request }) => {
      captured.params = new URLSearchParams(await request.text());
      return HttpResponse.json({ id: 'cs_test_promo', object: 'checkout.session', url: CHECKOUT_URL });
    }),
  );
  return captured;
};

/** Counts the Stripe calls so a guard can be proven to have short-circuited before them. */
const mockCheckoutSession = () => {
  const calls = { count: 0 };
  global.mswMockServer.use(
    http.post('https://api.stripe.com/v1/checkout/sessions', () => {
      calls.count += 1;
      return HttpResponse.json({ id: 'cs_test_guard', object: 'checkout.session', url: CHECKOUT_URL });
    }),
  );
  return calls;
};

/** Stripe's own view of the customer's subscriptions, consulted while the mirror may still be empty. */
const mockSubscriptionsList = ({ statuses = [] }: { statuses?: string[] } = {}) => {
  global.mswMockServer.use(
    http.get('https://api.stripe.com/v1/subscriptions', () =>
      HttpResponse.json({
        object: 'list',
        has_more: false,
        url: '/v1/subscriptions',
        data: statuses.map((status, index) => ({ id: `sub_live_${index}`, object: 'subscription', status })),
      }),
    ),
  );
};

describe('Billing checkout (POST /billing/checkout)', () => {
  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
  });

  it('returns the hosted checkout url and passes our identity to Stripe', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_key';

    let body = '';
    global.mswMockServer.use(
      http.post('https://api.stripe.com/v1/checkout/sessions', async ({ request }) => {
        body = await request.text();
        return HttpResponse.json({ id: 'cs_test_01', object: 'checkout.session', url: CHECKOUT_URL });
      }),
    );

    const res = await atInstant({ now: BEFORE_SALE, fn: () => helpers.createBillingCheckout({ payload, raw: true }) });
    expect(res.url).toBe(CHECKOUT_URL);

    const params = new URLSearchParams(body);
    const { id, email } = await helpers.getUserInfo({ raw: true });
    expect(email).toBeTruthy();
    expect(params.get('customer_email')).toBe(email);
    expect(params.get('mode')).toBe('subscription');
    expect(params.get('line_items[0][price]')).toBe(STRIPE_PRICE_IDS.test.plus.year);
    expect(params.get('managed_payments[enabled]')).toBe('true');
    expect(params.get('client_reference_id')).toBe(String(id));
    expect(params.get('subscription_data[metadata][userId]')).toBe(String(id));
    expect(params.get('success_url')).toContain(`${RETURN_PATH}?checkout=success`);
    expect(params.get('customer')).toBeNull();
    expect(params.get('discounts[0][coupon]')).toBeNull();
    expect(params.get('allow_promotion_codes')).toBe('true');
  });

  it('rejects checkout while a subscription is entitled, without calling Stripe', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_key';
    const { id } = await helpers.getUserInfo({ raw: true });
    await helpers.sendBillingWebhook({ payload: helpers.buildStripeSubscriptionEvent({ userId: id }) });
    const calls = mockCheckoutSession();

    const res = await helpers.createBillingCheckout({ payload });
    expect(res.statusCode).toBe(422);
    expect(calls.count).toBe(0);
  });

  it('rejects checkout while a paused subscription exists, without calling Stripe', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_key';
    const { id } = await helpers.getUserInfo({ raw: true });
    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({ userId: id, status: 'paused' }),
    });
    const calls = mockCheckoutSession();

    const res = await helpers.createBillingCheckout({ payload });
    expect(res.statusCode).toBe(422);
    expect(calls.count).toBe(0);
  });

  it('rejects buying the tier already owned for life, without calling Stripe', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_key';
    await helpers.setUserBilling({ plan: PLANS.essential });
    const calls = mockCheckoutSession();

    const res = await helpers.createBillingCheckout({ payload: { tier: 'essential', cycle: 'year' } });
    expect(res.statusCode).toBe(422);

    await helpers.setUserBilling({ plan: PLANS.early_adopter, lifetimePlan: PLANS.essential });
    const bought = await helpers.createBillingCheckout({ payload: { tier: 'essential', cycle: 'month' } });
    expect(bought.statusCode).toBe(422);

    await helpers.setUserBilling({ plan: null, lifetimePlan: PLANS.plus });
    const coveredByPlus = await helpers.createBillingCheckout({ payload: { tier: 'essential', cycle: 'year' } });
    expect(coveredByPlus.statusCode).toBe(422);
    expect(calls.count).toBe(0);

    await helpers.setUserBilling({ lifetimePlan: PLANS.essential });
    const upgrade = await helpers.createBillingCheckout({ payload: { tier: 'plus', cycle: 'year' } });
    expect(upgrade.statusCode).toBe(200);
    expect(calls.count).toBe(1);
  });

  it('applies the lifetime early-adopter coupon without opening a promotion-code field', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_key';
    await helpers.setUserBilling({ plan: PLANS.early_adopter });

    let body = '';
    global.mswMockServer.use(
      http.post('https://api.stripe.com/v1/checkout/sessions', async ({ request }) => {
        body = await request.text();
        return HttpResponse.json({ id: 'cs_test_03', object: 'checkout.session', url: CHECKOUT_URL });
      }),
    );

    await helpers.createBillingCheckout({ payload, raw: true });
    const params = new URLSearchParams(body);
    expect(params.get('discounts[0][coupon]')).toBe('early_adopter_50');
    expect(params.get('allow_promotion_codes')).toBeNull();
  });

  it('rejects checkout when Stripe still holds a live subscription the mirror has not seen', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_key';
    const { id } = await helpers.getUserInfo({ raw: true });
    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({ userId: id, status: 'canceled' }),
    });
    mockSubscriptionsList({ statuses: ['active'] });
    const calls = mockCheckoutSession();

    const res = await helpers.createBillingCheckout({ payload });
    expect(res.statusCode).toBe(422);
    expect(calls.count).toBe(0);
  });

  it('reuses the Stripe customer of a canceled subscription', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_key';
    const { id } = await helpers.getUserInfo({ raw: true });
    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({ userId: id, customerId: 'cus_returning', status: 'canceled' }),
    });
    mockSubscriptionsList();

    let body = '';
    global.mswMockServer.use(
      http.post('https://api.stripe.com/v1/checkout/sessions', async ({ request }) => {
        body = await request.text();
        return HttpResponse.json({ id: 'cs_test_02', object: 'checkout.session', url: CHECKOUT_URL });
      }),
    );

    await helpers.createBillingCheckout({ payload, raw: true });
    const params = new URLSearchParams(body);
    expect(params.get('customer')).toBe('cus_returning');
    expect(params.get('customer_email')).toBeNull();
  });

  it('allows checkout when the only mirrored row expired before it was ever paid', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_key';
    const { id } = await helpers.getUserInfo({ raw: true });
    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({ userId: id, status: 'incomplete_expired' }),
    });
    mockSubscriptionsList();
    const calls = mockCheckoutSession();

    const res = await helpers.createBillingCheckout({ payload, raw: true });
    expect(res.url).toBe(CHECKOUT_URL);
    expect(calls.count).toBe(1);
  });

  describe('during a promotion', () => {
    it('applies the promotion coupon instead of the promotion-code field', async () => {
      process.env.STRIPE_SECRET_KEY = 'sk_test_key';
      const captured = captureCheckoutParams();

      await atInstant({ now: DURING_SALE, fn: () => helpers.createBillingCheckout({ payload, raw: true }) });
      expect(captured.params.get('discounts[0][coupon]')).toBe(BLACK_FRIDAY.stripeCouponId);
      expect(captured.params.get('discounts[1][coupon]')).toBeNull();
      expect(captured.params.get('allow_promotion_codes')).toBeNull();
    });

    it('opens the promotion-code field outside the sale window', async () => {
      process.env.STRIPE_SECRET_KEY = 'sk_test_key';
      const captured = captureCheckoutParams();

      await atInstant({ now: BEFORE_SALE, fn: () => helpers.createBillingCheckout({ payload, raw: true }) });
      expect(captured.params.get('discounts[0][coupon]')).toBeNull();
      expect(captured.params.get('allow_promotion_codes')).toBe('true');
    });

    it('keeps the early-adopter coupon without stacking the sale', async () => {
      process.env.STRIPE_SECRET_KEY = 'sk_test_key';
      await helpers.setUserBilling({ plan: PLANS.early_adopter });
      const captured = captureCheckoutParams();

      await atInstant({ now: DURING_SALE, fn: () => helpers.createBillingCheckout({ payload, raw: true }) });
      expect(captured.params.get('discounts[0][coupon]')).toBe('early_adopter_50');
      expect(captured.params.get('discounts[1][coupon]')).toBeNull();
      expect(captured.params.get('allow_promotion_codes')).toBeNull();
    });
  });

  describe('with an App Store subscription', () => {
    it('rejects checkout while it is entitled, without calling Stripe', async () => {
      process.env.STRIPE_SECRET_KEY = 'sk_test_key';
      await helpers.arrangeAppleSubscription();
      const calls = mockCheckoutSession();

      const res = await helpers.createBillingCheckout({ payload });
      expect(res.statusCode).toBe(422);
      expect((res.body.response as unknown as ErrorResponse).message).toContain('App Store');
      expect(calls.count).toBe(0);
    });

    it('allows checkout once billing retry has ended access, and opens a new Stripe customer', async () => {
      process.env.STRIPE_SECRET_KEY = 'sk_test_key';
      await helpers.arrangeAppleSubscription({
        status: Status.BILLING_RETRY,
        transaction: helpers.buildAppleTransaction({ expiresDate: Date.now() - DAY }),
      });

      let body = '';
      global.mswMockServer.use(
        http.post('https://api.stripe.com/v1/checkout/sessions', async ({ request }) => {
          body = await request.text();
          return HttpResponse.json({ id: 'cs_test_04', object: 'checkout.session', url: CHECKOUT_URL });
        }),
      );

      const res = await helpers.createBillingCheckout({ payload, raw: true });
      expect(res.url).toBe(CHECKOUT_URL);
      expect(new URLSearchParams(body).get('customer')).toBeNull();
    });
  });

  it('rejects a tier that is not for sale', async () => {
    const res = await helpers.createBillingCheckout({ payload: { tier: 'early_adopter', cycle: 'year' } });
    expect(res.statusCode).toBe(422);
  });

  it('rejects an unknown billing cycle', async () => {
    const res = await helpers.createBillingCheckout({ payload: { tier: 'plus', cycle: 'weekly' } });
    expect(res.statusCode).toBe(422);
  });

  it('is not exposed on a self-hosted instance', async () => {
    const res = await helpers.withSelfHost(() => helpers.createBillingCheckout({ payload }));
    expect(res.statusCode).toBe(404);
  });
});

describe('Lifetime checkout (POST /billing/lifetime/checkout)', () => {
  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
  });

  it('opens a one-time checkout the webhook can grant, with the early-adopter coupon and a known customer', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_key';
    const captured = captureCheckoutParams();
    const { id, email } = await helpers.getUserInfo({ raw: true });

    const res = await helpers.createLifetimeCheckout({ payload: { tier: 'essential' }, raw: true });
    expect(res.url).toBe(CHECKOUT_URL);
    expect(captured.params.get('mode')).toBe('payment');
    expect(captured.params.get('line_items[0][price]')).toBe(STRIPE_LIFETIME_PRICE_IDS.test.essential);
    expect(captured.params.get('managed_payments[enabled]')).toBe('true');
    expect(captured.params.get('client_reference_id')).toBe(String(id));
    expect(captured.params.get('metadata[lifetime_plan]')).toBe('essential');
    expect(captured.params.get('customer_email')).toBe(email);
    expect(captured.params.get('success_url')).toContain(`${RETURN_PATH}?checkout=lifetime`);
    expect(captured.params.get('allow_promotion_codes')).toBe('true');
    expect(captured.params.get('discounts[0][coupon]')).toBeNull();

    await helpers.setUserBilling({ plan: PLANS.early_adopter });
    await helpers.createLifetimeCheckout({ payload: { tier: 'essential' }, raw: true });
    expect(captured.params.get('discounts[0][coupon]')).toBe('early_adopter_50');
    expect(captured.params.get('allow_promotion_codes')).toBeNull();

    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({ userId: id, customerId: 'cus_lifetime', status: 'active' }),
    });
    await helpers.createLifetimeCheckout({ payload: { tier: 'essential' }, raw: true });
    expect(captured.params.get('customer')).toBe('cus_lifetime');
    expect(captured.params.get('customer_email')).toBeNull();
  });

  it('rejects tiers not sold for life, tiers already owned and App Store subscribers, without calling Stripe', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_key';
    const calls = mockCheckoutSession();

    expect((await helpers.createLifetimeCheckout({ payload: { tier: 'plus' } })).statusCode).toBe(422);
    expect((await helpers.createLifetimeCheckout({ payload: { tier: 'premium' } })).statusCode).toBe(422);

    for (const owned of [
      { plan: null, lifetimePlan: PLANS.essential },
      { plan: PLANS.essential, lifetimePlan: null },
      { plan: PLANS.plus, lifetimePlan: null },
    ]) {
      await helpers.setUserBilling(owned);
      const res = await helpers.createLifetimeCheckout({ payload: { tier: 'essential' } });
      expect(res.statusCode).toBe(422);
    }

    await helpers.setUserBilling({ plan: null, lifetimePlan: null });
    await helpers.arrangeAppleSubscription();
    const apple = await helpers.createLifetimeCheckout({ payload: { tier: 'essential' } });
    expect(apple.statusCode).toBe(422);
    expect((apple.body.response as unknown as ErrorResponse).message).toContain('App Store');

    expect(calls.count).toBe(0);

    const selfHost = await helpers.withSelfHost(() =>
      helpers.createLifetimeCheckout({ payload: { tier: 'essential' } }),
    );
    expect(selfHost.statusCode).toBe(404);
  });
});
