import { QueryInterface } from 'sequelize';

/**
 * `SecurityDailyCloses` holds each security's last `SecurityPricings` close per UTC day, so stats
 * read one row per day instead of every intraday crypto row. Triggers keep it in sync because
 * `SecurityPricings` is written from many app paths and directly by test fixtures; a rollup
 * maintained in app code would drift.
 */
module.exports = {
  up: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        CREATE TABLE "SecurityDailyCloses" (
          "securityId" UUID NOT NULL REFERENCES "Securities"("id") ON DELETE CASCADE ON UPDATE CASCADE,
          "day" DATE NOT NULL,
          "latestDate" TIMESTAMPTZ NOT NULL,
          "priceClose" DECIMAL(20, 10) NOT NULL,
          PRIMARY KEY ("securityId", "day")
        );

        CREATE FUNCTION security_daily_closes_sync_row() RETURNS trigger
        LANGUAGE plpgsql AS $$
        DECLARE
          old_day DATE;
        BEGIN
          IF TG_OP IN ('UPDATE', 'DELETE') THEN
            old_day := (OLD."date" AT TIME ZONE 'UTC')::date;
            IF TG_OP = 'DELETE'
              OR NEW."securityId" <> OLD."securityId"
              OR (NEW."date" AT TIME ZONE 'UTC')::date <> old_day
              OR NEW."date" < OLD."date"
            THEN
              DELETE FROM "SecurityDailyCloses" WHERE "securityId" = OLD."securityId" AND "day" = old_day;
              INSERT INTO "SecurityDailyCloses" ("securityId", "day", "latestDate", "priceClose")
              SELECT "securityId", old_day, "date", "priceClose"
                FROM "SecurityPricings"
               WHERE "securityId" = OLD."securityId"
                 AND "date" >= old_day::timestamp AT TIME ZONE 'UTC'
                 AND "date" < (old_day + 1)::timestamp AT TIME ZONE 'UTC'
               ORDER BY "date" DESC
               LIMIT 1;
            END IF;
          END IF;

          IF TG_OP IN ('INSERT', 'UPDATE') THEN
            INSERT INTO "SecurityDailyCloses" ("securityId", "day", "latestDate", "priceClose")
            VALUES (NEW."securityId", (NEW."date" AT TIME ZONE 'UTC')::date, NEW."date", NEW."priceClose")
            ON CONFLICT ("securityId", "day") DO UPDATE
              SET "latestDate" = EXCLUDED."latestDate", "priceClose" = EXCLUDED."priceClose"
              WHERE EXCLUDED."latestDate" >= "SecurityDailyCloses"."latestDate";
          END IF;

          RETURN NULL;
        END;
        $$;

        -- TRUNCATE here would fail when both tables are in one TRUNCATE statement.
        CREATE FUNCTION security_daily_closes_sync_truncate() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
          DELETE FROM "SecurityDailyCloses";
          RETURN NULL;
        END;
        $$;

        CREATE TRIGGER security_daily_closes_sync_row
        AFTER INSERT OR UPDATE OR DELETE ON "SecurityPricings"
        FOR EACH ROW EXECUTE FUNCTION security_daily_closes_sync_row();

        CREATE TRIGGER security_daily_closes_sync_truncate
        AFTER TRUNCATE ON "SecurityPricings"
        FOR EACH STATEMENT EXECUTE FUNCTION security_daily_closes_sync_truncate();

        INSERT INTO "SecurityDailyCloses" ("securityId", "day", "latestDate", "priceClose")
        SELECT DISTINCT ON ("securityId", ("date" AT TIME ZONE 'UTC')::date)
               "securityId", ("date" AT TIME ZONE 'UTC')::date, "date", "priceClose"
          FROM "SecurityPricings"
         ORDER BY "securityId", ("date" AT TIME ZONE 'UTC')::date, "date" DESC;

        ANALYZE "SecurityDailyCloses";
        `,
        { transaction },
      );
    });
  },

  down: async (queryInterface: QueryInterface): Promise<void> => {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(
        `
        DROP TRIGGER IF EXISTS security_daily_closes_sync_truncate ON "SecurityPricings";
        DROP TRIGGER IF EXISTS security_daily_closes_sync_row ON "SecurityPricings";
        DROP FUNCTION IF EXISTS security_daily_closes_sync_truncate();
        DROP FUNCTION IF EXISTS security_daily_closes_sync_row();
        DROP TABLE IF EXISTS "SecurityDailyCloses";
        `,
        { transaction },
      );
    });
  },
};
