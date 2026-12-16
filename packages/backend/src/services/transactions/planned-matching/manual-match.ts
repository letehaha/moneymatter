import {
  ACCOUNT_TYPES,
  ImportSource,
  PLANNED_MATCH_WINDOW_DAYS,
  TRANSACTION_TYPES,
  type TransactionLocation,
} from '@bt/shared/types';
import { Money } from '@common/types/money';
import { toMoneyColumnValue } from '@common/types/money-column';
import Accounts from '@models/accounts.model';
import { namespace } from '@models/connection';
import { findOneTransaction } from '@models/transactions-query';
import Transactions, { type ManualMatchMarker } from '@models/transactions.model';
import { getSeamStart, isBeforeSeamStart, SEAM_ACCOUNT_ATTRIBUTES } from '@services/accounts/seam';
import { addDays, subDays } from 'date-fns';
import isEqual from 'lodash/isEqual';
import { Op, Sequelize } from 'sequelize';

import { syncLegsOfMains } from '../payment-legs';
import { type IncomingTransactionData, joinNotes, mergeIncomingIntoRow, refAmountsAt } from './merge-into-planned';

const toDecimal = ({ money }: { money: Money | null }) => (money ? toMoneyColumnValue({ money }) : null);
const fromDecimal = ({ value }: { value: string | null }) => (value === null ? null : Money.fromDecimal(value));

/**
 * The account owner's live hand-typed row that `incoming` reports, locked for the merge. A
 * recipient's row carries another base currency, so only the owner's rows qualify. `SKIP LOCKED`
 * makes a row another in-flight batch claimed read as "no match". The bank never reports a payment
 * from before the seam, so a row typed there is a separate payment for a bank row from the seam on.
 */
export const findManualMatch = async ({
  accountId,
  accountOwnerUserId,
  amount,
  transactionType,
  currencyCode,
  time,
}: {
  accountId: string;
  accountOwnerUserId: number;
  amount: Money;
  transactionType: TRANSACTION_TYPES;
  currencyCode: string;
  time: Date;
}): Promise<Transactions | null> => {
  if (!amount.isPositive()) return null;

  const sequelizeTx = namespace.get('transaction');
  const account = await Accounts.findByPk(accountId, {
    attributes: [...SEAM_ACCOUNT_ATTRIBUTES],
    transaction: sequelizeTx,
  });
  const seamStart = account ? getSeamStart({ account }) : null;
  const windowStart = subDays(time, PLANNED_MATCH_WINDOW_DAYS);
  const earliest =
    seamStart && !isBeforeSeamStart({ seamStart, time }) && seamStart > windowStart ? seamStart : windowStart;

  return findOneTransaction({
    planned: 'exclude',
    access: 'unscoped-internal',
    balanceAdjustments: 'exclude',
    where: {
      accountId,
      userId: accountOwnerUserId,
      accountType: ACCOUNT_TYPES.system,
      transactionType,
      currencyCode,
      amount: toMoneyColumnValue({ money: amount }),
      originalId: null,
      paymentParentId: null,
      time: {
        [Op.between]: [earliest, addDays(time, PLANNED_MATCH_WINDOW_DAYS)],
      },
      [Op.and]: [
        Sequelize.literal(`"externalData"->'originalSource' IS NULL`),
        // File imports are left out; rows the app files under the message-import batch still match.
        Sequelize.where(
          Sequelize.fn(
            'COALESCE',
            Sequelize.literal(`"externalData"#>>'{importDetails,source}'`),
            ImportSource.messageImport,
          ),
          ImportSource.messageImport,
        ),
      ],
    },
    order: Sequelize.literal(
      `ABS(EXTRACT(EPOCH FROM ("time" - '${time.toISOString()}'::timestamptz))) ASC, "createdAt" ASC`,
    ),
    transaction: sequelizeTx,
    lock: sequelizeTx?.LOCK.UPDATE,
    skipLocked: Boolean(sequelizeTx),
  });
};

export const mergeIntoManual = async ({
  row,
  incoming,
}: {
  row: Transactions;
  incoming: IncomingTransactionData;
}): Promise<Transactions> => {
  const manualMatch: ManualMatchMarker = {
    matchedAt: new Date().toISOString(),
    original: {
      time: row.time.toISOString(),
      amount: toMoneyColumnValue({ money: row.amount }),
      transactionType: row.transactionType,
      commissionRate: toMoneyColumnValue({ money: row.commissionRate }),
      cashbackAmount: toMoneyColumnValue({ money: row.cashbackAmount }),
      originalAmount: toDecimal({ money: row.originalAmount }),
      originalCurrencyCode: row.originalCurrencyCode,
      note: row.note,
      payeeId: row.payeeId,
      location: row.location,
      externalUrl: row.externalUrl,
      externalReference: row.externalReference,
      externalData: row.externalData,
    },
    bank: {
      note: incoming.note ?? null,
      rawMerchantName: incoming.rawMerchantName ?? null,
      location: incoming.location ?? null,
      externalUrl: incoming.externalUrl ?? null,
      externalReference: incoming.externalReference ?? null,
      originalAmount: toDecimal({ money: incoming.originalAmount ?? null }),
      originalCurrencyCode: incoming.originalCurrencyCode ?? null,
    },
  };

  await mergeIncomingIntoRow({ row, incoming, marker: { manualMatch } });
  // The row's date moved, so the rows paid together with it follow.
  await syncLegsOfMains({ mainIds: [row.id] });

  return row;
};

/** The bank row a matched row stood for, as it is now: the sync may have booked or changed it since. */
interface MatchedBankRow {
  originalId: string;
  accountType: ACCOUNT_TYPES;
  time: Date;
  amount: Money;
  transactionType: TRANSACTION_TYPES;
  commissionRate: Money;
  cashbackAmount: Money;
  externalData: Record<string, unknown>;
  note: string | null;
  rawMerchantName: string | null;
  location: TransactionLocation | null;
  externalUrl: string | null;
  externalReference: string | null;
  originalAmount: Money | null;
  originalCurrencyCode: string | null;
}

/**
 * Turns a matched row back into the user's hand-typed row, in place, and returns the bank row it
 * stood for. Null when the row is no longer a matched bank row (of `accountType`, when given).
 * Edits made since the merge stay: category, tags, splits and links are never touched, and the
 * note, payee, location, url and reference go back only while they still hold what the merge set.
 */
export const restoreMatchedRow = async ({
  row,
  accountType,
}: {
  row: Transactions;
  accountType?: ACCOUNT_TYPES;
}): Promise<MatchedBankRow | null> => {
  const sequelizeTx = namespace.get('transaction');
  await row.reload({ transaction: sequelizeTx, lock: sequelizeTx?.LOCK.UPDATE, paranoid: false });

  const { manualMatch, ...bankExternalData } = row.externalData ?? {};
  const originalId = row.originalId;
  if (
    !manualMatch ||
    !originalId ||
    row.deletedAt ||
    row.accountType === ACCOUNT_TYPES.system ||
    (accountType && row.accountType !== accountType)
  ) {
    return null;
  }

  const { original, bank } = manualMatch;
  const bankRow: MatchedBankRow = {
    originalId,
    accountType: row.accountType,
    time: row.time,
    amount: row.amount,
    transactionType: row.transactionType,
    commissionRate: row.commissionRate,
    cashbackAmount: row.cashbackAmount,
    externalData: bankExternalData,
    note: bank.note,
    rawMerchantName: bank.rawMerchantName,
    location: bank.location,
    externalUrl: bank.externalUrl,
    externalReference: bank.externalReference,
    originalAmount: fromDecimal({ value: bank.originalAmount }),
    originalCurrencyCode: bank.originalCurrencyCode,
  };

  const time = new Date(original.time);
  const amount = Money.fromDecimal(original.amount);
  const commissionRate = Money.fromDecimal(original.commissionRate);
  const refs = await refAmountsAt({ row, amount, commissionRate, date: time });
  const mergeFilled = <T>({ field }: { field: 'location' | 'externalUrl' | 'externalReference' }) =>
    (original[field] === null && isEqual(row[field], bank[field]) ? null : row[field]) as T;

  await row.update({
    ...refs,
    accountType: ACCOUNT_TYPES.system,
    originalId: null,
    time,
    amount,
    transactionType: original.transactionType,
    commissionRate,
    cashbackAmount: Money.fromDecimal(original.cashbackAmount),
    originalAmount: fromDecimal({ value: original.originalAmount }),
    originalCurrencyCode: original.originalCurrencyCode,
    note: row.note === joinNotes({ plannedNote: original.note, bankNote: bank.note }) ? original.note : row.note,
    payeeId: original.payeeId === null && !row.payeeLocked ? null : row.payeeId,
    location: mergeFilled<TransactionLocation | null>({ field: 'location' }),
    externalUrl: mergeFilled<string | null>({ field: 'externalUrl' }),
    externalReference: mergeFilled<string | null>({ field: 'externalReference' }),
    externalData: original.externalData,
  });
  await syncLegsOfMains({ mainIds: [row.id] });

  return bankRow;
};
