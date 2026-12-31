interface ChainRow {
  /** Signed, in cents. */
  amount: number;
  /** The account balance after the row, in cents. */
  balance: number;
}

/**
 * Orders rows that share one second by their balances: each row starts from the balance the
 * previous one left. `anchorBalance` is the balance before the group; without it, rows whose
 * amounts sum to zero form a loop with no start. Returns null when no single chain fits.
 */
export const orderByBalanceChain = <T extends ChainRow>({
  rows,
  anchorBalance,
}: {
  rows: T[];
  anchorBalance?: number;
}): T[] | null => {
  if (rows.length < 2) return rows;

  const starts =
    anchorBalance !== undefined && rows.some((row) => row.balance - row.amount === anchorBalance)
      ? [anchorBalance]
      : rows.map((row) => row.balance - row.amount).filter((before) => !rows.some((row) => row.balance === before));
  if (starts.length !== 1) return null;

  // ponytail: greedy walk, a group with two rows starting from one balance can dead-end and fall back to null
  let current = starts[0]!;
  const remaining = [...rows];
  const ordered: T[] = [];
  while (remaining.length) {
    const index = remaining.findIndex((row) => row.balance - row.amount === current);
    if (index === -1) return null;
    const [next] = remaining.splice(index, 1);
    ordered.push(next!);
    current = next!.balance;
  }
  return ordered;
};
