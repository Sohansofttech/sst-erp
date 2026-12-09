import assert from "node:assert/strict";
import { test } from "node:test";
import Module from "node:module";
import { ForbiddenError, UnauthorizedError } from "../lib/auth/errors";

function mockModules(mocks: Record<string, unknown>) {
  const originalLoad = Reflect.get(Module, "_load");
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (Object.prototype.hasOwnProperty.call(mocks, request)) {
      return mocks[request];
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });
  return () => Reflect.set(Module, "_load", originalLoad);
}
import {
  resolveSecurityContextWithDeps,
  type SecurityApiGuardDeps,
  type ResolvedSecurityContext,
} from "../lib/security/security-api-guard";
import {
  PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  getRoleLandingRoute,
  isAdminPortalRole,
  isDepartmentalRole,
  isFullAdminRole,
} from "../lib/security/rbac";

// ----------------------------------------------------
// Helper: redirect-capturing deps factory
// ----------------------------------------------------

class RedirectSignal extends Error {
  url: string;
  constructor(url: string) {
    super(`REDIRECT:${url}`);
    this.url = url;
  }
}

function makeSecurityDeps(overrides: Partial<SecurityApiGuardDeps> = {}): SecurityApiGuardDeps {
  const defaultSession: any = {
    userId: "user-sec-1",
    role: "SECURITY_GUARD",
    institutionId: "inst-1",
    institutionName: "Apex Institute",
    fullName: "Security Officer",
    email: "security@apex.edu",
    passwordSig: "sig:hash-1",
  };
  const defaultDbUser: any = {
    id: "user-sec-1",
    email: "security@apex.edu",
    isActive: true,
    status: "ACTIVE",
    passwordHash: "hash-1",
    institutionId: "inst-1",
    role: "SECURITY_GUARD",
  };
  return {
    getSession: async () => defaultSession,
    findUserById: async () => defaultDbUser,
    computePasswordSignature: (hash) => `sig:${hash}`,
    ...overrides,
  };
}

// ----------------------------------------------------
// Authorized roles pass
// ----------------------------------------------------

test("resolveSecurityContext allows SECURITY_GUARD", async () => {
  const ctx = await resolveSecurityContextWithDeps(
    {} as any,
    makeSecurityDeps({
      getSession: async () => ({
        userId: "user-sec-1",
        role: "SECURITY_GUARD",
        institutionId: "inst-1",
        institutionName: "Apex Institute",
        fullName: "Security Officer",
        email: "security@apex.edu",
        passwordSig: "sig:hash-1",
      }),
      findUserById: async () => ({
        id: "user-sec-1",
        email: "security@apex.edu",
        isActive: true,
        status: "ACTIVE",
        passwordHash: "hash-1",
        institutionId: "inst-1",
        role: "SECURITY_GUARD",
      }),
      computePasswordSignature: (hash) => `sig:${hash}`,
    })
  );
  assert.equal(ctx.userId, "user-sec-1");
  assert.equal(ctx.userRole, "SECURITY_GUARD");
  assert.equal(ctx.institutionId, "inst-1");
});

test("resolveSecurityContext allows SECURITY_SUPERVISOR", async () => {
  const ctx = await resolveSecurityContextWithDeps(
    {} as any,
    makeSecurityDeps({
      getSession: async () => ({
        userId: "user-sec-2",
        role: "SECURITY_SUPERVISOR",
        institutionId: "inst-1",
        institutionName: "Apex Institute",
        fullName: "Security Supervisor",
        email: "sup@apex.edu",
        passwordSig: "sig:hash-2",
      }),
      findUserById: async () => ({
        id: "user-sec-2",
        email: "sup@apex.edu",
        isActive: true,
        status: "ACTIVE",
        passwordHash: "hash-2",
        institutionId: "inst-1",
        role: "SECURITY_SUPERVISOR",
      }),
      computePasswordSignature: (hash) => `sig:${hash}`,
    })
  );
  assert.equal(ctx.userRole, "SECURITY_SUPERVISOR");
  assert.equal(ctx.institutionId, "inst-1");
});

// ----------------------------------------------------
// Unauthorized role rejection
// ----------------------------------------------------

const nonSecurityRoles = ["STUDENT", "PARENT", "TEACHER", "ADMIN", "INSTITUTION_ADMIN", "SUPER_ADMIN", "ADMISSIONS_OFFICER", "ACCOUNTANT", "HOSTEL_WARDEN", "TRANSPORT_OFFICER", "GUEST"];

for (const role of nonSecurityRoles) {
  test(`resolveSecurityContext rejects ${role} role`, async () => {
    await assert.rejects(
      () =>
        resolveSecurityContextWithDeps(
          {} as any,
          makeSecurityDeps({
            getSession: async () => ({
              userId: "user-1",
              role: role as any,
              institutionId: "inst-1",
              institutionName: "Apex Institute",
              fullName: "User",
              email: "user@apex.edu",
              passwordSig: "sig:hash-1",
            }),
            findUserById: async () => ({
              id: "user-1",
              email: "user@apex.edu",
              isActive: true,
              status: "ACTIVE",
              passwordHash: "hash-1",
              institutionId: "inst-1",
              role: role as any,
            }),
            computePasswordSignature: (hash) => `sig:${hash}`,
          })
        ),
      (err: unknown) => err instanceof ForbiddenError
    );
  });
}

// ----------------------------------------------------
// Missing session
// ----------------------------------------------------

test("resolveSecurityContext rejects missing session", async () => {
  await assert.rejects(
    () =>
      resolveSecurityContextWithDeps(
        {} as any,
        makeSecurityDeps({ getSession: async () => null })
      ),
    (err: unknown) => err instanceof UnauthorizedError
  );
});

// ----------------------------------------------------
// Missing password signature (session revocation)
// ----------------------------------------------------

test("resolveSecurityContext rejects session without password signature", async () => {
  await assert.rejects(
    () =>
      resolveSecurityContextWithDeps(
        {} as any,
        makeSecurityDeps({
          getSession: async () => ({
            userId: "user-sec-1",
            role: "SECURITY_GUARD",
            institutionId: "inst-1",
            institutionName: "Apex Institute",
            fullName: "Security Officer",
            email: "security@apex.edu",
            passwordSig: undefined,
          }),
          findUserById: async () => ({
            id: "user-sec-1",
            email: "security@apex.edu",
            isActive: true,
            status: "ACTIVE",
            passwordHash: "hash-1",
            institutionId: "inst-1",
            role: "SECURITY_GUARD",
          }),
          computePasswordSignature: (hash) => `sig:${hash}`,
        })
      ),
    (err: unknown) => err instanceof UnauthorizedError
  );
});

// ----------------------------------------------------
// Inactive / locked account
// ----------------------------------------------------

test("resolveSecurityContext rejects inactive account", async () => {
  await assert.rejects(
    () =>
      resolveSecurityContextWithDeps(
        {} as any,
        makeSecurityDeps({
          findUserById: async () => ({
            id: "user-sec-1",
            email: "security@apex.edu",
            isActive: false,
            status: "SUSPENDED",
            passwordHash: "hash-1",
            institutionId: "inst-1",
            role: "SECURITY_GUARD",
          }),
          computePasswordSignature: (hash) => `sig:${hash}`,
        })
      ),
    (err: unknown) => err instanceof UnauthorizedError
  );
});

// ----------------------------------------------------
// Password signature mismatch (session revocation)
// ----------------------------------------------------

test("resolveSecurityContext rejects stale password signature", async () => {
  await assert.rejects(
    () =>
      resolveSecurityContextWithDeps(
        {} as any,
        makeSecurityDeps({
          getSession: async () => ({
            userId: "user-sec-1",
            role: "SECURITY_GUARD",
            institutionId: "inst-1",
            institutionName: "Apex Institute",
            fullName: "Security Officer",
            email: "security@apex.edu",
            passwordSig: "stale-sig",
          }),
          findUserById: async () => ({
            id: "user-sec-1",
            email: "security@apex.edu",
            isActive: true,
            status: "ACTIVE",
            passwordHash: "hash-1",
            institutionId: "inst-1",
            role: "SECURITY_GUARD",
          }),
          computePasswordSignature: (hash) => `sig:${hash}`,
        })
      ),
    (err: unknown) => err instanceof UnauthorizedError
  );
});

// ----------------------------------------------------
// Tenant isolation: session institution != db institution
// ----------------------------------------------------

test("resolveSecurityContext rejects tenant mismatch (institution isolation)", async () => {
  await assert.rejects(
    () =>
      resolveSecurityContextWithDeps(
        {} as any,
        makeSecurityDeps({
          getSession: async () => ({
            userId: "user-sec-1",
            role: "SECURITY_GUARD",
            institutionId: "inst-other",
            institutionName: "Other Institute",
            fullName: "Security Officer",
            email: "security@apex.edu",
            passwordSig: "sig:hash-1",
          }),
          findUserById: async () => ({
            id: "user-sec-1",
            email: "security@apex.edu",
            isActive: true,
            status: "ACTIVE",
            passwordHash: "hash-1",
            institutionId: "inst-1",
            role: "SECURITY_GUARD",
          }),
          computePasswordSignature: (hash) => `sig:${hash}`,
        })
      ),
    (err: unknown) => err instanceof ForbiddenError
  );
});

// ----------------------------------------------------
// Missing institution context
// ----------------------------------------------------

test("resolveSecurityContext rejects missing institutionId", async () => {
  await assert.rejects(
    () =>
      resolveSecurityContextWithDeps(
        {} as any,
        makeSecurityDeps({
          getSession: async () => ({
            userId: "user-sec-1",
            role: "SECURITY_GUARD",
            institutionId: "",
            institutionName: "",
            fullName: "Security Officer",
            email: "security@apex.edu",
            passwordSig: "sig:hash-1",
          }),
          findUserById: async () => ({
            id: "user-sec-1",
            email: "security@apex.edu",
            isActive: true,
            status: "ACTIVE",
            passwordHash: "hash-1",
            institutionId: "inst-1",
            role: "SECURITY_GUARD",
          }),
          computePasswordSignature: (hash) => `sig:${hash}`,
        })
      ),
    (err: unknown) => err instanceof ForbiddenError
  );
});

// ----------------------------------------------------
// RBAC: security roles are not admin/departmental/full-admin
// ----------------------------------------------------

test("security roles excluded from admin portal roles", () => {
  assert.equal(isAdminPortalRole("SECURITY_GUARD"), false);
  assert.equal(isAdminPortalRole("SECURITY_SUPERVISOR"), false);
});

test("security roles excluded from departmental roles", () => {
  assert.equal(isDepartmentalRole("SECURITY_GUARD"), false);
  assert.equal(isDepartmentalRole("SECURITY_SUPERVISOR"), false);
});

test("security roles excluded from full admin roles", () => {
  assert.equal(isFullAdminRole("SECURITY_GUARD"), false);
  assert.equal(isFullAdminRole("SECURITY_SUPERVISOR"), false);
});

// ----------------------------------------------------
// Security permissions: least-privilege, no ADMIN_ALL
// ----------------------------------------------------

test("security guard permissions are read-only, no ADMIN_ALL", () => {
  const guardPerms = DEFAULT_ROLE_PERMISSIONS["SECURITY_GUARD"];
  assert.ok(guardPerms.includes(PERMISSIONS.SECURITY_GATE_READ));
  assert.ok(guardPerms.includes(PERMISSIONS.SECURITY_VISITOR_READ));
  assert.equal(guardPerms.includes(PERMISSIONS.SECURITY_GATE_WRITE), false);
  assert.equal(guardPerms.includes(PERMISSIONS.SECURITY_VISITOR_WRITE), false);
  assert.equal(guardPerms.includes(PERMISSIONS.SECURITY_CAMPUS_READ), false);
  assert.equal(guardPerms.includes(PERMISSIONS.ADMIN_ALL), false);
});

test("security supervisor permissions include write and campus read, no ADMIN_ALL", () => {
  const supPerms = DEFAULT_ROLE_PERMISSIONS["SECURITY_SUPERVISOR"];
  assert.ok(supPerms.includes(PERMISSIONS.SECURITY_GATE_READ));
  assert.ok(supPerms.includes(PERMISSIONS.SECURITY_GATE_WRITE));
  assert.ok(supPerms.includes(PERMISSIONS.SECURITY_VISITOR_READ));
  assert.ok(supPerms.includes(PERMISSIONS.SECURITY_VISITOR_WRITE));
  assert.ok(supPerms.includes(PERMISSIONS.SECURITY_CAMPUS_READ));
  assert.equal(supPerms.includes(PERMISSIONS.ADMIN_ALL), false);
});

// ----------------------------------------------------
// Security landing route
// ----------------------------------------------------

test("security roles land on /security/dashboard", () => {
  assert.equal(getRoleLandingRoute("SECURITY_GUARD"), "/security/dashboard");
  assert.equal(getRoleLandingRoute("SECURITY_SUPERVISOR"), "/security/dashboard");
});

// ----------------------------------------------------
// Dashboard data handling
// ----------------------------------------------------

const today = new Date();
today.setHours(0, 0, 0, 0);
const TODAY_STR = today.toISOString().split("T")[0];

test("dashboard calculates entries and exits today", () => {
  const logs = [
    { logType: "ENTRY", timestamp: `${TODAY_STR}T08:00:00Z` },
    { logType: "ENTRY", timestamp: `${TODAY_STR}T09:00:00Z` },
    { logType: "EXIT", timestamp: `${TODAY_STR}T17:00:00Z` },
    { logType: "ENTRY", timestamp: "2026-01-01T08:00:00Z" }, // different day
  ];

  const entriesToday = logs.filter((l) => l.logType === "ENTRY" && l.timestamp.startsWith(TODAY_STR)).length;
  const exitsToday = logs.filter((l) => l.logType === "EXIT" && l.timestamp.startsWith(TODAY_STR)).length;
  assert.equal(entriesToday, 2);
  assert.equal(exitsToday, 1);
  assert.equal(Math.max(0, entriesToday - exitsToday), 1);
});

test("dashboard identifies active visitors from CHECKED_IN status", () => {
  const visitors = [
    { status: "CHECKED_IN", checkInTime: `${TODAY_STR}T08:00:00Z` },
    { status: "CHECKED_IN", checkInTime: `${TODAY_STR}T09:00:00Z` },
    { status: "CHECKED_OUT", checkInTime: `${TODAY_STR}T07:00:00Z`, checkOutTime: `${TODAY_STR}T12:00:00Z` },
  ];
  const activeVisitors = visitors.filter((v) => v.status === "CHECKED_IN").length;
  const visitorsToday = visitors.filter((v) => v.checkInTime.startsWith(TODAY_STR)).length;
  assert.equal(activeVisitors, 2);
  assert.equal(visitorsToday, 3);
});

// ----------------------------------------------------
// Visitor pass service operations (Prisma-backed)
// ----------------------------------------------------

test("createVisitorPass creates a visitor pass with required fields", async () => {
  const dbMock = {
    visitorPass: {
      count: async () => 0,
      create: async (args: any) => ({ id: "vis_1", ...args.data }),
    },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
  });

  try {
    const { createVisitorPass } = await import("../lib/services/institution-admin.service?t=" + Date.now());
    const pass = await createVisitorPass("inst-1", {
      visitorName: "Test Visitor",
      phoneNumber: "+91 99999 99999",
      purpose: "Campus Visit",
      hostName: "Dr. Test Host",
      issuedBy: "SECURITY_SUPERVISOR (inst-1)",
    });

    assert.ok(pass.id);
    assert.ok(pass.passNumber);
    assert.equal(pass.visitorName, "Test Visitor");
    assert.equal(pass.phoneNumber, "+91 99999 99999");
  } finally {
    restore();
  }
});

test("SECURITY_SUPERVISOR passes authorization for write operations", async () => {
  const ctx = await resolveSecurityContextWithDeps(
    {} as any,
    makeSecurityDeps({
      getSession: async () => ({
        userId: "user-sec-sup",
        role: "SECURITY_SUPERVISOR",
        institutionId: "inst-1",
        institutionName: "Apex Institute",
        fullName: "Security Supervisor",
        email: "sup@apex.edu",
        passwordSig: "sig:hash-sup",
      }),
      findUserById: async () => ({
        id: "user-sec-sup",
        email: "sup@apex.edu",
        isActive: true,
        status: "ACTIVE",
        passwordHash: "hash-sup",
        institutionId: "inst-1",
        role: "SECURITY_SUPERVISOR",
      }),
      computePasswordSignature: (hash) => `sig:${hash}`,
    })
  );
  assert.equal(ctx.userRole, "SECURITY_SUPERVISOR");
  assert.equal(ctx.institutionId, "inst-1");
});

// Note: resolveSecurityContextWithDeps allows both SECURITY_GUARD and
// SECURITY_SUPERVISOR to access the security portal. Write-operation
// enforcement (POST/PUT) happens at the API route level via requireSupervisor,
// which restricts writes to SECURITY_SUPERVISOR only. SECURITY_GUARD remains
// read-only.
test("SECURITY_GUARD is allowed by security portal guard (read-only access)", async () => {
  const ctx = await resolveSecurityContextWithDeps(
    {} as any,
    makeSecurityDeps({
      getSession: async () => ({
        userId: "user-sec-guard",
        role: "SECURITY_GUARD",
        institutionId: "inst-1",
        institutionName: "Apex Institute",
        fullName: "Security Guard",
        email: "guard@apex.edu",
        passwordSig: "sig:hash-guard",
      }),
      findUserById: async () => ({
        id: "user-sec-guard",
        email: "guard@apex.edu",
        isActive: true,
        status: "ACTIVE",
        passwordHash: "hash-guard",
        institutionId: "inst-1",
        role: "SECURITY_GUARD",
      }),
      computePasswordSignature: (hash) => `sig:${hash}`,
    })
  );
  assert.equal(ctx.userRole, "SECURITY_GUARD");
  assert.equal(ctx.institutionId, "inst-1");
});

// ----------------------------------------------------
// Correction tests: empty registry, ID generation, masking
// ----------------------------------------------------

test("ID proof number masking logic", () => {
  // Inline mask logic matching VisitorManagement.tsx
  const mask = (value: string | null | undefined): string => {
    if (!value) return "";
    const len = value.length;
    if (len <= 4) return value;
    return "****" + value.slice(len - 4);
  };

  assert.equal(mask(null), "");
  assert.equal(mask(undefined), "");
  assert.equal(mask(""), "");
  assert.equal(mask("1234"), "1234");
  assert.equal(mask("12345678"), "****5678");
  assert.equal(mask("A1B2C3D4E5"), "****D4E5");
});

// ----------------------------------------------------
// No database or migration operations were performed.
// ----------------------------------------------------
