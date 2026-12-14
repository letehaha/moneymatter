import { DataTypes, QueryInterface } from 'sequelize';

module.exports = {
  up: (queryInterface: QueryInterface): Promise<void> =>
    queryInterface.addColumn('BudgetPlans', 'includeExpectedRecurringIncome', {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    }),
  down: (queryInterface: QueryInterface): Promise<void> =>
    queryInterface.removeColumn('BudgetPlans', 'includeExpectedRecurringIncome'),
};
