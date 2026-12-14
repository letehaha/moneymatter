import { TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { t } from '@i18n/index';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';

const createTransfer = async ({
  sourceCurrencyCode,
  destinationCurrencyCode,
  amount,
  destinationAmount,
}: {
  sourceCurrencyCode: string;
  destinationCurrencyCode: string;
  amount: number;
  destinationAmount: number;
}) => {
  const [sourceAccount, destinationAccount] = await Promise.all(
    [sourceCurrencyCode, destinationCurrencyCode].map((currencyCode) =>
      helpers.createAccount({ payload: helpers.buildAccountPayload({ currencyCode }), raw: true }),
    ),
  );
  const [outLeg, inLeg] = await helpers.createTransaction({
    payload: {
      ...helpers.buildTransactionPayload({
        accountId: sourceAccount!.id,
        amount,
        transactionType: TRANSACTION_TYPES.expense,
      }),
      transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
      destinationAmount,
      destinationAccountId: destinationAccount!.id,
    },
    raw: true,
  });
  return { outLeg, inLeg: inLeg! };
};

describe('Moving a transfer leg to an account in another currency', () => {
  it('rounds the entered destination amount to the new currency decimals', async () => {
    const { outLeg } = await createTransfer({
      sourceCurrencyCode: global.BASE_CURRENCY.code,
      destinationCurrencyCode: global.BASE_CURRENCY.code,
      amount: 12.34,
      destinationAmount: 12.34,
    });
    const { account: jpyAccount } = await helpers.createAccountWithNewCurrency({ currency: 'JPY' });

    await helpers.updateTransaction({
      id: outLeg.id,
      payload: { destinationAccountId: jpyAccount.id, destinationAmount: 12.34 },
      raw: true,
    });

    const [movedLeg] = await helpers.getTransactions({ accountIds: [jpyAccount.id], raw: true });
    expect(movedLeg!.currencyCode).toBe('JPY');
    expect(Number(movedLeg!.amount)).toBe(12);
    expect(Number((await helpers.getAccount({ id: jpyAccount.id, raw: true })).currentBalance)).toBe(12);
  });

  it('requires a destination amount for a move into a third currency, and mirrors the base amount for a move into the source currency', async () => {
    await helpers.addUserCurrencies({ currencyCodes: ['EUR', 'UAH', 'PLN'] });
    const { outLeg, inLeg } = await createTransfer({
      sourceCurrencyCode: 'EUR',
      destinationCurrencyCode: 'UAH',
      amount: 270,
      destinationAmount: 12_000,
    });
    const [plnAccount, eurAccount] = await Promise.all(
      ['PLN', 'EUR'].map((currencyCode) =>
        helpers.createAccount({ payload: helpers.buildAccountPayload({ currencyCode }), raw: true }),
      ),
    );

    const rejected = await helpers.updateTransaction({
      id: outLeg.id,
      payload: { destinationAccountId: plnAccount!.id },
    });
    expect(rejected.statusCode).toBe(ERROR_CODES.ValidationError);
    expect((rejected as helpers.CustomResponse<{ message: string }>).body.response.message).toBe(
      t({ key: 'transactions.destinationAmountRequiredOnCurrencyChange' }),
    );
    const untouchedLeg = await helpers.getTransactionById({ id: inLeg.id, raw: true });
    expect(untouchedLeg!.currencyCode).toBe('UAH');
    expect(Number(untouchedLeg!.amount)).toBe(12_000);

    const mirrored = await helpers.updateTransaction({
      id: outLeg.id,
      payload: { destinationAccountId: eurAccount!.id },
    });
    expect(mirrored.statusCode).toBe(200);
    const movedLeg = await helpers.getTransactionById({ id: inLeg.id, raw: true });
    expect(movedLeg!.accountId).toBe(eurAccount!.id);
    expect(movedLeg!.currencyCode).toBe('EUR');
    expect(Number(movedLeg!.amount)).toBe(270);
  });
});
