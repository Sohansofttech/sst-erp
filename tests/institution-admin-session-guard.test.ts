import assert from "node:assert/strict";
import Module from "node:module";
import test from "node:test";

class TestUnauthorizedError extends Error {
  statusCode = 401;
  constructor(message: string) { super(message); this.name = "UnauthorizedError"; }
}
class TestForbiddenError extends Error {
  statusCode = 403;
  constructor(message: string) { super(message); this.name = "ForbiddenError"; }
}
class RedirectSignal extends Error {
  constructor(readonly destination: string) { super(destination); }
}

let requireAuthBehavior: () => Promise<any> = async () => ({
  userId: "admin-1", role: "ADMIN", institutionId: "institution-1", passwordSig: "sig",
});
let requireAuthCalls = 0;
let currentPath = "/admin";
const originalLoad = Reflect.get(Module, "_load");

Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
  if (request === "server-only") return {};
  if (request === "next/server") return { NextResponse: { json: () => ({}) }, connection: async () => {} };
  if (request === "next/headers") return {
    headers: async () => new Headers({ "x-pathname": currentPath }),
    cookies: async () => ({ get: () => undefined }),
  };
  if (request === "next/navigation") return { redirect: (destination: string) => { throw new RedirectSignal(destination); } };
  if (request === "@/lib/auth/session") return {
    getSession: async () => ({ userId: "admin-1", role: "ADMIN", institutionId: "institution-1", passwordSig: "sig" }),
    requireAuth: async () => { requireAuthCalls++; return requireAuthBehavior(); },
    requireRole: async () => ({}),
    UnauthorizedError: TestUnauthorizedError,
    ForbiddenError: TestForbiddenError,
  };
  if (request === "@/lib/auth/jwt") return { computePasswordSignature: () => "sig", verifySuperAdminSupportToken: async () => null };
  if (request === "@/lib/security/institution-admin") return { assertInstitutionAdminMembership: async () => {} };
  if (request === "@/lib/db") return { __esModule: true, default: {} };
  if (request === "@/lib/super-admin/prisma") return { prisma: {} };
  if (request === "@/lib/super-admin/portal-access-message") return { getPortalAccessIssue: () => null };
  if (request === "./subscription-guard") return { assertActiveSubscription: async () => {}, SubscriptionExpiredError: class extends Error {} };
  if (request === "./rbac-server") return { resolveUserPermissionsFromDb: async () => ({ assignedRoles: [], permissions: [] }) };
  if (request === "@/lib/services/credential-management.service") return { isTemporaryPasswordActive: async () => false };
  if (request === "@/lib/api/response") return { isInternalDatabaseError: () => false };
  if (request === "@/lib/services/institution-branding.service") return { resolveInstitutionBranding: async () => null };
  return Reflect.apply(originalLoad, this, [request, ...args]);
});

let adminAuth: typeof import("../lib/security/admin-auth");
let pageGuard: typeof import("../lib/security/admin-page-guard");

test.before(async () => {
  adminAuth = await import("../lib/security/admin-auth");
  pageGuard = await import("../lib/security/admin-page-guard");
});

test("Institution Admin APIs reject sessions rejected by shared live-session validation", async () => {
  requireAuthCalls = 0;
  requireAuthBehavior = async () => { throw new TestUnauthorizedError("Session revoked"); };
  await assert.rejects(
    adminAuth.resolveAdminContext({
      method: "GET",
      headers: new Headers(),
      nextUrl: { pathname: "/api/admin/dashboard", searchParams: new URLSearchParams() },
    } as any),
    /Session revoked/
  );
  assert.equal(requireAuthCalls, 1);
});

test("Institution Admin pages enforce mandatory password changes through the shared guard", async () => {
  currentPath = "/admin";
  requireAuthCalls = 0;
  requireAuthBehavior = async () => { throw new TestForbiddenError("Password change required"); };
  await assert.rejects(pageGuard.verifyAdminPageAccess(), (error: unknown) =>
    error instanceof RedirectSignal && error.destination === "/admin/login?error=password_change_required"
  );
  assert.equal(requireAuthCalls, 1);
});

test.after(() => Reflect.set(Module, "_load", originalLoad));
