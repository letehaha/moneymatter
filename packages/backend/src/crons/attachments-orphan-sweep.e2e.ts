import { BANK_PROVIDER_TYPE, type RecordId } from '@bt/shared/types';
import { beforeEach, describe, expect, it } from '@jest/globals';
import { attachmentsOrphanSweepCron } from '@root/crons/attachments-orphan-sweep';
import { deleteObject, listObjects, putObject, storageKey } from '@services/attachments/storage';
import { PNG_1X1_DATA_URL } from '@tests/fixtures/logo-images';
import * as helpers from '@tests/helpers';
import { VALID_MONOBANK_TOKEN } from '@tests/mocks/monobank/mock-api';
import { v7 as uuidv7 } from 'uuid';

/** The sweep has no HTTP surface, so this e2e invokes it directly. */

const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const attachTo = async ({ accountId }: { accountId: RecordId }) => {
  const [tx] = await helpers.createTransaction({
    payload: helpers.buildTransactionPayload({ accountId }),
    raw: true,
  });
  const uploaded = await helpers.uploadAttachment({ transactionId: tx!.id, file: PNG_BYTES });
  expect(uploaded.statusCode).toBe(201);
  return { transactionId: tx!.id, attachmentId: uploaded.response!.id };
};

const storedIds = async () => (await listObjects()).map((object) => object.key.split('/')[1]);

// The storage root is a tmp dir shared by every test in this jest worker.
beforeEach(async () => {
  for (const object of await listObjects()) await deleteObject({ key: object.key });
});

describe('Attachments orphan sweep', () => {
  it('keeps the blob of a trashed transaction and deletes it once the transaction is deleted for good', async () => {
    const account = await helpers.createAccount({ raw: true });
    const orphaned = await attachTo({ accountId: account.id });
    const live = await attachTo({ accountId: account.id });

    expect((await helpers.deleteTransaction({ id: orphaned.transactionId })).statusCode).toBe(200);

    expect(await attachmentsOrphanSweepCron.triggerManualSync({ minAgeMs: 0 })).toEqual({ deleted: 0, scanned: 2 });
    expect((await storedIds()).toSorted()).toEqual([orphaned.attachmentId, live.attachmentId].toSorted());

    await helpers.deleteTrash({ transactionIds: [orphaned.transactionId], raw: true });

    const result = await attachmentsOrphanSweepCron.triggerManualSync({ minAgeMs: 0 });

    expect(result).toEqual({ deleted: 1, scanned: 2 });
    expect(await storedIds()).toEqual([live.attachmentId]);
  });

  it('deletes a logo image blob no row references and keeps every referenced one, trashed owners included', async () => {
    const [tracker, goal, currency, security, portfolio, deal] = await Promise.all([
      helpers.createTracker({ name: 'Logo', logoImage: PNG_1X1_DATA_URL, raw: true }),
      helpers.createGoal({ payload: { logoImage: PNG_1X1_DATA_URL }, raw: true }),
      helpers.createCustomCurrency({
        payload: { code: 'SAT', name: 'Satoshi', decimals: 8, rate: { value: 1 }, logoImage: PNG_1X1_DATA_URL },
        raw: true,
      }),
      helpers.createCustomSecurity({
        payload: helpers.buildCustomSecurityPayload({ logoImage: PNG_1X1_DATA_URL }),
        raw: true,
      }),
      helpers.createPortfolio({ raw: true }),
      helpers.createVentureDeal({ payload: helpers.buildVentureDealPayload(), raw: true }),
    ]);
    expect(goal.logoImageId).not.toBeNull();
    expect(currency.logoImageId).not.toBeNull();
    expect(security.logoImageId).not.toBeNull();

    const [withPortfolioLogo, withDealLogo] = await Promise.all([
      helpers.updatePortfolio({ portfolioId: portfolio.id, payload: { logoImage: PNG_1X1_DATA_URL }, raw: true }),
      helpers.updateVentureDeal({ dealId: deal.id, payload: { logoImage: PNG_1X1_DATA_URL }, raw: true }),
    ]);
    const { connectionId } = await helpers.bankDataProviders.connectProvider({
      providerType: BANK_PROVIDER_TYPE.MONOBANK,
      credentials: { apiToken: VALID_MONOBANK_TOKEN },
      raw: true,
    });
    await helpers.bankDataProviders.updateConnectionDetails({ connectionId, logoImage: PNG_1X1_DATA_URL, raw: true });
    const { connection } = await helpers.bankDataProviders.getConnectionDetails({ connectionId, raw: true });
    expect(connection.logoImageId).not.toBeNull();
    await helpers.deletePortfolio({ portfolioId: portfolio.id, raw: true });
    await helpers.deleteVentureDeal({ dealId: deal.id, raw: true });
    await putObject({ key: `logos/${uuidv7()}`, body: PNG_BYTES, contentType: 'image/png' });

    const result = await attachmentsOrphanSweepCron.triggerManualSync({ minAgeMs: 0 });

    expect(result).toEqual({ deleted: 1, scanned: 8 });
    expect((await storedIds()).toSorted()).toEqual(
      [
        tracker.logoImageId,
        goal.logoImageId,
        currency.logoImageId,
        security.logoImageId,
        withPortfolioLogo.logoImageId,
        withDealLogo.logoImageId,
        connection.logoImageId,
      ].toSorted(),
    );
  });

  it('leaves a fresh orphan alone under the default minimum age', async () => {
    const account = await helpers.createAccount({ raw: true });
    const orphaned = await attachTo({ accountId: account.id });

    expect((await helpers.deleteTransaction({ id: orphaned.transactionId })).statusCode).toBe(200);
    await helpers.deleteTrash({ transactionIds: [orphaned.transactionId], raw: true });

    const result = await attachmentsOrphanSweepCron.triggerManualSync();

    expect(result).toEqual({ deleted: 0, scanned: 0 });
    expect(await storedIds()).toEqual([orphaned.attachmentId]);
  });

  it('refuses a sweep that would remove most of the bucket and deletes nothing', async () => {
    const account = await helpers.createAccount({ raw: true });
    const live = await attachTo({ accountId: account.id });

    for (let i = 0; i < 51; i++) {
      await putObject({
        key: storageKey({ userId: 999, id: uuidv7() }),
        body: PNG_BYTES,
        contentType: 'image/png',
      });
    }

    await expect(attachmentsOrphanSweepCron.triggerManualSync({ minAgeMs: 0 })).rejects.toThrow(
      /orphan sweep aborted/i,
    );

    const remaining = await storedIds();
    expect(remaining).toHaveLength(52);
    expect(remaining).toContain(live.attachmentId);
  });
});
