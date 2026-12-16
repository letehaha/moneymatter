/** How the payment is recorded: link an already-linked transaction, status-only, or book a new expense. */
export type RecordMode = 'existing' | 'mark' | 'transaction';

/** `book` records the payment in one click; any other value opens the dialog on that mode. */
export const resolvePayAction = ({
  hasLinkedPayment,
  hasAccount,
  isOnBankAccount,
  hasPreview,
  hasFixedSameCurrencyAmount,
}: {
  hasLinkedPayment: boolean;
  hasAccount: boolean;
  isOnBankAccount: boolean;
  hasPreview: boolean;
  hasFixedSameCurrencyAmount: boolean;
}): RecordMode | 'book' => {
  if (hasLinkedPayment) return 'existing';
  if (!hasAccount || isOnBankAccount) return 'mark';
  if (hasPreview && hasFixedSameCurrencyAmount) return 'book';
  return 'transaction';
};
