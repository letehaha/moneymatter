import { QueryInterface, QueryTypes } from 'sequelize';

/**
 * Drops any pre-existing INVALID index left behind by an aborted CONCURRENTLY build before
 * creating it, so retries never silently skip rebuilding an unusable index.
 */
const createIndexConcurrently = async ({
  queryInterface,
  name,
  sql,
}: {
  queryInterface: QueryInterface;
  name: string;
  sql: string;
}): Promise<void> => {
  const existing = await queryInterface.sequelize.query<{ indisvalid: boolean }>(
    `SELECT i.indisvalid
     FROM pg_class c
     JOIN pg_index i ON i.indexrelid = c.oid
     WHERE c.relname = :name AND c.relnamespace = 'public'::regnamespace`,
    { replacements: { name }, type: QueryTypes.SELECT },
  );
  if (existing.length > 0 && !existing[0]!.indisvalid) {
    await queryInterface.sequelize.query(`DROP INDEX CONCURRENTLY IF EXISTS "${name}";`);
  }
  await queryInterface.sequelize.query(sql);
};

const INDEXES: { name: string; sql: string }[] = [
  {
    name: 'exchange_rates_base_quote_date_rate_idx',
    sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "exchange_rates_base_quote_date_rate_idx"
          ON "ExchangeRates" ("baseCode", "quoteCode", "date") INCLUDE ("rate");`,
  },
  {
    name: 'portfolio_transfers_from_portfolio_id_idx',
    sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "portfolio_transfers_from_portfolio_id_idx"
          ON "PortfolioTransfers" ("fromPortfolioId")
          WHERE "fromPortfolioId" IS NOT NULL;`,
  },
  {
    name: 'portfolio_transfers_to_portfolio_id_idx',
    sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "portfolio_transfers_to_portfolio_id_idx"
          ON "PortfolioTransfers" ("toPortfolioId")
          WHERE "toPortfolioId" IS NOT NULL;`,
  },
];

/**
 * Lookup indexes for the balance-history and net-worth reports, built CONCURRENTLY outside a
 * transaction block so live writes are never blocked:
 * - ExchangeRates(baseCode, quoteCode, date) INCLUDE (rate) lets the per-currency rate range and
 *   the top-1 anchor probes run as Index-Only Scans. Rows of one currency sit a day apart in the
 *   heap, so the primary key alone costs a heap page per rate.
 * - PortfolioTransfers(fromPortfolioId) / (toPortfolioId) index the two portfolio foreign keys,
 *   which the cash replay filters on and every Portfolios delete checks.
 */
module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    for (const { name, sql } of INDEXES) {
      await createIndexConcurrently({ queryInterface, name, sql });
    }
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    for (const { name } of INDEXES) {
      await queryInterface.sequelize.query(`DROP INDEX CONCURRENTLY IF EXISTS "${name}";`);
    }
  },
};
