import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { SignJWT } from "jose";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const REPO_ROOT = process.cwd();
const PG_PORT = 55461;

function extractSqlStatements(): string[] {
  const schemaPath = path.join(REPO_ROOT, "prisma", "schema.prisma");
  const prismaCli = path.join(REPO_ROOT, "node_modules", "prisma", "build", "index.js");
  const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
  const rawSql = execFileSync(
    process.execPath,
    [prismaCli, "migrate", "diff", "--from-empty", "--to-schema", schemaPath, "--script"],
    {
      cwd: REPO_ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        DATABASE_URL: process.env.DATABASE_URL || `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres`,
        DIRECT_MIGRATION_URL:
          process.env.DIRECT_MIGRATION_URL || `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres`,
      },
    }
  );
  return rawSql
    .replace(/^\uFEFF/, "")
    .split(/;\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

test("Forgot/Reset Password flow: URL, token consumption, base URL safety, reset lifecycle", async () => {
  const pg = new PGlite();
  const stmts = extractSqlStatements();
  for (const stmt of stmts) {
    try {
      await pg.exec(stmt + ";");
    } catch (e: any) {
      if (e?.code === "42804" || String(e?.message).includes("cannot be implemented")) continue;
      throw e;
    }
  }

  const pgServer = new PGLiteSocketServer({ db: pg, host: "127.0.0.1", port: PG_PORT, idleTimeout: 0, maxConnections: 10 });
  await pgServer.start();

  process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${PG_PORT}/postgres?sslmode=disable`;
  process.env.JWT_SECRET = "regression_jwt_secret_must_be_at_least_32_characters_long";

  const db = (await import("../lib/db")).default;
  const { signPasswordResetToken } = await import("../lib/auth/jwt");
  const { getAuthJwtKey } = await import("../lib/auth/jwt-secret");
  const { hashPassword } = await import("../lib/auth/password-security");
  const { getAppBaseUrl } = await import("../lib/services/email.service");
  const { POST: resetPost } = await import("../app/api/auth/reset-password/route");
  const {
    checkLoginRateLimit,
    recordFailedLogin,
    _resetAllRateLimitsForTesting,
  } = await import("../lib/security/login-rate-limiter");
  const { getClientIp } = await import("../lib/security/client-ip");

  const instA = crypto.randomUUID();
  const userAId = crypto.randomUUID();
  const OLD_PASSWORD = "OldSecure@2026";
  let oldHash = "";

  const makeResetReq = (body: any) =>
    new NextRequest("http://localhost:3001/api/auth/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  const craftToken = async (overrides: {
    userId?: string;
    email?: string;
    institutionId?: string;
    sig?: string;
    expSecondsAgo?: number;
  }) => {
    const now = Math.floor(Date.now() / 1000);
    const exp = overrides.expSecondsAgo != null ? now - overrides.expSecondsAgo : now + 900;
    return await new SignJWT({
      purpose: "password_reset",
      userId: overrides.userId ?? userAId,
      email: overrides.email ?? "reset@dir-alpha.test",
      institutionId: overrides.institutionId ?? instA,
      sig: overrides.sig ?? "",
    })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt(now)
      .setExpirationTime(exp)
      .sign(getAuthJwtKey());
  };

  try {
    await pg.query(
      `INSERT INTO "institutions" ("id", "name", "slug", "code", "type", "status", "isActive", "updatedAt")
       VALUES ($1::uuid, 'Reset Alpha', 'reset-alpha', 'RST-A', 'COLLEGE', 'ACTIVE', true, NOW())`,
      [instA]
    );
    await pg.query(
      `INSERT INTO "Institution" ("id", "name", "code", "slug", "type", "status", "onboardingStage", "provisioningStatus", "updatedAt")
       VALUES ($1::uuid, 'Reset Alpha', 'RST-A', 'reset-alpha', 'COLLEGE', 'ACTIVE', 'COMPLETED', 'ACTIVATED', NOW())`,
      [instA]
    );

    oldHash = await hashPassword(OLD_PASSWORD);
    await db.user.create({
      data: {
        id: userAId,
        email: "reset@dir-alpha.test",
        fullName: "Reset User",
        institutionId: instA,
        passwordHash: oldHash,
        isActive: true,
        status: "ACTIVE",
      },
    });

    // ---- getAppBaseUrl safety ----
    const savedEnv = {
      NODE_ENV: process.env.NODE_ENV,
      NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
      NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
      APP_BASE_URL: process.env.APP_BASE_URL,
    };
    try {
      delete process.env.NEXT_PUBLIC_APP_URL;
      delete process.env.NEXT_PUBLIC_SITE_URL;
      delete process.env.APP_BASE_URL;
      (process.env as any).NODE_ENV = "development";
      assert.equal(getAppBaseUrl(), "http://localhost:3000", "dev falls back to localhost");

      process.env.NEXT_PUBLIC_APP_URL = "https://erp.example.com/";
      assert.equal(getAppBaseUrl(), "https://erp.example.com", "valid env trimmed of trailing slash");

      delete process.env.NEXT_PUBLIC_APP_URL;
      (process.env as any).NODE_ENV = "production";
      assert.equal(getAppBaseUrl(), "", "production missing base URL fails safe (empty)");
    } finally {
      (process.env as any).NODE_ENV = savedEnv.NODE_ENV;
      if (savedEnv.NEXT_PUBLIC_APP_URL !== undefined) process.env.NEXT_PUBLIC_APP_URL = savedEnv.NEXT_PUBLIC_APP_URL;
      else delete process.env.NEXT_PUBLIC_APP_URL;
      if (savedEnv.NEXT_PUBLIC_SITE_URL !== undefined) process.env.NEXT_PUBLIC_SITE_URL = savedEnv.NEXT_PUBLIC_SITE_URL;
      else delete process.env.NEXT_PUBLIC_SITE_URL;
      if (savedEnv.APP_BASE_URL !== undefined) process.env.APP_BASE_URL = savedEnv.APP_BASE_URL;
      else delete process.env.APP_BASE_URL;
    }

    // ---- Successful reset ----
    const validToken = await signPasswordResetToken({
      userId: userAId,
      email: "reset@dir-alpha.test",
      institutionId: instA,
      passwordHash: oldHash,
    });
    const newPassword = "BrandNew@2026";
    const okRes = await resetPost(makeResetReq({ token: validToken, newPassword, confirmPassword: newPassword }));
    const okJson = await okRes.json();
    assert.equal(okRes.status, 200, "valid reset succeeds");
    assert.equal(okJson.success, true, "success payload");
    const afterFirst = await db.user.findUnique({ where: { id: userAId } });
    assert.ok(afterFirst, "user still exists");
    assert.notEqual(afterFirst!.passwordHash, oldHash, "password hash changed");

    // ---- Reuse after change is rejected (sig no longer matches) ----
    const reuseRes = await resetPost(makeResetReq({ token: validToken, newPassword, confirmPassword: newPassword }));
    assert.equal(reuseRes.status, 401, "token reuse rejected after password change");

    // ---- Expired token rejected ----
    const expiredToken = await craftToken({ expSecondsAgo: 60, sig: oldHash });
    const expiredRes = await resetPost(makeResetReq({ token: expiredToken, newPassword, confirmPassword: newPassword }));
    assert.equal(expiredRes.status, 401, "expired token rejected");

    // ---- Password mismatch ----
    const goodToken = await signPasswordResetToken({
      userId: userAId,
      email: "reset@dir-alpha.test",
      institutionId: instA,
      passwordHash: afterFirst!.passwordHash,
    });
    const mismatchRes = await resetPost(makeResetReq({ token: goodToken, newPassword, confirmPassword: "Different@2026" }));
    assert.equal(mismatchRes.status, 400, "password mismatch rejected");

    // ---- Weak password ----
    const weakRes = await resetPost(makeResetReq({ token: goodToken, newPassword: "weak", confirmPassword: "weak" }));
    assert.equal(weakRes.status, 400, "weak password rejected");

    // ---- Email mismatch ----
    const emailMismatch = await craftToken({ email: "other@dir-alpha.test", sig: afterFirst!.passwordHash ?? undefined });
    const emailRes = await resetPost(makeResetReq({ token: emailMismatch, newPassword, confirmPassword: newPassword }));
    assert.equal(emailRes.status, 401, "email mismatch rejected");

    // ---- Institution mismatch ----
    const instMismatch = await craftToken({ institutionId: crypto.randomUUID(), sig: afterFirst!.passwordHash ?? undefined });
    const instRes = await resetPost(makeResetReq({ token: instMismatch, newPassword, confirmPassword: newPassword }));
    assert.equal(instRes.status, 401, "institution mismatch rejected");

    // ---- Signature mismatch ----
    const sigMismatch = await craftToken({ sig: "deadbeefdeadbeefdeadbeefdeadbeef" });
    const sigRes = await resetPost(makeResetReq({ token: sigMismatch, newPassword, confirmPassword: newPassword }));
    assert.equal(sigRes.status, 401, "signature mismatch rejected");

    // ---- Rate-limit namespace isolation (forgot-password vs login) ----
    // Distinct IPs per phase avoid collision with DB-persisted buckets.
    _resetAllRateLimitsForTesting();
    const forgotIp = "203.0.113.7";
    for (let i = 0; i < 25; i++) {
      await recordFailedLogin({ ip: forgotIp, namespace: "forgot-password" });
    }
    const forgotBlocked = await checkLoginRateLimit({ ip: forgotIp, namespace: "forgot-password" });
    assert.equal(forgotBlocked.allowed, false, "forgot-password namespace blocks after threshold");
    // The login bucket (no namespace) for the same IP must remain unaffected.
    const loginBucket = await checkLoginRateLimit({ ip: forgotIp });
    assert.equal(loginBucket.allowed, true, "login IP bucket is independent of forgot-password");

    const loginIp = "203.0.113.8";
    for (let i = 0; i < 25; i++) {
      await recordFailedLogin({ ip: loginIp });
    }
    const loginBlocked = await checkLoginRateLimit({ ip: loginIp });
    assert.equal(loginBlocked.allowed, false, "login bucket blocks after threshold");
    // forgot-password namespace for that IP must remain unaffected.
    const forgotStillOk = await checkLoginRateLimit({ ip: loginIp, namespace: "forgot-password" });
    assert.equal(forgotStillOk.allowed, true, "forgot-password bucket is independent of login");
    _resetAllRateLimitsForTesting();

    // ---- Canonical client IP extraction ----
    const ipVercel = new NextRequest("http://localhost:3001/api/auth/forgot-password", {
      headers: { "x-vercel-forwarded-for": "157.240.22.35", "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
    });
    process.env.VERCEL = "1";
    assert.equal(getClientIp(ipVercel), "157.240.22.35", "trusted Vercel header wins");
    delete process.env.VERCEL;
    const ipCf = new NextRequest("http://localhost:3001/api/auth/forgot-password", {
      headers: { "cf-connecting-ip": "104.16.132.229", "x-forwarded-for": "1.1.1.1" },
    });
    process.env.TRUSTED_PROXY_PROVIDER = "cloudflare";
    assert.equal(getClientIp(ipCf), "104.16.132.229", "Cloudflare header wins over XFF");
    delete process.env.TRUSTED_PROXY_PROVIDER;
    const ipMalformed = new NextRequest("http://localhost:3001/api/auth/forgot-password", {
      headers: { "x-forwarded-for": "999.999.999.999, not-an-ip" },
    });
    assert.equal(getClientIp(ipMalformed), "127.0.0.1", "malformed XFF falls back safely");
    const ipSingle = new NextRequest("http://localhost:3001/api/auth/forgot-password", {
      headers: { "x-forwarded-for": "192.168.1.50" },
    });
    assert.equal(getClientIp(ipSingle), "127.0.0.1", "untrusted XFF is ignored in development");

    // ---- Source-level guards ----
    const routeSrc = fs.readFileSync(
      path.join(REPO_ROOT, "app", "api", "auth", "forgot-password", "route.ts"),
      "utf8"
    );
    assert.match(routeSrc, /\/forgot-password\?token=/, "reset link targets /forgot-password?token=");
    assert.doesNotMatch(routeSrc, /\/auth\/reset-password/, "legacy /auth/reset-password path removed");
    assert.match(routeSrc, /checkLoginRateLimit/, "forgot-password uses existing rate limiter");
    assert.match(routeSrc, /from "@\/lib\/security\/client-ip"/, "forgot-password uses canonical client IP helper");
    assert.match(routeSrc, /namespace: RATE_LIMIT_NAMESPACE/, "forgot-password uses isolated namespace");

    const pageSrc = fs.readFileSync(path.join(REPO_ROOT, "app", "forgot-password", "page.tsx"), "utf8");
    assert.match(pageSrc, /useSearchParams/, "page reads query params via Next routing API");
    assert.match(pageSrc, /searchParams\.get\("token"\)/, "page reads token query param");
    assert.match(pageSrc, /initialToken \? "reset" : "request"/, "valid token opens step 2");
    assert.match(pageSrc, /React\.Suspense/, "page wrapped in Suspense to avoid hydration errors");
  } finally {
    await db.$disconnect().catch(() => {});
    await pgServer.stop().catch(() => {});
    await pg.close().catch(() => {});
  }
});
