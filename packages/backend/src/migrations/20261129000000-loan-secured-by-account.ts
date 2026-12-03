import { DataTypes, QueryInterface } from 'sequelize';

import { dropRealTransactionsViewSql } from './utils/real-transactions-view';

// Rebuilt after a column change: Postgres freezes a view's column list at creation.
const createRealTransactionsViewSql = `CREATE OR REPLACE VIEW real_transactions AS SELECT * FROM "Transactions" WHERE "isPlanned" = false AND "deletedAt" IS NULL;`;

module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        'LoanDetails',
        'securedByAccountId',
        {
          type: DataTypes.UUID,
          allowNull: true,
          references: { model: 'Accounts', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
          comment: 'Asset or vehicle account that secures the loan',
        },
        { transaction },
      );
      await queryInterface.addIndex('LoanDetails', ['securedByAccountId'], { transaction });

      await queryInterface.addColumn(
        'Transactions',
        'linkedAssetId',
        {
          type: DataTypes.UUID,
          allowNull: true,
          references: { model: 'Accounts', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
          comment: 'Asset or vehicle account the income or expense is about',
        },
        { transaction },
      );
      await queryInterface.addIndex('Transactions', ['linkedAssetId'], { transaction });
      await queryInterface.addColumn(
        'Transactions',
        'excludeFromAssetTotals',
        {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
          comment: 'Leaves a linked row out of the money in and out totals of its asset',
        },
        { transaction },
      );
      await queryInterface.sequelize.query(createRealTransactionsViewSql, { transaction });

      for (const column of ['purchasePrice', 'otherPurchaseCosts']) {
        await queryInterface.addColumn(
          'Accounts',
          column,
          { type: DataTypes.DECIMAL(36, 18), allowNull: true },
          { transaction },
        );
      }
      await queryInterface.addColumn(
        'Accounts',
        'purchaseDate',
        { type: DataTypes.DATEONLY, allowNull: true },
        { transaction },
      );
    });
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(dropRealTransactionsViewSql, { transaction });
      await queryInterface.sequelize.query(
        'ALTER TABLE "Transactions" DROP COLUMN IF EXISTS "linkedAssetId", DROP COLUMN IF EXISTS "excludeFromAssetTotals";',
        { transaction },
      );
      await queryInterface.sequelize.query(createRealTransactionsViewSql, { transaction });
      await queryInterface.removeColumn('LoanDetails', 'securedByAccountId', { transaction });
      await queryInterface.sequelize.query(
        'ALTER TABLE "Accounts" DROP COLUMN IF EXISTS "purchasePrice", DROP COLUMN IF EXISTS "otherPurchaseCosts", DROP COLUMN IF EXISTS "purchaseDate";',
        { transaction },
      );
    });
  },
};
