import { useAccountsStore } from '@/stores';
import { ACCOUNT_CATEGORIES, type AccountModel } from '@bt/shared/types';
import { buildSystemTransferExpenseTransaction, buildSystemTransferOppositeTransaction } from '@tests/mocks';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';

import { FORM_TYPES, type UI_FORM_STRUCT } from '../types';
import { mustClearTransferOnlySource, resolveSourceAccounts, useTransferFormLogic } from './transfer-form';

vi.mock('@/stores', async () => {
  const { defineStore } = await import('pinia');
  const { ref: vueRef } = await import('vue');
  const { getAccountCategoryMeta } = await import('@bt/shared/types');
  return {
    isTransferOnlyAccount: ({ account }: { account: { accountCategory: string } }) =>
      getAccountCategoryMeta({ category: account.accountCategory }).valueTracked,
    useAccountsStore: defineStore('accounts', () => ({ transferDestinationAccountsActiveFirst: vueRef([]) })),
    useCurrenciesStore: defineStore('currencies', () => ({ currenciesMap: vueRef({}) })),
  };
});

const setup = ({
  isRecordOnBankAccount = false,
  isOppositeOnBankAccount = false,
  isRecordBankLocked = false,
  isOppositeBankLocked = false,
  isRecordIncome = false,
  isTransferTx = true,
  isLinked = false,
}: {
  isRecordOnBankAccount?: boolean;
  isOppositeOnBankAccount?: boolean;
  isRecordBankLocked?: boolean;
  isOppositeBankLocked?: boolean;
  isRecordIncome?: boolean;
  isTransferTx?: boolean;
  isLinked?: boolean;
}) => {
  const expenseLeg = buildSystemTransferExpenseTransaction();
  const incomeLeg = buildSystemTransferOppositeTransaction({ transferId: expenseLeg.transferId });

  return useTransferFormLogic({
    form: ref({ type: isTransferTx ? FORM_TYPES.transfer : FORM_TYPES.expense } as UI_FORM_STRUCT),
    isTransferTx: ref(isTransferTx),
    isRecordBankLocked: ref(isRecordBankLocked),
    isOppositeBankLocked: ref(isOppositeBankLocked),
    isRecordOnBankAccount: ref(isRecordOnBankAccount),
    isOppositeOnBankAccount: ref(isOppositeOnBankAccount),
    transaction: isRecordIncome ? incomeLeg : expenseLeg,
    oppositeTransaction: isRecordIncome ? expenseLeg : incomeLeg,
    linkedTransaction: ref(isLinked ? incomeLeg : null),
    transferDestinationType: ref('account'),
  });
};

describe('useTransferFormLogic account fields', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('keeps a pre-seam manual expense leg on its bank account but lets the destination change', () => {
    const { fromAccountFieldDisabled, toAccountFieldDisabled } = setup({
      isRecordOnBankAccount: true,
      isOppositeOnBankAccount: false,
    });

    expect(fromAccountFieldDisabled.value).toBe(true);
    expect(toAccountFieldDisabled.value).toBe(false);
  });

  it('locks the source when the opposite expense leg sits on a bank account', () => {
    const { fromAccountFieldDisabled, toAccountFieldDisabled } = setup({
      isRecordOnBankAccount: false,
      isOppositeOnBankAccount: true,
      isRecordIncome: true,
    });

    expect(fromAccountFieldDisabled.value).toBe(true);
    expect(toAccountFieldDisabled.value).toBe(false);
  });

  it('leaves both account fields open for a plain manual pair', () => {
    const { fromAccountFieldDisabled, toAccountFieldDisabled } = setup({
      isRecordOnBankAccount: false,
      isOppositeOnBankAccount: false,
    });

    expect(fromAccountFieldDisabled.value).toBe(false);
    expect(toAccountFieldDisabled.value).toBe(false);
  });
});

describe('useTransferFormLogic toAccountFieldDisabled', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('locks the destination when the income record sits on a bank account', () => {
    expect(setup({ isRecordOnBankAccount: true, isRecordIncome: true }).toAccountFieldDisabled.value).toBe(true);
  });

  it('locks the destination when the opposite income leg sits on a bank account', () => {
    expect(setup({ isOppositeOnBankAccount: true }).toAccountFieldDisabled.value).toBe(true);
  });

  it('locks the destination once a transaction is linked', () => {
    expect(setup({ isLinked: true }).toAccountFieldDisabled.value).toBe(true);
  });
});

describe('useTransferFormLogic isAmountFieldDisabled', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('locks the source amount when the opposite expense leg is bank-locked', () => {
    expect(
      setup({ isRecordBankLocked: true, isOppositeBankLocked: true, isRecordIncome: true }).isAmountFieldDisabled.value,
    ).toBe(true);
  });

  it('locks the amount of a bank-locked expense record', () => {
    expect(setup({ isRecordBankLocked: true }).isAmountFieldDisabled.value).toBe(true);
  });

  it('locks the amount of a bank-locked record outside a transfer', () => {
    expect(
      setup({ isRecordBankLocked: true, isRecordIncome: true, isTransferTx: false }).isAmountFieldDisabled.value,
    ).toBe(true);
  });

  it('leaves the source amount open on a bank-locked income record with a manual opposite leg', () => {
    expect(setup({ isRecordBankLocked: true, isRecordIncome: true }).isAmountFieldDisabled.value).toBe(false);
  });

  it('leaves the amount open on a plain manual pair', () => {
    expect(setup({}).isAmountFieldDisabled.value).toBe(false);
  });
});

describe('useTransferFormLogic transferDestinationAccounts', () => {
  const house = { id: 'house', accountCategory: ACCOUNT_CATEGORIES.asset } as AccountModel;
  const cash = { id: 'cash', accountCategory: ACCOUNT_CATEGORIES.general } as AccountModel;
  const mortgage = { id: 'mortgage', accountCategory: ACCOUNT_CATEGORIES.loan } as AccountModel;

  const setupWithSource = ({ account, toAccount }: { account: AccountModel; toAccount?: AccountModel }) => {
    setActivePinia(createPinia());
    const store = useAccountsStore() as unknown as { transferDestinationAccountsActiveFirst: AccountModel[] };
    store.transferDestinationAccountsActiveFirst = [house, cash, mortgage];
    const form = ref({ type: FORM_TYPES.transfer, account, toAccount } as UI_FORM_STRUCT);
    const logic = useTransferFormLogic({
      form,
      isTransferTx: ref(true),
      isRecordBankLocked: ref(false),
      isOppositeBankLocked: ref(false),
      isRecordOnBankAccount: ref(false),
      isOppositeOnBankAccount: ref(false),
      transaction: undefined,
      oppositeTransaction: undefined,
      linkedTransaction: ref(null),
      transferDestinationType: ref('account'),
    });
    return { form, ...logic };
  };

  it('leaves loan accounts out when the source is a transfer-only account', () => {
    const { transferDestinationAccounts } = setupWithSource({ account: house });

    expect(transferDestinationAccounts.value.map((account) => account.id)).toEqual(['cash']);
  });

  it('keeps loan accounts for a cash source', () => {
    const { transferDestinationAccounts } = setupWithSource({ account: cash });

    expect(transferDestinationAccounts.value.map((account) => account.id)).toEqual(['house', 'mortgage']);
  });

  it('clears a loan destination once a transfer-only source is picked', async () => {
    const { form } = setupWithSource({ account: cash, toAccount: mortgage });

    form.value.account = house;
    await nextTick();

    expect(form.value.toAccount).toBeUndefined();
  });
});

describe('mustClearTransferOnlySource', () => {
  const house = { accountCategory: ACCOUNT_CATEGORIES.asset };
  const cash = { accountCategory: ACCOUNT_CATEGORIES.general };
  const base = { isCreation: true, isTransfer: true, wasTransfer: true, destinationType: 'account' as const };

  it('clears a transfer-only source when a new transfer targets a loan or a portfolio', () => {
    expect(mustClearTransferOnlySource({ ...base, account: house, destinationType: 'loan' })).toBe(true);
    expect(mustClearTransferOnlySource({ ...base, account: house, destinationType: 'portfolio' })).toBe(true);
  });

  it('keeps the source of an edited transfer when the destination pill changes', () => {
    expect(mustClearTransferOnlySource({ ...base, account: house, isCreation: false, destinationType: 'loan' })).toBe(
      false,
    );
  });

  it('keeps a transfer-only source for a transfer into an account', () => {
    expect(mustClearTransferOnlySource({ ...base, account: house })).toBe(false);
  });

  it('clears a transfer-only source when the form leaves transfer, in creation and in edit', () => {
    expect(mustClearTransferOnlySource({ ...base, account: house, isTransfer: false })).toBe(true);
    expect(mustClearTransferOnlySource({ ...base, account: house, isTransfer: false, isCreation: false })).toBe(true);
  });

  it('keeps a transfer-only source on a non-transfer form that was never a transfer', () => {
    expect(
      mustClearTransferOnlySource({
        ...base,
        account: house,
        isTransfer: false,
        wasTransfer: false,
        isCreation: false,
      }),
    ).toBe(false);
  });

  it('never clears a cash source or an empty one', () => {
    expect(mustClearTransferOnlySource({ ...base, account: cash, destinationType: 'loan' })).toBe(false);
    expect(mustClearTransferOnlySource({ ...base, account: cash, isTransfer: false })).toBe(false);
    expect(mustClearTransferOnlySource({ ...base, account: null, isTransfer: false })).toBe(false);
  });
});

describe('resolveSourceAccounts', () => {
  const lists = {
    nonTransferAccounts: ['non-transfer'],
    transferSourceAccounts: ['transfer-source'],
    txTargetableSourceAccounts: ['tx-targetable'],
  };

  it('offers the transfer sources, transfer-only accounts included, for a transfer into an account', () => {
    expect(resolveSourceAccounts({ ...lists, isTransfer: true, destinationType: 'account' })).toEqual([
      'transfer-source',
    ]);
  });

  it('leaves transfer-only accounts out of loan payments and portfolio transfers', () => {
    expect(resolveSourceAccounts({ ...lists, isTransfer: true, destinationType: 'loan' })).toEqual(['tx-targetable']);
    expect(resolveSourceAccounts({ ...lists, isTransfer: true, destinationType: 'portfolio' })).toEqual([
      'tx-targetable',
    ]);
  });

  it('offers the non-transfer list outside a transfer', () => {
    expect(resolveSourceAccounts({ ...lists, isTransfer: false, destinationType: 'account' })).toEqual([
      'non-transfer',
    ]);
  });
});
