import {
  AI_CATEGORIZATION_MAX_TRANSACTIONS_PER_RUN,
  AI_PROVIDER,
  CATEGORIZATION_SOURCE,
  type RecordId,
  TRANSACTION_TRANSFER_NATURE,
} from '@bt/shared/types';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';
import { useSelfHostWithoutServerAiKeys } from '@tests/helpers/ai-test-env';
import { GEMINI_API_URL, VALID_GEMINI_API_KEY, createGeminiMock } from '@tests/mocks/gemini/mock-api';
import { HttpResponse, delay, http } from 'msw';

const RUN_SETTLE_TIMEOUT_MS = 15_000;
const TEST_TIMEOUT_MS = 60_000;

/**
 * Answers any Gemini model, unlike `createGeminiMock`, which pins the server categorization
 * model, so a user connection on another Gemini model can run behind it.
 * The default text categorizes nothing, leaving the transactions eligible for a re-trigger.
 */
function geminiTextMock({ text = '# No categorizations', delayMs = 0 }: { text?: string; delayMs?: number } = {}) {
  return http.post(GEMINI_API_URL, async () => {
    if (delayMs) await delay(delayMs);

    return HttpResponse.json({
      candidates: [{ content: { parts: [{ text }], role: 'model' }, finishReason: 'STOP', index: 0 }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
    });
  });
}

async function seedUncategorizedTransactions({ count }: { count: number }): Promise<RecordId[]> {
  const user = await helpers.getUserInfo({ raw: true });
  const account = await helpers.createAccount({ raw: true });
  const transactionIds: RecordId[] = [];

  for (let index = 0; index < count; index++) {
    const [transaction] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: account.id,
        categoryId: user.defaultCategoryId as RecordId,
        amount: 100 + index,
        note: `Coffee shop ${index}`,
      }),
      raw: true,
    });

    transactionIds.push(transaction.id);
  }

  return transactionIds;
}

async function seedTransferTransaction(): Promise<RecordId> {
  const user = await helpers.getUserInfo({ raw: true });
  const source = await helpers.createAccount({ raw: true });
  const destination = await helpers.createAccount({ raw: true });

  const [transaction] = await helpers.createTransaction({
    payload: {
      ...helpers.buildTransactionPayload({
        accountId: source.id,
        categoryId: user.defaultCategoryId as RecordId,
        amount: 500,
      }),
      transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      destinationAmount: 500,
      destinationAccountId: destination.id,
    },
    raw: true,
  });

  return transaction.id;
}

async function seedManuallyCategorizedTransaction(): Promise<RecordId> {
  const [transactionId] = await seedUncategorizedTransactions({ count: 1 });
  const category = await helpers.addCustomCategory({ name: `Groceries ${Date.now()}`, color: '#123456', raw: true });

  await helpers.updateTransaction({
    id: transactionId!,
    payload: { categoryId: category.id },
    raw: true,
  });

  return transactionId!;
}

const waitForRunToSettle = () =>
  helpers.waitForCategorizationStatus({
    predicate: (status) => status.status === 'idle',
    timeoutMs: RUN_SETTLE_TIMEOUT_MS,
  });

const errorDetails = ({ response }: { response: { body: unknown } }) =>
  (response.body as { response?: { details?: Record<string, unknown> } }).response?.details;

describe('POST /user/ai/categorization/trigger', () => {
  let originalGeminiApiKey: string | undefined;

  beforeEach(() => {
    originalGeminiApiKey = process.env.GEMINI_API_KEY;
  });

  afterEach(() => {
    if (originalGeminiApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiApiKey;
    }
  });

  it(
    'categorizes the transactions still sitting in the default category, without offering archived categories',
    async () => {
      process.env.GEMINI_API_KEY = VALID_GEMINI_API_KEY;
      global.mswMockServer.use(createGeminiMock({ categorizations: { 1: 1, 2: 1 } }));

      const archived = await helpers.addCustomCategory({ name: 'ArchivedParent', color: '#123456', raw: true });
      await helpers.addCustomCategory({ name: 'ArchivedChild', parentId: archived.id, raw: true });
      await helpers.editCustomCategory({ categoryId: archived.id, isArchived: true, raw: true });
      const prompts: string[] = [];
      global.mswMockServer.events.on('request:start', async ({ request }) => {
        if (request.url.includes('generativelanguage')) prompts.push(await request.clone().text());
      });

      const seededIds = await seedUncategorizedTransactions({ count: 2 });

      const response = await helpers.triggerAiCategorization();
      expect(response.statusCode).toBe(200);
      expect(response.body.response).toEqual({ enqueued: true, totalCount: 2 });

      await waitForRunToSettle();

      const transactions = await helpers.getTransactionsByIds({ ids: seededIds, raw: true });
      expect(transactions).toHaveLength(2);
      for (const transaction of transactions) {
        expect(transaction.categorizationMeta?.source).toBe(CATEGORIZATION_SOURCE.ai);
      }
      global.mswMockServer.events.removeAllListeners('request:start');
      expect(prompts.length).toBeGreaterThan(0);
      expect(prompts.join('\n')).not.toMatch(/ArchivedParent|ArchivedChild/);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'never overwrites a category the user set while the run was in flight',
    async () => {
      process.env.GEMINI_API_KEY = VALID_GEMINI_API_KEY;
      global.mswMockServer.use(geminiTextMock({ text: 't1:c1', delayMs: 3000 }));

      const [transactionId] = await seedUncategorizedTransactions({ count: 1 });

      const response = await helpers.triggerAiCategorization();
      expect(response.statusCode).toBe(200);
      expect(response.body.response).toEqual({ enqueued: true, totalCount: 1 });

      // The mocked AI answer is still seconds away; the user corrects the row first.
      // The write-back re-checks its candidate predicate, so the row must keep the
      // manual category instead of being stamped by the AI verdict.
      const category = await helpers.addCustomCategory({ name: `Rent ${Date.now()}`, color: '#654321', raw: true });
      await helpers.updateTransaction({ id: transactionId!, payload: { categoryId: category.id }, raw: true });

      await waitForRunToSettle();

      const [row] = await helpers.getTransactionsByIds({ ids: [transactionId!], raw: true });
      expect(row!.categoryId).toBe(category.id);
      expect(row!.categorizationMeta?.source).toBe(CATEGORIZATION_SOURCE.manual);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'reports nothing to do and spends no budget when nothing supplied is a candidate',
    async () => {
      process.env.GEMINI_API_KEY = VALID_GEMINI_API_KEY;
      global.mswMockServer.use(geminiTextMock());

      // Past the server-key budget of 3, so a consumed attempt would surface as a 429.
      for (let attempt = 0; attempt < 4; attempt++) {
        const response = await helpers.triggerAiCategorization();

        expect(response.statusCode).toBe(200);
        expect(response.body.response).toEqual({ enqueued: false, totalCount: 0 });
      }

      await seedUncategorizedTransactions({ count: 2 });
      const transferId = await seedTransferTransaction();

      for (let attempt = 0; attempt < 4; attempt++) {
        const response = await helpers.triggerAiCategorization({
          payload: { transactionIds: [transferId, generateRandomRecordId()] },
        });

        expect(response.statusCode).toBe(200);
        expect(response.body.response).toEqual({ enqueued: false, totalCount: 0 });
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'returns 409 while a run is already going',
    async () => {
      process.env.GEMINI_API_KEY = VALID_GEMINI_API_KEY;
      global.mswMockServer.use(geminiTextMock({ delayMs: 3000 }));

      await seedUncategorizedTransactions({ count: 2 });

      const first = await helpers.triggerAiCategorization();
      expect(first.statusCode).toBe(200);

      const second = await helpers.triggerAiCategorization();
      expect(second.statusCode).toBe(409);

      await waitForRunToSettle();
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'enqueues one run and rejects the other when two triggers arrive at once',
    async () => {
      process.env.GEMINI_API_KEY = VALID_GEMINI_API_KEY;
      global.mswMockServer.use(geminiTextMock({ delayMs: 3000 }));

      await seedUncategorizedTransactions({ count: 2 });

      const responses = await Promise.all([helpers.triggerAiCategorization(), helpers.triggerAiCategorization()]);

      const enqueued = responses.filter((response) => response.statusCode === 200);
      const rejected = responses.filter((response) => response.statusCode === 409);

      expect(rejected).toHaveLength(1);
      expect(enqueued).toHaveLength(1);
      expect(enqueued[0]!.body.response).toEqual({ enqueued: true, totalCount: 2 });

      await waitForRunToSettle();
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'returns 429 on the fourth trigger within the window for a server-key user',
    async () => {
      process.env.GEMINI_API_KEY = VALID_GEMINI_API_KEY;
      global.mswMockServer.use(geminiTextMock());

      // Fresh rows per attempt: a settled run stamps its candidates (skips included),
      // so re-triggering on the same rows would report nothing to do instead.
      for (let attempt = 0; attempt < 3; attempt++) {
        await seedUncategorizedTransactions({ count: 2 });
        const response = await helpers.triggerAiCategorization();

        expect(response.statusCode).toBe(200);
        expect(response.body.response).toEqual({ enqueued: true, totalCount: 2 });

        await waitForRunToSettle();
      }

      // The rate limiter sits behind the candidate check, so the denied attempt needs rows too.
      await seedUncategorizedTransactions({ count: 2 });
      const denied = await helpers.triggerAiCategorization();
      expect(denied.statusCode).toBe(429);
      expect(errorDetails({ response: denied })).toEqual(expect.objectContaining({ retryAfter: expect.any(Number) }));
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'never rate-limits a user running on their own credentials',
    async () => {
      delete process.env.GEMINI_API_KEY;
      global.mswMockServer.use(geminiTextMock());

      const connectionResponse = await helpers.createAiConnection({
        provider: AI_PROVIDER.google,
        name: 'Gemini',
        model: 'gemini-3.5-flash-lite',
        apiKey: VALID_GEMINI_API_KEY,
      });
      expect(connectionResponse.statusCode).toBe(201);

      // One past the server-key budget of 3: enough to prove the limiter is not applied.
      for (let attempt = 0; attempt < 4; attempt++) {
        await seedUncategorizedTransactions({ count: 2 });
        const response = await helpers.triggerAiCategorization();

        expect(response.statusCode).toBe(200);
        expect(response.body.response).toEqual({ enqueued: true, totalCount: 2 });

        await waitForRunToSettle();
      }
    },
    TEST_TIMEOUT_MS,
  );

  describe('with a subset of transaction ids', () => {
    it(
      'categorizes only the requested transactions',
      async () => {
        process.env.GEMINI_API_KEY = VALID_GEMINI_API_KEY;
        global.mswMockServer.use(createGeminiMock({ categorizations: { 1: 1, 2: 1 } }));

        const [first, second, third] = await seedUncategorizedTransactions({ count: 3 });

        const response = await helpers.triggerAiCategorization({
          payload: { transactionIds: [first!, second!] },
        });
        expect(response.statusCode).toBe(200);
        expect(response.body.response).toEqual({ enqueued: true, totalCount: 2 });

        await waitForRunToSettle();

        const remaining = await helpers.getAiCategorizationCandidates({ raw: true });
        expect(remaining.totalCount).toBe(1);
        expect(remaining.items.map((transaction) => transaction.id)).toEqual([third]);
      },
      TEST_TIMEOUT_MS,
    );

    it('ignores ids that belong to another user instead of rejecting the request', async () => {
      process.env.GEMINI_API_KEY = VALID_GEMINI_API_KEY;
      global.mswMockServer.use(geminiTextMock());

      await seedUncategorizedTransactions({ count: 2 });

      const otherUser = await helpers.provisionSecondUserWithBaseCurrency();
      const foreignTransactionId = await helpers.asUser({
        cookies: otherUser.cookies,
        fn: async () => {
          const [transactionId] = await seedUncategorizedTransactions({ count: 1 });
          return transactionId!;
        },
      });

      const response = await helpers.triggerAiCategorization({
        payload: { transactionIds: [foreignTransactionId] },
      });

      expect(response.statusCode).toBe(200);
      expect(response.body.response).toEqual({ enqueued: false, totalCount: 0 });

      const remaining = await helpers.getAiCategorizationCandidates({ raw: true });
      expect(remaining.totalCount).toBe(2);
    });

    it(
      'ignores supplied ids that are not candidates',
      async () => {
        process.env.GEMINI_API_KEY = VALID_GEMINI_API_KEY;
        global.mswMockServer.use(geminiTextMock());

        const [candidateId] = await seedUncategorizedTransactions({ count: 1 });
        const transferId = await seedTransferTransaction();
        const categorizedId = await seedManuallyCategorizedTransaction();

        const response = await helpers.triggerAiCategorization({
          payload: { transactionIds: [candidateId!, transferId, categorizedId] },
        });

        expect(response.statusCode).toBe(200);
        expect(response.body.response).toEqual({ enqueued: true, totalCount: 1 });

        await waitForRunToSettle();
      },
      TEST_TIMEOUT_MS,
    );

    it(
      'rejects an empty list and an over-long list without touching the candidate pool',
      async () => {
        process.env.GEMINI_API_KEY = VALID_GEMINI_API_KEY;
        global.mswMockServer.use(geminiTextMock());

        const seededIds = await seedUncategorizedTransactions({ count: 2 });

        const emptyList = await helpers.triggerAiCategorization({ payload: { transactionIds: [] } });
        expect(emptyList.statusCode).toBe(422);

        const overLongList = await helpers.triggerAiCategorization({
          payload: {
            transactionIds: Array.from({ length: AI_CATEGORIZATION_MAX_TRANSACTIONS_PER_RUN + 1 }, () =>
              generateRandomRecordId(),
            ),
          },
        });
        expect(overLongList.statusCode).toBe(422);

        const remaining = await helpers.getAiCategorizationCandidates({ raw: true });
        expect(remaining.items.map((transaction) => transaction.id).sort()).toEqual([...seededIds].sort());
      },
      TEST_TIMEOUT_MS,
    );
  });

  describe('without any AI configuration', () => {
    useSelfHostWithoutServerAiKeys();

    it('explains what is missing instead of failing with a server error', async () => {
      await seedUncategorizedTransactions({ count: 1 });

      const response = await helpers.triggerAiCategorization();

      expect(response.statusCode).toBe(422);
      expect(helpers.errorMessage({ response })).toEqual(expect.any(String));
    });
  });
});
