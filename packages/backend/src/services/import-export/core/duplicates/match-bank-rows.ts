import { ACCOUNT_TYPES, PLANNED_MATCH_WINDOW_DAYS, TRANSACTION_TYPES } from '@bt/shared/types';
import type { Money } from '@common/types/money';
import Accounts from '@models/accounts.model';
import { findTransactions } from '@models/transactions-query';
import type Transactions from '@models/transactions.model';
import { getSeamStart, isBeforeSeamStart, SEAM_ACCOUNT_ATTRIBUTES } from '@services/accounts/seam';
import { duplicateAmountKey } from '@services/transactions/duplicates-detection/amount-key';
import { addDays, subDays } from 'date-fns';
import { Op } from 'sequelize';

import { decimalsOfAccount } from './get-account-decimals';
import { importDayKey } from './import-day-key';

const DAY_MS = 86_400_000;

interface PairSide {
  accountId: string;
  transactionType: TRANSACTION_TYPES;
  amountKey: string;
  /** Calendar day (YYYY-MM-DD) in the importer's matching zone. */
  day: string;
  time: Date;
}

export interface FileRowSide extends PairSide {
  key: number;
}

export interface BankRowSide extends PairSide {
  id: string;
}

const identityOf = ({ accountId, transactionType, amountKey }: PairSide) =>
  `${accountId}:${transactionType}:${amountKey}`;

/**
 * Pairs file rows with bank rows one to one, nearest calendar day first, so a same-day pair always
 * wins over a pair a day apart. Ties go to the lower file key, then the earlier bank row. A file row
 * before the seam never pairs with a bank row from the seam on: the bank never reports it there.
 */
export const pairFileRowsWithBankRows = ({
  fileRows,
  bankRows,
  bankSeamStartByAccountId,
}: {
  fileRows: FileRowSide[];
  bankRows: BankRowSide[];
  bankSeamStartByAccountId: Map<string, Date | null>;
}): Map<number, { bankRowId: string; daysApart: number }> => {
  const bankRowsByIdentity = new Map<string, BankRowSide[]>();
  for (const bankRow of bankRows) {
    const identity = identityOf(bankRow);
    bankRowsByIdentity.set(identity, [...(bankRowsByIdentity.get(identity) ?? []), bankRow]);
  }

  const candidates: { fileRow: FileRowSide; bankRow: BankRowSide; daysApart: number }[] = [];
  for (const fileRow of fileRows) {
    const seamStart = bankSeamStartByAccountId.get(fileRow.accountId);
    const fileRowBeforeSeam = !!seamStart && isBeforeSeamStart({ seamStart, time: fileRow.time });
    for (const bankRow of bankRowsByIdentity.get(identityOf(fileRow)) ?? []) {
      const daysApart = Math.abs(Date.parse(fileRow.day) - Date.parse(bankRow.day)) / DAY_MS;
      if (daysApart > PLANNED_MATCH_WINDOW_DAYS) continue;
      if (fileRowBeforeSeam && !isBeforeSeamStart({ seamStart: seamStart!, time: bankRow.time })) continue;
      candidates.push({ fileRow, bankRow, daysApart });
    }
  }

  candidates.sort(
    (a, b) =>
      a.daysApart - b.daysApart ||
      a.fileRow.key - b.fileRow.key ||
      a.bankRow.time.getTime() - b.bankRow.time.getTime() ||
      a.bankRow.id.localeCompare(b.bankRow.id),
  );

  const pairs = new Map<number, { bankRowId: string; daysApart: number }>();
  const claimedBankRowIds = new Set<string>();
  for (const { fileRow, bankRow, daysApart } of candidates) {
    if (pairs.has(fileRow.key) || claimedBankRowIds.has(bankRow.id)) continue;
    pairs.set(fileRow.key, { bankRowId: bankRow.id, daysApart });
    claimedBankRowIds.add(bankRow.id);
  }
  return pairs;
};

/** The user's bank-typed accounts among `accountIds`, each with its seam start (null without a seam). */
export const findBankAccountSeams = async ({
  userId,
  accountIds,
}: {
  userId: number;
  accountIds: Iterable<string>;
}): Promise<Map<string, Date | null>> => {
  const ids = [...new Set(accountIds)];
  if (ids.length === 0) return new Map();

  const accounts = await Accounts.findAll({
    where: { id: ids, userId },
    attributes: ['id', ...SEAM_ACCOUNT_ATTRIBUTES],
  });
  return new Map(
    accounts
      .filter((account) => account.type !== ACCOUNT_TYPES.system)
      .map((account) => [account.id, getSeamStart({ account })]),
  );
};

export type MatchedBankRow = Pick<Transactions, 'id' | 'accountId' | 'time' | 'amount' | 'note'>;

/**
 * Matches file rows on bank accounts with the live rows the bank synced there: same account, type
 * and amount at the account decimals, at most `PLANNED_MATCH_WINDOW_DAYS` calendar days apart in
 * `timezone`. A bank row merged with a user row counts as the bank's.
 */
export const matchBankRows = async ({
  userId,
  fileRows,
  bankSeamStartByAccountId,
  decimalsByAccountId,
  timezone,
  claimedBankRowIds = new Set(),
}: {
  userId: number;
  fileRows: {
    key: number;
    accountId: string;
    transactionType: TRANSACTION_TYPES;
    amount: number;
    time: Date;
    day: string;
  }[];
  /** Keys are exactly the bank-typed target accounts, valued by seam start or null. Other rows are skipped. */
  bankSeamStartByAccountId: Map<string, Date | null>;
  decimalsByAccountId: Map<string, number>;
  timezone: string;
  claimedBankRowIds?: Set<string>;
}): Promise<{ key: number; transaction: MatchedBankRow; daysApart: number }[]> => {
  const rows = fileRows.filter((row) => bankSeamStartByAccountId.has(row.accountId));
  if (rows.length === 0) return [];

  const times = rows.map((row) => row.time.getTime());
  const earliest = times.reduce((min, time) => Math.min(min, time));
  const latest = times.reduce((max, time) => Math.max(max, time));
  const bankRows = await findTransactions({
    planned: 'exclude',
    access: { creator: userId },
    balanceAdjustments: 'exclude',
    completeness: 'all',
    attributes: ['id', 'accountId', 'time', 'amount', 'transactionType', 'note'],
    where: {
      accountId: [...new Set(rows.map((row) => row.accountId))],
      accountType: { [Op.ne]: ACCOUNT_TYPES.system },
      // Rows at most N calendar days apart in one zone are less than N + 1 days apart in time.
      time: {
        [Op.between]: [
          subDays(earliest, PLANNED_MATCH_WINDOW_DAYS + 1),
          addDays(latest, PLANNED_MATCH_WINDOW_DAYS + 1),
        ],
      },
      ...(claimedBankRowIds.size > 0 && { id: { [Op.notIn]: [...claimedBankRowIds] } }),
    },
  });

  const amountKeyOf = ({ accountId, amount }: { accountId: string; amount: Money | number }) =>
    duplicateAmountKey({ amount, decimals: decimalsOfAccount({ decimalsByAccountId, accountId }) });
  const pairs = pairFileRowsWithBankRows({
    fileRows: rows.map((row) => ({ ...row, amountKey: amountKeyOf(row) })),
    bankRows: bankRows.map((tx) => ({
      id: tx.id,
      accountId: tx.accountId,
      transactionType: tx.transactionType,
      amountKey: amountKeyOf(tx),
      day: importDayKey({ iso: tx.time.toISOString(), timezone }),
      time: tx.time,
    })),
    bankSeamStartByAccountId,
  });

  const bankRowById = new Map<string, MatchedBankRow>(bankRows.map((tx) => [tx.id, tx]));
  return [...pairs].map(([key, { bankRowId, daysApart }]) => ({
    key,
    transaction: bankRowById.get(bankRowId)!,
    daysApart,
  }));
};
