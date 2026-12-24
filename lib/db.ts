import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { getActiveTenantTx } from "@/lib/security/tenant-als";
import { getPoolDiagnostics, type PoolDiagnostics } from "@/lib/db/pool-diagnostics";

declare global {
  // eslint-disable-next-line no-var
  var prisma: (PrismaClient & BiometricPrismaModels) | undefined;
  // eslint-disable-next-line no-var
  var prismaSchemaVersion: string | undefined;
  // eslint-disable-next-line no-var
  var pgPool: Pool | undefined;
}

const PRISMA_SCHEMA_VERSION = "2026-12-22-periodNumber";

function createRootDb(): PrismaClient & BiometricPrismaModels {
  if (global.prisma && global.prismaSchemaVersion === PRISMA_SCHEMA_VERSION) {
    return global.prisma;
  }

  const connectionString =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.POSTGRES_URL ||
    process.env.SUPABASE_DATABASE_URL;

  if (!connectionString?.trim()) {
    throw new Error("Configuration error: DATABASE_URL is required to initialize Prisma.");
  }

  const isLocalhost = connectionString.includes("localhost") || connectionString.includes("127.0.0.1");
  const isTransactionPooler =
    connectionString.includes(":6543") || connectionString.includes("pgbouncer=true");
  const defaultPoolMax = isLocalhost || isTransactionPooler ? 10 : 3;

  // Safe connection pool configuration:
  // - Honors DB_POOL_MAX when explicitly configured
  // - Uses 10 for localhost / Supabase transaction pooler (:6543), 3 for session mode (pool_size: 15)
  // - connectionTimeoutMillis: 20000ms (queues concurrent requests cleanly instead of failing)
  // - idleTimeoutMillis: 8000ms (reclaims idle connections quickly to prevent EMAXCONNSESSION)
  // - allowExitOnIdle: true (allows clean process exit on idle)
  const pool =
    global.pgPool ||
    new Pool({
      connectionString,
      ssl: isLocalhost ? false : { rejectUnauthorized: false },
      max: process.env.DB_POOL_MAX ? parseInt(process.env.DB_POOL_MAX, 10) : defaultPoolMax,
      connectionTimeoutMillis: 20000,
      query_timeout: 25000,
      idleTimeoutMillis: 8000,
      allowExitOnIdle: true,
    });

  if (!global.pgPool) {
    pool.on("error", (err: Error) => {
      console.warn("[db] Idle pg pool error:", err?.message || err);
    });
    global.pgPool = pool;
  }

  const adapter = new PrismaPg(pool);
  const client = new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  }) as PrismaClient & BiometricPrismaModels;

  global.prisma = client;
  global.prismaSchemaVersion = PRISMA_SCHEMA_VERSION;
  return client;
}

export interface BiometricPrismaModels {
  biometricDevice: any;
  studentBiometricCredential: any;
  biometricEventReceipt: any;
  biometricUnknownScan: any;
}

export function getRootPrismaClient(): PrismaClient & BiometricPrismaModels {
  return createRootDb();
}

export function getRootDbPoolStats(): PoolDiagnostics | null {
  return getPoolDiagnostics(global.pgPool);
}

const ROOT_ONLY_PROPS = new Set<string | symbol>([
  "$connect",
  "$disconnect",
  "$on",
  "$extends",
]);

/**
 * Non-breaking ALS-aware proxy:
 * - Initializes the root Prisma client lazily on first DB access so module imports in unit tests do not require DATABASE_URL.
 * - When no verified tenant ALS transaction is active, behaves identically to `rootDb`.
 * - When an active tenant ALS transaction exists, routes model operations, `$queryRaw`, `$executeRaw`,
 *   and `$transaction` through that single active transaction connection.
 */
export const db = new Proxy({} as PrismaClient & BiometricPrismaModels, {
  get(_target, prop) {
    const activeTx = getActiveTenantTx();
    if (!activeTx || ROOT_ONLY_PROPS.has(prop)) {
      const rootDb = getRootPrismaClient();
      const val = Reflect.get(rootDb, prop, rootDb);
      return typeof val === "function" ? val.bind(rootDb) : val;
    }

    if (prop === "$transaction") {
      return async (arg: any, _options?: any) => {
        if (typeof arg === "function") {
          return arg(activeTx);
        }
        if (Array.isArray(arg)) {
          const results: any[] = [];
          for (const op of arg) {
            results.push(await op);
          }
          return results;
        }
        throw new TypeError("Unsupported $transaction argument inside active tenant context.");
      };
    }

    const txVal = activeTx[prop];
    return typeof txVal === "function" ? txVal.bind(activeTx) : txVal;
  },
}) as PrismaClient & BiometricPrismaModels;

export default db;
