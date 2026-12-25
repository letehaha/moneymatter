import { DataTypes, QueryInterface } from 'sequelize';

/**
 * "ReviewItems": things waiting for the user's decision. A row is deleted once the user acts on it,
 * so nothing records what was already reviewed. Each row points at exactly one transaction or payee
 * and goes away with it.
 */
module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const reference = ({ model, allowNull }: { model: string; allowNull: boolean }) => ({
        type: model === 'Users' ? DataTypes.INTEGER : DataTypes.UUID,
        allowNull,
        references: { model, key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      });

      await queryInterface.createTable(
        'ReviewItems',
        {
          id: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
          userId: reference({ model: 'Users', allowNull: false }),
          type: { type: DataTypes.STRING(32), allowNull: false },
          transactionId: reference({ model: 'Transactions', allowNull: true }),
          payeeId: reference({ model: 'Payees', allowNull: true }),
          suggestedAccountId: reference({ model: 'Accounts', allowNull: true }),
          createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
        },
        { transaction },
      );

      await queryInterface.sequelize.query(
        `ALTER TABLE "ReviewItems" ADD CONSTRAINT "review_items_subject_matches_type" CHECK (
           ("payeeId" IS NOT NULL) = ("type" = 'new_payee')
           AND ("transactionId" IS NOT NULL) = ("type" <> 'new_payee')
           AND ("suggestedAccountId" IS NOT NULL) = ("type" = 'asset_payment')
         )`,
        { transaction },
      );

      await queryInterface.addIndex('ReviewItems', ['userId', 'type', 'transactionId'], {
        name: 'review_items_user_type_transaction_uniq',
        unique: true,
        transaction,
      });
      await queryInterface.addIndex('ReviewItems', ['userId', 'payeeId'], {
        name: 'review_items_user_payee_uniq',
        unique: true,
        transaction,
      });
      for (const column of ['transactionId', 'payeeId', 'suggestedAccountId']) {
        await queryInterface.addIndex('ReviewItems', [column], { transaction });
      }
    });
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.dropTable('ReviewItems');
  },
};
