import { DataTypes, QueryInterface } from 'sequelize';

import { dropRealTransactionsViewSql } from './utils/real-transactions-view';

// Rebuilt after a column change: Postgres freezes a view's column list at creation.
const createRealTransactionsViewSql = `CREATE OR REPLACE VIEW real_transactions AS SELECT * FROM "Transactions" WHERE "isPlanned" = false AND "deletedAt" IS NULL;`;

module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        'Transactions',
        'countPrincipalAsSpending',
        {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: true,
          comment: 'On the cash leg of a same-currency loan payment: false leaves the principal out of spending',
        },
        { transaction },
      );
      await queryInterface.addColumn(
        'Transactions',
        'interestAmount',
        {
          type: DataTypes.DECIMAL(36, 18),
          allowNull: true,
          defaultValue: null,
          comment: 'On the loan leg of a same-currency loan payment: the interest part of the cash leg',
        },
        { transaction },
      );
      await queryInterface.sequelize.query(createRealTransactionsViewSql, { transaction });

      await queryInterface.addColumn(
        'LoanDetails',
        'countPrincipalAsSpending',
        {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: true,
          comment: 'Default of Transactions.countPrincipalAsSpending for new payments to this loan',
        },
        { transaction },
      );
    });
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(dropRealTransactionsViewSql, { transaction });
      await queryInterface.removeColumn('Transactions', 'countPrincipalAsSpending', { transaction });
      await queryInterface.removeColumn('Transactions', 'interestAmount', { transaction });
      await queryInterface.sequelize.query(createRealTransactionsViewSql, { transaction });
      await queryInterface.removeColumn('LoanDetails', 'countPrincipalAsSpending', { transaction });
    });
  },
};
