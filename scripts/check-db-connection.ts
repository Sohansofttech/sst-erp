import "dotenv/config";
import { Pool } from "pg";
import { abortIfNotLocalTestDb } from "../prisma/seed";

export async function checkLocalTestDbConnection(
  connectionString: string | undefined = process.env.DATABASE_URL
): Promise<void> {
  if (!connectionString?.trim()) {
    throw new Error("Configuration error: DATABASE_URL is required for local test database check.");
  }

  const prevUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = connectionString;
  try {
    abortIfNotLocalTestDb();
  } finally {
    if (prevUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = prevUrl;
    }
  }

  const pool = new Pool({
    connectionString,
    ssl: false,
    connectionTimeoutMillis: 5000,
    max: 1,
  });

  try {
    const result = await pool.query<{
      database: string;
      role: string;
      application_table_count: number;
      migration_table_exists: boolean;
    }>(`SELECT
        current_database() AS database,
        current_user AS role,
        count(*) FILTER (WHERE tablename <> '_prisma_migrations')::int AS application_table_count,
        coalesce(bool_or(tablename = '_prisma_migrations'), false) AS migration_table_exists
      FROM pg_catalog.pg_tables
      WHERE schemaname = 'public'`);
    const identity = result.rows[0];
    if (
      identity?.database !== "sst_erp_test" ||
      identity.role !== "sst_erp_test_user"
    ) {
      throw new Error("Connection did not resolve to the dedicated local test database role.");
    }
    console.log(
      `Local test database connection verified (${identity.database} as ${identity.role} on 127.0.0.1:5434).`
    );
    let appliedMigrations = 0;
    let failedMigrations: string[] = [];
    if (identity.migration_table_exists) {
      const history = await pool.query<{
        migration_name: string;
        finished_at: Date | null;
        rolled_back_at: Date | null;
      }>(`SELECT migration_name, finished_at, rolled_back_at
          FROM public."_prisma_migrations"
          ORDER BY started_at, migration_name`);
      appliedMigrations = history.rows.filter((row) => row.finished_at).length;
      failedMigrations = history.rows
        .filter((row) => !row.finished_at && !row.rolled_back_at)
        .map((row) => row.migration_name);
    }
    console.log(
      `Schema inspection: ${identity.application_table_count} application tables; ` +
      `${appliedMigrations} finished migration records; ` +
      `${failedMigrations.length} unresolved migration failures.`
    );
    if (failedMigrations.length) {
      console.log(`Unresolved migrations: ${failedMigrations.join(", ")}`);
    }
  } finally {
    await pool.end();
  }
}

const isMainScript = Boolean(
  typeof require !== "undefined" && require.main === module
    ? true
    : process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/check-db-connection.ts")
);

if (isMainScript) {
  checkLocalTestDbConnection().catch((err) => {
    console.error("[check-db-connection] Failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
