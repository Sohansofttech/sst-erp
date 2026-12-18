import crypto from "crypto";
import db from "@/lib/db";
import { setBoundedMap } from "@/lib/cache/bounded-cache";

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds?: number;
  reason?: "ACCOUNT" | "IP" | "DATABASE_UNAVAILABLE";
}

const DEFAULT_ACCOUNT_MAX_FAILURES = 5;
const DEFAULT_IP_MAX_FAILURES = 20;
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes lockout

async function resolveRateLimitThresholds(): Promise<{
  accountMaxFailures: number;
  ipMaxFailures: number;
  lockoutMs: number;
}> {
  try {
    const mod = await import("@/lib/security/password-policy");
    const policy = await mod.getSecurityPasswordPolicy();
    return {
      accountMaxFailures: Math.max(3, Number(policy.maxFailedLoginAttempts) || DEFAULT_ACCOUNT_MAX_FAILURES),
      ipMaxFailures: Math.max(10, Number(policy.ipRateLimitMaxAttempts) || DEFAULT_IP_MAX_FAILURES),
      lockoutMs: Math.max(5, Number(policy.lockoutDurationMinutes) || 15) * 60 * 1000,
    };
  } catch {
    return {
      accountMaxFailures: DEFAULT_ACCOUNT_MAX_FAILURES,
      ipMaxFailures: DEFAULT_IP_MAX_FAILURES,
      lockoutMs: DEFAULT_LOCKOUT_MS,
    };
  }
}

// In-memory fallback map for multi-process or table-pending environments
interface MemoryBucket {
  count: number;
  windowStart: number;
  lockedUntil: number | null;
}
const memoryBuckets = new Map<string, MemoryBucket>();
const MAX_MEMORY_BUCKETS = 10_000;

function isMemoryBucketExpired(bucket: MemoryBucket, now: number): boolean {
  if (bucket.lockedUntil && now < bucket.lockedUntil) return false;
  return now - bucket.windowStart >= WINDOW_MS;
}

function normalizeIdentifierKey(identifier?: string | null, namespace?: string | null): string | null {
  if (!identifier) return null;
  const clean = identifier.trim().toLowerCase();
  if (!clean) return null;
  const base = `user:${clean}`;
  return namespace ? `${namespace}:${base}` : base;
}

function normalizeIpKey(ip?: string | null, namespace?: string | null): string | null {
  if (!ip) return null;
  const clean = ip.trim();
  if (!clean || clean.toLowerCase() === "unknown") return null;
  const base = `ip:${clean}`;
  return namespace ? `${namespace}:${base}` : base;
}

function checkMemoryBucket(
  key: string,
  maxFailures: number,
  lockoutMs: number,
  now: number
): { allowed: boolean; retryAfter?: number } {
  const bucket = memoryBuckets.get(key);
  if (!bucket) return { allowed: true };

  if (bucket.lockedUntil && now < bucket.lockedUntil) {
    const retryAfter = Math.ceil((bucket.lockedUntil - now) / 1000);
    return { allowed: false, retryAfter: Math.max(1, retryAfter) };
  }

  if (now - bucket.windowStart >= WINDOW_MS) {
    memoryBuckets.delete(key);
    return { allowed: true };
  }

  if (bucket.count >= maxFailures) {
    bucket.lockedUntil = now + lockoutMs;
    const retryAfter = Math.ceil(lockoutMs / 1000);
    return { allowed: false, retryAfter };
  }

  return { allowed: true };
}

function recordMemoryFailure(key: string, maxFailures: number, lockoutMs: number, now: number): void {
  const bucket = memoryBuckets.get(key) || { count: 0, windowStart: now, lockedUntil: null };
  if (now - bucket.windowStart >= WINDOW_MS) {
    bucket.count = 1;
    bucket.windowStart = now;
    bucket.lockedUntil = null;
  } else {
    bucket.count += 1;
    if (bucket.count >= maxFailures) {
      bucket.lockedUntil = now + lockoutMs;
    }
  }
  setBoundedMap(memoryBuckets, key, bucket, MAX_MEMORY_BUCKETS, isMemoryBucketExpired);
}

function resetMemoryBucket(key: string): void {
  memoryBuckets.delete(key);
}

/**
 * Evaluates whether a login attempt is permitted under account and IP rate limits.
 * Checks both database `LoginRateLimit` and in-memory cache fallback.
 */
export async function checkLoginRateLimit(params: {
  ip?: string | null;
  identifier?: string | null;
  failClosedOnDbError?: boolean;
  /** Optional namespace to isolate buckets (e.g. "forgot-password" keeps
   *  password-reset throttling independent from login throttling). */
  namespace?: string | null;
}): Promise<RateLimitCheckResult> {
  const now = Date.now();
  const thresholds = await resolveRateLimitThresholds();
  const accountKey = normalizeIdentifierKey(params.identifier, params.namespace);
  const ipKey = normalizeIpKey(params.ip, params.namespace);

  // 1. In-memory check
  if (accountKey) {
    const memCheck = checkMemoryBucket(accountKey, thresholds.accountMaxFailures, thresholds.lockoutMs, now);
    if (!memCheck.allowed) {
      return { allowed: false, retryAfterSeconds: memCheck.retryAfter, reason: "ACCOUNT" };
    }
  }
  if (ipKey) {
    const memCheck = checkMemoryBucket(ipKey, thresholds.ipMaxFailures, thresholds.lockoutMs, now);
    if (!memCheck.allowed) {
      return { allowed: false, retryAfterSeconds: memCheck.retryAfter, reason: "IP" };
    }
  }

  // 2. Database check (multi-instance shared state)
  const keysToCheck = [accountKey, ipKey].filter(Boolean) as string[];
  if (keysToCheck.length === 0) return { allowed: true };

  try {
    const dbPromise = db.loginRateLimit.findMany({
      where: { key: { in: keysToCheck } },
    });
    let timer: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Rate limiter DB query timed out")), 2500);
    });

    const records = await Promise.race([dbPromise, timeoutPromise]).finally(() => {
      if (timer) clearTimeout(timer);
    });

    for (const record of records) {
      const isAccount = record.key.startsWith("user:") || record.key.includes(":user:");
      const maxFailures = isAccount ? thresholds.accountMaxFailures : thresholds.ipMaxFailures;

      // Active lockout
      if (record.lockedUntil && record.lockedUntil.getTime() > now) {
        const retryAfterSeconds = Math.ceil((record.lockedUntil.getTime() - now) / 1000);
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, retryAfterSeconds),
          reason: isAccount ? "ACCOUNT" : "IP",
        };
      }

      // Check current window failures
      const windowAge = now - record.windowStart.getTime();
      if (windowAge < WINDOW_MS && record.failureCount >= maxFailures) {
        const lockedUntil = new Date(now + thresholds.lockoutMs);
        await db.loginRateLimit.update({
          where: { key: record.key },
          data: { lockedUntil },
        }).catch(() => undefined);

        return {
          allowed: false,
          retryAfterSeconds: Math.ceil(thresholds.lockoutMs / 1000),
          reason: isAccount ? "ACCOUNT" : "IP",
        };
      }
    }
  } catch (error: any) {
    if (params.failClosedOnDbError === true) {
      console.error("[RateLimiter] Database rate limit check failed (explicit fail-closed):", error);
      return {
        allowed: false,
        retryAfterSeconds: 60,
        reason: "DATABASE_UNAVAILABLE",
      };
    }

    // Graceful degradation: during database outages or connection pool exhaustion,
    // log a warning and rely on in-memory rate limiting to prevent authentication denial-of-service
    // while maintaining local brute-force throttling per instance.
    console.warn(
      `[RateLimiter] DB unavailable, falling back to local memory bucket protection: ${error?.message || error}`
    );
  }

  return { allowed: true };
}

/**
 * Records a failed login attempt for account and IP keys.
 */
export async function recordFailedLogin(params: {
  ip?: string | null;
  identifier?: string | null;
  namespace?: string | null;
}): Promise<void> {
  const now = Date.now();
  const nowDate = new Date(now);
  const thresholds = await resolveRateLimitThresholds();
  const accountKey = normalizeIdentifierKey(params.identifier, params.namespace);
  const ipKey = normalizeIpKey(params.ip, params.namespace);

  // Update memory
  if (accountKey) recordMemoryFailure(accountKey, thresholds.accountMaxFailures, thresholds.lockoutMs, now);
  if (ipKey) recordMemoryFailure(ipKey, thresholds.ipMaxFailures, thresholds.lockoutMs, now);

  // Update Database
  const updates = [
    { key: accountKey, max: thresholds.accountMaxFailures },
    { key: ipKey, max: thresholds.ipMaxFailures },
  ].filter((item): item is { key: string; max: number } => Boolean(item.key));

  for (const item of updates) {
    try {
      const windowCutoff = new Date(now - WINDOW_MS);
      const lockoutDate = new Date(now + thresholds.lockoutMs);
      const randomId = crypto.randomUUID();

      const queryPromise = db.$executeRaw`
        INSERT INTO "LoginRateLimit" ("id", "key", "failureCount", "windowStart", "lockedUntil", "updatedAt")
        VALUES (${randomId}::uuid, ${item.key}, 1, ${nowDate}, NULL, ${nowDate})
        ON CONFLICT ("key") DO UPDATE SET
          "failureCount" = CASE
            WHEN "LoginRateLimit"."windowStart" < ${windowCutoff} THEN 1
            ELSE "LoginRateLimit"."failureCount" + 1
          END,
          "windowStart" = CASE
            WHEN "LoginRateLimit"."windowStart" < ${windowCutoff} THEN ${nowDate}
            ELSE "LoginRateLimit"."windowStart"
          END,
          "lockedUntil" = CASE
            WHEN "LoginRateLimit"."windowStart" < ${windowCutoff} THEN NULL
            WHEN "LoginRateLimit"."failureCount" + 1 >= ${item.max} THEN ${lockoutDate}
            ELSE "LoginRateLimit"."lockedUntil"
          END,
          "updatedAt" = ${nowDate};
      `;

      let timer: NodeJS.Timeout | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Rate limiter DB upsert timed out")), 2000);
      });

      await Promise.race([queryPromise, timeoutPromise]).finally(() => {
        if (timer) clearTimeout(timer);
      });
    } catch (err: any) {
      // In-memory bucket already tracks this failure; log degradation notice
      console.warn(
        `[RateLimiter] Failed to record login failure to DB, fallback preserved in memory: ${err?.message || err}`
      );
    }
  }
}

/**
 * Resets failed attempts for an account on successful credential validation.
 */
export async function recordSuccessfulLogin(params: {
  identifier?: string | null;
}): Promise<void> {
  const accountKey = normalizeIdentifierKey(params.identifier);
  if (!accountKey) return;

  resetMemoryBucket(accountKey);

  try {
    const deletePromise = db.loginRateLimit.deleteMany({
      where: { key: accountKey },
    });
    let timer: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Rate limiter DB delete timed out")), 2000);
    });

    await Promise.race([deletePromise, timeoutPromise]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  } catch {
    // Ignore DB fallback errors
  }
}

/**
 * Clears in-memory test rate limit buckets (for testing).
 */
export function _resetAllRateLimitsForTesting(): void {
  memoryBuckets.clear();
}
