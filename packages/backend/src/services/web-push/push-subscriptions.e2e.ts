import { API_ERROR_CODES, API_RESPONSE_STATUS } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';
import PushSubscriptions from '@models/push-subscriptions.model';
import Users from '@models/users.model';
import * as helpers from '@tests/helpers';
import type { ErrorResponse } from '@tests/helpers/common';
import { clearMockSession, registerMockSession } from '@tests/mocks/better-auth';
import { createHash } from 'node:crypto';

const NOT_CONFIGURED_MESSAGE = 'Browser notifications are not configured on this server';
const ENDPOINT_NOT_ALLOWED_MESSAGE = 'This push endpoint is not allowed';
const INVALID_KEYS_MESSAGE = 'The push subscription keys are invalid';
const NOT_FOUND_MESSAGE = 'Push subscription not found';

const endpointHash = ({ endpoint }: { endpoint: string }) =>
  createHash('sha256').update(endpoint).digest('hex').slice(0, 16);

const errorOf = (response: { body: { response: unknown } }) => response.body.response as ErrorResponse;

const rowsAt = ({ endpoint }: { endpoint: string }) => PushSubscriptions.count({ where: { endpoint } });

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

describe('Push subscriptions API', () => {
  describe('GET /push/config and GET /push/subscriptions', () => {
    it('reports the feature on with the key and an empty list, off without the key with subscribe and sync answering 404 while listing and removing still work, and requires a session', async () => {
      expect(await helpers.getPushConfig({ raw: true })).toEqual({
        enabled: true,
        vapidPublicKey: process.env.VAPID_PUBLIC_KEY,
      });
      expect(await helpers.listPushDevices({ raw: true })).toEqual([]);

      await withVapidCleared(async () => {
        expect(await helpers.getPushConfig({ raw: true })).toEqual({ enabled: false, vapidPublicKey: null });

        const subscription = helpers.buildPushSubscription();
        const subscribe = await helpers.subscribePush({ payload: subscription.body });
        expect(subscribe.statusCode).toBe(404);
        expect(errorOf(subscribe).message).toBe(NOT_CONFIGURED_MESSAGE);

        const sync = await helpers.syncPushSubscription({ payload: { endpoint: subscription.body.endpoint } });
        expect(sync.statusCode).toBe(404);
        expect(errorOf(sync).message).toBe(NOT_CONFIGURED_MESSAGE);
      });

      const created = await helpers.subscribePush({ payload: helpers.buildPushSubscription().body, raw: true });

      await withVapidCleared(async () => {
        expect(await helpers.listPushDevices({ raw: true })).toHaveLength(1);

        const removed = await helpers.deletePushDevice({ id: created.id });
        expect(removed.statusCode).toBe(200);
      });

      expect(await helpers.listPushDevices({ raw: true })).toEqual([]);

      const response = await helpers.withoutSession(() => helpers.getPushConfig());
      expect(response.statusCode).toBe(401);
    });
  });

  describe('POST /push/subscriptions (enable)', () => {
    it('creates the device with 201 without exposing the endpoint or keys, answers 200 for the same endpoint again, moves the row to another account that subscribes it, and lets a read-only plan subscribe', async () => {
      const subscription = helpers.buildPushSubscription({ deviceLabel: 'Safari on macOS' });

      const response = await helpers.subscribePush({ payload: subscription.body });
      expect(response.statusCode).toBe(201);
      expect(response.body.status).toBe(API_RESPONSE_STATUS.success);

      const devices = await helpers.listPushDevices({ raw: true });
      expect(devices).toHaveLength(1);
      expect(devices[0]).toMatchObject({
        id: response.body.response.id,
        deviceLabel: 'Safari on macOS',
        endpointHost: 'mock.push.example.test',
        endpointHash: endpointHash({ endpoint: subscription.body.endpoint }),
        failureCount: 0,
        lastSuccessAt: null,
        lastFailureAt: null,
      });

      const serialized = JSON.stringify([response.body.response, devices]);
      expect(serialized).not.toContain(subscription.body.endpoint);
      expect(serialized).not.toContain(subscription.body.keys.p256dh);
      expect(serialized).not.toContain(subscription.body.keys.auth);
      expect(serialized).not.toContain('"endpoint"');
      expect(serialized).not.toContain('"p256dh"');
      expect(serialized).not.toContain('"auth"');

      const refreshed = helpers.buildPushSubscription();
      const again = await helpers.subscribePush({
        payload: { ...refreshed.body, endpoint: subscription.body.endpoint, deviceLabel: '  Renamed   device ' },
      });
      expect(again.statusCode).toBe(200);
      expect(again.body.response.id).toBe(response.body.response.id);

      const afterAgain = await helpers.listPushDevices({ raw: true });
      expect(afterAgain).toHaveLength(1);
      expect(afterAgain[0]!.deviceLabel).toBe('Renamed device');

      const row = await PushSubscriptions.findOne({ where: { endpoint: subscription.body.endpoint } });
      expect(row!.p256dh).toBe(refreshed.body.keys.p256dh);
      expect(row!.auth).toBe(refreshed.body.keys.auth);

      const other = await helpers.signUpSecondUser();
      await helpers.asUser({
        cookies: other.cookies,
        fn: async () => {
          const moved = await helpers.subscribePush({ payload: subscription.body });
          expect(moved.statusCode).toBe(200);
          expect(moved.body.response.id).toBe(response.body.response.id);
          expect(await helpers.listPushDevices({ raw: true })).toHaveLength(1);
        },
      });

      expect(await helpers.listPushDevices({ raw: true })).toEqual([]);

      await helpers.setUserBilling({ trialEndsAt: new Date(Date.now() - 24 * 60 * 60 * 1000) });
      const readOnly = await helpers.subscribePush({ payload: helpers.buildPushSubscription().body });
      expect(readOnly.statusCode).toBe(201);
    });
  });

  describe('POST /push/subscriptions (rotate)', () => {
    it('updates the caller own row in place, repeats a stale rotation idempotently, and replaces the caller own row when the new endpoint is also theirs', async () => {
      const first = helpers.buildPushSubscription({ deviceLabel: 'Work laptop' });
      const created = await helpers.subscribePush({ payload: first.body, raw: true });
      await PushSubscriptions.update({ failureCount: 4 }, { where: { id: created.id } });
      const createdRow = await PushSubscriptions.findByPk(created.id);

      const next = helpers.buildPushSubscription();
      const workerRotation = await helpers.subscribePush({
        payload: { ...next.body, oldEndpoint: first.body.endpoint },
      });
      expect(workerRotation.statusCode).toBe(200);
      expect(workerRotation.body.response.id).toBe(created.id);

      const devices = await helpers.listPushDevices({ raw: true });
      expect(devices).toHaveLength(1);
      expect(devices[0]).toMatchObject({
        id: created.id,
        // The worker sends no label, so the stored one stays.
        deviceLabel: 'Work laptop',
        endpointHash: endpointHash({ endpoint: next.body.endpoint }),
        failureCount: 0,
      });

      const rotatedRow = await PushSubscriptions.findByPk(created.id);
      expect(rotatedRow!.endpoint).toBe(next.body.endpoint);
      expect(rotatedRow!.p256dh).toBe(next.body.keys.p256dh);
      expect(rotatedRow!.auth).toBe(next.body.keys.auth);
      expect(rotatedRow!.userId).toBe(createdRow!.userId);
      expect(rotatedRow!.createdAt.getTime()).toBe(createdRow!.createdAt.getTime());

      // The page still holds E1; its rotation carries the keys the browser has now.
      const refreshedKeys = helpers.buildPushSubscription();
      const pageRotation = await helpers.subscribePush({
        payload: {
          endpoint: next.body.endpoint,
          keys: refreshedKeys.body.keys,
          deviceLabel: 'Renamed in page',
          oldEndpoint: first.body.endpoint,
        },
      });
      expect(pageRotation.statusCode).toBe(200);
      expect(pageRotation.body.response.id).toBe(created.id);

      const afterPage = await helpers.listPushDevices({ raw: true });
      expect(afterPage).toHaveLength(1);
      expect(afterPage[0]!.deviceLabel).toBe('Renamed in page');

      const pageRow = await PushSubscriptions.findByPk(created.id);
      expect(pageRow!.endpoint).toBe(next.body.endpoint);
      expect(pageRow!.p256dh).toBe(refreshedKeys.body.keys.p256dh);
      expect(pageRow!.auth).toBe(refreshedKeys.body.keys.auth);
      expect(pageRow!.lastSeenAt!.getTime()).toBeGreaterThanOrEqual(rotatedRow!.lastSeenAt!.getTime());

      // A third endpoint after the rotation has no row to replace: nothing moves.
      const third = helpers.buildPushSubscription();
      const stale = await helpers.subscribePush({ payload: { ...third.body, oldEndpoint: first.body.endpoint } });
      expect(stale.statusCode).toBe(404);
      expect(errorOf(stale).message).toBe(NOT_FOUND_MESSAGE);
      expect((await PushSubscriptions.findByPk(created.id))!.endpoint).toBe(next.body.endpoint);
      expect(await rowsAt({ endpoint: third.body.endpoint })).toBe(0);

      const ownOld = helpers.buildPushSubscription();
      const ownNew = helpers.buildPushSubscription();
      const ownOldDevice = await helpers.subscribePush({ payload: ownOld.body, raw: true });
      await helpers.subscribePush({ payload: ownNew.body, raw: true });

      const replaced = await helpers.subscribePush({
        payload: { ...ownNew.body, oldEndpoint: ownOld.body.endpoint },
      });
      expect(replaced.statusCode).toBe(200);
      expect(replaced.body.response.id).toBe(ownOldDevice.id);

      const afterReplace = await helpers.listPushDevices({ raw: true });
      expect(afterReplace.map((device) => device.id).toSorted()).toEqual([created.id, ownOldDevice.id].toSorted());
      expect(afterReplace.find((device) => device.id === ownOldDevice.id)!.endpointHash).toBe(
        endpointHash({ endpoint: ownNew.body.endpoint }),
      );
    });

    it('refuses without recreating a removed or sync-deleted device, without taking or touching rows of another user, with 409 for a new endpoint of another user and 422 for a disallowed host', async () => {
      const other = await helpers.signUpSecondUser();
      const callerId = (await Users.findOne({ where: { username: 'test1' } }))!.id;

      const removed = helpers.buildPushSubscription();
      const removedDevice = await helpers.subscribePush({ payload: removed.body, raw: true });
      await helpers.deletePushDevice({ id: removedDevice.id });

      const afterRemoval = helpers.buildPushSubscription();
      const notRecreated = await helpers.subscribePush({
        payload: { ...afterRemoval.body, oldEndpoint: removed.body.endpoint },
      });
      expect(notRecreated.statusCode).toBe(404);
      expect(errorOf(notRecreated).message).toBe(NOT_FOUND_MESSAGE);
      expect(await helpers.listPushDevices({ raw: true })).toEqual([]);
      expect(await PushSubscriptions.count()).toBe(0);

      const takenAfterRemoval = helpers.buildPushSubscription();
      const otherTakenDevice = await helpers.asUser({
        cookies: other.cookies,
        fn: () => helpers.subscribePush({ payload: takenAfterRemoval.body, raw: true }),
      });
      const intoTheirs = await helpers.subscribePush({
        payload: { ...takenAfterRemoval.body, oldEndpoint: removed.body.endpoint },
      });
      expect(intoTheirs.statusCode).toBe(404);
      expect(await helpers.listPushDevices({ raw: true })).toEqual([]);
      const otherTakenRow = await PushSubscriptions.findByPk(otherTakenDevice.id);
      expect(otherTakenRow!.userId).not.toBe(callerId);
      expect(otherTakenRow!.endpoint).toBe(takenAfterRemoval.body.endpoint);

      const syncDeleted = helpers.buildPushSubscription();
      await helpers.subscribePush({ payload: syncDeleted.body });
      await helpers.asUser({
        cookies: other.cookies,
        // The browser now belongs to the other account, whose sync removes the first user's row.
        fn: () => helpers.syncPushSubscription({ payload: { endpoint: syncDeleted.body.endpoint } }),
      });
      expect(await rowsAt({ endpoint: syncDeleted.body.endpoint })).toBe(0);

      const afterSync = helpers.buildPushSubscription();
      const notRecreatedAfterSync = await helpers.subscribePush({
        payload: { ...afterSync.body, oldEndpoint: syncDeleted.body.endpoint },
      });
      expect(notRecreatedAfterSync.statusCode).toBe(404);
      expect(await helpers.listPushDevices({ raw: true })).toEqual([]);

      const theirs = helpers.buildPushSubscription();
      const theirDevice = await helpers.asUser({
        cookies: other.cookies,
        fn: () => helpers.subscribePush({ payload: theirs.body, raw: true }),
      });
      const fromTheirs = helpers.buildPushSubscription();
      const fromTheirsRotation = await helpers.subscribePush({
        payload: { ...fromTheirs.body, oldEndpoint: theirs.body.endpoint },
      });
      expect(fromTheirsRotation.statusCode).toBe(404);
      expect(await helpers.listPushDevices({ raw: true })).toEqual([]);
      expect(await rowsAt({ endpoint: fromTheirs.body.endpoint })).toBe(0);
      expect((await PushSubscriptions.findByPk(theirDevice.id))!.endpoint).toBe(theirs.body.endpoint);

      const mineSubscription = helpers.buildPushSubscription();
      const mine = await helpers.subscribePush({ payload: mineSubscription.body, raw: true });
      const taken = helpers.buildPushSubscription();
      const takenDevice = await helpers.asUser({
        cookies: other.cookies,
        fn: () => helpers.subscribePush({ payload: taken.body, raw: true }),
      });

      const conflict = await helpers.subscribePush({
        payload: { ...taken.body, oldEndpoint: mineSubscription.body.endpoint },
      });
      expect(conflict.statusCode).toBe(409);
      expect((await PushSubscriptions.findByPk(mine.id))!.endpoint).toBe(mineSubscription.body.endpoint);
      const takenRow = await PushSubscriptions.findByPk(takenDevice.id);
      expect(takenRow!.endpoint).toBe(taken.body.endpoint);
      expect(takenRow!.userId).not.toBe((await PushSubscriptions.findByPk(mine.id))!.userId);

      const disallowed = helpers.buildPushSubscription({ host: 'evil.example.com' });
      const disallowedRotation = await helpers.subscribePush({
        payload: { ...disallowed.body, oldEndpoint: mineSubscription.body.endpoint },
      });
      expect(disallowedRotation.statusCode).toBe(422);
      expect(errorOf(disallowedRotation).message).toBe(ENDPOINT_NOT_ALLOWED_MESSAGE);
      expect((await PushSubscriptions.findByPk(mine.id))!.endpoint).toBe(mineSubscription.body.endpoint);
    });
  });

  describe('POST /push/subscriptions/sync', () => {
    it('answers known false for an unknown endpoint, knows the caller row and refreshes lastSeenAt, and deletes the row when another user syncs its endpoint', async () => {
      const unknown = helpers.buildPushSubscription();
      const unknownSync = await helpers.syncPushSubscription({
        payload: { endpoint: unknown.body.endpoint },
        raw: true,
      });
      expect(unknownSync).toEqual({ known: false });
      expect(await PushSubscriptions.count()).toBe(0);

      const subscription = helpers.buildPushSubscription();
      const created = await helpers.subscribePush({ payload: subscription.body, raw: true });
      await PushSubscriptions.update({ lastSeenAt: new Date('2020-01-01T00:00:00Z') }, { where: { id: created.id } });

      const ownSync = await helpers.syncPushSubscription({
        payload: { endpoint: subscription.body.endpoint },
        raw: true,
      });
      expect(ownSync).toEqual({ known: true });
      const row = await PushSubscriptions.findByPk(created.id);
      expect(row!.lastSeenAt!.getTime()).toBeGreaterThan(new Date('2020-01-01T00:00:00Z').getTime());

      const other = await helpers.signUpSecondUser();
      const otherSync = await helpers.asUser({
        cookies: other.cookies,
        fn: async () => {
          const result = await helpers.syncPushSubscription({
            payload: { endpoint: subscription.body.endpoint },
            raw: true,
          });
          expect(await helpers.listPushDevices({ raw: true })).toEqual([]);
          return result;
        },
      });

      expect(otherSync).toEqual({ known: false });
      expect(await PushSubscriptions.findByPk(created.id)).toBeNull();
      expect(await helpers.listPushDevices({ raw: true })).toEqual([]);
    });
  });

  describe('DELETE /push/subscriptions/:id and POST /push/subscriptions/unsubscribe', () => {
    it("never removes another user's device, removes by endpoint (repeat answers 200) and by id (repeat answers 404)", async () => {
      const created = await helpers.subscribePush({ payload: helpers.buildPushSubscription().body, raw: true });
      const subscription = helpers.buildPushSubscription();
      const byEndpoint = await helpers.subscribePush({ payload: subscription.body, raw: true });

      const other = await helpers.signUpSecondUser();
      await helpers.asUser({
        cookies: other.cookies,
        fn: async () => {
          const deletion = await helpers.deletePushDevice({ id: created.id });
          expect(deletion.statusCode).toBe(404);

          const unsubscribe = await helpers.unsubscribePush({ payload: { endpoint: subscription.body.endpoint } });
          expect(unsubscribe.statusCode).toBe(200);
        },
      });

      expect((await helpers.listPushDevices({ raw: true })).map((device) => device.id).toSorted()).toEqual(
        [created.id, byEndpoint.id].toSorted(),
      );

      const firstUnsubscribe = await helpers.unsubscribePush({ payload: { endpoint: subscription.body.endpoint } });
      expect(firstUnsubscribe.statusCode).toBe(200);
      expect((await helpers.listPushDevices({ raw: true })).map((device) => device.id)).toEqual([created.id]);

      const secondUnsubscribe = await helpers.unsubscribePush({ payload: { endpoint: subscription.body.endpoint } });
      expect(secondUnsubscribe.statusCode).toBe(200);

      const removed = await helpers.deletePushDevice({ id: created.id });
      expect(removed.statusCode).toBe(200);
      expect(await helpers.listPushDevices({ raw: true })).toEqual([]);

      const again = await helpers.deletePushDevice({ id: created.id });
      expect(again.statusCode).toBe(404);
      expect(errorOf(again).message).toBe(NOT_FOUND_MESSAGE);
    });
  });

  describe('validation', () => {
    it('rejects a host outside the allowlist, an http endpoint and bad keys with 422', async () => {
      const disallowed = await helpers.subscribePush({
        payload: helpers.buildPushSubscription({ host: 'web.push.apple.com' }).body,
      });
      expect(disallowed.statusCode).toBe(422);
      expect(errorOf(disallowed).message).toBe(ENDPOINT_NOT_ALLOWED_MESSAGE);

      // WHATWG reads this host as attacker.example.push.example.test (allowed); the sender's legacy
      // parser would read `attacker.example`. A percent-encoded host is refused outright.
      const encodedHost = await helpers.subscribePush({
        payload: helpers.buildPushSubscription({ host: 'attacker.example%2epush.example.test' }).body,
      });
      expect(encodedHost.statusCode).toBe(422);
      expect(errorOf(encodedHost).message).toBe(ENDPOINT_NOT_ALLOWED_MESSAGE);

      const plain = helpers.buildPushSubscription();
      const http = await helpers.subscribePush({
        payload: { ...plain.body, endpoint: plain.body.endpoint.replace('https:', 'http:') },
      });
      expect(http.statusCode).toBe(422);
      expect(errorOf(http).message).toBe(ENDPOINT_NOT_ALLOWED_MESSAGE);

      const shortKey = await helpers.subscribePush({
        payload: { ...plain.body, keys: { ...plain.body.keys, p256dh: 'AAAA' } },
      });
      expect(shortKey.statusCode).toBe(422);
      expect(errorOf(shortKey).message).toBe(INVALID_KEYS_MESSAGE);

      const offCurveKey = await helpers.subscribePush({
        payload: {
          ...plain.body,
          keys: {
            ...plain.body.keys,
            p256dh: Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url'),
          },
        },
      });
      expect(offCurveKey.statusCode).toBe(422);
      expect(errorOf(offCurveKey).message).toBe(INVALID_KEYS_MESSAGE);

      const shortAuth = await helpers.subscribePush({
        payload: { ...plain.body, keys: { ...plain.body.keys, auth: 'AAAA' } },
      });
      expect(shortAuth.statusCode).toBe(422);
      expect(errorOf(shortAuth).message).toBe(INVALID_KEYS_MESSAGE);

      const missingAuth = await helpers.subscribePush({
        payload: { endpoint: plain.body.endpoint, keys: { p256dh: plain.body.keys.p256dh } },
      });
      expect(missingAuth.statusCode).toBe(422);
      expect(errorOf(missingAuth).code).toBe(API_ERROR_CODES.validationError);

      expect(await PushSubscriptions.count()).toBe(0);
    });
  });

  describe('access', () => {
    it('blocks a demo user from subscribing', async () => {
      const demo = await helpers.makeAuthRequest({ method: 'post', url: '/demo' });
      expect(demo.statusCode).toBe(200);

      const cookies = helpers.extractCookies(demo);
      const sessionToken = cookies.match(/bt_auth\.session_token=([^;]+)/)?.[1];
      const demoUser = await Users.findByPk(demo.body.response.user.id);
      registerMockSession(sessionToken!, { id: demoUser!.authUserId, email: `demo-${demoUser!.id}@demo.local` });

      try {
        const response = await helpers.asUser({
          cookies,
          fn: () => helpers.subscribePush({ payload: helpers.buildPushSubscription().body }),
        });

        expect(response.statusCode).toBe(403);
        expect(errorOf(response).code).toBe(API_ERROR_CODES.forbidden);
        expect(await PushSubscriptions.count()).toBe(0);
      } finally {
        clearMockSession(sessionToken!);
      }
    }, 120_000);

    it('limits subscribe to 30 requests per minute per user', async () => {
      for (let attempt = 1; attempt <= 30; attempt++) {
        const response = await helpers.subscribePush({ payload: helpers.buildPushSubscription().body });
        expect(response.statusCode).toBe(201);
      }

      const blocked = await helpers.subscribePush({ payload: helpers.buildPushSubscription().body });

      expect(blocked.statusCode).toBe(429);
      expect(errorOf(blocked).code).toBe(API_ERROR_CODES.tooManyRequests);
    }, 120_000);
  });

  describe('data lifecycle', () => {
    it('leaves push subscriptions out of a backup export and removes the subscriptions of a deleted account', async () => {
      const probe = helpers.buildPushSubscription({ deviceLabel: 'Backup probe device' });
      await helpers.subscribePush({ payload: probe.body });

      const exported = await helpers.exportBackup();
      expect(exported.statusCode).toBe(200);

      const archive = helpers.parseBackupArchive({ buffer: exported.body });
      for (const [path, content] of archive.files) {
        const text = content.toString('utf8');
        expect({ path, hasEndpoint: text.includes(probe.body.endpoint) }).toEqual({ path, hasEndpoint: false });
        expect({ path, hasKey: text.includes(probe.body.keys.p256dh) }).toEqual({ path, hasKey: false });
        expect({ path, hasLabel: text.includes('Backup probe device') }).toEqual({ path, hasLabel: false });
      }
      expect([...archive.files.keys()].some((path) => /push/i.test(path))).toBe(false);

      const other = await helpers.signUpSecondUser();
      const subscription = helpers.buildPushSubscription();

      await helpers.asUser({
        cookies: other.cookies,
        fn: async () => {
          await helpers.subscribePush({ payload: subscription.body });
          expect(await rowsAt({ endpoint: subscription.body.endpoint })).toBe(1);

          const deletion = await helpers.deleteUserAccount();
          expect(deletion.statusCode).toBe(200);
        },
      });

      expect(await rowsAt({ endpoint: subscription.body.endpoint })).toBe(0);
    });
  });
});
