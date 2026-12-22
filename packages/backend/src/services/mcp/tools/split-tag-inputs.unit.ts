import { Money } from '@common/types/money';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createTransaction } from '@services/transactions/create-transaction';
import { getTransactionById } from '@services/transactions/get-by-id';
import { manageSplits } from '@services/transactions/splits/manage-splits';
import { updateTransaction } from '@services/transactions/update-transaction';
import { captureTools, makeExtra, parseToolResult } from '@tests/helpers/mcp-tools';

// Blocks the real services, whose import chains build queues at module scope and
// would open Redis connections in a unit test.
jest.mock('@services/transactions/create-transaction', () => ({ createTransaction: jest.fn() }));
jest.mock('@services/transactions/update-transaction', () => ({ updateTransaction: jest.fn() }));
jest.mock('@services/transactions/get-by-id', () => ({ getTransactionById: jest.fn() }));
jest.mock('@services/transactions/splits/manage-splits', () => ({ manageSplits: jest.fn() }));
jest.mock('@services/currencies/base-currency-lock', () => ({ isBaseCurrencyChangeLocked: jest.fn() }));
jest.mock('@services/common/with-transaction', () => ({ withTransaction: (fn: unknown) => fn }));
jest.mock('@services/tx-refunds/validate-refund-links', () => ({ validateRefundLinks: async () => undefined }));
jest.mock('@root/serializers', () => ({
  ...(jest.requireActual('@root/serializers') as object),
  serializeTransactionTuple: jest.fn(() => []),
}));
jest.mock('@root/serializers/transactions.serializer', () => ({
  ...(jest.requireActual('@root/serializers/transactions.serializer') as object),
  serializeTransactionTuple: jest.fn(() => []),
}));

import { isBaseCurrencyChangeLocked } from '@services/currencies/base-currency-lock';

import { createTransactionTool } from './create-transaction';
import { splitTransactionTool } from './split-transaction';
import { updateTransactionTool } from './update-transaction';

const ID = '019f7e9e-b5f4-729c-9881-9544b15f4e3d';
const TAG_ID = '019f7e9e-b5f4-729c-9881-9544b15f4e4e';
const WRITE = makeExtra({ scopes: ['finance:read', 'finance:write'] });

const create = captureTools({ register: createTransactionTool })[0]!;
const update = captureTools({ register: updateTransactionTool })[0]!;
const split = captureTools({ register: splitTransactionTool })[0]!;

const createArgs = {
  accountId: ID,
  amount: 10,
  transactionType: 'expense',
  paymentType: 'cash',
  transferNature: 'not_transfer',
  categoryId: ID,
};

const splitTagIdsOf = ({ call }: { call: unknown }) =>
  (call as { splits: { tagIds?: string[] }[] }).splits.map((item) => item.tagIds);

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(isBaseCurrencyChangeLocked).mockResolvedValue(false);
  jest.mocked(createTransaction).mockResolvedValue([] as never);
  jest.mocked(updateTransaction).mockResolvedValue([] as never);
});

describe('MCP split tag inputs', () => {
  it('accepts split tagIds and rejects one that is not an id', () => {
    const valid = { categoryId: ID, amount: 5, tagIds: [TAG_ID] };
    const invalid = { categoryId: ID, amount: 5, tagIds: ['groceries'] };

    expect(split.config.inputSchema!.safeParse({ transactionId: ID, splits: [valid] }).success).toBe(true);
    expect(split.config.inputSchema!.safeParse({ transactionId: ID, splits: [invalid] }).success).toBe(false);
    expect(create.config.inputSchema!.safeParse({ ...createArgs, splits: [valid] }).success).toBe(true);
    expect(create.config.inputSchema!.safeParse({ ...createArgs, splits: [invalid] }).success).toBe(false);
    expect(update.config.inputSchema!.safeParse({ id: ID, splits: [valid] }).success).toBe(true);
    expect(update.config.inputSchema!.safeParse({ id: ID, splits: [invalid] }).success).toBe(false);
  });

  it('create_transaction passes split tagIds to the service and leaves omitted ones undefined', async () => {
    await create.handler(
      {
        ...createArgs,
        splits: [
          { categoryId: ID, amount: 2, tagIds: [TAG_ID] },
          { categoryId: TAG_ID, amount: 3 },
        ],
      },
      WRITE,
    );

    expect(splitTagIdsOf({ call: jest.mocked(createTransaction).mock.calls[0]![0] })).toEqual([[TAG_ID], undefined]);
  });

  it('update_transaction keeps an empty tagIds apart from an omitted one', async () => {
    await update.handler(
      {
        id: ID,
        splits: [
          { categoryId: ID, amount: 2, tagIds: [] },
          { categoryId: TAG_ID, amount: 3 },
        ],
      },
      WRITE,
    );

    expect(splitTagIdsOf({ call: jest.mocked(updateTransaction).mock.calls[0]![0] })).toEqual([[], undefined]);
  });

  it('split_transaction passes split tagIds to manageSplits and returns the split tags', async () => {
    jest.mocked(getTransactionById).mockResolvedValue({
      tx: { id: ID, userId: 42, amount: Money.fromDecimal(5), currencyCode: 'USD', time: new Date() },
      access: { ownerUserId: 42 },
    } as never);
    jest.mocked(manageSplits).mockResolvedValue([
      {
        id: ID,
        transactionId: ID,
        categoryId: ID,
        amount: Money.fromDecimal(2),
        refAmount: Money.fromDecimal(2),
        note: null,
        tags: [{ id: TAG_ID, name: 'sh' }],
      },
    ] as never);

    const result = await split.handler(
      {
        transactionId: ID,
        splits: [
          { categoryId: ID, amount: 2, tagIds: [TAG_ID] },
          { categoryId: TAG_ID, amount: 3 },
        ],
      },
      WRITE,
    );

    expect(splitTagIdsOf({ call: jest.mocked(manageSplits).mock.calls[0]![0] })).toEqual([[TAG_ID], undefined]);
    expect(parseToolResult({ result })).toEqual([expect.objectContaining({ tags: [{ id: TAG_ID, name: 'sh' }] })]);
  });
});
