import { DataTypes, QueryInterface } from 'sequelize';

const PROVIDER_SYMBOL_INDEX = 'securities_provider_name_provider_symbol_unique_idx';
const OWNER_SYMBOL_INDEX = 'securities_owner_user_id_symbol_unique_idx';
const OWNER_CHECK = 'securities_custom_owner_check';

const LOGO_COLUMNS = {
  logoDomain: DataTypes.STRING(253),
  logoInitials: DataTypes.STRING(16),
  logoColor: DataTypes.STRING(7),
  logoIcon: DataTypes.STRING(64),
  logoImageId: DataTypes.UUID,
};

/**
 * Securities are a catalog shared by every user. `ownerUserId` marks a security a user defined,
 * so provider symbols stay unique within the catalog and custom tickers stay unique per owner.
 * `down` deletes custom securities with their holdings and trades, but leaves portfolio cash as
 * those trades left it.
 */
module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        'Securities',
        'ownerUserId',
        {
          type: DataTypes.INTEGER,
          allowNull: true,
          references: { model: 'Users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        { transaction },
      );
      for (const [column, type] of Object.entries(LOGO_COLUMNS)) {
        await queryInterface.addColumn('Securities', column, { type, allowNull: true }, { transaction });
      }
      await queryInterface.sequelize.query(
        `
        ALTER TABLE "Securities" ADD CONSTRAINT "${OWNER_CHECK}"
          CHECK (("providerName" = 'custom') = ("ownerUserId" IS NOT NULL));
        DROP INDEX "${PROVIDER_SYMBOL_INDEX}";
        CREATE UNIQUE INDEX "${PROVIDER_SYMBOL_INDEX}"
          ON "Securities" ("providerName", "providerSymbol") WHERE "ownerUserId" IS NULL;
        CREATE UNIQUE INDEX "${OWNER_SYMBOL_INDEX}"
          ON "Securities" ("ownerUserId", "symbol") WHERE "ownerUserId" IS NOT NULL;
        `,
        { transaction },
      );
    });
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        DELETE FROM "Securities" WHERE "ownerUserId" IS NOT NULL;
        DROP INDEX "${OWNER_SYMBOL_INDEX}";
        DROP INDEX "${PROVIDER_SYMBOL_INDEX}";
        CREATE UNIQUE INDEX "${PROVIDER_SYMBOL_INDEX}" ON "Securities" ("providerName", "providerSymbol");
        ALTER TABLE "Securities" DROP CONSTRAINT "${OWNER_CHECK}";
        `,
        { transaction },
      );
      for (const column of [...Object.keys(LOGO_COLUMNS), 'ownerUserId']) {
        await queryInterface.removeColumn('Securities', column, { transaction });
      }
    });
  },
};
