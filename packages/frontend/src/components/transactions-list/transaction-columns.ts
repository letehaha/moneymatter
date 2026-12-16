// A list opts into the column layout by naming an ancestor container `tx-columns` and passing `columns` to each row.
// Tracks: [checkbox], date, transaction, account, amount. Rows render apart (virtualized), so tracks can't size to the list;
// only the amount grows, for the rare amount wider than 8.5rem (two-leg transfers).
// Dates without a year fit a narrower column.
export const TX_COLUMNS_SHORT_DATE = '[--tx-date-col:3.5rem]';

export const TX_COLUMNS_GRID =
  '@3xl/tx-columns:grid-cols-[var(--tx-date-col,5.5rem)_minmax(0,1fr)_minmax(0,12rem)_minmax(8.5rem,max-content)] @3xl/tx-columns:gap-x-4';

export const TX_COLUMNS_GRID_WITH_CHECKBOX =
  '@3xl/tx-columns:grid-cols-[2rem_var(--tx-date-col,5.5rem)_minmax(0,1fr)_minmax(0,12rem)_minmax(8.5rem,max-content)] @3xl/tx-columns:gap-x-4';
