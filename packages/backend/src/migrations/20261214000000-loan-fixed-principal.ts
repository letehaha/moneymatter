import { DataTypes, QueryInterface } from 'sequelize';

module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.addColumn('LoanDetails', 'fixedPrincipal', {
      type: DataTypes.DECIMAL(36, 18),
      allowNull: true,
      defaultValue: null,
      comment: 'Straight-line amortization: the principal repaid every month, in the loan currency',
    });
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.removeColumn('LoanDetails', 'fixedPrincipal');
  },
};
