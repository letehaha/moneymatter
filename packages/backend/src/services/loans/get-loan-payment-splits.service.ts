import type { LoanEvent, LoanPaymentSplitApi } from '@bt/shared/types';
import { getCurrencyDecimals } from '@common/lib/currency-precision';
import { Money } from '@common/types/money';
import { findTransactions } from '@models/transactions-query';
import { loanPaymentLegsPolicy, sameCurrencyCashAmountSql } from '@services/loans/count-loan-payments.service';
import { getLoanById } from '@services/loans/get-loan-by-id.service';
import { literal } from 'sequelize';

type RateChange = Extract<LoanEvent, { type: 'rate_change' }>;

/** APR in effect at `time`: the latest change on or before it, else the earliest change's `from`, else the current rate. */
const rateAt = ({ time, rateChanges, currentRate }: { time: Date; rateChanges: RateChange[]; currentRate: number }) => {
  const latest = rateChanges.findLast((change) => new Date(change.at) <= time);
  return latest?.to ?? rateChanges[0]?.from ?? currentRate;
};

export const getLoanPaymentSplits = async ({
  userId,
  accountId,
}: {
  userId: number;
  accountId: string;
}): Promise<LoanPaymentSplitApi[]> => {
  const loanDetails = await getLoanById({ userId, accountId });
  const account = loanDetails.account;
  if (!account) {
    throw new Error('getLoanPaymentSplits: loanDetails.account is missing — include Accounts in the query');
  }

  const [legs, decimals] = await Promise.all([
    findTransactions({
      ...loanPaymentLegsPolicy({ userId }),
      where: { accountId },
      attributes: [
        'id',
        'transferId',
        'time',
        'amount',
        'interestAmount',
        [literal(sameCurrencyCashAmountSql), 'sameCurrencyCashAmount'],
      ],
      order: [
        ['time', 'ASC'],
        ['id', 'ASC'],
      ],
    }),
    getCurrencyDecimals({ userId, code: account.currencyCode }),
  ]);

  const rateChanges = (loanDetails.events ?? [])
    .filter((event): event is RateChange => event.type === 'rate_change')
    .toSorted((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  return legs.map((leg): LoanPaymentSplitApi => {
    const principal = leg.amount.round(decimals);
    const cashRaw = leg.get('sameCurrencyCashAmount') as string | null;
    const base = { id: leg.id, transferId: leg.transferId, time: new Date(leg.time).toISOString() };

    if (cashRaw === null) {
      return {
        ...base,
        status: 'other_currency',
        total: principal.toNumber(),
        principal: principal.toNumber(),
        interest: null,
        fees: null,
      };
    }

    const cash = Money.fromDecimal(cashRaw).round(decimals);
    const zeroRate = rateAt({ time: new Date(leg.time), rateChanges, currentRate: loanDetails.interestRate }) === 0;
    const interest = leg.interestAmount?.round(decimals) ?? (zeroRate && cash.lte(principal) ? Money.zero() : null);

    if (interest) {
      const fees = cash.subtract(principal).subtract(interest);
      return {
        ...base,
        status: 'split',
        total: cash.toNumber(),
        principal: principal.toNumber(),
        interest: interest.toNumber(),
        fees: fees.isNegative() ? 0 : fees.toNumber(),
      };
    }

    return {
      ...base,
      status: cash.greaterThan(principal) ? 'missing_interest' : 'not_split',
      total: cash.toNumber(),
      principal: principal.toNumber(),
      interest: null,
      fees: null,
    };
  });
};
