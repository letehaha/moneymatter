import { TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';

import type { AmountType } from '../types';
import { getBookingDate, getRawTransactionStatus, isPreBookingStatus } from './transaction-metadata';

/** One booked row's place in a booking day's balance ladder, in the account currency's minor units. */
export interface ClosingBalanceRow {
  id: string;
  balanceAfterMinorUnits: number;
  deltaMinorUnits: number;
}

/**
 * Which row of a booking day carries the day's closing balance.
 *
 * `balance_after_transaction` is a running balance, so within a day every row
 * except the last is some other row's starting point: `after(next) - amount(next)`
 * lands back on it. The closing row is the one nothing continues from. Nothing
 * else in the payload identifies it – the rows share a date-only booking date and
 * arrive in no guaranteed order.
 *
 * Returns null when the day's rows do not resolve to exactly one such row, which
 * happens when the day was fetched in pieces or two rows sit on the same balance.
 * Callers must then leave the day's stored balance alone rather than guess.
 */
export function findClosingRowId({ rows }: { rows: ClosingBalanceRow[] }): string | null {
  if (rows.length === 0) return null;
  if (rows.length === 1) return rows[0]!.id;

  const closingRows = rows.filter(
    (candidate) =>
      !rows.some(
        (other) =>
          other.id !== candidate.id &&
          other.balanceAfterMinorUnits - other.deltaMinorUnits === candidate.balanceAfterMinorUnits,
      ),
  );

  if (closingRows.length !== 1) return null;

  const closingRow = closingRows[0]!;
  return walksBackOverEveryRow({ rows, closingRow }) ? closingRow.id : null;
}

/**
 * Whether stepping back from `closingRow` through `balanceAfter - amount` reaches
 * every row of the day exactly once.
 *
 * A day missing a rung can still leave a single unchallenged candidate, because
 * the row that would have ruled it out is the one that went missing – and that
 * candidate is then a mid-day row, whose balance is not the day's close. Refusing
 * anything short of a whole chain is what keeps a partial day from being written
 * as if it were certain.
 */
function walksBackOverEveryRow({
  rows,
  closingRow,
}: {
  rows: ClosingBalanceRow[];
  closingRow: ClosingBalanceRow;
}): boolean {
  const visited = new Set<string>([closingRow.id]);
  let current = closingRow;

  for (;;) {
    const previousBalance = current.balanceAfterMinorUnits - current.deltaMinorUnits;
    const predecessors = rows.filter((row) => !visited.has(row.id) && row.balanceAfterMinorUnits === previousBalance);

    if (predecessors.length !== 1) {
      return predecessors.length === 0 && visited.size === rows.length;
    }

    current = predecessors[0]!;
    visited.add(current.id);
  }
}

/** A bank-reported decimal amount, or null when it is not a plain decimal. */
export const parseBalanceAmount = ({ amount }: { amount: string }): Money | null => {
  try {
    return Money.fromDecimal(amount);
  } catch {
    return null;
  }
};

interface LadderSourceRow {
  id: string;
  amount: Money;
  transactionType: TRANSACTION_TYPES;
  currencyCode: string;
  externalData: Record<string, unknown> | null;
}

/**
 * The closing row and balance of every booking day of `rows` whose ladder resolves, in ascending
 * day order, plus how many days did not resolve. Pass every stored row of each day.
 */
export function resolveDailyClosingBalances<T extends LadderSourceRow>({
  rows,
  decimals,
}: {
  rows: T[];
  decimals: number;
}): { closings: Map<string, { row: T; balance: Money }>; unresolvedDays: number } {
  const rowsByBookingDate = new Map<string, T[]>();
  for (const row of rows) {
    const bookingDate = getBookingDate({ externalData: row.externalData });
    if (!bookingDate) continue;
    const dayRows = rowsByBookingDate.get(bookingDate);
    if (dayRows) dayRows.push(row);
    else rowsByBookingDate.set(bookingDate, [row]);
  }

  const closings = new Map<string, { row: T; balance: Money }>();
  let unresolvedDays = 0;

  for (const bookingDate of [...rowsByBookingDate.keys()].toSorted()) {
    const dayRows = rowsByBookingDate.get(bookingDate)!;
    const ladder: ClosingBalanceRow[] = [];
    const rowsById = new Map<string, T>();
    const balanceAfterById = new Map<string, Money>();
    let dayHasUnusableRow = false;

    for (const row of dayRows) {
      // A pre-booking row reports available funds, a ladder of its own, so its
      // absence from this one is not a hole in the day.
      if (isPreBookingStatus({ status: getRawTransactionStatus({ externalData: row.externalData }) })) continue;

      const balanceAfter = (row.externalData as { balanceAfter?: AmountType } | null)?.balanceAfter;
      const balanceAmount = balanceAfter ? parseBalanceAmount({ amount: balanceAfter.amount }) : null;

      // A booked row the ladder cannot use is a missing rung, and a day with a
      // hole in it has no determinable close: the rows either side of the hole
      // no longer rule each other out, so a mid-day row can end up looking like
      // the day's last.
      if (!balanceAfter || balanceAfter.currency !== row.currencyCode || !balanceAmount) {
        dayHasUnusableRow = true;
        break;
      }

      try {
        const amountMinorUnits = row.amount.toMinorUnits({ decimals });
        ladder.push({
          id: row.id,
          balanceAfterMinorUnits: balanceAmount.toMinorUnits({ decimals }),
          deltaMinorUnits: row.transactionType === TRANSACTION_TYPES.income ? amountMinorUnits : -amountMinorUnits,
        });
      } catch {
        // A balance beyond the safe minor-unit range is as unusable as a missing one.
        dayHasUnusableRow = true;
        break;
      }
      rowsById.set(row.id, row);
      balanceAfterById.set(row.id, balanceAmount);
    }

    const closingRowId = dayHasUnusableRow ? null : findClosingRowId({ rows: ladder });
    if (closingRowId === null) {
      if (ladder.length > 0 || dayHasUnusableRow) unresolvedDays++;
      continue;
    }
    closings.set(bookingDate, { row: rowsById.get(closingRowId)!, balance: balanceAfterById.get(closingRowId)! });
  }

  return { closings, unresolvedDays };
}
