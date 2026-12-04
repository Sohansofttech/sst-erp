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
    await pool.query("SELECT 1");
    console.log("Local test database connection verified (erp_sst_test on 127.0.0.1:5434).");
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
