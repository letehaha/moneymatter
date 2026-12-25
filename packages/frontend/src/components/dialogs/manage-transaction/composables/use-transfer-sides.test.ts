import { OUT_OF_WALLET_ACCOUNT_MOCK } from '@/common/const';
import type { AccountModel, TransactionModel } from '@bt/shared/types';
import {
  buildSystemTransferExpenseTransaction,
  buildSystemTransferOppositeTransaction,
  getUah2Account,
  getUahAccount,
} from '@tests/mocks';
import { type EffectScope, effectScope, nextTick, ref } from 'vue';

import { FORM_TYPES, type UI_FORM_STRUCT } from '../types';
import { useTransferSides } from './use-transfer-sides';

const fromAccount = getUahAccount() as AccountModel;
const toAccount = getUah2Account() as AccountModel;
const expense = buildSystemTransferExpenseTransaction({ accountId: fromAccount.id });
const income = buildSystemTransferOppositeTransaction({ accountId: toAccount.id, transferId: expense.transferId });

const buildForm = (overrides: Partial<UI_FORM_STRUCT> = {}): UI_FORM_STRUCT => ({
  type: FORM_TYPES.transfer,
  amount: 100,
  account: fromAccount,
  toAccount,
  category: null,
  time: new Date(),
  paymentType: null,
  note: 'from',
  refundedByTxs: undefined,
  refundsTx: undefined,
  ...overrides,
});

describe('useTransferSides', () => {
  let scope: EffectScope;
  beforeEach(() => {
    scope = effectScope();
  });
  afterEach(() => scope.stop());

  const setup = ({ transaction, ...overrides }: { transaction?: TransactionModel } & Partial<UI_FORM_STRUCT> = {}) => {
    const form = ref(buildForm(overrides));
    const linkedTransaction = ref<TransactionModel | null>(null);
    const sides = scope.run(() =>
      useTransferSides({ form, transaction: ref(transaction), linkedTransaction, isDisabled: ref(false) }),
    )!;
    return { form, linkedTransaction, sides };
  };

  it('offers per-side fields only while both sides are saved with the form', () => {
    const { linkedTransaction, sides } = setup();
    expect(sides.sideFieldProps({ field: 'note' })).toMatchObject({
      accounts: { from: { id: fromAccount.id }, to: { id: toAccount.id } },
      isSplit: false,
    });

    linkedTransaction.value = expense;
    expect(sides.sideAccounts.value).toBeNull();
    expect(sides.splittableFields.value).toEqual([]);
    expect(sides.sideFieldProps({ field: 'note' }).accounts).toBeNull();
  });

  it('brings the "To" value back when a merged field is split again', () => {
    const { form, sides } = setup({ toSide: { note: 'to' } });

    sides.sideFieldProps({ field: 'note' }).onToggle();
    expect(form.value.toSide).toEqual({});
    sides.sideFieldProps({ field: 'note' }).onToggle();
    expect(form.value.toSide).toEqual({ note: 'to' });
  });

  it('forgets merged values on reset', () => {
    const { form, sides } = setup({ toSide: { note: 'to' } });

    sides.sideFieldProps({ field: 'note' }).onToggle();
    form.value = buildForm();
    sides.resetSides();
    sides.sideFieldProps({ field: 'note' }).onToggle();
    expect(form.value.toSide).toEqual({ note: 'from' });
  });

  it('excludes one side without moving the other off its shared value', () => {
    const { form, sides } = setup();
    const excluded = () => [sides.isSideExcluded({ side: 'from' }), sides.isSideExcluded({ side: 'to' })];

    sides.setSideExcluded({ side: 'from', isExcluded: true });
    expect(excluded()).toEqual([true, false]);
    sides.setSideExcluded({ side: 'to', isExcluded: true });
    expect(excluded()).toEqual([true, true]);
    expect(form.value).toMatchObject({ excludeFromStats: true, toSide: { excludeFromStats: true } });
  });

  it.each<[string, Partial<UI_FORM_STRUCT>]>([
    ['an account becomes "Out of wallet"', { account: OUT_OF_WALLET_ACCOUNT_MOCK }],
    ['the type changes', { type: FORM_TYPES.income, account: toAccount, toAccount: null }],
  ])('keeps the own values of an income row when %s, and restores the form with the pair', async (_, ending) => {
    const { form } = setup({ transaction: income, toSide: { note: 'to' } });

    Object.assign(form.value, ending);
    await nextTick();
    expect(form.value).toMatchObject({ note: 'to', toSide: { note: 'from' } });

    Object.assign(form.value, { type: FORM_TYPES.transfer, account: fromAccount, toAccount });
    await nextTick();
    expect(form.value).toMatchObject({ note: 'from', toSide: { note: 'to' } });
  });

  it.each<[string, TransactionModel, Partial<UI_FORM_STRUCT>]>([
    ['an expense row', expense, { toAccount: OUT_OF_WALLET_ACCOUNT_MOCK }],
    ['the "From" account that stays', income, { toAccount: OUT_OF_WALLET_ACCOUNT_MOCK }],
  ])('leaves the "From" values in place for %s', async (_, transaction, ending) => {
    const { form } = setup({ transaction, toSide: { note: 'to' } });

    Object.assign(form.value, ending);
    await nextTick();
    expect(form.value).toMatchObject({ note: 'from', toSide: { note: 'to' } });
  });

  it('does not swap when a pair fills an empty form', async () => {
    const { form, sides } = setup({ transaction: income, type: FORM_TYPES.expense, account: null, toAccount: null });

    form.value = buildForm({ toSide: { note: 'to' } });
    sides.resetSides();
    await nextTick();
    expect(form.value).toMatchObject({ note: 'from', toSide: { note: 'to' } });
  });
});
