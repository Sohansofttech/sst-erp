const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const dotenv = require("dotenv");

const commands = {
  check: "scripts/check-db-connection.ts",
  seed: "prisma/seed.ts",
  "migrate-status": "prisma/migrate-status",
  "migrate-deploy": "prisma/migrate-deploy",
};
const command = process.argv[2];
const target = commands[command];
if (!target) {
  console.error("Use only the approved local test commands: check or seed.");
  process.exit(2);
}

const envPath = path.resolve(process.cwd(), ".env.test");
if (!fs.existsSync(envPath)) {
  console.error("Local test command stopped: .env.test is required; no fallback env files are used.");
  process.exit(1);
}

const testEnv = dotenv.parse(fs.readFileSync(envPath));
const urlNames = [
  "DATABASE_URL",
  "DIRECT_MIGRATION_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL",
  "SUPABASE_DATABASE_URL",
  "AUTH_DATABASE_URL",
  "SUPER_ADMIN_DATABASE_URL",
  "WORKER_DATABASE_URL",
  "DIRECT_MIGRATION_URL",
];
const primaryUrl = testEnv.DATABASE_URL;
if (!primaryUrl) {
  console.error("Local test command stopped: DATABASE_URL is required in .env.test.");
  process.exit(1);
}

function isAllowedUrl(value) {
  try {
    const url = new URL(value);
    return ["localhost", "127.0.0.1", "::1"].includes(url.hostname.toLowerCase()) &&
      url.port === "5434" && url.pathname.replace(/^\/+/, "") === "sst_erp_test";
  } catch {
    return false;
  }
}

if (!isAllowedUrl(primaryUrl)) {
  console.error("Local test command stopped: DATABASE_URL must target sst_erp_test on 127.0.0.1:5434.");
  process.exit(1);
}

for (const name of urlNames) {
  const value = testEnv[name] || primaryUrl;
  if (!isAllowedUrl(value)) {
    console.error(`Local test command stopped: ${name} must target the disposable local test database.`);
    process.exit(1);
  }
  process.env[name] = value;
}

for (const [name, value] of Object.entries(testEnv)) {
  if (!urlNames.includes(name)) process.env[name] = value;
}
process.env.NODE_ENV = "test";
process.env.DOTENV_CONFIG_PATH = envPath;

const isPrismaCommand = command.startsWith("migrate-");
const childArgs = isPrismaCommand
  ? [
      "node_modules/prisma/build/index.js",
      "migrate",
      command === "migrate-status" ? "status" : "deploy",
      "--config",
      "prisma.local-test.config.ts",
    ]
  : ["--conditions=react-server", "--import", "tsx", target];
const result = spawnSync(
  process.execPath,
  childArgs,
  { cwd: process.cwd(), env: process.env, stdio: "inherit" },
);
if (result.error) {
  console.error("Local test command could not start.");
  process.exit(1);
}
process.exit(result.status ?? 1);
