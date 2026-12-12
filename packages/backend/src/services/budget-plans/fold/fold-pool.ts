import { BudgetPlanPool } from '@bt/shared/types';

export interface PoolPeriodInput {
  header: { totalAssigned: number; totalAvailable: number; totalCarriedIn: number };
  uncovered: { income: number; spending: number };
  expectedRecurringIncome?: number;
}

type PoolLedgerEntry = Omit<BudgetPlanPool, 'balance' | 'expectedRecurringIncome'>;

/**
 * Pure: the pool periods oldest first, integer minor units. What lines carry into the
 * first period is theirs, the rest of the opening cash is the pool. A period's
 * readyToAssign is its level lowered by the deepest dip later income, outside
 * spending and assignments reach; later `fromLines` is past money, so it is left out.
 */
export const foldPool = ({
  periods,
  openingCash,
}: {
  periods: PoolPeriodInput[];
  openingCash: number;
}): PoolLedgerEntry[] => {
  let level = openingCash - (periods[0]?.header.totalCarriedIn ?? 0);

  const steps = periods.map((period, index) => {
    const previous = periods[index - 1];
    const expectedIncome = period.expectedRecurringIncome ?? 0;
    const flow = {
      leftOver: level,
      income: period.uncovered.income,
      outsideSpending: period.uncovered.spending,
      fromLines: previous ? previous.header.totalAvailable - period.header.totalCarriedIn : 0,
      assigned: period.header.totalAssigned,
    };
    const net = flow.income + expectedIncome + flow.outsideSpending - flow.assigned;
    level += net + flow.fromLines;
    return { flow, level, net };
  });

  let dip = 0;
  return steps
    .toReversed()
    .map(({ flow, level: stepLevel, net }) => {
      const entry = { readyToAssign: stepLevel + dip, committedLater: 0 - dip, flow };
      dip = Math.min(0, net + dip);
      return entry;
    })
    .toReversed();
};
