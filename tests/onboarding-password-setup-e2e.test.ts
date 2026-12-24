import assert from "node:assert/strict";
import { test } from "node:test";
import Module from "node:module";
import { NextRequest } from "next/server";

// Stub server-only so server modules import under node:test.
const origLoad = (Module as any)._load;
(Module as any)._load = function (request: string, parent: any, isMain: boolean) {
  if (request === "server-only") return {};
  return origLoad.call(this, request, parent, isMain);
};

process.env.JWT_SECRET = "onboarding_e2e_secret_must_be_at_least_32_characters_long";

function installModuleMock(name: string, exportsObj: any) {
  const resolved = require.resolve(name);
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: exportsObj } as any;
}

function loadRoute() {
  const resolved = require.resolve("../app/api/auth/setup-password/route.ts");
  delete require.cache[resolved];
  return require(resolved);
}

async function runCase(role: string, expectedRedirect: string, studentStatus = "ACTIVE") {
  const jwt = require("../lib/auth/jwt");
  const passwordSecurity = require("../lib/auth/password-security");

  const oldHash = "old-hash-placeholder";
  const oldSig = jwt.computePasswordSignature(oldHash);
  const state: any = { hash: oldHash, updated: false };

  const tx: any = {
    user: {
      findUnique: async () => ({ id: "user-1", status: "ACTIVE", isActive: true, institutionId: "inst-1" }),
      update: async ({ data }: any) => {
        state.hash = data.passwordHash;
        state.updated = true;
        return {};
      },
      count: async () => 1,
    },
    student: { findFirst: async () => ({ status: studentStatus }) },
    institutionSubscription: { findFirst: async () => ({ plan: { maxUsers: 100 } }) },
    institutionStorageUsage: { findFirst: async () => null },
    $queryRaw: async () => [{ used: 0 }],
  };
  const db: any = {
    user: {
      findUnique: async () => ({
        id: "user-1",
        email: "user@example.com",
        fullName: "Test User",
        name: "Test User",
        role,
        institutionId: "inst-1",
        passwordHash: state.hash,
        status: "INACTIVE",
        isActive: false,
        institution: { id: "inst-1", name: "Inst", slug: "inst", code: "C", status: "ACTIVE", isActive: true },
      }),
    },
    student: { findFirst: async () => ({ status: studentStatus }) },
    $transaction: async (fn: any) => fn(tx),
    platformSetting: { findUnique: async () => null },
    $queryRaw: async () => [{ slug: "inst", name: "Inst" }],
    $executeRaw: async () => 0,
  };

  installModuleMock("@/lib/db", { __esModule: true, default: db, db });
  installModuleMock("@/lib/services/institution-lifecycle", { isInstitutionOperational: async () => true });
  installModuleMock("@/lib/billing/user-capacity", {
    assertUserRegistrationCapacity: async () => {},
    UserCapacityError: class UserCapacityError extends Error {},
  });
  installModuleMock("@/lib/security/rbac-server", { resolveUserPermissionsFromDb: async () => ({ assignedRoles: [role], permissions: [] }) });
  // Keep real password hashing/validation, only stub the network pwned check.
  const realSecurity = origLoad.call(module, require.resolve("../lib/auth/password-security"), module, false);
  installModuleMock("@/lib/auth/password-security", {
    ...realSecurity,
    checkPwnedPassword: async () => ({ compromised: false }),
  });

  const route = loadRoute();
  const token = await jwt.signPasswordSetupToken({
    userId: "user-1",
    email: "user@example.com",
    institutionId: "inst-1",
    passwordHash: oldHash,
  });

  // 1. Invalid token fails safely.
  const bad = await route.POST(
    new NextRequest("http://localhost/api/auth/setup-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: "not-a-token", newPassword: "StrongPassw0rd!" }),
    })
  );
  assert.equal(bad.status, 400, "invalid token rejected");

  // 2. Valid submission hashes + persists password and redirects by role.
  const res = await route.POST(
    new NextRequest("http://localhost/api/auth/setup-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, newPassword: "StrongPassw0rd!", confirmPassword: "StrongPassw0rd!" }),
    })
  );
  const json = await res.json();
  if (role === "STUDENT" && studentStatus !== "ACTIVE") {
    const getRes = await route.GET(
      new NextRequest(`http://localhost/api/auth/setup-password?token=${encodeURIComponent(token)}`)
    );
    assert.equal(getRes.status, 403, "deactivated student setup page is rejected");
    assert.equal(res.status, 403, "deactivated student setup is rejected");
    assert.equal(state.updated, false, "deactivated student user is not activated");
    return;
  }
  assert.equal(res.status, 200, `valid setup succeeds: ${JSON.stringify(json)}`);
  assert.equal(json.success, true);
  assert.equal(json.redirectUrl, expectedRedirect, `${role} redirect`);
  assert.ok(state.updated, "password updated");
  assert.notEqual(state.hash, "StrongPassw0rd!", "password is hashed, not plaintext");
  assert.equal(await passwordSecurity.verifyPassword("StrongPassw0rd!", state.hash), true, "new password verifies");

  // 3. Token is single-use (hash changed -> signature mismatch).
  const reuse = await route.POST(
    new NextRequest("http://localhost/api/auth/setup-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token, newPassword: "AnotherPassw0rd!" }),
    })
  );
  assert.equal(reuse.status, 400, "token reuse rejected");

  // 4. No automatic dashboard session: redirect is a login page, not /dashboard.
  assert.ok(!json.redirectUrl.includes("dashboard"), "no dashboard bypass");
}

test("password setup e2e: student redirects to student login", async () => {
  await runCase("STUDENT", "/login?role=student");
});

test("password setup rejects a deactivated student with an old setup link", async () => {
  await runCase("STUDENT", "/login?role=student", "INACTIVE");
});

test("password setup e2e: teacher redirects to teacher login", async () => {
  await runCase("TEACHER", "/login?role=teacher");
});

test("password setup e2e: admin redirects to admin login", async () => {
  await runCase("ADMIN", "/admin/login");
});
