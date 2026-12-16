import {
  RECONCILIATION_MERGE_MAX,
  RECONCILIATION_REMOVE_MAX,
  ACCOUNT_TYPES,
  type AccountModel,
  type RecordId,
  TRANSACTION_TRANSFER_NATURE,
  type TransactionModel,
} from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { canKeepInMerge, getDefaultMergeSurvivorId, getReconciliationBlockReasons } from './block-reasons';

const ACCOUNT_A = 'acc-a' as RecordId;
const ACCOUNT_B = 'acc-b' as RecordId;

const buildTx = (overrides: Partial<TransactionModel> = {}): TransactionModel =>
  ({
    id: 'tx' as RecordId,
    accountId: ACCOUNT_A,
    accountType: ACCOUNT_TYPES.enableBanking,
    isPlanned: false,
    transferId: null,
    transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
    refundLinked: false,
    ...overrides,
  }) as unknown as TransactionModel;

const accountsRecord: Record<string, AccountModel> = {
  [ACCOUNT_A]: { type: ACCOUNT_TYPES.enableBanking } as AccountModel,
  [ACCOUNT_B]: { type: ACCOUNT_TYPES.enableBanking } as AccountModel,
  system: { type: ACCOUNT_TYPES.system } as AccountModel,
};

describe('getReconciliationBlockReasons', () => {
  it('allows two clean bank rows on one account, and a wallet-out row without a link', () => {
    const transactions = [buildTx(), buildTx({ transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet })];

    expect(getReconciliationBlockReasons({ action: 'merge', transactions, accountsRecord })).toEqual([]);
    expect(getReconciliationBlockReasons({ action: 'remove', transactions, accountsRecord })).toEqual([]);
  });

  it('allows a manual row on a bank account, and blocks one on a manual account or a locked balance adjustment', () => {
    const manualOnBank = buildTx({ accountType: ACCOUNT_TYPES.system });
    const manualOnManual = buildTx({ accountType: ACCOUNT_TYPES.system, accountId: 'system' as RecordId });
    const adjustment = buildTx({ accountType: ACCOUNT_TYPES.system, isLockedBalanceAdjustment: true });

    expect(
      getReconciliationBlockReasons({ action: 'merge', transactions: [buildTx(), manualOnBank], accountsRecord }),
    ).toEqual([]);
    expect(getReconciliationBlockReasons({ action: 'remove', transactions: [manualOnManual], accountsRecord })).toEqual(
      ['notBankConnected'],
    );
    expect(getReconciliationBlockReasons({ action: 'remove', transactions: [adjustment], accountsRecord })).toEqual([
      'balanceAdjustment',
    ]);
  });

  it('collects every blocking rule', () => {
    const transactions = [
      buildTx({ accountId: 'system' as RecordId }),
      buildTx({ accountType: ACCOUNT_TYPES.system, isLockedBalanceAdjustment: true }),
      buildTx({ isPlanned: true }),
      buildTx({ transferId: 'link' as RecordId }),
      buildTx({ transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer }),
      buildTx({ refundLinked: true, accountId: ACCOUNT_B }),
    ];

    expect(getReconciliationBlockReasons({ action: 'merge', transactions, accountsRecord })).toEqual([
      'notBankConnected',
      'balanceAdjustment',
      'planned',
      'linkedTransfer',
      'refundLinked',
      'tooMany',
      'differentAccounts',
    ]);
    expect(getReconciliationBlockReasons({ action: 'remove', transactions, accountsRecord })).toEqual([
      'notBankConnected',
      'balanceAdjustment',
      'planned',
      'linkedTransfer',
      'refundLinked',
    ]);
  });

  it('enforces row-count limits per action', () => {
    expect(getReconciliationBlockReasons({ action: 'merge', transactions: [buildTx()], accountsRecord })).toEqual([
      'tooFew',
    ]);
    expect(getReconciliationBlockReasons({ action: 'remove', transactions: [buildTx()], accountsRecord })).toEqual([]);

    const tooManyForMerge = Array.from({ length: RECONCILIATION_MERGE_MAX + 1 }, () => buildTx());
    expect(getReconciliationBlockReasons({ action: 'merge', transactions: tooManyForMerge, accountsRecord })).toEqual([
      'tooMany',
    ]);
    expect(getReconciliationBlockReasons({ action: 'remove', transactions: tooManyForMerge, accountsRecord })).toEqual(
      [],
    );
  });

  it('allows merge at exactly the max, and blocks remove above its max', () => {
    const atMergeMax = Array.from({ length: RECONCILIATION_MERGE_MAX }, () => buildTx());
    expect(getReconciliationBlockReasons({ action: 'merge', transactions: atMergeMax, accountsRecord })).toEqual([]);

    const tooManyForRemove = Array.from({ length: RECONCILIATION_REMOVE_MAX + 1 }, () => buildTx());
    expect(getReconciliationBlockReasons({ action: 'remove', transactions: tooManyForRemove, accountsRecord })).toEqual(
      ['tooMany'],
    );
  });

  it.each([
    TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
    TRANSACTION_TRANSFER_NATURE.transfer_to_portfolio,
    TRANSACTION_TRANSFER_NATURE.transfer_to_venture,
  ])('blocks a %s row as a linked transfer', (transferNature) => {
    const transactions = [buildTx({ transferNature })];

    expect(getReconciliationBlockReasons({ action: 'remove', transactions, accountsRecord })).toEqual([
      'linkedTransfer',
    ]);
  });
});

describe('merge survivor', () => {
  const manual = buildTx({ id: 'manual' as RecordId, accountType: ACCOUNT_TYPES.system });
  const pending = buildTx({ id: 'pending' as RecordId, isPending: true });
  const booked = buildTx({ id: 'booked' as RecordId });

  it('keeps only a bank row when the selection holds one, and any row otherwise', () => {
    const transactions = [manual, pending, booked];
    expect(transactions.map((tx) => canKeepInMerge({ tx, transactions }))).toEqual([false, true, true]);

    const manualOnly = [manual, buildTx({ id: 'manual-2' as RecordId, accountType: ACCOUNT_TYPES.system })];
    expect(manualOnly.map((tx) => canKeepInMerge({ tx, transactions: manualOnly }))).toEqual([true, true]);
  });

  it('preselects a booked bank row, then any bank row, only when bank and manual rows are mixed', () => {
    expect(getDefaultMergeSurvivorId({ transactions: [manual, pending, booked] })).toBe('booked');
    expect(getDefaultMergeSurvivorId({ transactions: [manual, pending] })).toBe('pending');
    expect(getDefaultMergeSurvivorId({ transactions: [pending, booked] })).toBeNull();
    expect(getDefaultMergeSurvivorId({ transactions: [manual, { ...manual, id: 'manual-2' as RecordId }] })).toBeNull();
  });

  it('keeps a preferred survivor only when it may be kept', () => {
    const transactions = [manual, pending, booked];
    expect(getDefaultMergeSurvivorId({ transactions, preferredId: 'pending' as RecordId })).toBe('pending');
    expect(getDefaultMergeSurvivorId({ transactions, preferredId: 'manual' as RecordId })).toBe('booked');
    expect(getDefaultMergeSurvivorId({ transactions: [pending, booked], preferredId: 'pending' as RecordId })).toBe(
      'pending',
    );
  });
});
