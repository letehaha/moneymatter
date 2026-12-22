import { QueryInterface } from 'sequelize';

/**
 * Transfer legs are paired by `transferId`. Without an index, every lookup of the opposite leg
 * (loan principal in stats, transfer linking) seq-scans the whole Transactions table.
 */
module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.query(
      `CREATE INDEX IF NOT EXISTS "transactions_transfer_id_idx" ON "Transactions" ("transferId") WHERE "transferId" IS NOT NULL;`,
    );
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS "transactions_transfer_id_idx";`);
  },
};
