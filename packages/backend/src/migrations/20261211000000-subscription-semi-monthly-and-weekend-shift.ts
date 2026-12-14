import { QueryInterface, Transaction } from 'sequelize';

/**
 * Adds the `semi_monthly` subscription frequency and the weekend move.
 *
 * 1. `Subscriptions.frequency` accepts `semi_monthly`, which pays on `anchorDay` and the
 *    new `secondAnchorDay`. A CHECK requires both days on semi-monthly and no second day
 *    on any other frequency.
 * 2. `Subscriptions.weekendShift` moves a weekend due date to the Friday before or the
 *    Monday after; null keeps it.
 * 3. `SubscriptionPeriods.nominalDueDate` keeps the schedule date a period was moved
 *    from, so the next period steps from it. Null means the period was not moved.
 */

const FREQUENCIES = ['weekly', 'biweekly', 'semi_monthly', 'monthly', 'quarterly', 'semi_annual', 'annual', 'custom'];
const PREVIOUS_FREQUENCIES = FREQUENCIES.filter((frequency) => frequency !== 'semi_monthly');
const WEEKEND_SHIFTS = ['before', 'after'];

const quoteList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ');

module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    const t: Transaction = await queryInterface.sequelize.transaction();
    const query = (sql: string) => queryInterface.sequelize.query(sql, { transaction: t });

    try {
      await query(`ALTER TABLE "Subscriptions" DROP CONSTRAINT "chk_subscriptions_frequency";`);
      await query(
        `ALTER TABLE "Subscriptions" ADD CONSTRAINT "chk_subscriptions_frequency" CHECK ("frequency" IN (${quoteList(FREQUENCIES)}));`,
      );

      await query(`ALTER TABLE "Subscriptions" ADD COLUMN "secondAnchorDay" INTEGER NULL;`);
      await query(
        `ALTER TABLE "Subscriptions" ADD CONSTRAINT "chk_subscriptions_semi_monthly_days" CHECK (
           (
             "frequency" = 'semi_monthly'
             AND "anchorDay" IS NOT NULL
             AND "secondAnchorDay" IS NOT NULL
             AND "anchorDay" BETWEEN 1 AND 31
             AND "secondAnchorDay" BETWEEN 1 AND 31
           )
           OR ("frequency" <> 'semi_monthly' AND "secondAnchorDay" IS NULL)
         );`,
      );

      await query(`ALTER TABLE "Subscriptions" ADD COLUMN "weekendShift" VARCHAR(10) NULL;`);
      await query(
        `ALTER TABLE "Subscriptions" ADD CONSTRAINT "chk_subscriptions_weekend_shift" CHECK ("weekendShift" IN (${quoteList(WEEKEND_SHIFTS)}));`,
      );

      await query(`ALTER TABLE "SubscriptionPeriods" ADD COLUMN "nominalDueDate" DATE NULL;`);

      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
  },

  // Fails while any `semi_monthly` subscription exists: change or delete those rows before reverting.
  down: async (queryInterface: QueryInterface): Promise<void> => {
    const t: Transaction = await queryInterface.sequelize.transaction();
    const query = (sql: string) => queryInterface.sequelize.query(sql, { transaction: t });

    try {
      await query(`ALTER TABLE "SubscriptionPeriods" DROP COLUMN IF EXISTS "nominalDueDate";`);
      await query(`ALTER TABLE "Subscriptions" DROP CONSTRAINT IF EXISTS "chk_subscriptions_weekend_shift";`);
      await query(`ALTER TABLE "Subscriptions" DROP COLUMN IF EXISTS "weekendShift";`);
      await query(`ALTER TABLE "Subscriptions" DROP CONSTRAINT IF EXISTS "chk_subscriptions_semi_monthly_days";`);
      await query(`ALTER TABLE "Subscriptions" DROP COLUMN IF EXISTS "secondAnchorDay";`);
      await query(`ALTER TABLE "Subscriptions" DROP CONSTRAINT "chk_subscriptions_frequency";`);
      await query(
        `ALTER TABLE "Subscriptions" ADD CONSTRAINT "chk_subscriptions_frequency" CHECK ("frequency" IN (${quoteList(PREVIOUS_FREQUENCIES)}));`,
      );

      await t.commit();
    } catch (error) {
      await t.rollback();
      throw error;
    }
  },
};
