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

/**
 * Covering and partial lookup indexes for the stats transaction engine, built CONCURRENTLY
 * outside a transaction block so live writes are never blocked:
 * - Transactions(id) partial index on excluded live rows speeds up the 4 NOT EXISTS probes in
 *   `excludeFromStatsSql`.
 * - RefundTransactions(originalTxId, refundTxId) partial covering index replaces the single-column
 *   `originalTxId` index so sibling/original refund probes run as Index-Only Scans.
 * - TransactionTags(transactionId, tagId) replaces the single-column `transactionId` index so tag
 *   lookups by transaction run as Index-Only Scans while still indexing the FK.
 * - Drops `transaction_splits_transaction_id_idx`, which is a redundant leading prefix of the
 *   unique index `transaction_splits_tx_category_idx ("transactionId", "categoryId")`.
 */
module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await createIndexConcurrently({
      queryInterface,
      name: 'transactions_excluded_live_id_idx',
      sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "transactions_excluded_live_id_idx"
            ON "Transactions" ("id")
            WHERE "excludeFromStats" = true AND "deletedAt" IS NULL;`,
    });

    await createIndexConcurrently({
      queryInterface,
      name: 'refund_transactions_original_refund_idx',
      sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "refund_transactions_original_refund_idx"
            ON "RefundTransactions" ("originalTxId", "refundTxId")
            WHERE "originalTxId" IS NOT NULL;`,
    });
    await queryInterface.sequelize.query(`DROP INDEX CONCURRENTLY IF EXISTS "refund_transactions_original_tx_id_idx";`);

    await createIndexConcurrently({
      queryInterface,
      name: 'transaction_tags_transaction_id_tag_id_idx',
      sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "transaction_tags_transaction_id_tag_id_idx"
            ON "TransactionTags" ("transactionId", "tagId");`,
    });
    await queryInterface.sequelize.query(`DROP INDEX CONCURRENTLY IF EXISTS "transaction_tags_transaction_id_idx";`);

    await queryInterface.sequelize.query(`DROP INDEX CONCURRENTLY IF EXISTS "transaction_splits_transaction_id_idx";`);
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    await createIndexConcurrently({
      queryInterface,
      name: 'transaction_splits_transaction_id_idx',
      sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "transaction_splits_transaction_id_idx"
            ON "TransactionSplits" ("transactionId");`,
    });

    await createIndexConcurrently({
      queryInterface,
      name: 'transaction_tags_transaction_id_idx',
      sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "transaction_tags_transaction_id_idx"
            ON "TransactionTags" ("transactionId");`,
    });
    await queryInterface.sequelize.query(
      `DROP INDEX CONCURRENTLY IF EXISTS "transaction_tags_transaction_id_tag_id_idx";`,
    );

    await createIndexConcurrently({
      queryInterface,
      name: 'refund_transactions_original_tx_id_idx',
      sql: `CREATE INDEX CONCURRENTLY IF NOT EXISTS "refund_transactions_original_tx_id_idx"
            ON "RefundTransactions" ("originalTxId");`,
    });
    await queryInterface.sequelize.query(
      `DROP INDEX CONCURRENTLY IF EXISTS "refund_transactions_original_refund_idx";`,
    );

    await queryInterface.sequelize.query(`DROP INDEX CONCURRENTLY IF EXISTS "transactions_excluded_live_id_idx";`);
  },
};
