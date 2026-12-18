import { QueryInterface } from 'sequelize';

/**
 * Drops `externalData.bankConnection.linkingStrategy`: every link wrote `forward-only`, so the
 * link day comes from `linkedAt` alone.
 */
module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.query(`
      UPDATE "Accounts"
      SET "externalData" = "externalData" #- '{bankConnection,linkingStrategy}'
      WHERE "externalData"->'bankConnection' ? 'linkingStrategy';
    `);
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.query(`
      UPDATE "Accounts"
      SET "externalData" = jsonb_set("externalData", '{bankConnection,linkingStrategy}', '"forward-only"')
      WHERE jsonb_typeof("externalData"->'bankConnection') = 'object';
    `);
  },
};
