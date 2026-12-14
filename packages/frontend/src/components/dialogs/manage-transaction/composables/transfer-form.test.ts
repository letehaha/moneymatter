import { useAccountsStore } from '@/stores';
import { ACCOUNT_CATEGORIES, TRANSACTION_TRANSFER_NATURE, type AccountModel } from '@bt/shared/types';
import { buildSystemTransferExpenseTransaction, buildSystemTransferOppositeTransaction } from '@tests/mocks';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';

import { FORM_TYPES, type UI_FORM_STRUCT } from '../types';
import { useTransferFormLogic } from './transfer-form';

vi.mock('@/stores', async () => {
  const { defineStore } = await import('pinia');
  const { ref: vueRef } = await import('vue');
  return {
    useAccountsStore: defineStore('accounts', () => ({ txTargetableAccountsActiveFirst: vueRef([]) })),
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
  transferNature = TRANSACTION_TRANSFER_NATURE.common_transfer,
}: {
  isRecordOnBankAccount?: boolean;
  isOppositeOnBankAccount?: boolean;
  isRecordBankLocked?: boolean;
  isOppositeBankLocked?: boolean;
  isRecordIncome?: boolean;
  isTransferTx?: boolean;
  isLinked?: boolean;
  transferNature?: TRANSACTION_TRANSFER_NATURE;
}) => {
  const expenseLeg = buildSystemTransferExpenseTransaction({ transferNature });
  const incomeLeg = buildSystemTransferOppositeTransaction({ transferId: expenseLeg.transferId, transferNature });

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

  it('locks the destination of a loan payment, whose loan the picker never offers', () => {
    expect(setup({ transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan }).toAccountFieldDisabled.value).toBe(
      true,
    );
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
  const cash = { id: 'cash' } as AccountModel;
  const mortgage = { id: 'mortgage' } as AccountModel;
  const loan = { id: 'loan', accountCategory: ACCOUNT_CATEGORIES.loan } as AccountModel;

  const setupWithSource = ({ account, toAccount }: { account: AccountModel; toAccount?: AccountModel }) => {
    setActivePinia(createPinia());
    const store = useAccountsStore() as unknown as { txTargetableAccountsActiveFirst: AccountModel[] };
    store.txTargetableAccountsActiveFirst = [cash, mortgage, loan];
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

  it('offers every account except the source and loans', () => {
    const { transferDestinationAccounts } = setupWithSource({ account: cash });

    expect(transferDestinationAccounts.value.map((account) => account.id)).toEqual(['mortgage']);
  });

  it('clears the destination once the same account is picked as the source', async () => {
    const { form } = setupWithSource({ account: cash, toAccount: mortgage });

    form.value.account = mortgage;
    await nextTick();

    expect(form.value.toAccount).toBeUndefined();
  });
});
