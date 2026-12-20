import { QueryInterface } from 'sequelize';

// Both legs of a transfer between accounts of one owner carry the same flag, so a leg whose partner
// is excluded becomes excluded too. Trashed legs are included: a restore brings them back as they are.
const syncExcludeFromStatsSql = `
  UPDATE "Transactions" t
  SET "excludeFromStats" = true
  FROM "Transactions" partner
  JOIN "Accounts" partner_account ON partner_account."id" = partner."accountId"
  JOIN "Accounts" own_account ON own_account."userId" = partner_account."userId"
  WHERE partner."transferId" = t."transferId"
    AND own_account."id" = t."accountId"
    AND t."excludeFromStats" = false
    AND partner."excludeFromStats" = true;
`;

module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.query(syncExcludeFromStatsSql);
  },

  // Not reversible: the updated legs are indistinguishable from legs the user excluded.
  down: async (): Promise<void> => {},
};
