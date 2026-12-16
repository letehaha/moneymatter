import { ACCOUNT_TYPES, type TransactionLocation } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { getAccountOwnerUserId } from '@models/accounts.model';
import Transactions from '@models/transactions.model';
import { calculateRefAmount } from '@services/calculate-ref-amount.service';
import { resolvePayeeForIncomingRow } from '@services/payees/resolve-payee-for-incoming-row';

export interface IncomingTransactionData {
  time: Date;
  note?: string | null;
  originalId?: string | null;
  externalData?: Record<string, unknown> | null;
  commissionRate?: Money;
  cashbackAmount?: Money;
  originalAmount?: Money | null;
  originalCurrencyCode?: string | null;
  accountType: ACCOUNT_TYPES;
  rawMerchantName?: string | null;
  externalUrl?: string | null;
  externalReference?: string | null;
  location?: TransactionLocation | null;
}

export const joinNotes = ({
  plannedNote,
  bankNote,
}: {
  plannedNote?: string | null;
  bankNote?: string | null;
}): string | null => {
  const parts = [plannedNote, bankNote].map((part) => part?.trim()).filter((part): part is string => Boolean(part));

  return parts.length > 0 ? parts.join(' | ') : null;
};

/** The row's ref amounts for `amount` and `commissionRate` dated `date`. */
export const refAmountsAt = async ({
  row,
  amount,
  commissionRate,
  date,
}: {
  row: Transactions;
  amount: Money;
  commissionRate: Money;
  date: Date;
}): Promise<{ refAmount: Money; refCommissionRate: Money }> => {
  if (row.refCurrencyCode === row.currencyCode) return { refAmount: amount, refCommissionRate: commissionRate };

  const definitionOwnerUserId = await getAccountOwnerUserId({ id: row.accountId });
  const convert = ({ money }: { money: Money }) =>
    calculateRefAmount({
      userId: row.userId,
      definitionOwnerUserId,
      amount: money,
      baseCode: row.currencyCode,
      quoteCode: row.refCurrencyCode,
      date,
    });

  return {
    // A transfer leg's ref can be its twin's amount, which a rate conversion would break.
    refAmount: row.transferId ? row.refAmount : await convert({ money: amount }),
    refCommissionRate: await convert({ money: commissionRate }),
  };
};

/**
 * Write the bank's data into a locked row, in place, and stamp `marker` into its `externalData`.
 * The instance carries the row lock and firing its hooks is what applies the balance transition,
 * so the write must stay on this instance rather than going through any id-based helper.
 */
export const mergeIncomingIntoRow = async ({
  row,
  incoming,
  marker,
}: {
  row: Transactions;
  incoming: IncomingTransactionData;
  marker: Record<string, unknown>;
}): Promise<Transactions> => {
  const commissionRate = incoming.commissionRate ?? Money.zero();
  const refs = await refAmountsAt({ row, amount: row.amount, commissionRate, date: incoming.time });

  // A locked null payee is a deliberate "no payee" choice; the bank merchant must not override it.
  // Merged rows never reach the post-sync backfill listener, so this is their only chance at a link.
  const payeeId =
    row.payeeId ??
    (row.payeeLocked
      ? null
      : await resolvePayeeForIncomingRow({
          ownerUserId: row.userId,
          rawMerchantName: incoming.rawMerchantName,
          note: incoming.note,
          failureLogMessage: 'Failed to resolve Payee while merging an incoming transaction; leaving it unlinked',
          logContext: { transactionId: row.id, accountId: row.accountId },
        }));

  const originalSource = row.originalCurrencyCode ? row : incoming;

  await row.update({
    ...refs,
    commissionRate,
    cashbackAmount: incoming.cashbackAmount ?? Money.zero(),
    time: incoming.time,
    originalId: incoming.originalId ?? null,
    accountType: incoming.accountType,
    note: joinNotes({ plannedNote: row.note, bankNote: incoming.note }),
    externalUrl: row.externalUrl ?? incoming.externalUrl ?? null,
    externalReference: row.externalReference ?? incoming.externalReference ?? null,
    location: row.location ?? incoming.location ?? null,
    originalAmount: originalSource.originalAmount ?? null,
    originalCurrencyCode: originalSource.originalCurrencyCode ?? null,
    externalData: { ...incoming.externalData, ...marker },
    payeeId,
    isPlanned: false,
  });

  return row;
};

export const mergeIntoPlanned = ({ planned, incoming }: { planned: Transactions; incoming: IncomingTransactionData }) =>
  mergeIncomingIntoRow({ row: planned, incoming, marker: { plannedMerge: { mergedAt: new Date().toISOString() } } });
