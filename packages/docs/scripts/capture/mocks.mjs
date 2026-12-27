import { createHash } from 'node:crypto';

const DAY = 86_400_000;
const daysFromNow = (days) => new Date(Date.now() + days * DAY).toISOString();

export const ENTITLEMENTS = {
  activePlusYearly: () => ({
    plan: null,
    trialEndsAt: daysFromNow(-200),
    readOnly: false,
    seats: 5,
    subscriptions: [
      {
        externalSubscriptionId: 'sub_docs',
        provider: 'stripe',
        tier: 'plus',
        status: 'active',
        billingCycle: 'year',
        currentPeriodEndsAt: daysFromNow(170),
        scheduledChange: null,
      },
    ],
  }),
  /** Essential subscriber who never started a day trial, so Plus-only tabs offer one. */
  essentialNoTrials: () => {
    const plus = ENTITLEMENTS.activePlusYearly();
    return {
      ...plus,
      seats: 2,
      // Mirrors ESSENTIAL_FEATURES in packages/shared/src/types/billing.ts.
      features: ['backup_export', 'backup_restore', 'data_export', 'attachments', 'budget_plan', 'goals', 'two_factor'],
      featureTrials: {},
      budgetPlanTrialEndsAt: null,
      trialUsage: {},
      subscriptions: [
        { ...plus.subscriptions[0], tier: 'essential', billingCycle: 'month', currentPeriodEndsAt: daysFromNow(20) },
      ],
    };
  },
  trialEnded: () => ({
    plan: null,
    trialEndsAt: daysFromNow(-4),
    readOnly: true,
    seats: 1,
    features: [],
    subscriptions: [],
  }),
};

/** Overrides `entitlements` on `GET /user`, which drives the plan page, trial banners and read-only mode. */
export async function mockEntitlements({ page, entitlements }) {
  await page.route(/\/api\/v1\/user$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    Object.assign(body.response.entitlements, entitlements);
    await route.fulfill({ response: res, json: body });
  });
}

/** Sets the "Included AI usage" meter, which is empty for the test user. */
export async function mockAiUsage({ page, usedPercent }) {
  await page.route(/\/api\/v1\/user\/settings\/ai\/features$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    Object.assign(body.response.aiAllowance, { usedPercent, state: 'ok' });
    await route.fulfill({ response: res, json: body });
  });
}

/** Answers saves with the backend's read-only 402, so the app shows its "See plans" toast. */
export async function mockPlanRequiredOnSave({ page, url = /\/api\/v1\/transactions\/[^/]+$/ }) {
  await page.route(url, async (route) => {
    if (!['PUT', 'PATCH', 'POST', 'DELETE'].includes(route.request().method())) return route.fallback();
    await route.fulfill({
      status: 402,
      json: {
        status: 'error',
        response: { message: 'Your trial has ended. Subscribe to keep editing your data.', code: 'PLAN_REQUIRED' },
      },
    });
  });
}

/** Presents an existing connection as an Enable Banking one whose consent ends in `daysLeft` days. */
export async function mockEnableBankingConsent({ page, connectionId, daysLeft = 5, name = 'Demo Bank' }) {
  await page.route(/\/api\/v1\/bank-data-providers\/connections$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    for (const c of body.response.connections) {
      if (c.id === connectionId)
        Object.assign(c, { providerType: 'enable-banking', providerName: name, bankName: null });
    }
    await route.fulfill({ response: res, json: body });
  });
  await page.route(new RegExp(`/api/v1/bank-data-providers/connections/${connectionId}$`), async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    const connection = body.response.connection;
    Object.assign(connection, {
      providerType: 'enable-banking',
      providerName: name,
      createdAt: daysFromNow(-175),
      consent: {
        validFrom: daysFromNow(-175),
        validUntil: daysFromNow(daysLeft + 0.5),
        daysRemaining: daysLeft,
        isExpired: daysLeft <= 0,
        isExpiringSoon: daysLeft > 0 && daysLeft <= 7,
      },
    });
    connection.provider = { ...connection.provider, name: 'Enable Banking' };
    connection.accounts = connection.accounts.map((a) => ({ ...a, type: 'enable-banking' }));
    await route.fulfill({ response: res, json: body });
  });
}

/**
 * Replaces a budget period's pool with readable numbers that still add up, so the strip, the Assign/Fix menus and
 * Budget calculation agree. The flow is that of the pool's first period.
 */
export async function mockBudgetPool({ page, planId, periodId, readyToAssign }) {
  await page.route(new RegExp(`/api/v1/budget-plans/${planId}/periods/${periodId}$`), async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const res = await route.fetch();
    const body = await res.json();
    const { totalAssigned: assigned = 0 } = body.response.header ?? {};
    const inLines = body.response.pool?.balance.inLines ?? 0;
    const income = body.response.pool?.flow.income ?? 0;
    const outsideSpending = body.response.pool?.flow.outsideSpending ?? 0;
    const round = (value) => Math.round(value * 100) / 100;
    body.response.pool = {
      readyToAssign,
      committedLater: 0,
      flow: {
        leftOver: round(readyToAssign - income - outsideSpending + assigned),
        income,
        outsideSpending,
        fromLines: 0,
        assigned,
      },
      balance: { cash: round(readyToAssign + inLines), inLines, drift: 0 },
    };
    await route.fulfill({ response: res, json: body });
  });
}

/** Marks sent invitations as emailed, hiding the dev server's "Email sending not configured" warning. */
export async function mockInvitationEmailConfigured({ page }) {
  await page.route(/\/api\/v1\/share\/invitations\/sent$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    for (const inv of body.response) inv.emailConfigured = true;
    await route.fulfill({ response: res, json: body });
  });
}

/**
 * Fills both directions of sharing without a second user: a household and account member plus a pending invitation to
 * each, and an account, a tracker, a household and a pending account invitation shared with the signed-in user.
 */
export async function mockSharing({ page, userId, accountId }) {
  const other = { id: 999_001, username: 'maria-4dc89f1b', avatar: null };
  const writeAll = { transactionsWriteScope: 'all' };
  const invitation = (fields) => ({
    status: 'pending',
    policy: null,
    createdAt: daysFromNow(0),
    expiresAt: daysFromNow(7),
    emailConfigured: true,
    ...fields,
  });
  const sent = (fields) =>
    invitation({ inviteeEmail: 'pending@example.com', permission: 'read', owner: null, invitee: null, ...fields });
  const shared = (fields) => ({
    policy: null,
    acceptedAt: daysFromNow(-10),
    owner: other,
    accessSource: 'share',
    ...fields,
  });
  const reply = (url, response) => page.route(url, (route) => route.fulfill({ json: { status: 'success', response } }));

  await page.route(/\/api\/v1\/share\/resources\/(account|household)\/[^/]+\/members$/, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.response.members.push({
      user: other,
      role: 'recipient',
      permission: 'write',
      policy: writeAll,
      acceptedAt: daysFromNow(-10),
      shareId: 'docs-member',
    });
    await route.fulfill({ response: res, json: body });
  });
  await reply(/\/api\/v1\/share\/invitations\/sent$/, [
    sent({ id: 'docs-sent-household', token: 'docs-1', resourceType: 'household', resourceId: String(userId) }),
    sent({ id: 'docs-sent-account', token: 'docs-2', resourceType: 'account', resourceId: accountId }),
  ]);
  await reply(/\/api\/v1\/share\/invitations\/received$/, [
    invitation({
      id: 'docs-received',
      token: 'docs-3',
      resourceType: 'account',
      resourceId: 'docs-family-savings',
      resourceName: 'Family Savings',
      permission: 'write',
      policy: writeAll,
      owner: other,
    }),
  ]);
  await reply(/\/api\/v1\/share\/shared-with-me$/, [
    shared({
      shareId: 'docs-household',
      resourceType: 'household',
      resourceId: String(other.id),
      resourceName: `${other.username}'s household`,
      permission: 'write',
      policy: writeAll,
      accessSource: 'household',
    }),
    shared({
      shareId: 'docs-account',
      resourceType: 'account',
      resourceId: 'docs-joint-checking',
      resourceName: 'Joint Checking',
      permission: 'write',
      policy: writeAll,
    }),
    shared({
      shareId: 'docs-tracker',
      resourceType: 'tracker',
      resourceId: 'docs-lisbon-trip',
      resourceName: 'Lisbon trip',
      permission: 'read',
    }),
  ]);
}

/**
 * Presents this browser and an iPhone as subscribed to browser notifications. Headless Chromium has no push service
 * and a dev server may have no push keys, so the config, the device list and the page's service worker are all faked.
 */
export async function mockBrowserPush({ page }) {
  const key = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]);
  const endpoint = 'https://push.example.com/docs';
  const device = ({ id, deviceLabel, endpointHash }) => ({
    id,
    deviceLabel,
    endpointHost: 'push.example.com',
    endpointHash,
    createdAt: daysFromNow(-20),
    lastSeenAt: daysFromNow(0),
    lastSuccessAt: new Date(Date.now() - 2 * 60_000).toISOString(),
    lastFailureAt: null,
    failureCount: 0,
  });
  const reply = (url, response) => page.route(url, (route) => route.fulfill({ json: { status: 'success', response } }));

  await reply(/\/api\/v1\/push\/config$/, { enabled: true, vapidPublicKey: key.toString('base64url') });
  await reply(/\/api\/v1\/push\/subscriptions\/sync$/, { known: true });
  await reply(/\/api\/v1\/push\/subscriptions$/, [
    device({
      id: 'docs-mac',
      deviceLabel: 'Chrome on Mac',
      endpointHash: createHash('sha256').update(endpoint).digest('hex').slice(0, 16),
    }),
    device({ id: 'docs-iphone', deviceLabel: 'Safari on iPhone (Home Screen)', endpointHash: '0'.repeat(16) }),
  ]);
  await page.addInitScript(
    ({ bytes, endpoint }) => {
      const subscription = { endpoint, options: { applicationServerKey: new Uint8Array(bytes).buffer } };
      const registration = { active: {}, pushManager: { getSubscription: async () => subscription } };
      const serviceWorker = Object.assign(new EventTarget(), {
        ready: Promise.resolve(registration),
        getRegistration: async () => registration,
        register: async () => registration,
      });
      Object.defineProperty(navigator, 'serviceWorker', { value: serviceWorker });
      Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
    },
    { bytes: [...key], endpoint },
  );
}
