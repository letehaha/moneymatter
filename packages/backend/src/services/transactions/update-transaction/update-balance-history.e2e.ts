import { TRANSACTION_TYPES } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';
import { addDays, startOfDay, subDays } from 'date-fns';

const TODAY = startOfDay(new Date());
const TX_DATE = subDays(TODAY, 10);

describe('Balance history after a transaction edit', () => {
  it('takes the old amount out of the history when an edit sets the amount to zero', async () => {
    const account = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ initialBalance: 1000 }),
      raw: true,
    });
    const [tx] = await helpers.createTransaction({
      payload: helpers.buildTransactionPayload({
        accountId: account.id,
        amount: 300,
        transactionType: TRANSACTION_TYPES.income,
        time: TX_DATE.toISOString(),
      }),
      raw: true,
    });

    await helpers.updateTransaction({ id: tx.id, payload: { amount: 0 }, raw: true });

    const rows = await helpers.getBalanceHistory({ accountId: account.id, raw: true });
    for (const date of [subDays(TX_DATE, 1), TX_DATE, addDays(TX_DATE, 1), TODAY]) {
      expect(helpers.balanceOn({ rows, date })).toBe(1000);
    }
    expect((await helpers.getAccount({ id: account.id, raw: true })).currentBalance).toBe(1000);
  });
});
