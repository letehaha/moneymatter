import { DataTypes, QueryInterface } from 'sequelize';

// Both legs of a loan payment saved without a category go under the account owner's default
// category, so category reports add up to cash flow. Not reversible: the rows they came from are
// indistinguishable from payments filed under the default on purpose.
const backfillLoanPaymentCategoriesSql = `
  UPDATE "Transactions" t
  SET "categoryId" = u."defaultCategoryId"
  FROM "Accounts" a
  JOIN "Users" u ON u."id" = a."userId"
  WHERE a."id" = t."accountId"
    AND t."transferNature" = 'transfer_to_loan'
    AND t."categoryId" IS NULL
    AND EXISTS (SELECT 1 FROM "Categories" c WHERE c."id" = u."defaultCategoryId" AND c."userId" = u."id");
`;

module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        'LoanDetails',
        'defaultCategoryId',
        {
          type: DataTypes.UUID,
          allowNull: true,
          references: { model: 'Categories', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
          comment: "Category of new payments to this loan saved without one; the owner's default category when null",
        },
        { transaction },
      );
      await queryInterface.addIndex('LoanDetails', ['defaultCategoryId'], { transaction });

      await queryInterface.sequelize.query(backfillLoanPaymentCategoriesSql, { transaction });
    });
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeColumn('LoanDetails', 'defaultCategoryId', { transaction });
    });
  },
};
