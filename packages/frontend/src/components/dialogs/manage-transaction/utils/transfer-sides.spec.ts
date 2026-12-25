import { OUT_OF_WALLET_ACCOUNT_MOCK, VERBOSE_PAYMENT_TYPES } from '@/common/const';
import type { FormattedCategory } from '@/common/types';
import {
  ACCOUNT_CATEGORIES,
  type AccountModel,
  PAYMENT_TYPES,
  type RecordId,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  type TransactionModel,
} from '@bt/shared/types';
import {
  SYSTEM_CURRENCIES,
  USER_CATEGORIES,
  buildSystemTransferExpenseTransaction,
  buildSystemTransferOppositeTransaction,
  getUah2Account,
  getUahAccount,
} from '@tests/mocks';

import { prepopulateForm } from '../helpers';
import { FORM_TYPES, type UI_FORM_STRUCT } from '../types';
import { prepareTxCreationParams } from './prepare-tx-creation-params';
import { prepareTxUpdationParams } from './prepare-tx-updation-params';
import {
  type SideField,
  getPairSides,
  getSplitKeys,
  getSplittableFields,
  hasSideValue,
  isFieldSplit,
  captureMergedField,
  mergeField,
  resolveSideForm,
  splitField,
  swapSides,
} from './transfer-sides';

const fromAccount = getUahAccount() as AccountModel;
const toAccount = getUah2Account() as AccountModel;
const loanAccount = { ...toAccount, accountCategory: ACCOUNT_CATEGORIES.loan } as AccountModel;
const sharedAccount = { ...toAccount, share: { isOwner: false } } as AccountModel;
const [fromCategory, toCategory] = USER_CATEGORIES as unknown as [FormattedCategory, FormattedCategory];
// The column is nullable, although the model types it as a string.
const UNSET_NOTE = null as unknown as string;
const paymentType = (value: PAYMENT_TYPES) => VERBOSE_PAYMENT_TYPES.find((item) => item.value === value)!;

const buildForm = (overrides: Partial<UI_FORM_STRUCT> = {}): UI_FORM_STRUCT => ({
  type: FORM_TYPES.transfer,
  amount: 100,
  account: fromAccount,
  toAccount,
  category: null,
  time: new Date(),
  paymentType: paymentType(PAYMENT_TYPES.creditCard),
  note: 'shared',
  tagIds: ['tag-1'],
  refundedByTxs: undefined,
  refundsTx: undefined,
  ...overrides,
});

const buildPair = ({
  from = {},
  to = {},
}: { from?: Partial<TransactionModel>; to?: Partial<TransactionModel> } = {}) => {
  const shared = { amount: 100, paymentType: PAYMENT_TYPES.cash, categoryId: null as unknown as RecordId };
  const expense = buildSystemTransferExpenseTransaction({ ...shared, accountId: fromAccount.id, ...from });
  const income = buildSystemTransferOppositeTransaction({
    ...shared,
    accountId: toAccount.id,
    transferId: expense.transferId,
    ...to,
  });
  return { expense, income };
};

const prepopulate = ({
  transaction,
  oppositeTransaction,
  to = toAccount,
  formattedCategories = USER_CATEGORIES as unknown as FormattedCategory[],
}: {
  transaction: TransactionModel;
  oppositeTransaction: TransactionModel;
  to?: AccountModel;
  formattedCategories?: FormattedCategory[];
}) =>
  prepopulateForm({
    transaction,
    oppositeTransaction,
    categories: {},
    accounts: { [fromAccount.id]: fromAccount, [to.id]: to },
    formattedCategories,
    systemCurrencies: SYSTEM_CURRENCIES,
  })!;

const update = ({
  form,
  transaction,
  oppositeTransaction,
  isRecordBankLocked = false,
}: {
  form: UI_FORM_STRUCT;
  transaction: TransactionModel;
  oppositeTransaction?: TransactionModel;
  isRecordBankLocked?: boolean;
}) =>
  prepareTxUpdationParams({
    form,
    transaction,
    oppositeTransaction,
    isTransferTx: form.type === FORM_TYPES.transfer,
    isRecordBankLocked,
    isCurrenciesDifferent: false,
    isOriginalRefundsOverriden: false,
  });

const create = (form: UI_FORM_STRUCT) =>
  prepareTxCreationParams({
    form,
    isTransferTx: form.type === FORM_TYPES.transfer,
    isCurrenciesDifferent: false,
  });

describe('getSplittableFields', () => {
  const ALL: SideField[] = [
    'paymentType',
    'category',
    'payee',
    'note',
    'tags',
    'externalUrl',
    'externalReference',
    'location',
    'excludeFromStats',
  ];

  it.each<[string, Partial<UI_FORM_STRUCT>, SideField[]]>([
    ['two own accounts', {}, ALL],
    [
      'another user account',
      { toAccount: sharedAccount },
      ['paymentType', 'note', 'externalUrl', 'externalReference', 'location'],
    ],
    ['a loan destination', { toAccount: loanAccount }, ['note']],
    [
      'an expense that pays a loan',
      {
        type: FORM_TYPES.expense,
        toAccount: null,
        loan: { kind: 'same-currency', account: loanAccount, principal: 1, interest: null },
      },
      ['note'],
    ],
    ['a removed loan', { type: FORM_TYPES.expense, toAccount: null, loan: { kind: 'removed' } }, []],
    ['an expense', { type: FORM_TYPES.expense }, []],
    ['no destination yet', { toAccount: null }, []],
    ['out of wallet', { toAccount: OUT_OF_WALLET_ACCOUNT_MOCK }, []],
    ['a portfolio', { toPortfolio: { id: 'p' } as never }, []],
  ])('%s', (_, form, expected) => {
    expect(getSplittableFields({ form: buildForm(form) })).toEqual(expected);
  });
});

describe('splitting and merging a field', () => {
  it('starts from the shared value and drops back to the "From" one', () => {
    const form = buildForm();
    form.toSide = splitField({ form, field: 'tags' });
    form.toSide.tagIds!.push('tag-2');

    expect(isFieldSplit({ form, field: 'tags' })).toBe(true);
    expect(isFieldSplit({ form, field: 'note' })).toBe(false);
    expect(form.tagIds).toEqual(['tag-1']);
    expect(resolveSideForm({ form, side: 'to' }).tagIds).toEqual(['tag-1', 'tag-2']);

    form.toSide = mergeField({ form, field: 'tags' });
    expect(resolveSideForm({ form, side: 'to' }).tagIds).toEqual(['tag-1']);
  });

  it('brings the own value back when a merged field is split again, unless the shared one was edited', () => {
    const form = buildForm({ note: 'from', toSide: { note: 'to', tagIds: ['tag-2'] } });
    const merged = [captureMergedField({ form, field: 'note' }), captureMergedField({ form, field: 'tags' })] as const;
    form.toSide = mergeField({ form, field: 'note' });
    form.toSide = mergeField({ form, field: 'tags' });
    expect(form.toSide).toEqual({});

    expect(splitField({ form, field: 'note', merged: merged[0] })).toEqual({ note: 'to' });
    expect(splitField({ form, field: 'tags', merged: merged[1] })).toEqual({ tagIds: ['tag-2'] });

    form.note = 'edited';
    form.tagIds!.push('tag-3');
    expect(splitField({ form, field: 'note', merged: merged[0] })).toEqual({ note: 'edited' });
    expect(splitField({ form, field: 'tags', merged: merged[1] })).toEqual({ tagIds: ['tag-1', 'tag-3'] });
  });

  it('ignores own values once the form is no longer a pair that can hold them', () => {
    const form = buildForm({ toSide: { note: 'to', payeeId: 'payee' } });

    expect(isFieldSplit({ form: { ...form, type: FORM_TYPES.expense }, field: 'note' })).toBe(false);
    expect(resolveSideForm({ form: { ...form, toAccount: loanAccount }, side: 'to' })).toMatchObject({ note: 'to' });
    expect(resolveSideForm({ form: { ...form, toAccount: loanAccount }, side: 'to' }).payeeId).toBeUndefined();
  });

  it('swaps the sides there and back', () => {
    const form = buildForm({ note: 'from', toSide: { note: 'to' } });
    const swapped = { ...form, ...swapSides({ form }) };

    expect(swapped).toMatchObject({ note: 'to', toSide: { note: 'from' }, tagIds: ['tag-1'] });
    expect({ ...swapped, ...swapSides({ form: swapped }) }).toEqual(form);
    expect(swapSides({ form: buildForm() })).toEqual({});
  });

  it('lists the form keys the "To" side has its own value of', () => {
    const form = buildForm({ toSide: { note: 'to', latitude: 1, longitude: 2 } });

    expect(getSplitKeys({ form })).toEqual(['note', 'latitude', 'longitude']);
    expect(getSplitKeys({ form: { ...form, type: FORM_TYPES.expense } })).toEqual([]);
  });

  it('finds a value on either side', () => {
    const form = buildForm({ note: '', tagIds: [], toSide: { externalUrl: 'https://a.example', payeeId: null } });

    expect(hasSideValue({ form, field: 'externalUrl' })).toBe(true);
    for (const field of ['note', 'tags', 'payee', 'location', 'excludeFromStats'] as const) {
      expect(hasSideValue({ form, field })).toBe(false);
    }
  });
});

describe('getPairSides', () => {
  it('orders the rows by direction and leaves a lone row as "from"', () => {
    const { expense, income } = buildPair();

    expect(getPairSides({ transaction: expense, oppositeTransaction: income })).toEqual({ from: expense, to: income });
    expect(getPairSides({ transaction: income, oppositeTransaction: expense })).toEqual({ from: expense, to: income });
    expect(getPairSides({ transaction: income, oppositeTransaction: undefined })).toEqual({
      from: income,
      to: undefined,
    });
  });
});

describe('a saved pair', () => {
  const differing = () =>
    buildPair({
      from: { note: 'from', categoryId: fromCategory.id, excludeFromStats: true },
      to: { note: 'to', categoryId: toCategory.id, tags: [{ id: 'tag-2' }] as TransactionModel['tags'] },
    });

  it.each([
    ['expense', false],
    ['income', true],
  ])('opens on the %s side with only the differing fields split', (_, isIncomePrimary) => {
    const { expense, income } = differing();
    const form = prepopulate(
      isIncomePrimary
        ? { transaction: income, oppositeTransaction: expense }
        : { transaction: expense, oppositeTransaction: income },
    );

    expect(form).toMatchObject({ note: 'from', excludeFromStats: true, tagIds: [], account: fromAccount, toAccount });
    expect(form.transferCategory?.id).toBe(fromCategory.id);
    expect(Object.keys(form.toSide!).sort()).toEqual(['excludeFromStats', 'note', 'tagIds', 'transferCategory']);
    expect(form.toSide).toMatchObject({ note: 'to', excludeFromStats: false, tagIds: ['tag-2'] });
    expect(form.toSide!.transferCategory?.id).toBe(toCategory.id);
  });

  it('stays merged when both sides match', () => {
    const { expense, income } = buildPair();
    expect(prepopulate({ transaction: expense, oppositeTransaction: income }).toSide).toBeUndefined();
  });

  it('keeps the caller flag on its own row when the other account belongs to someone else', () => {
    const { expense, income } = buildPair({ from: { excludeFromStats: true }, to: { excludeFromStats: false } });
    const form = prepopulate({ transaction: expense, oppositeTransaction: income, to: sharedAccount });
    const params = update({ form, transaction: expense, oppositeTransaction: income });

    expect(form.toSide).toBeUndefined();
    expect(params).not.toHaveProperty('excludeFromStats');
    for (const key of ['categoryId', 'payeeId', 'tagIds', 'excludeFromStats']) {
      expect(params.oppositeLeg).not.toHaveProperty(key);
    }
  });

  it('writes nothing to the sides of an untouched pair', () => {
    const { expense, income } = differing();
    const form = prepopulate({ transaction: expense, oppositeTransaction: income });
    const params = update({ form, transaction: expense, oppositeTransaction: income });

    expect(params.note).toBe('from');
    expect(params).not.toHaveProperty('categoryId');
    expect(params.oppositeLeg).toEqual({});
  });

  it('writes nothing to the other side when its row did not load', () => {
    const { expense, income } = differing();
    const form = prepopulate({ transaction: expense, oppositeTransaction: income });
    form.note = 'edited';

    expect(update({ form, transaction: expense })).toMatchObject({ note: 'edited', oppositeLeg: {} });
  });

  it('sends the other side only what changed there', () => {
    const { expense, income } = differing();
    const form = prepopulate({ transaction: expense, oppositeTransaction: income });
    form.externalReference = 'shared ref';
    form.toSide = { ...form.toSide, tagIds: [] };

    expect(update({ form, transaction: expense, oppositeTransaction: income })).toMatchObject({
      externalReference: 'shared ref',
      oppositeLeg: { externalReference: 'shared ref', tagIds: [] },
    });
    expect(
      Object.keys(update({ form, transaction: expense, oppositeTransaction: income }).oppositeLeg!).sort(),
    ).toEqual(['externalReference', 'tagIds']);
  });

  const DETAILS = {
    note: 'to',
    externalUrl: 'https://to.example',
    externalReference: 'to-ref',
    location: { latitude: 1, longitude: 2 },
  };
  const MERGEABLE = ['note', 'externalUrl', 'externalReference', 'location'] as const;
  const mergeAll = ({ form }: { form: UI_FORM_STRUCT }) => {
    for (const field of MERGEABLE) form.toSide = mergeField({ form, field });
  };

  it('clears the "To" side when its details are merged into an empty "From" side', () => {
    const { expense, income } = buildPair({ from: { note: UNSET_NOTE }, to: DETAILS });
    const cleared = { externalUrl: null, externalReference: null, location: null };

    const fromExpense = prepopulate({ transaction: expense, oppositeTransaction: income });
    mergeAll({ form: fromExpense });
    expect(update({ form: fromExpense, transaction: expense, oppositeTransaction: income }).oppositeLeg).toEqual({
      note: null,
      ...cleared,
    });

    const fromIncome = prepopulate({ transaction: income, oppositeTransaction: expense });
    mergeAll({ form: fromIncome });
    const params = update({
      form: fromIncome,
      transaction: income,
      oppositeTransaction: expense,
      isRecordBankLocked: true,
    });
    expect(params).toMatchObject({ note: '', ...cleared });
    expect(params.oppositeLeg).toEqual({});
  });

  it('leaves alone a category the caller has no copy of, until another one is picked', () => {
    const { expense, income } = buildPair({
      from: { categoryId: 'foreign-from' as RecordId },
      to: { categoryId: 'foreign-to' as RecordId },
    });
    const form = prepopulate({ transaction: expense, oppositeTransaction: income });
    const params = update({ form, transaction: expense, oppositeTransaction: income });
    expect(params).not.toHaveProperty('categoryId');
    expect(params.oppositeLeg).toEqual({});

    form.transferCategory = toCategory;
    expect(update({ form, transaction: expense, oppositeTransaction: income })).toMatchObject({
      categoryId: toCategory.id,
      oppositeLeg: { categoryId: toCategory.id },
    });
  });

  it('keeps one unknown category apart from an empty or known one on the other side', () => {
    const { expense, income } = buildPair({ to: { categoryId: toCategory.id } });
    const form = prepopulate({
      transaction: expense,
      oppositeTransaction: income,
      formattedCategories: [fromCategory],
    });
    expect(isFieldSplit({ form, field: 'category' })).toBe(true);

    form.transferCategory = fromCategory;
    const params = update({ form, transaction: expense, oppositeTransaction: income });
    expect(params.categoryId).toBe(fromCategory.id);
    expect(params.oppositeLeg).toEqual({});
  });

  it('addresses the "To" values to a bank-owned income row and the "From" ones to its pair', () => {
    const { expense, income } = differing();
    const form = prepopulate({ transaction: income, oppositeTransaction: expense });
    form.note = 'from edited';
    const params = update({ form, transaction: income, oppositeTransaction: expense, isRecordBankLocked: true });

    expect(params.note).toBe('to');
    for (const key of ['categoryId', 'tagIds', 'excludeFromStats']) expect(params).not.toHaveProperty(key);
    expect(params.oppositeLeg).toEqual({ note: 'from edited' });
  });

  it('clears the category of both sides', () => {
    const { expense, income } = buildPair({
      from: { categoryId: fromCategory.id },
      to: { categoryId: fromCategory.id },
    });
    const form = { ...prepopulate({ transaction: expense, oppositeTransaction: income }), transferCategory: null };

    expect(update({ form, transaction: expense, oppositeTransaction: income })).toMatchObject({
      categoryId: null,
      oppositeLeg: { categoryId: null },
    });
  });
});

describe('a new transfer', () => {
  it('sends the shared details to both sides, leaving an untouched payment type to the destination account', () => {
    const params = create(buildForm({ transferCategory: fromCategory, payeeId: 'payee' }));

    expect(params).toMatchObject({
      note: 'shared',
      categoryId: fromCategory.id,
      payeeId: 'payee',
      payeeLocked: true,
      oppositeLeg: { note: 'shared', categoryId: fromCategory.id, payeeId: 'payee', tagIds: ['tag-1'] },
    });
    expect(params.oppositeLeg).not.toHaveProperty('paymentType');
    expect(create(buildForm({ paymentTypeUserTouched: true })).oppositeLeg?.paymentType).toBe(PAYMENT_TYPES.creditCard);
  });

  it('sends the "To" side its own values', () => {
    const params = create(buildForm({ toSide: { note: 'to', paymentType: paymentType(PAYMENT_TYPES.cash) } }));

    expect(params.note).toBe('shared');
    expect(params.oppositeLeg).toMatchObject({ note: 'to', paymentType: PAYMENT_TYPES.cash, tagIds: ['tag-1'] });
  });
});

describe('a loan payment', () => {
  const loanForm = (overrides: Partial<UI_FORM_STRUCT> = {}) =>
    buildForm({
      type: FORM_TYPES.expense,
      toAccount: null,
      category: fromCategory,
      loan: { kind: 'same-currency', account: loanAccount, principal: 100, interest: null },
      ...overrides,
    });

  it('lets the loan side follow the cash side until its note is set apart', () => {
    expect(create(loanForm())).not.toHaveProperty('oppositeLeg');

    const { oppositeLeg } = create(loanForm({ toSide: { note: 'loan note' }, excludeFromStats: true }));
    expect(oppositeLeg).toMatchObject({ note: 'loan note', categoryId: fromCategory.id, excludeFromStats: true });
    expect(oppositeLeg).not.toHaveProperty('tagIds');
    expect(oppositeLeg).not.toHaveProperty('payeeId');
  });

  const buildStored = ({ from, to }: { from: Partial<TransactionModel>; to: Partial<TransactionModel> }) => {
    const nature = { transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan, categoryId: fromCategory.id };
    const { expense, income } = buildPair({
      from: { ...nature, ...from },
      to: { ...nature, transactionType: TRANSACTION_TYPES.income, ...to },
    });
    return {
      expense,
      income,
      form: prepopulate({ transaction: income, oppositeTransaction: expense, to: loanAccount }),
    };
  };

  it('opens split when the stored notes differ', () => {
    const { form } = buildStored({ from: { note: 'cash' }, to: { note: 'loan' } });

    expect(form).toMatchObject({ type: FORM_TYPES.expense, note: 'cash', toSide: { note: 'loan' } });
    expect(Object.keys(form.toSide!)).toEqual(['note']);
  });

  it('writes the loan side only the details that were edited on the cash side', () => {
    const { expense, income, form } = buildStored({
      from: { note: 'same', externalReference: 'cash-ref' },
      to: { note: 'same', externalUrl: 'https://loan.example', externalReference: 'loan-ref' },
    });
    expect(update({ form, transaction: expense, oppositeTransaction: income }).oppositeLeg).toEqual({});

    form.externalReference = 'edited';
    expect(update({ form, transaction: expense, oppositeTransaction: income })).toMatchObject({
      externalReference: 'edited',
      oppositeLeg: { externalReference: 'edited' },
    });
    expect(update({ form, transaction: expense, oppositeTransaction: income }).oppositeLeg).not.toHaveProperty(
      'externalUrl',
    );
  });

  it('clears the loan note when it is merged into an empty cash note', () => {
    const { expense, income, form } = buildStored({ from: { note: UNSET_NOTE }, to: { note: 'loan' } });
    form.toSide = mergeField({ form, field: 'note' });

    expect(update({ form, transaction: expense, oppositeTransaction: income }).oppositeLeg).toEqual({ note: null });
  });
});
