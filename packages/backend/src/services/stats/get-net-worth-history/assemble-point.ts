import {
  ACCOUNT_CATEGORIES,
  type LoanCollateralKind,
  type MinorUnits,
  NET_WORTH_ASSET_KINDS,
  NET_WORTH_LIABILITY_KINDS,
  type NetWorthAssetKind,
  type NetWorthLiabilityKind,
  asMinorUnits,
  classifyNetWorthBalance,
} from '@bt/shared/types';

import type { NetWorthHistoryPointMinor } from './types';

/** One account's balance at a snapshot, already netted against its credit limit. */
export interface AccountBalanceAtSnapshot {
  category?: string | null;
  minor: MinorUnits;
  /** Set on a loan secured by an asset or a vehicle. */
  securedBy?: LoanCollateralKind;
}

/**
 * Group one snapshot's per-account balances and valued asset classes into the
 * report's asset and liability kinds. Pure: the series read, credit-limit netting
 * and portfolio/vehicle/venture valuation all happen upstream, so this owns only
 * the folding rules and the totals — which is where the classifying bugs hide,
 * and why it lives apart from the DB-backed service. The rules per category come
 * from `ACCOUNT_CATEGORY_META`, applied per account so one account owing −500 and
 * another holding +300 land on opposite sides:
 *
 * - an overdrawn deposit account is debt with no liability category of its own, so
 *   its owed balance joins the overdraft kind; `cash` folds only positive balances,
 *   so it never goes negative;
 * - a credit-card or overdraft account in the black folds its surplus into `cash`;
 * - a loan passes through at its whole signed value, so an overpaid one reads positive;
 * - a category valued by its own calculator (vehicle) is ignored here.
 */
export const assembleNetWorthPoint = ({
  date,
  accountBalances,
  portfolioMinor,
  vehicleMinor,
  ventureMinor,
  splitRealAssets,
}: {
  date: string;
  accountBalances: AccountBalanceAtSnapshot[];
  portfolioMinor: MinorUnits;
  vehicleMinor: MinorUnits;
  ventureMinor: MinorUnits;
  /** Off: a `realAssets` balance folds into `cash`, signed. */
  splitRealAssets: boolean;
}): NetWorthHistoryPointMinor => {
  const assets: Record<NetWorthAssetKind, MinorUnits> = {
    cash: asMinorUnits(0),
    investments: portfolioMinor,
    vehicles: vehicleMinor,
    ventures: ventureMinor,
    realAssets: asMinorUnits(0),
  };
  const liabilities: Record<NetWorthLiabilityKind, MinorUnits> = {
    [ACCOUNT_CATEGORIES.creditCard]: asMinorUnits(0),
    [ACCOUNT_CATEGORIES.loan]: asMinorUnits(0),
    [ACCOUNT_CATEGORIES.overdraft]: asMinorUnits(0),
  };

  const loanSecuredBy: Record<LoanCollateralKind, MinorUnits> = {
    realAssets: asMinorUnits(0),
    vehicles: asMinorUnits(0),
  };

  for (const { category, minor, securedBy } of accountBalances) {
    const slot = classifyNetWorthBalance({ category, amount: minor });
    if (!slot) continue;
    if (slot.side === 'assets') {
      const kind = slot.kind === 'realAssets' && !splitRealAssets ? 'cash' : slot.kind;
      assets[kind] = asMinorUnits(assets[kind] + minor);
    } else {
      liabilities[slot.kind] = asMinorUnits(liabilities[slot.kind] + minor);
      if (securedBy && slot.kind === ACCOUNT_CATEGORIES.loan) {
        loanSecuredBy[securedBy] = asMinorUnits(loanSecuredBy[securedBy] + minor);
      }
    }
  }

  const assetsTotal = asMinorUnits(NET_WORTH_ASSET_KINDS.reduce((sum, kind) => sum + assets[kind], 0));
  const liabilitiesTotal = asMinorUnits(NET_WORTH_LIABILITY_KINDS.reduce((sum, kind) => sum + liabilities[kind], 0));

  return {
    date,
    assets,
    assetsTotal,
    liabilities,
    liabilitiesTotal,
    loanSecuredBy,
    netWorth: asMinorUnits(assetsTotal + liabilitiesTotal),
  };
};
