import { QueryInterface } from 'sequelize';

/**
 * Marks the feature tour closed for users who finished the onboarding setup before the tour existed,
 * so only users completing the setup from now on see it.
 */
module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.query(
      `UPDATE "UserSettings"
          SET "settings" = jsonb_set("settings", '{onboarding,featureTourClosedAt}', to_jsonb(CAST(:closedAt AS text)))
        WHERE "settings"->'onboarding' ? 'setup'
          AND NOT ("settings"->'onboarding' ? 'featureTourClosedAt');`,
      { replacements: { closedAt: new Date().toISOString() } },
    );
  },

  down: async (): Promise<void> => {},
};
