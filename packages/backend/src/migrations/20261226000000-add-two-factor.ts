import { DataTypes, QueryInterface, Transaction } from 'sequelize';

/** Storage for the better-auth two-factor plugin: the user flag and the per-user secret row. */
module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    const t: Transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.addColumn(
        'ba_user',
        'twoFactorEnabled',
        { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        { transaction: t },
      );

      await queryInterface.createTable(
        'ba_two_factor',
        {
          id: {
            type: DataTypes.TEXT,
            primaryKey: true,
            allowNull: false,
          },
          secret: {
            type: DataTypes.TEXT,
            allowNull: false,
          },
          backupCodes: {
            type: DataTypes.TEXT,
            allowNull: false,
          },
          userId: {
            type: DataTypes.TEXT,
            allowNull: false,
            references: {
              model: 'ba_user',
              key: 'id',
            },
            onDelete: 'CASCADE',
          },
          verified: {
            type: DataTypes.BOOLEAN,
            allowNull: true,
            defaultValue: true,
          },
          failedVerificationCount: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0,
          },
          lockedUntil: {
            type: DataTypes.DATE,
            allowNull: true,
          },
        },
        { transaction: t },
      );

      await queryInterface.addIndex('ba_two_factor', ['userId'], {
        name: 'ba_two_factor_userId',
        unique: true,
        transaction: t,
      });

      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    const t: Transaction = await queryInterface.sequelize.transaction();

    try {
      await queryInterface.dropTable('ba_two_factor', { transaction: t });
      await queryInterface.removeColumn('ba_user', 'twoFactorEnabled', { transaction: t });

      await t.commit();
    } catch (err) {
      await t.rollback();
      throw err;
    }
  },
};
