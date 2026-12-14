import { NOTIFICATION_TYPES, type ShareInvitationNotificationPayload } from '@bt/shared/types';
import { until } from '@common/helpers';
import { beforeEach, describe, expect, it } from '@jest/globals';
import PushSubscriptions from '@models/push-subscriptions.model';
import { FRONTEND_BASE_URL } from '@root/config';
import * as helpers from '@tests/helpers';
import { clearCapturedPushRequests, getCapturedPushRequests } from '@tests/mocks/web-push/mock-api';
import { generateVAPIDKeys } from 'web-push';

const LONG_TEST_TIMEOUT = 45_000;

/** Registers a device for the active user, as the Enable tap does. */
async function subscribeDevice({ path = 'ok', deviceLabel }: { path?: string; deviceLabel?: string } = {}) {
  const subscription = helpers.buildPushSubscription({ path, deviceLabel });
  const response = await helpers.subscribePush({ payload: subscription.body });
  expect(response.statusCode).toBe(201);
  return { subscription, endpoint: subscription.body.endpoint, device: response.body.response };
}

/**
 * A second user with one working device. Its sentinel push is the barrier for cases whose own
 * device must not receive the sentinel, which the active user's devices all would.
 */
async function setUpBystander({ invite }: { invite: helpers.PushInviter }) {
  const user = await helpers.provisionSecondUserWithBaseCurrency();
  const device = await helpers.asUser({ cookies: user.cookies, fn: () => subscribeDevice() });

  return {
    ...device,
    awaitSentinel: () =>
      helpers.asUser({
        cookies: user.cookies,
        fn: () => helpers.awaitSentinelPush({ subscription: device.subscription, invite }),
      }),
  };
}

/** An invitation pushed to the active user; fails the case when their preferences dropped it. */
async function inviteActiveUser({ invite }: { invite: helpers.PushInviter }) {
  const { notification } = await invite();
  expect(notification).not.toBeNull();
  return notification!;
}

const listDevices = () => helpers.listPushDevices({ raw: true });

const storedSubscription = ({ endpoint }: { endpoint: string }) => PushSubscriptions.findOne({ where: { endpoint } });

/** Runs `fn` with the VAPID variables cleared, the way an instance without Web Push looks. */
async function withVapidCleared<T>(fn: () => Promise<T>): Promise<T> {
  const saved = {
    publicKey: process.env.VAPID_PUBLIC_KEY,
    privateKey: process.env.VAPID_PRIVATE_KEY,
    subject: process.env.VAPID_SUBJECT,
  };
  delete process.env.VAPID_PUBLIC_KEY;
  delete process.env.VAPID_PRIVATE_KEY;
  delete process.env.VAPID_SUBJECT;
  try {
    return await fn();
  } finally {
    process.env.VAPID_PUBLIC_KEY = saved.publicKey;
    process.env.VAPID_PRIVATE_KEY = saved.privateKey;
    process.env.VAPID_SUBJECT = saved.subject;
  }
}

describe('Web Push delivery', () => {
  beforeEach(() => {
    clearCapturedPushRequests();
  });

  describe('happy path', () => {
    it('sends a share invitation as one encrypted Declarative Web Push message per device of the invitee, in their locale, and none to another user', async () => {
      const invite = helpers.createPushInviter();
      const first = await subscribeDevice();
      const second = await subscribeDevice();
      const bystander = await setUpBystander({ invite });

      const notification = await inviteActiveUser({ invite });
      const [request] = await helpers.waitForPushRequests({ count: 1, endpoint: first.endpoint });
      await helpers.waitForPushRequests({ count: 1, endpoint: second.endpoint });

      expect(request!.headers.ttl).toBe('86400');
      expect(request!.headers.urgency).toBe('normal');
      expect(request!.headers.topic).toBe(notification.id.replaceAll('-', ''));
      expect(request!.headers['content-encoding']).toBe('aes128gcm');
      expect(request!.headers.authorization).toMatch(new RegExp(`^vapid t=\\S+, k=${process.env.VAPID_PUBLIC_KEY}$`));

      const { owner, resourceName } = notification.payload as ShareInvitationNotificationPayload;
      expect(notification.title).toBe(`${owner.username} shared "${resourceName}" with you`);
      expect(helpers.decryptCapturedRequest({ request: request!, subscription: first.subscription })).toEqual({
        web_push: 8030,
        mutable: true,
        notification: {
          title: notification.title,
          body: `@${owner.username} · ${resourceName}`,
          navigate: `${FRONTEND_BASE_URL}/notifications/${notification.id}`,
          lang: 'en',
          tag: notification.id,
          silent: false,
          data: {
            v: 1,
            kind: 'notification',
            notificationId: notification.id,
            type: NOTIFICATION_TYPES.shareInvitationReceived,
            path: `/notifications/${notification.id}`,
            unreadCount: 1,
          },
        },
      });

      await helpers.patchUserSettings({ patch: { locale: 'uk' }, raw: true });
      const localized = await inviteActiveUser({ invite });
      const delivered = await helpers.waitForPushRequests({ count: 2, endpoint: first.endpoint });
      const { notification: message } = helpers.decryptCapturedRequest({
        request: delivered[1]!,
        subscription: first.subscription,
      });
      expect(message.data.notificationId).toBe(localized.id);
      expect(message.lang).toBe('uk');

      const { sentinelId, requests } = await bystander.awaitSentinel();
      expect(requests.filter((captured) => captured.endpoint === first.endpoint)).toHaveLength(2);
      expect(requests.filter((captured) => captured.endpoint === second.endpoint)).toHaveLength(2);
      const bystanderRequests = requests.filter((captured) => captured.endpoint === bystander.endpoint);
      expect(
        bystanderRequests.map((captured) =>
          helpers.notificationIdOf({ request: captured, subscription: bystander.subscription }),
        ),
      ).toEqual([sentinelId]);

      await until(async () => (await listDevices()).every((device) => device.lastSuccessAt !== null), {
        timeout: 5000,
        interval: 25,
      });
      expect((await listDevices()).map((device) => device.failureCount)).toEqual([0, 0]);
    });
  });

  describe('preferences', () => {
    it('drops an invitation with in-app and push off and browser unset, or browser on with no subscribed browser (before subscribing and after unsubscribing), pushes one with only browser on, keeps one with browser off in the bell without a push, drops it with invitations off, and never pushes a user-created or release notification', async () => {
      const invite = helpers.createPushInviter();
      const bystander = await setUpBystander({ invite });

      // Patches deep-merge, so this case runs while `browser` is still unset and later ones set every channel.
      await helpers.patchUserSettings({
        patch: { notifications: { invitations: { inApp: false, push: false } } },
        raw: true,
      });
      expect((await invite()).notification).toBeNull();

      await helpers.patchUserSettings({
        patch: { notifications: { invitations: { inApp: false, push: false, browser: true } } },
        raw: true,
      });
      expect((await invite()).notification).toBeNull();

      const { subscription, endpoint } = await subscribeDevice();
      const browserOnly = await inviteActiveUser({ invite });
      await helpers.waitForPushRequests({ count: 1, endpoint });

      await helpers.unsubscribePush({ payload: { endpoint }, raw: true });
      expect((await invite()).notification).toBeNull();

      await helpers.patchUserSettings({
        patch: { notifications: { invitations: { inApp: true, push: true, browser: false } } },
        raw: true,
      });
      const browserOff = await inviteActiveUser({ invite });

      await helpers.patchUserSettings({ patch: { notifications: { invitations: { enabled: false } } }, raw: true });
      expect((await invite()).notification).toBeNull();

      const userCreated = await helpers.createNotification({
        payload: { type: NOTIFICATION_TYPES.system, title: 'Created by the user' },
        raw: true,
      });

      const release = await helpers.sendGitHubWebhook({
        payload: helpers.createReleasePayload({ tagName: 'v3.0.0', name: 'Autumn release' }),
      });
      expect(release.status).toBe(200);

      await bystander.awaitSentinel();
      expect(
        getCapturedPushRequests({ endpoint }).map((request) => helpers.notificationIdOf({ request, subscription })),
      ).toEqual([browserOnly.id]);

      const bell = await helpers.getNotifications({ raw: true });
      expect(bell.map((item) => item.type).toSorted()).toEqual(
        [
          NOTIFICATION_TYPES.changelog,
          NOTIFICATION_TYPES.shareInvitationReceived,
          NOTIFICATION_TYPES.shareInvitationReceived,
          NOTIFICATION_TYPES.system,
        ].toSorted(),
      );
      expect(bell.map((item) => item.id)).toEqual(
        expect.arrayContaining([browserOnly.id, browserOff.id, userCreated.id]),
      );
    });
  });

  describe('guards at delivery time', () => {
    it(
      'sends nothing on the retry once the user read the notification',
      async () => {
        const invite = helpers.createPushInviter();
        const held = await subscribeDevice({ path: 'hold' });
        const bystander = await setUpBystander({ invite });

        const notification = await inviteActiveUser({ invite });
        await helpers.waitForPushRequests({ count: 1, endpoint: held.endpoint });

        // The mock is still holding the first request, so the read lands between the attempt and its retry.
        await helpers.markAsRead({ id: notification.id, raw: true });
        const { sentinelId, requests } = await bystander.awaitSentinel();

        expect(requests.filter((request) => request.endpoint === held.endpoint)).toHaveLength(1);
        const bystanderRequests = requests.filter((request) => request.endpoint === bystander.endpoint);
        expect(bystanderRequests).toHaveLength(1);
        expect(helpers.notificationIdOf({ request: bystanderRequests[0]!, subscription: bystander.subscription })).toBe(
          sentinelId,
        );
      },
      LONG_TEST_TIMEOUT,
    );

    it(
      'sends nothing on the retry once the device belongs to another account',
      async () => {
        const invite = helpers.createPushInviter();
        const held = await subscribeDevice({ path: 'hold' });
        const newOwner = await helpers.provisionSecondUserWithBaseCurrency();
        const bystander = await setUpBystander({ invite });

        await inviteActiveUser({ invite });
        await helpers.waitForPushRequests({ count: 1, endpoint: held.endpoint });

        // Enable on the same endpoint moves the row to the new account under the same id.
        const moved = await helpers.asUser({
          cookies: newOwner.cookies,
          fn: () =>
            helpers.subscribePush({
              payload: { ...held.subscription.body, keys: helpers.buildPushSubscription().body.keys },
            }),
        });
        expect(moved.statusCode).toBe(200);

        const { requests } = await bystander.awaitSentinel();

        expect(requests.filter((request) => request.endpoint === held.endpoint)).toHaveLength(1);
        expect(await listDevices()).toEqual([]);
      },
      LONG_TEST_TIMEOUT,
    );
  });

  describe('push service answers', () => {
    it('removes devices answering /gone/ and /missing/, retries a transient failure and a 429 until each succeeds, counts a 400 without a retry, and records an instance refusal and an exhausted 5xx without counting them', async () => {
      const invite = helpers.createPushInviter();
      const gone = await subscribeDevice({ path: 'gone' });
      const missing = await subscribeDevice({ path: 'missing' });
      const flaky = await subscribeDevice({ path: 'flaky' });
      const rate = await subscribeDevice({ path: 'rate' });
      const bad = await subscribeDevice({ path: 'bad' });
      const refused = await subscribeDevice({ path: 'forbidden' });
      const down = await subscribeDevice({ path: 'down' });
      const bystander = await setUpBystander({ invite });

      await inviteActiveUser({ invite });
      await helpers.waitForPushRequests({ count: 1, endpoint: gone.endpoint });
      await helpers.waitForPushRequests({ count: 1, endpoint: missing.endpoint });
      await helpers.waitForPushRequests({ count: 3, endpoint: flaky.endpoint });
      await helpers.waitForPushRequests({ count: 2, endpoint: rate.endpoint });
      await helpers.waitForPushRequests({ count: 5, endpoint: down.endpoint });
      const { requests } = await bystander.awaitSentinel();

      const requestsTo = ({ endpoint }: { endpoint: string }) =>
        requests.filter((request) => request.endpoint === endpoint);
      expect(requestsTo({ endpoint: flaky.endpoint })).toHaveLength(3);
      expect(requestsTo({ endpoint: rate.endpoint })).toHaveLength(2);
      expect(requestsTo({ endpoint: bad.endpoint })).toHaveLength(1);
      expect(requestsTo({ endpoint: refused.endpoint })).toHaveLength(1);
      expect(requestsTo({ endpoint: down.endpoint })).toHaveLength(5);

      await until(
        async () =>
          (await storedSubscription({ endpoint: gone.endpoint })) === null &&
          (await storedSubscription({ endpoint: missing.endpoint })) === null &&
          (await storedSubscription({ endpoint: flaky.endpoint }))?.lastSuccessAt != null &&
          (await storedSubscription({ endpoint: rate.endpoint }))?.lastSuccessAt != null &&
          (await storedSubscription({ endpoint: bad.endpoint }))?.failureCount === 1 &&
          (await storedSubscription({ endpoint: refused.endpoint }))?.lastFailureAt != null &&
          (await storedSubscription({ endpoint: down.endpoint }))?.lastFailureAt != null,
        { timeout: 5000, interval: 25 },
      );
      const storedRefused = await storedSubscription({ endpoint: refused.endpoint });
      expect(storedRefused!.failureCount).toBe(0);
      expect(storedRefused!.lastFailureStatus).toBe(403);
      const storedDown = await storedSubscription({ endpoint: down.endpoint });
      expect(storedDown!.failureCount).toBe(0);
      expect(storedDown!.lastFailureStatus).toBe(500);
      expect((await listDevices()).map((device) => device.id).toSorted()).toEqual(
        [flaky, rate, bad, refused, down].map(({ device }) => device.id).toSorted(),
      );
    });

    it(
      'resets the rejection count on a successful send, and removes a device after ten consecutive rejections',
      async () => {
        const invite = helpers.createPushInviter();
        const bad = await subscribeDevice({ path: 'bad' });
        const badOnce = await subscribeDevice({ path: 'bad-once' });

        await inviteActiveUser({ invite });
        await until(
          async () =>
            (await storedSubscription({ endpoint: bad.endpoint }))?.failureCount === 1 &&
            (await storedSubscription({ endpoint: badOnce.endpoint }))?.failureCount === 1,
          { timeout: 5000, interval: 25 },
        );

        await inviteActiveUser({ invite });
        await helpers.waitForPushRequests({ count: 2, endpoint: badOnce.endpoint });
        await until(
          async () =>
            (await storedSubscription({ endpoint: bad.endpoint }))?.failureCount === 2 &&
            (await storedSubscription({ endpoint: badOnce.endpoint }))?.failureCount === 0,
          { timeout: 5000, interval: 25 },
        );
        expect((await storedSubscription({ endpoint: badOnce.endpoint }))!.lastSuccessAt).not.toBeNull();

        for (let rejection = 3; rejection <= 9; rejection += 1) {
          await inviteActiveUser({ invite });
          await until(async () => (await storedSubscription({ endpoint: bad.endpoint }))?.failureCount === rejection, {
            timeout: 5000,
            interval: 25,
          });
        }
        expect(getCapturedPushRequests({ endpoint: bad.endpoint })).toHaveLength(9);

        await inviteActiveUser({ invite });
        await until(async () => (await storedSubscription({ endpoint: bad.endpoint })) === null, {
          timeout: 5000,
          interval: 25,
        });
        expect(getCapturedPushRequests({ endpoint: bad.endpoint })).toHaveLength(10);
        expect((await listDevices()).map((device) => device.id)).toEqual([badOnce.device.id]);
      },
      LONG_TEST_TIMEOUT,
    );
  });

  describe('instance configuration', () => {
    it('removes a device subscribed under another VAPID key without sending to it', async () => {
      const invite = helpers.createPushInviter();
      const stale = await subscribeDevice();

      const saved = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
      const next = generateVAPIDKeys();
      process.env.VAPID_PUBLIC_KEY = next.publicKey;
      process.env.VAPID_PRIVATE_KEY = next.privateKey;
      try {
        const current = await subscribeDevice();

        await inviteActiveUser({ invite });
        await helpers.waitForPushRequests({ count: 1, endpoint: current.endpoint });
        await until(async () => (await listDevices()).length === 1, { timeout: 5000, interval: 25 });

        expect(getCapturedPushRequests({ endpoint: stale.endpoint })).toHaveLength(0);
      } finally {
        process.env.VAPID_PUBLIC_KEY = saved.publicKey;
        process.env.VAPID_PRIVATE_KEY = saved.privateKey;
      }
    });

    it('creates notifications while the feature is off and queues nothing for them', async () => {
      const invite = helpers.createPushInviter();
      const { subscription } = await subscribeDevice();

      await withVapidCleared(() => inviteActiveUser({ invite }));

      const { sentinelId, requests } = await helpers.awaitSentinelPush({ subscription, invite });
      expect(requests.map((request) => helpers.notificationIdOf({ request, subscription }))).toEqual([sentinelId]);
    });
  });
});
