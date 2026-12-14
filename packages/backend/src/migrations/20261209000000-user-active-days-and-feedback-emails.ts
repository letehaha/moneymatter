import { QueryInterface } from 'sequelize';

module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `CREATE TABLE "UserActiveDays" (
           "userId" INTEGER NOT NULL REFERENCES "Users"("id") ON DELETE CASCADE,
           "date" DATE NOT NULL,
           PRIMARY KEY ("userId", "date")
         );`,
        { transaction },
      );

      await queryInterface.sequelize.query(
        `CREATE TABLE "UserFeedbackEmails" (
           "userId" INTEGER PRIMARY KEY REFERENCES "Users"("id") ON DELETE CASCADE,
           "type" VARCHAR(20) NOT NULL,
           "sentAt" TIMESTAMPTZ NULL,
           "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
         );`,
        { transaction },
      );
    });
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`DROP TABLE IF EXISTS "UserFeedbackEmails";`, { transaction });
      await queryInterface.sequelize.query(`DROP TABLE IF EXISTS "UserActiveDays";`, { transaction });
    });
  },
};
