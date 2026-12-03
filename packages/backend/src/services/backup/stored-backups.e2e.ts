import { API_ERROR_CODES, RESOURCE_TYPES, type RecordId, SHARE_PERMISSIONS, USER_ROLES } from '@bt/shared/types';
import { t } from '@i18n/index';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import Users from '@models/users.model';
import { attachmentsOrphanSweepCron } from '@root/crons/attachments-orphan-sweep';
import { runAutomaticBackups } from '@root/crons/automatic-backups';
import { redisClient } from '@root/redis-client';
import * as storage from '@services/attachments/storage';
import { buildLockKey } from '@services/currencies/base-currency-lock';
import * as helpers from '@tests/helpers';

/** The automatic-backups cron has no HTTP surface, so this e2e invokes it directly. */

// Cron runs use past dates: only users with a session from the two days before `now` are due.
const NOW = new Date('2025-01-10T02:20:00.000Z');
const LATER_SAME_DAY = new Date('2025-01-10T23:59:59.000Z');
const NEXT_DAY = new Date('2025-01-11T02:20:00.000Z');
const DAILY_ID = 'daily-20250110T022000Z';
const UNKNOWN_ID = 'daily-20240101T000000Z';
const DAY_MS = 24 * 60 * 60 * 1000;

const backupKey = ({ userId, id }: { userId: number; id: string }) => `${userId}/backup-${id}.zip`;

const seedStoredBackup = async ({ userId, id, body }: { userId: number; id: string; body: Buffer }) =>
  storage.putObject({ key: backupKey({ userId, id }), body, contentType: 'application/zip' });

const runCron = ({ now = NOW }: { now?: Date } = {}) => runAutomaticBackups({ now });

/** 36 days after `NOW` and 10 after `daily-20250205T022000Z`. */
const sweep = () =>
  attachmentsOrphanSweepCron.triggerManualSync({ minAgeMs: 0, now: new Date('2025-02-15T03:45:00.000Z') });

const downloadParsed = async ({ id }: { id: string }) => {
  const response = await helpers.downloadStoredBackup({ id });
  expect(response.statusCode).toBe(200);
  return helpers.parseBackupArchive({ buffer: response.body });
};

const createTx = async ({ accountId, note }: { accountId: RecordId; note: string }) => {
  const [tx] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({ accountId, note }),
    raw: true,
  });
  return tx!;
};

const listedIds = async () => (await helpers.listStoredBackups({ raw: true })).map((backup) => backup.id);

const failPutObject = () => jest.spyOn(storage, 'putObject').mockRejectedValue(new Error('storage unavailable'));

const ZERO_DIFF = { addedSinceBackup: 0, removedSinceBackup: 0, changedSinceBackup: 0 };
const ZERO_PREVIEW = { transactions: ZERO_DIFF, accounts: ZERO_DIFF, payees: ZERO_DIFF, tags: ZERO_DIFF };

// The storage root is a tmp dir shared by every test in this jest worker.
beforeEach(async () => {
  for (const object of await storage.listObjects()) await storage.deleteObject({ key: object.key });
  await helpers.resetBackupRateLimits();
});

describe('Stored backups', () => {
  describe('GET /user/backup/stored', () => {
    it('returns an empty list for a fresh user', async () => {
      expect(await helpers.listStoredBackups({ raw: true })).toEqual([]);
    });
  });

  describe('Automatic backups cron', () => {
    it('stores one daily backup holding the user data, once per day', async () => {
      const account = await helpers.createAccount({ raw: true });
      const tx = await createTx({ accountId: account.id, note: 'backed up' });

      const result = await runCron();
      expect(result).toEqual({
        usersDue: 1,
        usersBackedUp: 1,
        usersSkipped: 0,
        usersFailed: 0,
        totalBytes: expect.any(Number),
      });
      expect(result.totalBytes).toBeGreaterThan(0);

      expect(await helpers.listStoredBackups({ raw: true })).toEqual([
        { id: DAILY_ID, kind: 'daily', createdAt: NOW.toISOString(), sizeBytes: result.totalBytes },
      ]);

      const download = await helpers.downloadStoredBackup({ id: DAILY_ID });
      expect(download.statusCode).toBe(200);
      expect(download.contentType).toContain('application/zip');
      expect(download.filename).toBe(`backup-${DAILY_ID}.zip`);

      const archive = helpers.parseBackupArchive({ buffer: download.body });
      expect(archive.manifest.user).toEqual({ username: 'test1', email: 'test1@test.local' });
      expect(helpers.backupRows({ archive, name: 'accounts' }).map((row) => row.id)).toEqual([account.id]);
      const backedUpTx = helpers.findBackupRow({
        rows: helpers.backupRows({ archive, name: 'transactions' }),
        key: 'id',
        value: tx.id,
      });
      expect(backedUpTx.note).toBe('backed up');

      expect(await runCron({ now: LATER_SAME_DAY })).toEqual({
        usersDue: 1,
        usersBackedUp: 0,
        usersSkipped: 1,
        usersFailed: 0,
        totalBytes: 0,
      });
      expect(await listedIds()).toEqual([DAILY_ID]);
    });

    it('makes the daily when the same UTC day only holds a pre-restore backup', async () => {
      const userId = await helpers.getTestUserId();
      const body = Buffer.from('not a real archive');
      const previousDayDaily = 'daily-20250109T235959Z';
      const sameDayPreRestore = 'pre-restore-20250110T010000Z';
      for (const id of [previousDayDaily, sameDayPreRestore]) await seedStoredBackup({ userId, id, body });

      expect((await runCron()).usersBackedUp).toBe(1);
      expect(await listedIds()).toEqual([DAILY_ID, sameDayPreRestore, previousDayDaily]);
    });

    it('keeps the seven newest dailies and leaves pre-restore backups alone', async () => {
      const userId = await helpers.getTestUserId();
      const body = Buffer.from('not a real archive');
      const seededDailies = Array.from({ length: 8 }, (_, index) => `daily-2025010${index + 1}T022000Z`);
      const preRestoreId = 'pre-restore-20241231T120000Z';
      // Written newest key first, so file mtimes run opposite to the key timestamps retention orders by.
      for (const id of [...seededDailies, preRestoreId].toReversed()) {
        await seedStoredBackup({ userId, id, body });
        await new Promise((resolve) => setTimeout(resolve, 10));
      }

      expect((await runCron()).usersBackedUp).toBe(1);

      expect((await helpers.listStoredBackups({ raw: true })).map((backup) => backup.id)).toEqual([
        DAILY_ID,
        'daily-20250108T022000Z',
        'daily-20250107T022000Z',
        'daily-20250106T022000Z',
        'daily-20250105T022000Z',
        'daily-20250104T022000Z',
        'daily-20250103T022000Z',
        preRestoreId,
      ]);
    });

    it('skips a read-only user, who can still list and download but not restore', async () => {
      await runCron();
      await helpers.setUserBilling({ trialEndsAt: new Date(Date.now() - DAY_MS) });

      expect(await runCron({ now: NEXT_DAY })).toEqual({
        usersDue: 1,
        usersBackedUp: 0,
        usersSkipped: 1,
        usersFailed: 0,
        totalBytes: 0,
      });

      expect((await helpers.listStoredBackups({ raw: true })).map((backup) => backup.id)).toEqual([DAILY_ID]);
      expect((await downloadParsed({ id: DAILY_ID })).manifest.user.username).toBe('test1');
      expect((await helpers.previewStoredBackupRestore({ id: DAILY_ID })).statusCode).toBe(402);
      expect((await helpers.restoreStoredBackup({ id: DAILY_ID })).statusCode).toBe(402);
    });

    it('skips a demo user', async () => {
      await Users.update({ role: USER_ROLES.demo }, { where: { id: await helpers.getTestUserId() } });

      expect(await runCron()).toMatchObject({ usersDue: 1, usersBackedUp: 0, usersSkipped: 1 });
      expect(await storage.listObjects()).toEqual([]);
    });

    it('skips a user while a base-currency change holds the lock', async () => {
      const userId = await helpers.getTestUserId();
      await redisClient.set(buildLockKey(userId), 'test-lock');

      try {
        expect(await runCron()).toEqual({
          usersDue: 1,
          usersBackedUp: 0,
          usersSkipped: 1,
          usersFailed: 0,
          totalBytes: 0,
        });
      } finally {
        await redisClient.del(buildLockKey(userId));
      }
      expect(await helpers.listStoredBackups({ raw: true })).toEqual([]);
    });

    it('fails the run when every due user fails, and stores nothing', async () => {
      const putSpy = failPutObject();
      try {
        await expect(runCron()).rejects.toThrow('Automatic backups failed for all 1 attempted users');
        expect(putSpy).toHaveBeenCalledTimes(1);
      } finally {
        putSpy.mockRestore();
      }
      expect(await helpers.listStoredBackups({ raw: true })).toEqual([]);
    });
  });

  describe('GET /user/backup/stored/:id/restore-preview', () => {
    it('counts what changed since the backup in each compared table', async () => {
      const account = await helpers.createAccount({ raw: true });
      const edited = await createTx({ accountId: account.id, note: 'before' });
      const trashed = await createTx({ accountId: account.id, note: 'to trash' });
      await createTx({ accountId: account.id, note: 'untouched' });
      await runCron();

      expect(await helpers.previewStoredBackupRestore({ id: DAILY_ID, raw: true })).toEqual(ZERO_PREVIEW);

      await createTx({ accountId: account.id, note: 'added' });
      await helpers.updateTransaction({ id: edited.id, payload: { note: 'after' }, raw: true });
      expect((await helpers.deleteTransaction({ id: trashed.id })).statusCode).toBe(200);
      await helpers.createPayee({ payload: helpers.buildPayeePayload({ name: 'New payee' }), raw: true });
      await helpers.createTag({ payload: helpers.buildTagPayload({ name: 'new-tag' }), raw: true });
      await helpers.updateAccount({ id: account.id, payload: { name: 'Renamed' }, raw: true });

      // Balances are derived, so the transactions above must not mark the account as changed.
      expect(await helpers.previewStoredBackupRestore({ id: DAILY_ID, raw: true })).toEqual({
        transactions: { addedSinceBackup: 1, removedSinceBackup: 1, changedSinceBackup: 1 },
        accounts: { addedSinceBackup: 0, removedSinceBackup: 0, changedSinceBackup: 1 },
        payees: { addedSinceBackup: 1, removedSinceBackup: 0, changedSinceBackup: 0 },
        tags: { addedSinceBackup: 1, removedSinceBackup: 0, changedSinceBackup: 0 },
      });
    });

    it('leaves out a transaction that was already in the trash when the backup was taken', async () => {
      const account = await helpers.createAccount({ raw: true });
      await createTx({ accountId: account.id, note: 'kept' });
      const trashed = await createTx({ accountId: account.id, note: 'trashed before backup' });
      expect((await helpers.deleteTransaction({ id: trashed.id })).statusCode).toBe(200);
      await runCron();
      const archive = await downloadParsed({ id: DAILY_ID });
      helpers.findBackupRow({
        rows: helpers.backupRows({ archive, name: 'transactions' }),
        key: 'id',
        value: trashed.id,
      });

      expect(await helpers.previewStoredBackupRestore({ id: DAILY_ID, raw: true })).toEqual(ZERO_PREVIEW);

      expect((await helpers.deleteTrash({ transactionIds: [trashed.id] })).statusCode).toBe(200);
      expect(await helpers.previewStoredBackupRestore({ id: DAILY_ID, raw: true })).toEqual(ZERO_PREVIEW);
    });
  });

  describe('POST /user/backup/stored/:id/restore', () => {
    it('restores the backup and first stores the current data as a pre-restore backup', async () => {
      const account = await helpers.createAccount({ raw: true });
      const original = await createTx({ accountId: account.id, note: 'original' });
      await runCron();

      await helpers.updateTransaction({ id: original.id, payload: { note: 'changed' }, raw: true });
      const added = await createTx({ accountId: account.id, note: 'added after backup' });

      const restore = await helpers.restoreStoredBackup({ id: DAILY_ID });
      expect({ statusCode: restore.statusCode, message: restore.message }).toEqual({ statusCode: 200, message: null });
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect({ status: status.status, error: status.error }).toEqual({ status: 'completed', error: undefined });

      const transactions = await helpers.getTransactions({ raw: true });
      expect(transactions.map((tx) => ({ id: tx.id, note: tx.note }))).toEqual([{ id: original.id, note: 'original' }]);

      const backups = await helpers.listStoredBackups({ raw: true });
      expect(backups.map((backup) => backup.kind).toSorted()).toEqual(['daily', 'pre-restore']);
      const preRestore = backups.find((backup) => backup.kind === 'pre-restore')!;

      const archive = await downloadParsed({ id: preRestore.id });
      const rows = helpers.backupRows({ archive, name: 'transactions' });
      expect(helpers.findBackupRow({ rows, key: 'id', value: original.id }).note).toBe('changed');
      expect(helpers.findBackupRow({ rows, key: 'id', value: added.id }).note).toBe('added after backup');
    });

    it('restores a stored archive attributed to another account, which the upload endpoint rejects', async () => {
      const account = await helpers.createAccount({ raw: true });
      await createTx({ accountId: account.id, note: 'kept' });

      const { files, manifest } = await helpers.exportParsedBackup();
      manifest.user = { username: 'someone-else', email: 'someone-else@test.local' };
      files.set('manifest.json', Buffer.from(JSON.stringify(manifest)));
      const fileContent = await helpers.repackBackup({ files });

      const upload = await helpers.restoreBackup({ fileContent });
      expect(upload.statusCode).toBe(422);
      expect(upload.message).toBe(t({ key: 'backup.restore.errors.differentAccount' }));

      await seedStoredBackup({
        userId: await helpers.getTestUserId(),
        id: DAILY_ID,
        body: Buffer.from(fileContent, 'base64'),
      });

      const restore = await helpers.restoreStoredBackup({ id: DAILY_ID });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect({ status: status.status, error: status.error }).toEqual({ status: 'completed', error: undefined });
    });

    it('aborts the restore when the pre-restore backup cannot be stored', async () => {
      const account = await helpers.createAccount({ raw: true });
      const tx = await createTx({ accountId: account.id, note: 'original' });
      await runCron();
      await helpers.updateTransaction({ id: tx.id, payload: { note: 'changed' }, raw: true });

      const putSpy = failPutObject();
      try {
        const restore = await helpers.restoreStoredBackup({ id: DAILY_ID });
        expect({ statusCode: restore.statusCode, jobId: restore.jobId }).toEqual({ statusCode: 500, jobId: null });
        expect(putSpy).toHaveBeenCalledTimes(1);
        expect(putSpy).toHaveBeenCalledWith(
          expect.objectContaining({ key: expect.stringContaining('/backup-pre-restore-') }),
        );
      } finally {
        putSpy.mockRestore();
      }

      expect(await helpers.getActiveRestoreStatus({ raw: true })).toEqual({ state: 'idle' });
      const transactions = await helpers.getTransactions({ raw: true });
      expect(transactions.map((row) => ({ id: row.id, note: row.note }))).toEqual([{ id: tx.id, note: 'changed' }]);
      expect(await listedIds()).toEqual([DAILY_ID]);
    });

    it('stores no pre-restore backup while the sharing acknowledgement is missing, and one once it is given', async () => {
      const account = await helpers.createAccount({ raw: true });
      const tx = await createTx({ accountId: account.id, note: 'kept' });
      await runCron();

      const recipient = await helpers.provisionSecondUserWithBaseCurrency();
      const invitation = await helpers.createShareInvitation({
        inviteeEmail: recipient.email,
        resourceType: RESOURCE_TYPES.account,
        resourceId: account.id,
        permission: SHARE_PERMISSIONS.read,
        raw: true,
      });
      await helpers.asUser({
        cookies: recipient.cookies,
        fn: () => helpers.acceptShareInvitation({ token: invitation.token, raw: true }),
      });

      const withoutAck = await helpers.restoreStoredBackup({ id: DAILY_ID });
      expect({ statusCode: withoutAck.statusCode, code: withoutAck.code, jobId: withoutAck.jobId }).toEqual({
        statusCode: 409,
        code: API_ERROR_CODES.wipeDataSharingAcknowledgementRequired,
        jobId: null,
      });
      expect(await listedIds()).toEqual([DAILY_ID]);
      expect((await helpers.getTransactions({ raw: true })).map((row) => row.id)).toEqual([tx.id]);
      expect(await helpers.getAccounts()).toHaveLength(1);

      const withAck = await helpers.restoreStoredBackup({ id: DAILY_ID, acknowledgeSharing: true });
      expect(withAck.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: withAck.jobId! });
      expect({ status: status.status, error: status.error }).toEqual({ status: 'completed', error: undefined });
      expect((await helpers.listStoredBackups({ raw: true })).map((backup) => backup.kind)).toEqual([
        'pre-restore',
        'daily',
      ]);
    });

    it('rejects a stored object that is not a backup archive without storing a pre-restore backup', async () => {
      await seedStoredBackup({
        userId: await helpers.getTestUserId(),
        id: DAILY_ID,
        body: Buffer.from('not a real archive'),
      });

      const restore = await helpers.restoreStoredBackup({ id: DAILY_ID });
      expect({ statusCode: restore.statusCode, message: restore.message }).toEqual({
        statusCode: 422,
        message: t({ key: 'backup.restore.errors.notZip' }),
      });
      expect(await listedIds()).toEqual([DAILY_ID]);
    });

    it('keeps the restored pre-restore backup when it is the oldest one past retention', async () => {
      const userId = await helpers.getTestUserId();
      const account = await helpers.createAccount({ raw: true });
      const tx = await createTx({ accountId: account.id, note: 'in the oldest backup' });
      const exported = await helpers.exportBackup();
      expect(exported.statusCode).toBe(200);

      const oldest = 'pre-restore-20250101T000000Z';
      const middle = 'pre-restore-20250102T000000Z';
      const newest = 'pre-restore-20250103T000000Z';
      const body = Buffer.from('not a real archive');
      await seedStoredBackup({ userId, id: oldest, body: exported.body });
      for (const id of [middle, newest]) await seedStoredBackup({ userId, id, body });

      const restore = await helpers.restoreStoredBackup({ id: oldest });
      expect(restore.statusCode).toBe(200);
      const status = await helpers.waitForRestore({ jobId: restore.jobId! });
      expect({ status: status.status, error: status.error }).toEqual({ status: 'completed', error: undefined });
      expect((await helpers.getTransactions({ raw: true })).map((row) => row.id)).toEqual([tx.id]);

      expect(await listedIds()).toEqual([expect.stringMatching(/^pre-restore-/), newest, middle, oldest]);
    });
  });

  describe('Errors', () => {
    it('answers 404 for a well-formed id with no stored backup', async () => {
      await runCron();

      expect((await helpers.downloadStoredBackup({ id: UNKNOWN_ID })).statusCode).toBe(404);
      expect((await helpers.previewStoredBackupRestore({ id: UNKNOWN_ID })).statusCode).toBe(404);
      expect((await helpers.restoreStoredBackup({ id: UNKNOWN_ID })).statusCode).toBe(404);
    });

    it('answers 422 for a malformed id', async () => {
      const id = 'daily-2025-01-10';

      expect((await helpers.downloadStoredBackup({ id })).statusCode).toBe(422);
      expect((await helpers.previewStoredBackupRestore({ id })).statusCode).toBe(422);
      expect((await helpers.restoreStoredBackup({ id })).statusCode).toBe(422);
    });

    it("does not let another user see or reach a user's backup", async () => {
      await runCron();
      const other = await helpers.provisionSecondUserWithBaseCurrency();

      await helpers.asUser({
        cookies: other.cookies,
        fn: async () => {
          await helpers.resetBackupRateLimits();
          expect(await helpers.listStoredBackups({ raw: true })).toEqual([]);
          expect((await helpers.downloadStoredBackup({ id: DAILY_ID })).statusCode).toBe(404);
          expect((await helpers.previewStoredBackupRestore({ id: DAILY_ID })).statusCode).toBe(404);
          expect((await helpers.restoreStoredBackup({ id: DAILY_ID })).statusCode).toBe(404);
        },
      });
    });
  });

  describe('Attachments orphan sweep', () => {
    it("deletes a deleted user's stored backups and keeps a live user's", async () => {
      await runCron();
      const ownKey = backupKey({ userId: await helpers.getTestUserId(), id: DAILY_ID });

      const other = await helpers.provisionSecondUserWithBaseCurrency();
      const otherUserId = (await helpers.findAppUserByEmail({ email: other.email })).id;
      await seedStoredBackup({ userId: otherUserId, id: DAILY_ID, body: Buffer.from('orphan') });

      const deleted = await helpers.asUser({ cookies: other.cookies, fn: () => helpers.deleteUserAccount() });
      expect(deleted.statusCode).toBe(200);

      expect(await attachmentsOrphanSweepCron.triggerManualSync({ minAgeMs: 0 })).toEqual({ deleted: 1, scanned: 2 });
      expect((await storage.listObjects()).map((object) => object.key)).toEqual([ownKey]);
    });

    it('deletes backups older than 30 days only once the user has no plan with backups', async () => {
      const userId = await helpers.getTestUserId();
      const recentId = 'daily-20250205T022000Z';
      await runCron();
      await seedStoredBackup({ userId, id: recentId, body: Buffer.from('recent') });

      expect((await sweep()).deleted).toBe(0);

      await helpers.setUserBilling({ trialEndsAt: new Date(Date.now() - DAY_MS) });
      expect((await sweep()).deleted).toBe(1);
      expect((await storage.listObjects()).map((object) => object.key)).toEqual([backupKey({ userId, id: recentId })]);
    });

    it('refuses a sweep that would delete most stored backups and deletes nothing', async () => {
      await runCron();
      const ownKey = backupKey({ userId: await helpers.getTestUserId(), id: DAILY_ID });
      for (let i = 0; i < 51; i++) {
        await seedStoredBackup({ userId: 900_000 + i, id: DAILY_ID, body: Buffer.from('orphan') });
      }

      await expect(attachmentsOrphanSweepCron.triggerManualSync({ minAgeMs: 0 })).rejects.toThrow(
        /orphan sweep aborted/i,
      );

      const keys = (await storage.listObjects()).map((object) => object.key);
      expect(keys).toHaveLength(52);
      expect(keys).toContain(ownKey);
    });
  });

  describe('Self-hosted instance', () => {
    it('answers 404 on every endpoint and backs nobody up', async () => {
      await runCron();

      const statuses = await helpers.withSelfHost(async () => ({
        list: (await helpers.listStoredBackups()).statusCode,
        download: (await helpers.downloadStoredBackup({ id: DAILY_ID })).statusCode,
        preview: (await helpers.previewStoredBackupRestore({ id: DAILY_ID })).statusCode,
        restore: (await helpers.restoreStoredBackup({ id: DAILY_ID })).statusCode,
        cron: await runCron({ now: NEXT_DAY }),
      }));

      expect(statuses).toEqual({
        list: 404,
        download: 404,
        preview: 404,
        restore: 404,
        cron: { usersDue: 0, usersBackedUp: 0, usersSkipped: 0, usersFailed: 0, totalBytes: 0 },
      });
      expect((await helpers.listStoredBackups({ raw: true })).map((backup) => backup.id)).toEqual([DAILY_ID]);
    });
  });
});
