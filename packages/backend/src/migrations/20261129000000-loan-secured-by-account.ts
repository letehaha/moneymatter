import { DataTypes, QueryInterface } from 'sequelize';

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
    });
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.removeColumn('LoanDetails', 'securedByAccountId');
  },
};
