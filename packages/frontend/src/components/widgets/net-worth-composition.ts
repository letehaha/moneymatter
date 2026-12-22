/**
 * Shared between the balance-trend and net-worth widgets. Each widget persists its
 * own config keys (`include*InTotal` vs `include*`) and maps them onto this shape,
 * so renaming either widget's stored keys is never required.
 */
export interface NetWorthIncludeSettings {
  includeVentures: boolean;
  includeVehicles: boolean;
  includeRealAssets: boolean;
  includeLoans: boolean;
}

export type BalanceTypeValue = 'total' | 'accounts' | 'portfolios' | 'ventures' | 'vehicles' | 'realAssets' | 'loans';

export interface NetWorthComponentBalances {
  cashBalance: number;
  portfoliosBalance: number;
  venturesBalance: number;
  vehiclesBalance: number;
  realAssetsBalance: number;
  loansBalance: number;
  totalBalance: number;
}

export function composeNetWorth({
  point,
  settings,
}: {
  point: NetWorthComponentBalances;
  settings: NetWorthIncludeSettings;
}): number {
  // With nothing excluded the server-computed total is authoritative.
  if (settings.includeVentures && settings.includeVehicles && settings.includeRealAssets && settings.includeLoans) {
    return point.totalBalance;
  }

  let total = point.cashBalance + point.portfoliosBalance;
  if (settings.includeRealAssets) total += point.realAssetsBalance;
  if (settings.includeVentures) total += point.venturesBalance;
  if (settings.includeVehicles) total += point.vehiclesBalance;
  // Loan balances are negative: including them subtracts debt, excluding them ignores it.
  if (settings.includeLoans) total += point.loansBalance;
  return total;
}
