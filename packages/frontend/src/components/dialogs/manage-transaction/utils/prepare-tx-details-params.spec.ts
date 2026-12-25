import type { FormattedCategory } from '@/common/types';
import type { RecordId, TransactionModel } from '@bt/shared/types';
import { SYSTEM_CURRENCIES, USER_CATEGORIES, buildSystemExpenseTransaction, getUahAccount } from '@tests/mocks';

import { prepopulateForm } from '../helpers';
import { prepareTxDetailsParams } from './prepare-tx-details-params';

const setup = (overrides: Partial<TransactionModel> = {}) => {
  const account = getUahAccount();
  const transaction = buildSystemExpenseTransaction({
    note: 'Top-up',
    categoryId: USER_CATEGORIES[0]!.id,
    tags: [{ id: 'tag-1' as RecordId }] as TransactionModel['tags'],
    ...overrides,
  });
  const form = prepopulateForm({
    transaction,
    oppositeTransaction: undefined,
    categories: {},
    accounts: { [account.id!]: account as never },
    formattedCategories: USER_CATEGORIES as unknown as FormattedCategory[],
    systemCurrencies: SYSTEM_CURRENCIES,
  })!;
  return { transaction, form };
};

describe('prepareTxDetailsParams', () => {
  it('sends nothing for an untouched form, whatever its amount and date hold', () => {
    const { transaction, form } = setup();

    expect(
      prepareTxDetailsParams({ form: { ...form, amount: 1, time: new Date(0), account: null }, transaction }),
    ).toEqual({ txId: transaction.id });
  });

  it('sends only the changed details, with cleared ones emptied', () => {
    const { transaction, form } = setup({ externalUrl: 'https://old.example', payeeId: 'payee-1' as RecordId });

    expect(
      prepareTxDetailsParams({
        form: {
          ...form,
          note: '',
          externalUrl: ' ',
          payeeId: null,
          tagIds: [],
          excludeFromStats: true,
          latitude: 1,
          longitude: 2,
          transferCategory: USER_CATEGORIES[1] as unknown as FormattedCategory,
        },
        transaction,
      }),
    ).toEqual({
      txId: transaction.id,
      note: '',
      externalUrl: null,
      payeeId: null,
      tagIds: [],
      excludeFromStats: true,
      location: { latitude: 1, longitude: 2 },
      categoryId: USER_CATEGORIES[1]!.id,
    });
  });
});
