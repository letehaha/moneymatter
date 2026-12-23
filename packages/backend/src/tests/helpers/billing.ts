import {
  AutoRenewStatus,
  Environment,
  type JWSRenewalInfoDecodedPayload,
  type JWSTransactionDecodedPayload,
  NotificationTypeV2,
  type ResponseBodyV2DecodedPayload,
  Status,
  Type,
} from '@apple/app-store-server-library';
import {
  APPLE_PRODUCT_IDS,
  type DayTrialableFeature,
  type Entitlements,
  FEATURE_TRIAL_DAYS,
  type BillingTier,
  type Plan,
  type RedeemGiftResponse,
  STRIPE_PRICE_IDS,
  SUBSCRIPTION_STATUSES,
} from '@bt/shared/types';
import { jest } from '@jest/globals';
import { APP_USER_CACHE_KEY_PREFIX } from '@middlewares/better-auth';
import FeatureUsages from '@models/feature-usages.model';
import Gifts from '@models/gifts.model';
import Users from '@models/users.model';
import { app } from '@root/app';
import { API_PREFIX } from '@root/config';
import { redisClient } from '@root/redis-client';
import type { updateUserPlan } from '@services/admin/user-plan.service';
import * as appleClient from '@services/billing/apple/client';
import type { syncAppleTransaction as syncAppleTransactionService } from '@services/billing/apple/sync-transaction.service';
import crypto from 'crypto';
import { HttpResponse, http } from 'msw';
import Stripe from 'stripe';
import request from 'supertest';

import { makeRequest } from './common';

export const STRIPE_TEST_WEBHOOK_SECRET = 'whsec_test_secret';

/**
 * Arrange billing state that no endpoint owns. Only the fields passed are written,
 * so a test can set a trial without clearing a plan.
 */
export async function setUserBilling({
  authUserId = 'test-user-id',
  plan,
  lifetimePlan,
  trialEndsAt,
  firstBudgetPlanAt,
}: {
  authUserId?: string;
  plan?: Plan | null;
  lifetimePlan?: BillingTier | null;
  trialEndsAt?: Date | null;
  firstBudgetPlanAt?: Date | null;
}): Promise<void> {
  await Users.update(
    {
      ...(plan !== undefined && { plan }),
      ...(lifetimePlan !== undefined && { lifetimePlan }),
      ...(trialEndsAt !== undefined && { trialEndsAt }),
      ...(firstBudgetPlanAt !== undefined && { firstBudgetPlanAt }),
    },
    { where: { authUserId } },
  );
  await redisClient.del(`${APP_USER_CACHE_KEY_PREFIX}${authUserId}`);
}

export function startFeatureTrial<R extends boolean | undefined = false>({
  feature,
  raw,
}: {
  feature: string;
  raw?: R;
}) {
  return makeRequest<Entitlements, R>({
    method: 'post',
    url: `/user/feature-trials/${feature}`,
    raw,
  });
}

/** No endpoint moves time, so an elapsed day-based trial is arranged by backdating its start in the DB. */
export async function backdateFeatureTrial({
  userId,
  feature,
}: {
  userId: number;
  feature: DayTrialableFeature;
}): Promise<void> {
  const elapsedMs = FEATURE_TRIAL_DAYS[feature] * 24 * 60 * 60 * 1000 + 1000;
  await FeatureUsages.update({ trialStartedAt: new Date(Date.now() - elapsedMs) }, { where: { userId, feature } });
}

/** Run `fn` with `IS_SELF_HOST=true`, restoring the previous value afterwards. */
export async function withSelfHost<T>(fn: () => Promise<T>): Promise<T> {
  const previous = process.env.IS_SELF_HOST;
  process.env.IS_SELF_HOST = 'true';
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.IS_SELF_HOST;
    else process.env.IS_SELF_HOST = previous;
  }
}

const SECOND_MS = 1000;

export function buildStripeSubscriptionEvent({
  eventId = `evt_${crypto.randomUUID()}`,
  eventType = 'customer.subscription.created',
  subscriptionId = 'sub_01test',
  customerId = 'cus_01test',
  userId,
  status = SUBSCRIPTION_STATUSES.active,
  priceId = STRIPE_PRICE_IDS.test.plus.month,
  currentPeriodEndsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  createdAt = new Date(),
  cancelAt = null,
  cancelAtPeriodEnd = cancelAt !== null,
  pauseCollection = null,
}: {
  eventId?: string;
  eventType?: string;
  subscriptionId?: string;
  customerId?: string;
  userId?: number;
  status?: string;
  priceId?: string;
  currentPeriodEndsAt?: Date | null;
  createdAt?: Date;
  cancelAt?: Date | null;
  cancelAtPeriodEnd?: boolean;
  pauseCollection?: { resumesAt?: Date | null } | null;
} = {}) {
  const unix = (date: Date) => Math.floor(date.getTime() / SECOND_MS);

  return {
    id: eventId,
    object: 'event',
    type: eventType,
    created: unix(createdAt),
    data: {
      object: {
        id: subscriptionId,
        object: 'subscription',
        status,
        customer: customerId,
        metadata: userId === undefined ? {} : { userId: String(userId) },
        cancel_at_period_end: cancelAtPeriodEnd,
        cancel_at: cancelAt ? unix(cancelAt) : null,
        pause_collection: pauseCollection
          ? { behavior: 'void', resumes_at: pauseCollection.resumesAt ? unix(pauseCollection.resumesAt) : null }
          : null,
        items: {
          object: 'list',
          data: [
            {
              id: 'si_01test',
              object: 'subscription_item',
              price: { id: priceId, object: 'price' },
              ...(currentPeriodEndsAt ? { current_period_end: unix(currentPeriodEndsAt) } : {}),
            },
          ],
        },
      },
    },
  };
}

/** POST /webhooks/billing with a `Stripe-Signature` header over the exact bytes sent. */
export async function sendBillingWebhook({
  payload,
  secret = STRIPE_TEST_WEBHOOK_SECRET,
  timestamp = Math.floor(Date.now() / SECOND_MS),
  signature,
}: {
  payload: object;
  secret?: string;
  timestamp?: number;
  signature?: string;
}): Promise<request.Response> {
  const body = JSON.stringify(payload);
  const header = Stripe.webhooks.generateTestHeaderString({ payload: body, secret, timestamp, signature });

  return request(app)
    .post(`${API_PREFIX}/webhooks/billing`)
    .set('Content-Type', 'application/json')
    .set('Stripe-Signature', header)
    .send(body);
}

export function createBillingCheckout<R extends boolean | undefined = false>({
  payload,
  raw,
}: {
  payload: { tier: string; cycle: string };
  raw?: R;
}) {
  return makeRequest<{ url: string }, R>({
    method: 'post',
    url: '/billing/checkout',
    payload,
    raw,
  });
}

/** Captures the form body Stripe receives for the checkout session. */
export const captureCheckoutParams = ({ url }: { url: string }) => {
  const captured = { params: new URLSearchParams() };
  global.mswMockServer.use(
    http.post('https://api.stripe.com/v1/checkout/sessions', async ({ request: stripeRequest }) => {
      captured.params = new URLSearchParams(await stripeRequest.text());
      return HttpResponse.json({ id: 'cs_test', object: 'checkout.session', url });
    }),
  );
  return captured;
};

export function createBankTrialCheckout<R extends boolean | undefined = false>({
  cycle = 'month',
  raw,
}: { cycle?: string; raw?: R } = {}) {
  return makeRequest<{ url: string }, R>({
    method: 'post',
    url: '/billing/bank-trial/checkout',
    payload: { cycle },
    raw,
  });
}

export function createLifetimeCheckout<R extends boolean | undefined = false>({
  payload,
  raw,
}: {
  payload: { tier: string };
  raw?: R;
}) {
  return makeRequest<{ url: string }, R>({
    method: 'post',
    url: '/billing/lifetime/checkout',
    payload,
    raw,
  });
}

export function createBillingPortalSession<R extends boolean | undefined = false>({
  payload,
  raw,
}: {
  payload?: { flow?: 'subscription_update' };
  raw?: R;
} = {}) {
  return makeRequest<{ url: string }, R>({
    method: 'post',
    url: '/billing/portal',
    payload,
    raw,
  });
}

type AdminUserSummary = Awaited<ReturnType<typeof updateUserPlan>>;

export function adminUpdateUserPlan<R extends boolean | undefined = false>({
  userId,
  payload,
  raw,
}: {
  userId: number | string;
  payload: {
    plan?: Plan | null;
    trialEndsAt?: string | null;
  };
  raw?: R;
}) {
  return makeRequest<AdminUserSummary, R>({
    method: 'patch',
    url: `/admin/users/${userId}/plan`,
    payload,
    raw,
  });
}

export function buildStripeChargeRefundedEvent({ refunded = true }: { refunded?: boolean } = {}) {
  return {
    id: `evt_${crypto.randomUUID()}`,
    object: 'event',
    type: 'charge.refunded',
    created: Math.floor(Date.now() / SECOND_MS),
    data: {
      object: {
        id: 'ch_01test',
        object: 'charge',
        payment_intent: 'pi_01test',
        amount: 5500,
        amount_refunded: refunded ? 5500 : 1000,
        refunded,
      },
    },
  };
}

export function buildStripeDisputeClosedEvent({
  status = 'lost',
  amount = 5500,
}: {
  status?: string;
  amount?: number;
} = {}) {
  return {
    id: `evt_${crypto.randomUUID()}`,
    object: 'event',
    type: 'charge.dispute.closed',
    created: Math.floor(Date.now() / SECOND_MS),
    data: {
      object: {
        id: 'dp_01test',
        object: 'dispute',
        charge: 'ch_01test',
        payment_intent: 'pi_01test',
        amount,
        currency: 'usd',
        status,
      },
    },
  };
}

export function buildStripeCheckoutCompletedEvent({
  eventId = `evt_${crypto.randomUUID()}`,
  eventType = 'checkout.session.completed',
  mode = 'payment',
  paymentStatus = 'paid',
  clientReferenceId = null,
  email = null,
  metadata = { lifetime_plan: 'essential' },
  sessionId = 'cs_01test',
  paymentIntentId = 'pi_01test',
}: {
  sessionId?: string;
  paymentIntentId?: string | null;
  eventId?: string;
  eventType?: string;
  mode?: string;
  paymentStatus?: string;
  clientReferenceId?: string | null;
  email?: string | null;
  metadata?: Record<string, string>;
} = {}) {
  return {
    id: eventId,
    object: 'event',
    type: eventType,
    created: Math.floor(Date.now() / SECOND_MS),
    data: {
      object: {
        id: sessionId,
        object: 'checkout.session',
        mode,
        payment_status: paymentStatus,
        client_reference_id: clientReferenceId,
        customer_details: email ? { email } : null,
        customer_email: null,
        payment_intent: paymentIntentId,
        metadata,
      },
    },
  };
}

export function buildStripeGiftCheckoutEvent({
  tier = 'plus',
  deliverAt = '',
  message = '',
  sessionId = 'cs_gift_01',
  paymentIntentId = 'pi_gift_01',
  paymentStatus,
  eventId,
  eventType,
}: {
  tier?: string;
  deliverAt?: string;
  message?: string;
  sessionId?: string;
  paymentIntentId?: string | null;
  paymentStatus?: string;
  eventId?: string;
  eventType?: string;
} = {}) {
  return buildStripeCheckoutCompletedEvent({
    eventId,
    eventType,
    paymentStatus,
    sessionId,
    paymentIntentId,
    email: 'buyer@example.com',
    metadata: {
      gift_tier: tier,
      gift_buyer_name: 'Alex',
      gift_recipient_name: 'Sam',
      gift_recipient_email: 'sam@example.com',
      gift_message: message,
      gift_deliver_at: deliverAt,
    },
  });
}

export function createGiftCheckout<R extends boolean | undefined = false>({
  payload,
  raw,
}: {
  payload: Record<string, unknown>;
  raw?: R;
}) {
  return makeRequest<{ url: string }, R>({ method: 'post', url: '/billing/gifts/checkout', payload, raw });
}

export function redeemGift<R extends boolean | undefined = false>({ code, raw }: { code: string; raw?: R }) {
  return makeRequest<RedeemGiftResponse, R>({ method: 'post', url: '/billing/gifts/redeem', payload: { code }, raw });
}

/**
 * No endpoint moves time, so a due delivery or an expired code is arranged by backdating.
 * Without a code it backdates every gift not yet emailed.
 */
export async function backdateGift({
  code,
  deliverAt,
  sentAt,
}: {
  code?: string;
  deliverAt?: Date;
  sentAt?: Date;
}): Promise<void> {
  await Gifts.update(
    { ...(deliverAt && { deliverAt }), ...(sentAt && { sentAt }) },
    { where: code ? { code: code.replace(/-/g, '') } : { sentAt: null } },
  );
}

export const APPLE_TEST_ORIGINAL_TRANSACTION_ID = '2000000000000001';

export function buildAppleTransaction(
  overrides: Partial<JWSTransactionDecodedPayload> = {},
): JWSTransactionDecodedPayload {
  const now = Date.now();
  return {
    originalTransactionId: APPLE_TEST_ORIGINAL_TRANSACTION_ID,
    transactionId: APPLE_TEST_ORIGINAL_TRANSACTION_ID,
    bundleId: 'app.moneymatter.mobile',
    productId: APPLE_PRODUCT_IDS.plus.month,
    type: Type.AUTO_RENEWABLE_SUBSCRIPTION,
    purchaseDate: now,
    expiresDate: now + 30 * 24 * 60 * 60 * 1000,
    signedDate: now,
    environment: Environment.PRODUCTION,
    ...overrides,
  };
}

export interface AppleStoreState {
  status: Status;
  transaction: JWSTransactionDecodedPayload;
  renewalInfo: JWSRenewalInfoDecodedPayload | null;
}

/**
 * Stands in for Apple: every signed transaction decodes to `state.transaction`, a signed
 * notification is its JSON, and the status lookup answers with the current state. Mutate
 * the returned state to move the subscription along.
 */
export function mockAppleStore({
  transaction = buildAppleTransaction(),
  status = Status.ACTIVE,
  renewalInfo = { autoRenewStatus: AutoRenewStatus.ON },
}: Partial<AppleStoreState> = {}) {
  const state: AppleStoreState = { status, transaction, renewalInfo };
  const verifyTransaction = jest
    .spyOn(appleClient, 'verifyAppleTransaction')
    .mockImplementation(async () => state.transaction);
  const getState = jest
    .spyOn(appleClient, 'getAppleSubscriptionState')
    // A real lookup is signed when it is made, so each one is newer than the last.
    .mockImplementation(async () => ({
      ...state,
      transaction: { ...state.transaction, signedDate: Math.max(state.transaction.signedDate ?? 0, Date.now()) },
    }));
  const verifyNotification = jest
    .spyOn(appleClient, 'verifyAppleNotification')
    .mockImplementation(async ({ signedPayload }) => JSON.parse(signedPayload) as ResponseBodyV2DecodedPayload);
  const restore = () => [verifyTransaction, getState, verifyNotification].forEach((spy) => spy.mockRestore());
  return { state, verifyTransaction, getState, restore };
}

/** Mirror an Apple subscription for the current user through the purchase sync, then stop standing in for Apple. */
export async function arrangeAppleSubscription(state: Partial<AppleStoreState> = {}) {
  const store = mockAppleStore(state);
  await syncAppleTransaction({ raw: true });
  store.restore();
}

export function syncAppleTransaction<R extends boolean | undefined = false>({
  signedTransaction = 'signed-transaction',
  raw,
  headers,
}: {
  signedTransaction?: string;
  raw?: R;
  headers?: Record<string, string>;
} = {}) {
  return makeRequest<Awaited<ReturnType<typeof syncAppleTransactionService>>, R>({
    method: 'post',
    url: '/billing/apple/transactions',
    payload: { signedTransaction },
    raw,
    headers,
  });
}

export function buildAppleNotification({
  notificationType = NotificationTypeV2.DID_RENEW,
  notificationUUID = crypto.randomUUID(),
  environment = Environment.PRODUCTION,
  signedTransactionInfo = 'signed-transaction',
}: {
  notificationType?: NotificationTypeV2;
  notificationUUID?: string;
  environment?: Environment;
  signedTransactionInfo?: string | null;
} = {}): ResponseBodyV2DecodedPayload {
  return {
    notificationType,
    notificationUUID,
    version: '2.0',
    signedDate: Date.now(),
    data: {
      environment,
      bundleId: 'app.moneymatter.mobile',
      ...(signedTransactionInfo && { signedTransactionInfo }),
    },
  };
}

/** POST /webhooks/apple. Under `mockAppleStore` the signed payload is the notification's JSON. */
export function sendAppleNotification({
  notification,
  body,
}: {
  notification?: ResponseBodyV2DecodedPayload;
  body?: object;
}): Promise<request.Response> {
  return request(app)
    .post(`${API_PREFIX}/webhooks/apple`)
    .set('Content-Type', 'application/json')
    .send(body ?? { signedPayload: JSON.stringify(notification) });
}
