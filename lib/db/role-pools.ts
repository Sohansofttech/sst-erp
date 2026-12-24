import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool, type ClientBase } from "pg";
import { createHash } from "node:crypto";
import type { BiometricPrismaModels } from "@/lib/db";
import { wrapWithMapping } from "@/lib/prisma";
import { getPoolDiagnostics, type PoolDiagnostics } from "./pool-diagnostics";

export type RolePrismaClient = PrismaClient & BiometricPrismaModels;

export type PrivilegedDbRole = "AUTH" | "SUPER_ADMIN" | "WORKER";

export class DatabaseConfigurationError extends Error {
  readonly statusCode = 503;
  readonly role: PrivilegedDbRole;
  readonly envVar: string;

  constructor(role: PrivilegedDbRole, envVar: string) {
    super(
      `Database configuration error: ${envVar} is required for ${role} database access and cannot fall back to DATABASE_URL.`
    );
    this.name = "DatabaseConfigurationError";
    this.role = role;
    this.envVar = envVar;
  }
}

const ROLE_ENV_CONFIG: Record<PrivilegedDbRole, { envVar: string; defaultMax: number }> = {
  AUTH: { envVar: "AUTH_DATABASE_URL", defaultMax: 2 },
  SUPER_ADMIN: { envVar: "SUPER_ADMIN_DATABASE_URL", defaultMax: 2 },
  WORKER: { envVar: "WORKER_DATABASE_URL", defaultMax: 1 },
};

declare global {
  // eslint-disable-next-line no-var
  var rolePgPools: Partial<Record<PrivilegedDbRole, Pool>> | undefined;
  // eslint-disable-next-line no-var
  var rolePrismaClients: Partial<Record<PrivilegedDbRole, PrismaClient>> | undefined;
  // eslint-disable-next-line no-var
  var roleDbConfigFingerprints: Partial<Record<PrivilegedDbRole, string>> | undefined;
}

export type RoleDatabaseConfigSource = "AUTH_DATABASE_URL" | "SUPER_ADMIN_DATABASE_URL" | "WORKER_DATABASE_URL" | "DATABASE_URL" | null;

export function getRoleDatabaseConfigSource(
  role: PrivilegedDbRole,
  env: Readonly<Record<string, string | undefined>> = process.env,
): RoleDatabaseConfigSource {
  if (env[ROLE_ENV_CONFIG[role].envVar]?.trim()) return ROLE_ENV_CONFIG[role].envVar as RoleDatabaseConfigSource;
  return null;
}

function resolveRoleUrl(role: PrivilegedDbRole): { url: string | undefined; shared: boolean } {
  const dedicated = process.env[ROLE_ENV_CONFIG[role].envVar]?.trim();
  return { url: dedicated, shared: false };
}

function getConnectionString(role: PrivilegedDbRole): string {
  const { url } = resolveRoleUrl(role);
  if (!url) {
    throw new DatabaseConfigurationError(role, ROLE_ENV_CONFIG[role].envVar);
  }
  return url;
}

export type SafeDatabaseConnectionDiagnostics = {
  selectedVariable: RoleDatabaseConfigSource;
  host: string | null;
  port: number | null;
  database: string | null;
  usernameFormat: "supabase-pooler-qualified" | "supabase-pooler-unqualified" | "direct-or-custom" | "unavailable" | "invalid-url";
  poolerMode: "transaction" | "session" | "direct-or-custom" | "unknown" | "unavailable" | "invalid-url";
  pgbouncerParameter: "enabled" | "disabled" | "unavailable" | "invalid-url";
  urlSslMode: string | null;
  sslConfiguration: "disabled-local" | "tls-certificate-verification-disabled" | "unavailable" | "invalid-url";
  cachedPrismaClient: boolean;
  errorCode: string | null;
};

function safeErrorCode(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("code" in error) || typeof error.code !== "string") return null;
  return /^[A-Z][A-Z0-9_-]{0,23}$/.test(error.code) ? error.code : "OTHER";
}

/** Exposes endpoint metadata only. It never returns the URL or username. */
export function getSafeDatabaseConnectionDiagnostics(
  role: PrivilegedDbRole,
  env: Readonly<Record<string, string | undefined>> = process.env,
  error?: unknown,
): SafeDatabaseConnectionDiagnostics {
  const selectedVariable = getRoleDatabaseConfigSource(role, env);
  const rawUrl = selectedVariable ? env[selectedVariable]?.trim() : undefined;
  const cachedPrismaClient = Boolean(global.rolePrismaClients?.[role]);
  if (!rawUrl) {
    return { selectedVariable, host: null, port: null, database: null, usernameFormat: "unavailable", poolerMode: "unavailable", pgbouncerParameter: "unavailable", urlSslMode: null, sslConfiguration: "unavailable", cachedPrismaClient, errorCode: safeErrorCode(error) };
  }
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname;
    const local = host === "localhost" || host === "127.0.0.1" || host === "::1";
    const pooler = host.endsWith(".pooler.supabase.com");
    let decodedUsername = "";
    try { decodedUsername = decodeURIComponent(parsed.username); } catch { decodedUsername = ""; }
    const qualified = decodedUsername.includes(".") && decodedUsername.split(".").at(-1)?.length === 20;
    return {
      selectedVariable,
      host,
      port: parsed.port ? Number(parsed.port) : 5432,
      database: decodeURIComponent(parsed.pathname.replace(/^\//, "")) || null,
      usernameFormat: pooler ? (qualified ? "supabase-pooler-qualified" : "supabase-pooler-unqualified") : "direct-or-custom",
      poolerMode: pooler ? (parsed.port === "6543" ? "transaction" : parsed.port === "5432" ? "session" : "unknown") : "direct-or-custom",
      pgbouncerParameter: parsed.searchParams.get("pgbouncer")?.toLowerCase() === "true" ? "enabled" : "disabled",
      urlSslMode: ["disable", "allow", "prefer", "require", "verify-ca", "verify-full"].includes(parsed.searchParams.get("sslmode") ?? "") ? parsed.searchParams.get("sslmode") : null,
      sslConfiguration: local ? "disabled-local" : "tls-certificate-verification-disabled",
      cachedPrismaClient,
      errorCode: safeErrorCode(error),
    };
  } catch {
    return { selectedVariable, host: null, port: null, database: null, usernameFormat: "invalid-url", poolerMode: "invalid-url", pgbouncerParameter: "invalid-url", urlSslMode: null, sslConfiguration: "invalid-url", cachedPrismaClient, errorCode: safeErrorCode(error) };
  }
}

export function hasRoleDatabaseConfig(role: PrivilegedDbRole): boolean {
  return Boolean(resolveRoleUrl(role).url);
}

export function getRolePoolStats(role: PrivilegedDbRole): PoolDiagnostics | null {
  return getPoolDiagnostics(global.rolePgPools?.[role]);
}

async function prepareSuperAdminConnection(client: ClientBase, shared: boolean) {
  if (!shared) {
    await client.query("SET ROLE erp_super_admin");
    return;
  }
  const { rows } = await client.query(
    `select r.rolsuper or r.rolbypassrls as bypass, pg_has_role(current_user, 'erp_super_admin', 'USAGE') as can_set
       from pg_roles r where r.rolname = current_user`
  );
  if (rows[0]?.can_set) {
    await client.query("SET ROLE erp_super_admin");
  } else if (!rows[0]?.bypass) {
    throw new Error(
      "DATABASE_URL role lacks Super Admin privileges (needs erp_super_admin membership or BYPASSRLS)."
    );
  }
}

export function getRoleDb(role: PrivilegedDbRole): RolePrismaClient {
  const connectionString = getConnectionString(role);
  const { defaultMax } = ROLE_ENV_CONFIG[role];

  if (!global.roleDbConfigFingerprints) global.roleDbConfigFingerprints = {};
  const currentFingerprint = createHash("sha256").update(connectionString).digest("hex");
  const existingClient = global.rolePrismaClients?.[role];
  const previousFingerprint = global.roleDbConfigFingerprints[role];
  if (existingClient && (!previousFingerprint || previousFingerprint !== currentFingerprint)) {
    throw new Error(`Database configuration for ${role} cannot be verified against its cached Prisma client. Restart the server to use the selected ${getRoleDatabaseConfigSource(role) ?? ROLE_ENV_CONFIG[role].envVar}.`);
  }

  if (!global.rolePgPools) global.rolePgPools = {};
  if (!global.rolePrismaClients) global.rolePrismaClients = {};

  let client = global.rolePrismaClients[role];
  if (!client) {
    const isLocalhost =
      connectionString.includes("localhost") || connectionString.includes("127.0.0.1");
    const isTransactionPooler =
      connectionString.includes(":6543") || connectionString.includes("pgbouncer=true");
    const effectiveMax = isLocalhost || isTransactionPooler ? defaultMax : 1;

    const pool =
      global.rolePgPools[role] ||
      new Pool({
        connectionString,
        ssl: isLocalhost ? false : { rejectUnauthorized: false },
        max: effectiveMax,
        connectionTimeoutMillis: 20000,
        query_timeout: 25000,
        idleTimeoutMillis: 8000,
        allowExitOnIdle: true,
        ...(role === "SUPER_ADMIN"
          ? { onConnect: async (client: ClientBase) => {
              try {
                await prepareSuperAdminConnection(client, resolveRoleUrl(role).shared);
              } catch (error) {
                console.error(`[db:${role}] Connection role setup failed`, getSafeDatabaseConnectionDiagnostics(role, process.env, error));
                throw error;
              }
            } }
          : {}),
      });

    if (!global.rolePgPools[role]) {
      pool.on("error", (error: Error) => {
        console.warn(`[db:${role}] Idle pg pool error`, getSafeDatabaseConnectionDiagnostics(role, process.env, error));
      });
      global.rolePgPools[role] = pool;
    }

    const adapter = new PrismaPg(pool);
    client = new PrismaClient({
      adapter,
      log: role === "SUPER_ADMIN" ? [] : process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
    global.rolePrismaClients[role] = client;
    global.roleDbConfigFingerprints[role] = currentFingerprint;
  }

  return wrapWithMapping(client);
}

/**
 * Lazy proxy that avoids throwing during Next.js static build/import,
 * while strictly failing closed with DatabaseConfigurationError at query time
 * if the privileged role's env var is missing (never falling back to DATABASE_URL).
 */
export function createLazyRoleDbProxy(role: PrivilegedDbRole): RolePrismaClient {
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "then") return undefined;
        const client = getRoleDb(role) as any;
        const value = client[prop];
        return typeof value === "function" ? value.bind(client) : value;
      },
    }
  ) as RolePrismaClient;
}
