import { Big } from 'big.js';
import { QueryInterface, QueryTypes } from 'sequelize';
import { v7 as uuidv7 } from 'uuid';

/**
 * Rebuilds every loan's pre-anchor Balances rows (none unless startDate < anchor and pre-anchor
 * legs exist): day X = refInitialBalance minus pre-anchor refAmounts dated after X; legs on/before
 * startDate fold onto it. Self-contained; per-loan try/catch so one bad loan can't abort the deploy.
 */

interface LoanRow {
  accountId: string;
  userId: number;
  startDate: string;
  anchorDate: string;
  refInitialBalance: string;
}

interface LegRow {
  day: string;
  refAmount: string;
}

module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    const sequelize = queryInterface.sequelize;

    const loans = await sequelize.query<LoanRow>(
      `SELECT ld."accountId", a."userId",
              to_char(ld."startDate", 'YYYY-MM-DD') AS "startDate",
              to_char(ld."balanceAnchorDate", 'YYYY-MM-DD') AS "anchorDate",
              a."refInitialBalance"
         FROM "LoanDetails" ld
         JOIN "Accounts" a ON a."id" = ld."accountId"`,
      { type: QueryTypes.SELECT },
    );

    let rebuilt = 0;
    const failedLoans: string[] = [];

    for (const loan of loans) {
      try {
        // Same leg set as the live recompute: real transfer_to_loan income legs on
        // the loan account, created by the account owner, not soft-deleted.
        const legs = await sequelize.query<LegRow>(
          `SELECT to_char(DATE("time"), 'YYYY-MM-DD') AS "day", "refAmount"
             FROM "Transactions"
            WHERE "accountId" = :accountId
              AND "userId" = :userId
              AND "transactionType" = 'income'
              AND "transferNature" = 'transfer_to_loan'
              AND "isPlanned" = false
              AND "deletedAt" IS NULL
              AND DATE("time") < :anchorDate`,
          {
            replacements: { accountId: loan.accountId, userId: loan.userId, anchorDate: loan.anchorDate },
            type: QueryTypes.SELECT,
          },
        );

        const refByDay = new Map<string, Big>();
        for (const leg of legs) {
          const day = leg.day < loan.startDate ? loan.startDate : leg.day;
          refByDay.set(day, (refByDay.get(day) ?? new Big(0)).plus(leg.refAmount));
        }

        const days =
          loan.startDate < loan.anchorDate && legs.length > 0
            ? [...new Set([loan.startDate, ...refByDay.keys()])].toSorted()
            : [];
        const rows = days.map((day) => {
          let amount = new Big(loan.refInitialBalance);
          for (const [legDay, legAmount] of refByDay) {
            if (legDay > day) amount = amount.minus(legAmount);
          }
          return { day, amount: amount.toFixed() };
        });

        await sequelize.transaction(async (transaction) => {
          await sequelize.query(`DELETE FROM "Balances" WHERE "accountId" = :accountId AND "date" < :anchorDate`, {
            replacements: { accountId: loan.accountId, anchorDate: loan.anchorDate },
            type: QueryTypes.DELETE,
            transaction,
          });

          for (const row of rows) {
            await sequelize.query(
              `INSERT INTO "Balances" ("id", "accountId", "date", "amount", "createdAt", "updatedAt")
               VALUES (:id, :accountId, :date, :amount, NOW(), NOW())
               ON CONFLICT ("accountId", "date") DO UPDATE
               SET "amount" = EXCLUDED."amount", "updatedAt" = NOW()`,
              {
                replacements: { id: uuidv7(), accountId: loan.accountId, date: row.day, amount: row.amount },
                type: QueryTypes.INSERT,
                transaction,
              },
            );
          }
        });

        rebuilt += 1;
      } catch (error) {
        failedLoans.push(loan.accountId);
        console.error(`Failed to rebuild pre-anchor history for loan account ${loan.accountId}:`, error);
      }
    }

    if (process.env.NODE_ENV !== 'test') {
      if (failedLoans.length > 0) {
        console.error(
          `Pre-anchor loan history: ${rebuilt} rebuilt, ${failedLoans.length} FAILED. ` +
            `Any payment write on these loans rebuilds them: ${failedLoans.join(', ')}`,
        );
      } else {
        console.log(`Pre-anchor loan history: ${rebuilt} rebuilt, 0 failed`);
      }
    }

    if (rebuilt === 0 && failedLoans.length > 0) {
      throw new Error(`Pre-anchor loan history rebuild failed for all ${failedLoans.length} loans`);
    }
  },

  down: async (): Promise<void> => {},
};
