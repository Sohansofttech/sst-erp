const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const dotenv = require("dotenv");

const envPath = path.resolve(process.cwd(), ".env.test");
if (!fs.existsSync(envPath)) {
  console.error("Test suite stopped: .env.test is required; no other environment file will be used.");
  process.exit(1);
}

const testEnv = dotenv.parse(fs.readFileSync(envPath));
const databaseEnvNames = [
  "DATABASE_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL",
  "SUPABASE_DATABASE_URL",
  "AUTH_DATABASE_URL",
  "SUPER_ADMIN_DATABASE_URL",
  "WORKER_DATABASE_URL",
  "DIRECT_MIGRATION_URL",
];
const testDatabaseUrl = databaseEnvNames.map((name) => testEnv[name]).find(Boolean);
if (!testDatabaseUrl) {
  console.error("Test suite stopped: .env.test must define a local database connection.");
  process.exit(1);
}

let testDatabaseHost;
try {
  testDatabaseHost = new URL(testDatabaseUrl).hostname.replace(/^\[|\]$/g, "").toLowerCase();
} catch {
  console.error("Test suite stopped: the .env.test database connection is invalid.");
  process.exit(1);
}

if (!["localhost", "127.0.0.1", "::1"].includes(testDatabaseHost)) {
  console.error("Test suite stopped: database tests must use a local disposable database.");
  process.exit(1);
}

for (const name of databaseEnvNames) {
  const configuredUrl = testEnv[name] || testDatabaseUrl;
  try {
    const host = new URL(configuredUrl).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
      console.error(`Test suite stopped: ${name} must use the local disposable database.`);
      process.exit(1);
    }
  } catch {
    console.error(`Test suite stopped: ${name} in .env.test is invalid.`);
    process.exit(1);
  }
  process.env[name] = configuredUrl;
}

for (const [name, value] of Object.entries(testEnv)) {
  if (!databaseEnvNames.includes(name)) process.env[name] = value;
}

process.env.NODE_ENV = "test";
process.env.DOTENV_CONFIG_PATH = envPath;
const result = spawnSync(
  process.execPath,
  ["--conditions=react-server", "--import", "tsx", "tests/run-tests.ts"],
  { cwd: process.cwd(), env: process.env, stdio: "inherit" },
);

if (result.error) {
  console.error("Test suite could not start.");
  process.exit(1);
}
process.exit(result.status ?? 1);
