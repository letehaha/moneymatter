import { DataTypes, QueryInterface } from 'sequelize';

const notEmptyCheck = ({ columns }: { columns: string[] }) =>
  `ALTER TABLE "BudgetAssignments"
     DROP CONSTRAINT "BudgetAssignments_not_empty_check",
     ADD CONSTRAINT "BudgetAssignments_not_empty_check"
       CHECK (${columns.map((column) => `"${column}" IS NOT NULL`).join(' OR ')});`;

module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        'BudgetAssignments',
        'autoCover',
        {
          type: DataTypes.BOOLEAN,
          allowNull: true,
          comment: 'Cover overspending from this period on; NULL inherits the earlier setting',
        },
        { transaction },
      );
      await queryInterface.sequelize.query(
        notEmptyCheck({ columns: ['baselineAmount', 'overrideAmount', 'carryPolicy', 'autoCover'] }),
        { transaction },
      );
    });
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      // Rows that hold only the setting would fail the restored CHECK.
      await queryInterface.sequelize.query(
        `DELETE FROM "BudgetAssignments"
          WHERE "baselineAmount" IS NULL AND "overrideAmount" IS NULL AND "carryPolicy" IS NULL;`,
        { transaction },
      );
      await queryInterface.sequelize.query(
        notEmptyCheck({ columns: ['baselineAmount', 'overrideAmount', 'carryPolicy'] }),
        { transaction },
      );
      await queryInterface.removeColumn('BudgetAssignments', 'autoCover', { transaction });
    });
  },
};
