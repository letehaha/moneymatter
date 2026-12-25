/** Most synced transactions have no payee, only the text the bank sent. */
export const getTransactionText = ({
  payeeName,
  note,
  accountName,
}: {
  payeeName?: string;
  note?: string | null;
  accountName: string;
}) => {
  const title = payeeName || note?.trim();
  return title ? { title, subtitle: accountName } : { title: accountName, subtitle: undefined };
};
