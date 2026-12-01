import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import db from "../lib/db";
import { computePasswordSignature, signToken } from "../lib/auth/jwt";
import {
  ALL_DIVISIONS_SENTINEL,
  isValidUuid,
  normalizeDivisionSelection,
  resolveDivisionContext,
} from "../lib/security/division-context";
import { resolveAdminContext } from "../lib/security/admin-auth";
import { recordSuccessfulLogin } from "../lib/security/login-rate-limiter";
import { getTeacherUnreadNotificationCount } from "../lib/services/teacher.service";
import { GET as getTeacherDivisions } from "../app/api/teacher/divisions/route";

test("Issue A: normalizeDivisionSelection and isValidUuid handle __ALL__, valid UUIDs, and invalid UUIDs", () => {
  assert.equal(normalizeDivisionSelection(ALL_DIVISIONS_SENTINEL), undefined);
  assert.equal(normalizeDivisionSelection("  __ALL__  "), undefined);
  assert.equal(normalizeDivisionSelection(""), undefined);
  assert.equal(normalizeDivisionSelection(undefined), undefined);

  const validId = "11111111-1111-4111-8111-111111111111";
  assert.equal(normalizeDivisionSelection(validId), validId);
  assert.equal(isValidUuid(validId), true);
  assert.equal(isValidUuid("__ALL__"), false);
  assert.equal(isValidUuid("not-a-uuid"), false);
});

test("Issue A & G: resolveDivisionContext handles __ALL__, rejects invalid UUID before DB, and permits departmental roles", async (t) => {
  const originalUserFind = db.user.findUnique;
  const originalPlatformUserFind = db.platformUser.findMany;
  const originalRoleAssignFind = db.userRoleAssignment.findMany;
  const originalDivFindMany = db.institutionDivision.findMany;
  const originalDivFindUnique = db.institutionDivision.findUnique;
  const originalInstitutionMembership = (db as any).institutionMembership;
  const originalQueryRaw = (db as any).$queryRaw;

  let findUniqueCalledWith: string | null = null;

  t.after(() => {
    (db.user as any).findUnique = originalUserFind;
    (db.platformUser as any).findMany = originalPlatformUserFind;
    (db.userRoleAssignment as any).findMany = originalRoleAssignFind;
    (db.institutionDivision as any).findMany = originalDivFindMany;
    (db.institutionDivision as any).findUnique = originalDivFindUnique;
    (db as any).institutionMembership = originalInstitutionMembership;
    (db as any).$queryRaw = originalQueryRaw;
  });

  (db.platformUser as any).findMany = async () => [
    { id: "pu_1", institutionMemberships: [{ institutionId: instId, isActive: true }] },
  ];

  (db as any).$queryRaw = async () => [
    { platformStatus: "ACTIVE", archivedAt: null, applicationStatus: "ACTIVE", applicationActive: true },
  ];

  const passwordHash = "$2b$10$unit_test_password_hash";
  const passwordSig = computePasswordSignature(passwordHash);
  const instId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const divId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const foreignDivId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

  // 1. Global ADMIN with __ALL__ sentinel
  (db.user as any).findUnique = async () => ({
    id: userId,
    email: "admin@inst.edu",
    isActive: true,
    status: "ACTIVE",
    passwordHash,
    institutionId: instId,
    role: "ADMIN",
    platformRole: null,
  });
  (db.userRoleAssignment as any).findMany = async () => [];
  (db as any).institutionMembership = {
    findFirst: async () => ({ id: "mem_1", status: "ACTIVE" }),
  };
  (db.institutionDivision as any).findMany = async () => [
    { id: divId, code: "MAIN", name: "Main Campus", type: "COLLEGE", isDefault: true },
  ];
  (db.institutionDivision as any).findUnique = async ({ where }: any) => {
    findUniqueCalledWith = where.id;
    return where.id === foreignDivId ? { institutionId: "other-inst", name: "Other" } : null;
  };

  const adminToken = await signToken({
    userId,
    email: "admin@inst.edu",
    fullName: "Admin User",
    role: "ADMIN",
    institutionId: instId,
    institutionName: "Test Institution",
    passwordSig,
  });

  // __ALL__ sentinel must succeed with unscoped activeDivisionId and NEVER query findUnique("__ALL__")
  const allReq = new NextRequest("https://www.ssterp.in/api/admin/divisions?divisionId=__ALL__", {
    headers: { cookie: `erp_session=${adminToken}` },
  });
  const allCtx = await resolveDivisionContext(allReq, undefined, { allowUnscoped: true });
  assert.equal(allCtx.activeDivisionId, undefined);
  assert.deepEqual(allCtx.permittedDivisionIds, [divId]);
  assert.equal(findUniqueCalledWith, null);

  // Invalid UUID must fail BEFORE Prisma findUnique
  const badReq = new NextRequest("https://www.ssterp.in/api/admin/divisions?divisionId=bad-id", {
    headers: { cookie: `erp_session=${adminToken}` },
  });
  await assert.rejects(() => resolveDivisionContext(badReq), /Invalid educational division/i);
  assert.equal(findUniqueCalledWith, null);

  // Cross-institution valid UUID must be rejected
  const foreignReq = new NextRequest(`https://www.ssterp.in/api/admin/divisions?divisionId=${foreignDivId}`, {
    headers: { cookie: `erp_session=${adminToken}` },
  });
  await assert.rejects(() => resolveDivisionContext(foreignReq), /does not belong to the verified institution/i);
  assert.equal(findUniqueCalledWith, foreignDivId);

  // Issue G: Departmental role (ADMISSIONS_OFFICER) must NOT be rejected at dbRole check
  (db.user as any).findUnique = async () => ({
    id: userId,
    email: "admissions@inst.edu",
    isActive: true,
    status: "ACTIVE",
    passwordHash,
    institutionId: instId,
    role: "ADMISSIONS_OFFICER",
    platformRole: null,
  });
  (db.userRoleAssignment as any).findMany = async () => [
    {
      role: {
        code: "ADMISSIONS_OFFICER",
        permissions: [{ permission: { code: "ADMISSIONS_READ" } }],
      },
    },
  ];
  const officerToken = await signToken({
    userId,
    email: "admissions@inst.edu",
    fullName: "Admissions Officer",
    role: "ADMISSIONS_OFFICER",
    institutionId: instId,
    institutionName: "Test Institution",
    passwordSig,
  });
  const officerReq = new NextRequest("https://www.ssterp.in/api/admin/admissions", {
    headers: { cookie: `erp_session=${officerToken}` },
  });
  const officerCtx = await resolveAdminContext(officerReq, { requiredPermission: "ADMISSIONS_READ" });
  assert.equal(officerCtx.userRole, "ADMISSIONS_OFFICER");
  assert.equal(officerCtx.institutionId, instId);
});

test("Issue F: recordSuccessfulLogin uses idempotent deleteMany and handles missing records", async (t) => {
  const originalDeleteMany = db.loginRateLimit.deleteMany;
  let calledWhere: any = null;

  t.after(() => {
    (db.loginRateLimit as any).deleteMany = originalDeleteMany;
  });

  (db.loginRateLimit as any).deleteMany = async ({ where }: any) => {
    calledWhere = where;
    return { count: 0 };
  };

  await recordSuccessfulLogin({ identifier: "User@Example.EDU" });
  assert.deepEqual(calledWhere, { key: "user:user@example.edu" });
});

test("Issue D: teacher unread notification count is tenant-scoped", async (t) => {
  const originalNotifRecipCount = (db as any).notificationRecipient.count;
  let capturedWhere: any = null;

  t.after(() => {
    (db as any).notificationRecipient.count = originalNotifRecipCount;
  });

  (db as any).notificationRecipient.count = async ({ where }: any) => {
    capturedWhere = where;
    return 4;
  };

  const count = await getTeacherUnreadNotificationCount("user_notif_1", "inst_notif_1");
  assert.equal(count, 4);
  assert.deepEqual(capturedWhere, {
    userId: "user_notif_1",
    isRead: false,
    notification: { institutionId: "inst_notif_1" },
  });
});

test("Issue C: /api/teacher/divisions falls back gracefully when public.Staff table is missing (P2021)", async (t) => {
  const originalStaffDivFind = (db as any).staffDivisionAssignment.findMany;
  const originalMembershipFind = db.divisionMembership.findMany;
  const originalDivFindFirst = db.institutionDivision.findFirst;
  const originalQueryRaw = (db as any).$queryRaw;

  t.after(() => {
    (db as any).staffDivisionAssignment.findMany = originalStaffDivFind;
    (db.divisionMembership as any).findMany = originalMembershipFind;
    (db.institutionDivision as any).findFirst = originalDivFindFirst;
    (db as any).$queryRaw = originalQueryRaw;
  });

  (db as any).$queryRaw = async () => [
    { platformStatus: "ACTIVE", archivedAt: null, applicationStatus: "ACTIVE", applicationActive: true },
  ];

  const passwordHash = "$2b$10$unit_test_password_hash";
  const token = await signToken({
    userId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    email: "teacher@inst.edu",
    fullName: "Test Teacher",
    role: "TEACHER",
    institutionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    institutionName: "Test Institution",
    passwordSig: computePasswordSignature(passwordHash),
  });

  (db as any).staffDivisionAssignment.findMany = async () => {
    const err: any = new Error("The table `public.Staff` does not exist in the current database.");
    err.code = "P2021";
    throw err;
  };
  (db.divisionMembership as any).findMany = async () => [];
  (db.institutionDivision as any).findFirst = async () => ({
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    name: "Main Campus",
    code: "MAIN",
    type: "COLLEGE",
  });

  const req = new NextRequest("https://www.ssterp.in/api/teacher/divisions", {
    headers: { cookie: `erp_session=${token}` },
  });
  const res = await getTeacherDivisions(req);
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.success, true);
  assert.equal(json.divisions.length, 1);
  assert.equal(json.divisions[0].code, "MAIN");
});
