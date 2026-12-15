import "server-only";
import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import db from "@/lib/db";
import {
  DEFAULT_PASSWORDS,
  hashPassword,
  verifyPassword,
  type PasswordValidationResult,
} from "@/lib/auth/password-security";
import { measureSecurityTiming } from "@/lib/security/security-timing";

export const PASSWORD_POLICY_SETTING_KEY = "security.password_policy";
const PWD_HISTORY_KEY_PREFIX = "security.pwd_history:";
const POLICY_CACHE_TTL_MS = 15_000;

export interface SecurityPasswordPolicy {
  minLength: number;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireNumbers: boolean;
  requireSpecialChars: boolean;
  preventPasswordReuseCount: number;
  passwordExpiryDays: number;
  maxFailedLoginAttempts: number;
  lockoutDurationMinutes: number;
  ipRateLimitMaxAttempts: number;
  updatedAt?: string;
  updatedBy?: string | null;
}

export const DEFAULT_SECURITY_PASSWORD_POLICY: SecurityPasswordPolicy = {
  minLength: 8,
  requireUppercase: true,
  requireLowercase: true,
  requireNumbers: true,
  requireSpecialChars: true,
  preventPasswordReuseCount: 3,
  passwordExpiryDays: 0,
  maxFailedLoginAttempts: 5,
  lockoutDurationMinutes: 15,
  ipRateLimitMaxAttempts: 20,
};

export const passwordPolicyInputSchema = z.object({
  minLength: z.coerce.number().int().min(8).max(32),
  requireUppercase: z.boolean(),
  requireLowercase: z.boolean(),
  requireNumbers: z.boolean(),
  requireSpecialChars: z.boolean(),
  preventPasswordReuseCount: z.coerce.number().int().min(0).max(10),
  passwordExpiryDays: z.coerce.number().int().min(0).max(365),
  maxFailedLoginAttempts: z.coerce.number().int().min(3).max(20),
  lockoutDurationMinutes: z.coerce.number().int().min(5).max(120),
  ipRateLimitMaxAttempts: z.coerce.number().int().min(10).max(100),
});

let cachedPolicy: { value: SecurityPasswordPolicy; fetchedAt: number } | null = null;

export function invalidateSecurityPasswordPolicyCache(): void {
  cachedPolicy = null;
}

export function normalizeSecurityPasswordPolicy(raw: unknown): SecurityPasswordPolicy {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_SECURITY_PASSWORD_POLICY };
  }
  const obj = raw as Record<string, unknown>;
  const parsed = passwordPolicyInputSchema.safeParse({
    minLength: obj.minLength ?? DEFAULT_SECURITY_PASSWORD_POLICY.minLength,
    requireUppercase: obj.requireUppercase ?? DEFAULT_SECURITY_PASSWORD_POLICY.requireUppercase,
    requireLowercase: obj.requireLowercase ?? DEFAULT_SECURITY_PASSWORD_POLICY.requireLowercase,
    requireNumbers: obj.requireNumbers ?? DEFAULT_SECURITY_PASSWORD_POLICY.requireNumbers,
    requireSpecialChars: obj.requireSpecialChars ?? DEFAULT_SECURITY_PASSWORD_POLICY.requireSpecialChars,
    preventPasswordReuseCount:
      obj.preventPasswordReuseCount ?? DEFAULT_SECURITY_PASSWORD_POLICY.preventPasswordReuseCount,
    passwordExpiryDays: obj.passwordExpiryDays ?? DEFAULT_SECURITY_PASSWORD_POLICY.passwordExpiryDays,
    maxFailedLoginAttempts:
      obj.maxFailedLoginAttempts ?? DEFAULT_SECURITY_PASSWORD_POLICY.maxFailedLoginAttempts,
    lockoutDurationMinutes:
      obj.lockoutDurationMinutes ?? DEFAULT_SECURITY_PASSWORD_POLICY.lockoutDurationMinutes,
    ipRateLimitMaxAttempts:
      obj.ipRateLimitMaxAttempts ?? DEFAULT_SECURITY_PASSWORD_POLICY.ipRateLimitMaxAttempts,
  });

  if (!parsed.success) {
    return { ...DEFAULT_SECURITY_PASSWORD_POLICY };
  }

  return {
    ...parsed.data,
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : undefined,
    updatedBy: typeof obj.updatedBy === "string" ? obj.updatedBy : null,
  };
}

export async function getSecurityPasswordPolicy(): Promise<SecurityPasswordPolicy> {
  const now = Date.now();
  if (cachedPolicy && now - cachedPolicy.fetchedAt < POLICY_CACHE_TTL_MS) {
    return cachedPolicy.value;
  }

  try {
    const setting = await measureSecurityTiming("alerts.passwordPolicy.findUnique", () => db.platformSetting.findUnique({
      where: { key: PASSWORD_POLICY_SETTING_KEY },
      select: { value: true, updatedAt: true },
    }), "ROOT");
    const normalized = normalizeSecurityPasswordPolicy(setting?.value);
    if (!normalized.updatedAt && setting?.updatedAt) {
      normalized.updatedAt = setting.updatedAt.toISOString();
    }
    cachedPolicy = { value: normalized, fetchedAt: now };
    return normalized;
  } catch {
    return { ...DEFAULT_SECURITY_PASSWORD_POLICY };
  }
}

export async function updateSecurityPasswordPolicy(
  input: unknown,
  actor: { id: string | null; email: string | null }
): Promise<SecurityPasswordPolicy> {
  const parsed = passwordPolicyInputSchema.parse(input);
  const nextPolicy: SecurityPasswordPolicy = {
    ...parsed,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.email ?? actor.id ?? null,
  };

  await db.$transaction(async (tx) => {
    await tx.platformSetting.upsert({
      where: { key: PASSWORD_POLICY_SETTING_KEY },
      create: {
        key: PASSWORD_POLICY_SETTING_KEY,
        value: nextPolicy as unknown as Prisma.InputJsonValue,
        description: "Super Admin configurable password complexity and lockout policy",
        updatedById: actor.id,
      },
      update: {
        value: nextPolicy as unknown as Prisma.InputJsonValue,
        updatedById: actor.id,
      },
    });
    await tx.platformAuditLog.create({
      data: {
        userId: actor.id,
        action: "SECURITY_PASSWORD_POLICY_UPDATED",
        entity: "PlatformSetting",
        entityId: PASSWORD_POLICY_SETTING_KEY,
        result: "SUCCESS",
        requestId: crypto.randomUUID(),
        metadata: {
          minLength: nextPolicy.minLength,
          requireUppercase: nextPolicy.requireUppercase,
          requireLowercase: nextPolicy.requireLowercase,
          requireNumbers: nextPolicy.requireNumbers,
          requireSpecialChars: nextPolicy.requireSpecialChars,
          preventPasswordReuseCount: nextPolicy.preventPasswordReuseCount,
          passwordExpiryDays: nextPolicy.passwordExpiryDays,
          maxFailedLoginAttempts: nextPolicy.maxFailedLoginAttempts,
          lockoutDurationMinutes: nextPolicy.lockoutDurationMinutes,
          ipRateLimitMaxAttempts: nextPolicy.ipRateLimitMaxAttempts,
        },
      },
    });
  });

  invalidateSecurityPasswordPolicyCache();
  return nextPolicy;
}

export function validatePasswordWithPolicy(
  password: string,
  policy: SecurityPasswordPolicy,
  userContext?: { email?: string; fullName?: string }
): PasswordValidationResult {
  const errors: string[] = [];
  const trimmed = password ? password.trim() : "";

  const minLength = trimmed.length >= policy.minLength;
  const hasUppercase = /[A-Z]/.test(trimmed);
  const hasLowercase = /[a-z]/.test(trimmed);
  const hasNumber = /[0-9]/.test(trimmed);
  const hasSpecial = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?`~]/.test(trimmed);

  if (!minLength) errors.push(`Password must be at least ${policy.minLength} characters long.`);
  if (policy.requireUppercase && !hasUppercase) {
    errors.push("Password must contain at least one uppercase letter (A-Z).");
  }
  if (policy.requireLowercase && !hasLowercase) {
    errors.push("Password must contain at least one lowercase letter (a-z).");
  }
  if (policy.requireNumbers && !hasNumber) {
    errors.push("Password must contain at least one number (0-9).");
  }
  if (policy.requireSpecialChars && !hasSpecial) {
    errors.push("Password must contain at least one special character (e.g. !@#$%^&*).");
  }

  let notPersonal = true;
  if (userContext?.email) {
    const emailPrefix = userContext.email.split("@")[0].toLowerCase();
    if (emailPrefix.length >= 3 && trimmed.toLowerCase().includes(emailPrefix)) {
      errors.push("Password must not contain parts of your email address.");
      notPersonal = false;
    }
  }
  if (userContext?.fullName) {
    const names = userContext.fullName.toLowerCase().split(/\s+/).filter((n) => n.length >= 3);
    for (const name of names) {
      if (trimmed.toLowerCase().includes(name)) {
        errors.push("Password must not contain your name.");
        notPersonal = false;
        break;
      }
    }
  }

  let noCommonWords = true;
  const lower = trimmed.toLowerCase();
  if (
    DEFAULT_PASSWORDS.has(lower) ||
    /^(.)\1+$/.test(lower) ||
    "1234567890".includes(lower) ||
    "qwertyuiop".includes(lower)
  ) {
    errors.push("Password is too common or predictable.");
    noCommonWords = false;
  }

  let score = 0;
  if (minLength) score++;
  if (hasUppercase && hasLowercase) score++;
  if (hasNumber && hasSpecial) score++;
  if (trimmed.length >= Math.max(12, policy.minLength + 2) && noCommonWords && notPersonal) score++;

  return {
    valid: errors.length === 0,
    score,
    errors,
    requirements: {
      minLength,
      hasUppercase: !policy.requireUppercase || hasUppercase,
      hasLowercase: !policy.requireLowercase || hasLowercase,
      hasNumber: !policy.requireNumbers || hasNumber,
      hasSpecial: !policy.requireSpecialChars || hasSpecial,
      noCommonWords,
      notPersonal,
    },
  };
}

export async function isPasswordReused(
  userId: string,
  candidatePassword: string,
  reuseCount: number
): Promise<boolean> {
  if (!userId || reuseCount <= 0) return false;
  try {
    const record = await db.platformSetting.findUnique({
      where: { key: `${PWD_HISTORY_KEY_PREFIX}${userId}` },
      select: { value: true },
    });
    const hashes = Array.isArray(record?.value)
      ? (record.value as unknown[]).filter((v): v is string => typeof v === "string").slice(0, reuseCount)
      : [];
    for (const oldHash of hashes) {
      if (await verifyPassword(candidatePassword, oldHash)) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export async function recordPasswordHistoryHash(
  userId: string,
  previousPasswordHash: string | null | undefined,
  newPasswordHash?: string,
  maxHistory = 10
): Promise<void> {
  if (!userId) return;
  try {
    const key = `${PWD_HISTORY_KEY_PREFIX}${userId}`;
    const existing = await db.platformSetting.findUnique({
      where: { key },
      select: { value: true },
    });
    const currentHashes = Array.isArray(existing?.value)
      ? (existing.value as unknown[]).filter((v): v is string => typeof v === "string")
      : [];
    const next = [...currentHashes];
    if (previousPasswordHash && !next.includes(previousPasswordHash)) {
      next.unshift(previousPasswordHash);
    }
    if (newPasswordHash && !next.includes(newPasswordHash)) {
      next.unshift(newPasswordHash);
    }
    const trimmed = next.slice(0, Math.max(1, maxHistory));
    await db.platformSetting.upsert({
      where: { key },
      create: {
        key,
        value: trimmed as unknown as Prisma.InputJsonValue,
        description: "Hashed password history for reuse prevention",
      },
      update: {
        value: trimmed as unknown as Prisma.InputJsonValue,
      },
    });
  } catch {
    // Non-critical if PlatformSetting unavailable
  }
}

export { hashPassword };
