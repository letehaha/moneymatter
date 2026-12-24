import {
  type ExtractedInvoice,
  type OppositeLegDetails,
  TRANSACTION_TRANSFER_NATURE,
  type TransactionModel,
  isTwoLegTransfer,
} from '@bt/shared/types';

export const MAX_REFERENCE_LENGTH = 255;

type PatchableTransaction = Pick<
  TransactionModel,
  'externalReference' | 'externalUrl' | 'originalAmount' | 'currencyCode' | 'transferNature' | 'transferId'
>;

interface InvoiceTransactionPatch {
  externalReference?: string;
  externalUrl?: string;
  originalAmount?: number;
  originalCurrencyCode?: string;
  oppositeLeg?: OppositeLegDetails;
}

/** Invoice details only fill fields the transaction leaves empty; existing values always win. */
export const buildInvoiceTransactionPatch = ({
  invoice,
  transaction,
}: {
  invoice: ExtractedInvoice;
  transaction: PatchableTransaction;
}): InvoiceTransactionPatch => {
  const patch: InvoiceTransactionPatch = {};

  if (!transaction.externalReference && invoice.invoiceNumber) {
    patch.externalReference = invoice.invoiceNumber.slice(0, MAX_REFERENCE_LENGTH);
  }

  if (!transaction.externalUrl && invoice.invoiceUrl) {
    patch.externalUrl = invoice.invoiceUrl;
  }

  // The update endpoint rejects the original amount/currency pair on any transfer leg.
  const acceptsOriginalAmount = transaction.transferNature === TRANSACTION_TRANSFER_NATURE.not_transfer;

  if (
    acceptsOriginalAmount &&
    transaction.originalAmount == null &&
    invoice.currencyCode !== transaction.currencyCode
  ) {
    patch.originalAmount = invoice.totalAmount;
    patch.originalCurrencyCode = invoice.currencyCode;
  }

  // The invoice is attached to this row only, so a transfer's other side keeps its own details.
  if (Object.keys(patch).length && isTwoLegTransfer(transaction.transferNature) && transaction.transferId) {
    patch.oppositeLeg = {};
  }

  return patch;
};
