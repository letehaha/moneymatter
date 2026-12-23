import { FEATURES, PLANS, STRIPE_PRICE_IDS } from '@bt/shared/types';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as sendEmailModule from '@services/email/send-email';
import * as helpers from '@tests/helpers';
import { HttpResponse, http } from 'msw';

const getUser = () => helpers.getUserInfo({ raw: true });

/** Stripe's side: PaymentIntent metadata persists between the grant and a later refund. */
const mockStripe = () => {
  const calls = { paymentIntents: {} as Record<string, Record<string, string>>, renewalsStopped: [] as string[] };
  global.mswMockServer.use(
    http.post('https://api.stripe.com/v1/payment_intents/:id', async ({ params, request }) => {
      const form = new URLSearchParams(await request.text());
      const metadata: Record<string, string> = {};
      form.forEach((value, key) => {
        const match = key.match(/^metadata\[(.+)\]$/);
        if (match) metadata[match[1]!] = value;
      });
      calls.paymentIntents[String(params.id)] = metadata;
      return HttpResponse.json({ id: params.id, object: 'payment_intent', metadata });
    }),
    http.get('https://api.stripe.com/v1/payment_intents/:id', ({ params }) =>
      HttpResponse.json({
        id: params.id,
        object: 'payment_intent',
        metadata: calls.paymentIntents[String(params.id)] ?? {},
      }),
    ),
    http.post('https://api.stripe.com/v1/subscriptions/:id', async ({ params, request }) => {
      if (new URLSearchParams(await request.text()).get('cancel_at_period_end') === 'true') {
        calls.renewalsStopped.push(String(params.id));
      }
      return HttpResponse.json({ id: params.id, object: 'subscription', status: 'active' });
    }),
    http.get('https://api.stripe.com/v1/invoice_payments', () =>
      HttpResponse.json({ object: 'list', has_more: false, url: '/v1/invoice_payments', data: [] }),
    ),
  );
  return calls;
};

describe('Stripe lifetime purchase (POST /webhooks/billing)', () => {
  let sendSpy: jest.SpiedFunction<typeof sendEmailModule.sendEmail>;

  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_key';
    sendSpy = jest.spyOn(sendEmailModule, 'sendEmail').mockResolvedValue(null);
  });
  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    sendSpy.mockRestore();
  });

  it('grants the plan to the account in client_reference_id and stamps the payment', async () => {
    const calls = mockStripe();
    const { id } = await getUser();

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId: String(id) }),
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.outcome).toBe('granted');
    expect((await getUser()).entitlements!.lifetimePlan).toBe(PLANS.essential);
    expect((await getUser()).entitlements!.plan).toBe(PLANS.essential);
    expect(calls.paymentIntents.pi_01test).toEqual({ userId: String(id), lifetime_plan: 'essential' });
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(sendSpy.mock.calls[0]![0].html).toContain('Lifetime plan · no renewals');
  });

  it('falls back to the checkout email when no account id is passed', async () => {
    mockStripe();
    const { email } = await getUser();

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeCheckoutCompletedEvent({ email: email!.toUpperCase() }),
    });

    expect(res.body.outcome).toBe('granted');
    expect((await getUser()).entitlements!.lifetimePlan).toBe(PLANS.essential);
  });

  it('falls back to the checkout email when the account id matches no user', async () => {
    mockStripe();
    const { email } = await getUser();

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId: '999999', email: email! }),
    });

    expect(res.body.outcome).toBe('granted');
  });

  it('ignores, rejects and deduplicates checkouts that must not grant, and grants a delayed or free payment', async () => {
    const calls = mockStripe();
    const clientReferenceId = String((await getUser()).id);

    for (const payload of [
      helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId, mode: 'subscription' }),
      helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId, paymentStatus: 'unpaid' }),
      helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId, metadata: {} }),
      helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId, metadata: { lifetime_plan: 'gold' } }),
      helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId, metadata: { lifetime_plan: PLANS.premium } }),
    ]) {
      const res = await helpers.sendBillingWebhook({ payload });
      expect(res.body.outcome).toBe('ignored');
    }
    expect((await getUser()).entitlements!.lifetimePlan).toBeNull();
    expect(calls.paymentIntents).toEqual({});
    expect(sendSpy).not.toHaveBeenCalled();

    const unmatched = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId: '999999', email: 'nobody@test.local' }),
    });
    expect(unmatched.statusCode).toBe(200);
    expect(unmatched.body.outcome).toBe('unmatched');
    expect(calls.paymentIntents).toEqual({});

    const completed = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId, paymentStatus: 'unpaid' }),
    });
    const succeededPayload = helpers.buildStripeCheckoutCompletedEvent({
      clientReferenceId,
      eventType: 'checkout.session.async_payment_succeeded',
    });
    const succeeded = await helpers.sendBillingWebhook({ payload: succeededPayload });
    expect(completed.body.outcome).toBe('ignored');
    expect(succeeded.body.outcome).toBe('granted');
    expect((await getUser()).entitlements!.lifetimePlan).toBe(PLANS.essential);

    const redelivered = await helpers.sendBillingWebhook({ payload: succeededPayload });
    expect(redelivered.body.outcome).toBe('duplicate');
    expect(sendSpy).toHaveBeenCalledTimes(1);

    const repeat = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId, paymentIntentId: 'pi_repeat' }),
    });
    expect(repeat.body.outcome).toBe('conflict');
    expect((await getUser()).entitlements!.lifetimePlan).toBe(PLANS.essential);

    await helpers.setUserBilling({ plan: PLANS.plus, lifetimePlan: null });
    const covered = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId, paymentIntentId: 'pi_repeat' }),
    });
    expect(covered.body.outcome).toBe('conflict');
    expect((await getUser()).entitlements!.lifetimePlan).toBeNull();
    expect(Object.keys(calls.paymentIntents)).toEqual(['pi_01test']);

    await helpers.setUserBilling({ plan: null });
    const free = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeCheckoutCompletedEvent({
        clientReferenceId,
        paymentStatus: 'no_payment_required',
        paymentIntentId: null,
      }),
    });
    expect(free.body.outcome).toBe('granted');
    expect((await getUser()).entitlements!.lifetimePlan).toBe(PLANS.essential);
    expect(sendSpy).toHaveBeenCalledTimes(2);
  });

  it('stops renewals of a running Stripe subscription, but leaves a higher plan renewing', async () => {
    const calls = mockStripe();
    const { id } = await getUser();
    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({
        userId: id,
        subscriptionId: 'sub_running',
        priceId: STRIPE_PRICE_IDS.test.essential.month,
      }),
    });
    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeSubscriptionEvent({ userId: id, subscriptionId: 'sub_higher' }),
    });

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId: String(id) }),
    });

    expect(res.body.outcome).toBe('granted');
    expect(calls.renewalsStopped).toEqual(['sub_running']);
  });

  it('revokes on a dispute lost in full, keeps the plan on a partial refund, and ignores a refund once it is gone', async () => {
    mockStripe();
    global.mswMockServer.use(
      http.get('https://api.stripe.com/v1/charges/:id', ({ params }) =>
        HttpResponse.json({ id: params.id, object: 'charge', currency: 'usd', amount: 5500, amount_refunded: 0 }),
      ),
    );
    const { id } = await getUser();
    await helpers.sendBillingWebhook({
      payload: helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId: String(id) }),
    });

    const partial = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeChargeRefundedEvent({ refunded: false }),
    });
    expect(partial.body.outcome).toBe('ignored');
    expect((await getUser()).entitlements!.lifetimePlan).toBe(PLANS.essential);

    const lost = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeDisputeClosedEvent({ status: 'lost' }),
    });
    expect(lost.body.outcome).toBe('revoked');
    expect((await getUser()).entitlements!.lifetimePlan).toBeNull();

    await helpers.setUserBilling({ plan: PLANS.plus });
    const afterGone = await helpers.sendBillingWebhook({ payload: helpers.buildStripeChargeRefundedEvent() });
    expect(afterGone.body.outcome).toBe('ignored');
    expect((await getUser()).entitlements!.plan).toBe(PLANS.plus);
  });

  it('lets an early adopter buy lifetime on top of the grant and keeps the grant on a refund', async () => {
    mockStripe();
    await helpers.setUserBilling({ plan: PLANS.early_adopter });
    const { id } = await getUser();

    const res = await helpers.sendBillingWebhook({
      payload: helpers.buildStripeCheckoutCompletedEvent({ clientReferenceId: String(id) }),
    });

    expect(res.body.outcome).toBe('granted');
    const granted = (await getUser()).entitlements!;
    expect(granted.plan).toBe(PLANS.early_adopter);
    expect(granted.lifetimePlan).toBe(PLANS.essential);
    expect(granted.features).toEqual(
      expect.arrayContaining([FEATURES.bank_providers, FEATURES.operator_ai, FEATURES.goals]),
    );

    const refund = await helpers.sendBillingWebhook({ payload: helpers.buildStripeChargeRefundedEvent() });

    expect(refund.body.outcome).toBe('revoked');
    const revoked = (await getUser()).entitlements!;
    expect(revoked.plan).toBe(PLANS.early_adopter);
    expect(revoked.lifetimePlan).toBeNull();
    expect(revoked.features).toContain(FEATURES.bank_providers);
    expect(revoked.features).not.toContain(FEATURES.goals);
  });
});
