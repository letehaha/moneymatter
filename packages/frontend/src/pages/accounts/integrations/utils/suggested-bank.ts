import type { AvailableAccount } from '@/api/bank-data-providers';

/** The bank to name a connection after; null when the accounts come from several banks or an unnamed one. */
export const getSuggestedBank = ({
  accounts,
}: {
  accounts: Pick<AvailableAccount, 'metadata' | 'bankLogoDomain'>[];
}): { name: string; logoDomain: string | null } | null => {
  const [first] = accounts;
  const name = first?.metadata?.institutionName;
  if (typeof name !== 'string' || !name) return null;
  if (accounts.some((account) => account.metadata?.institutionName !== name)) return null;
  return { name, logoDomain: first!.bankLogoDomain };
};
