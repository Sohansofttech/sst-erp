import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";
import {
  isAdminPathAllowed,
  isFeatureEnabled,
  isPortalPathAllowedForInstitution,
  isSchoolInstitution,
  isSchoolOnlyPortalPath,
  normalizeInstitutionType,
  type InstitutionTypeKey,
} from "../lib/institution-type-config";
import {
  SCHOOL_ONLY_PERMISSIONS,
  SCHOOL_ONLY_ROLES,
  canAccessAdminPage,
  filterPermissionsForInstitutionType,
  getRoleLandingRoute,
  isRoleAllowedForInstitutionType,
  isSchoolOnlyPermission,
  isSchoolOnlyRole,
  PERMISSIONS,
} from "../lib/security/rbac";
import { ASSIGNABLE_PERMISSION_DEFINITIONS } from "../lib/security/permission-catalog";
import { portalRoleAllows } from "../lib/auth/portal-roles";
import { resolvePostSetupLoginRedirect } from "../lib/security/onboarding-redirect";
import { isAdminPageAuthorized } from "../lib/security/admin-page-auth-rules";

const ROOT = process.cwd();
const INST_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const STUDENT_ID = "33333333-3333-4333-8333-333333333333";
const BOOK_ID = "44444444-4444-4444-8444-444444444444";
const SECTION_ID = "55555555-5555-4555-8555-555555555555";
const SUBJ_ID = "66666666-6666-4666-8666-666666666666";

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function clearModuleCache(relModules: string[]) {
  for (const rel of relModules) {
    try {
      const resolved = require.resolve(path.join(ROOT, rel));
      delete require.cache[resolved];
    } catch {}
  }
}

async function withMockedModules<T>(
  mocks: Record<string, unknown>,
  cacheTargets: string[],
  fn: () => Promise<T> | T
): Promise<T> {
  const m = Module as any;
  const origLoad = m._load;
  clearModuleCache(cacheTargets);
  m._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request === "server-only") return {};
    if (Object.prototype.hasOwnProperty.call(mocks, request)) {
      return mocks[request];
    }
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    return await fn();
  } finally {
    m._load = origLoad;
    clearModuleCache(cacheTargets);
  }
}

class MockForbiddenError extends Error {
  status = 403;
  statusCode = 403;
  constructor(message = "Forbidden") {
    super(message);
    this.name = "ForbiddenError";
  }
}

function createApiErrorHandler() {
  return (error: any) => {
    const status =
      error?.statusCode ||
      error?.status ||
      (error?.name === "ForbiddenError" ? 403 : error?.name === "UnauthorizedError" ? 401 : 500);
    return new Response(
      JSON.stringify({ success: false, error: error?.message || "Error" }),
      { status, headers: { "content-type": "application/json" } }
    );
  };
}

// ============================================================================
// 1. Institution Type Config & Server Gate (requireSchoolInstitution)
// ============================================================================

test("1. isSchoolInstitution, isAdminPathAllowed, and requireSchoolInstitution isolate SCHOOL vs COLLEGE/ACADEMY/OTHER", async () => {
  for (const schoolVal of ["SCHOOL", "School / Montessori", "K-12 School", "Montessori"]) {
    assert.equal(normalizeInstitutionType(schoolVal), "SCHOOL");
    assert.equal(isSchoolInstitution(schoolVal), true);
  }
  for (const nonSchoolVal of ["COLLEGE", "ACADEMY", "OTHER", "Other", "", null, undefined]) {
    assert.equal(isSchoolInstitution(nonSchoolVal), false, `Expected non-school for ${String(nonSchoolVal)}`);
  }

  // Admin & portal paths
  for (const feature of ["library", "inventory", "welfare"] as const) {
    assert.equal(isFeatureEnabled("SCHOOL", feature), true);
    assert.equal(isFeatureEnabled("COLLEGE", feature), false);
    assert.equal(isFeatureEnabled("ACADEMY", feature), false);
  }
  for (const adminPath of ["/admin/library", "/admin/inventory", "/admin/welfare"]) {
    assert.equal(isAdminPathAllowed("SCHOOL", adminPath), true);
    assert.equal(isAdminPathAllowed("COLLEGE", adminPath), false);
    assert.equal(isAdminPathAllowed("ACADEMY", adminPath), false);
  }
  assert.equal(isSchoolOnlyPortalPath("/student/certificates"), false);
  assert.equal(isPortalPathAllowedForInstitution("SCHOOL", "/student/certificates"), true);
  assert.equal(isPortalPathAllowedForInstitution("COLLEGE", "/student/certificates"), true);
  assert.equal(isPortalPathAllowedForInstitution("ACADEMY", "/student/certificates"), true);

  for (const portalPath of [
    "/student/library",
    "/parent/homework",
    "/parent/study-materials",
    "/parent/examinations",
    "/parent/notices",
    "/campus/sca/teacher/library",
    "/campus/sca/teacher/welfare",
  ]) {
    assert.equal(isSchoolOnlyPortalPath(portalPath), true);
    assert.equal(isPortalPathAllowedForInstitution("SCHOOL", portalPath), true);
    assert.equal(isPortalPathAllowedForInstitution("COLLEGE", portalPath), false);
    assert.equal(isPortalPathAllowedForInstitution("ACADEMY", portalPath), false);
  }

  // Server gate: requireSchoolInstitution checks db.institution and falls back to platformDb
  for (const dbType of ["School / Montessori", "K-12 School", "Montessori", "SCHOOL"]) {
    await withMockedModules(
      {
        "@/lib/db": {
          __esModule: true,
          default: { institution: { findUnique: async () => ({ type: dbType }) } },
        },
        "@/lib/super-admin/prisma": { prisma: {} },
      },
      ["lib/security/school-gate.ts"],
      async () => {
        const { requireSchoolInstitution } = require(path.join(ROOT, "lib/security/school-gate.ts"));
        const resolved = await requireSchoolInstitution(INST_ID, "School Feature");
        assert.equal(resolved, "SCHOOL");
      }
    );
  }

  for (const dbType of ["COLLEGE", "ACADEMY", "OTHER", null]) {
    await withMockedModules(
      {
        "@/lib/db": {
          __esModule: true,
          default: { institution: { findUnique: async () => (dbType ? { type: dbType } : null) } },
        },
        "@/lib/super-admin/prisma": {
          prisma: {
            platformInstitution: {
              findUnique: async () => (dbType === "OTHER" ? { type: "OTHER" } : null),
            },
          },
        },
      },
      ["lib/security/school-gate.ts"],
      async () => {
        const { requireSchoolInstitution } = require(path.join(ROOT, "lib/security/school-gate.ts"));
        await assert.rejects(
          () => requireSchoolInstitution(INST_ID, "School Feature"),
          (err: any) => err?.name === "ForbiddenError" || err?.statusCode === 403
        );
      }
    );
  }
});

// ============================================================================
// 2. Server 403 Enforcement Across All 21 New API Routes & School Sub-Actions
// ============================================================================

const TWENTY_ONE_SCHOOL_ONLY_ROUTES: Array<{
  routePath: string;
  url: string;
  method: "GET" | "POST";
  params?: Record<string, string>;
}> = [
  { routePath: "app/api/admin/settings/policies/route.ts", url: "http://localhost/api/admin/settings/policies", method: "GET" },
  { routePath: "app/api/admin/academics/holidays/route.ts", url: "http://localhost/api/admin/academics/holidays", method: "GET" },
  { routePath: "app/api/admin/academics/periods/route.ts", url: "http://localhost/api/admin/academics/periods", method: "GET" },
  { routePath: "app/api/admin/academics/grading-scales/route.ts", url: "http://localhost/api/admin/academics/grading-scales", method: "GET" },
  { routePath: "app/api/admin/admissions/enquiries/route.ts", url: "http://localhost/api/admin/admissions/enquiries", method: "GET" },
  { routePath: "app/api/admin/students/[id]/documents/route.ts", url: `http://localhost/api/admin/students/${STUDENT_ID}/documents`, method: "GET", params: { id: STUDENT_ID } },
  { routePath: "app/api/admin/students/[id]/withdrawal/route.ts", url: `http://localhost/api/admin/students/${STUDENT_ID}/withdrawal`, method: "GET", params: { id: STUDENT_ID } },
  { routePath: "app/api/admin/timetable/substitutions/route.ts", url: "http://localhost/api/admin/timetable/substitutions", method: "GET" },
  { routePath: "app/api/admin/timetable/revisions/route.ts", url: "http://localhost/api/admin/timetable/revisions", method: "GET" },
  { routePath: "app/api/admin/attendance/thresholds/route.ts", url: "http://localhost/api/admin/attendance/thresholds", method: "GET" },
  { routePath: "app/api/admin/attendance/alerts/route.ts", url: "http://localhost/api/admin/attendance/alerts", method: "POST" },
  { routePath: "app/api/admin/attendance/faculty/route.ts", url: "http://localhost/api/admin/attendance/faculty", method: "GET" },
  { routePath: "app/api/admin/communication/ptm/route.ts", url: "http://localhost/api/admin/communication/ptm", method: "GET" },
  { routePath: "app/api/parent/notices-ptm/route.ts", url: "http://localhost/api/parent/notices-ptm", method: "GET" },
  { routePath: "app/api/admin/fees/operations/route.ts", url: "http://localhost/api/admin/fees/operations", method: "GET" },
  { routePath: "app/api/admin/inventory/route.ts", url: "http://localhost/api/admin/inventory", method: "GET" },
  { routePath: "app/api/admin/inventory/procurement/route.ts", url: "http://localhost/api/admin/inventory/procurement", method: "GET" },
  { routePath: "app/api/admin/inventory/assets/route.ts", url: "http://localhost/api/admin/inventory/assets", method: "GET" },
  { routePath: "app/api/admin/welfare/route.ts", url: "http://localhost/api/admin/welfare", method: "GET" },
  { routePath: "app/api/teacher/welfare/route.ts", url: "http://localhost/api/teacher/welfare", method: "GET" },
];

test("2a. All 21 new School ERP API routes return 403 when called for COLLEGE or ACADEMY", async () => {
  const handleAdminApiError = createApiErrorHandler();

  for (const kind of ["COLLEGE", "ACADEMY"] as const) {
    for (const entry of TWENTY_ONE_SCHOOL_ONLY_ROUTES) {
      const dbMock = {
        institution: { findUnique: async () => ({ type: kind }) },
        teacher: { findFirst: async () => ({ id: "t-1", user: { fullName: "Teacher" } }) },
      };

      const res = await withMockedModules(
        {
          "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
          "@/lib/super-admin/prisma": { prisma: {} },
          "@/lib/security/school-gate": {
            getInstitutionTypeById: async () => kind,
            isSchoolInstitutionId: async () => false,
            requireSchoolInstitution: async (_id: string, label?: string) => {
              throw new MockForbiddenError(`Forbidden: ${label || "School feature"} is only available for School institutions.`);
            },
          },
          "@/lib/security/admin-auth": {
            resolveAdminContext: async () => ({
              institutionId: INST_ID,
              userId: USER_ID,
              userRole: "INSTITUTION_ADMIN",
              permissions: ["ADMIN_ALL"],
              institutionType: kind,
            }),
            requireActiveSubscription: async () => ({
              institutionId: INST_ID,
              userId: USER_ID,
              userRole: "INSTITUTION_ADMIN",
              permissions: ["ADMIN_ALL"],
              institutionType: kind,
            }),
            handleAdminApiError,
          },
          "@/lib/security/division-context": {
            resolveDivisionContext: async () => ({
              institutionId: INST_ID,
              userId: USER_ID,
              isInstitutionWideAdmin: true,
              permittedDivisionIds: [],
              institutionType: kind,
            }),
            resolveAuthorizedDivisionFilter: async () => ({
              context: { institutionId: INST_ID, userId: USER_ID, permissions: ["ADMIN_ALL"], userRole: "ADMIN", institutionType: kind },
              divisionId: undefined,
            }),
          },
          "@/lib/auth/session": {
            ForbiddenError: MockForbiddenError,
            UnauthorizedError: class extends Error { status = 401; },
            requireAuth: async () => ({
              userId: USER_ID,
              institutionId: INST_ID,
              role: entry.routePath.includes("/parent/") ? "PARENT" : "STUDENT",
              studentId: STUDENT_ID,
              activeChildId: STUDENT_ID,
            }),
            getSession: async () => ({
              userId: USER_ID,
              institutionId: INST_ID,
              role: "TEACHER",
              email: "teacher@college.edu",
            }),
          },
          "@/lib/auth/teacher-session": {
            TEACHER_AUTH_COOKIE: "sst_teacher_session",
            verifyTeacherSession: async () => null,
          },
          "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
          "@/lib/security/authorize": {
            assertStudentPasswordChanged: () => {},
            authorizeStudentOrParentAccess: async () => ({ studentId: STUDENT_ID }),
          },
        },
        [entry.routePath],
        async () => {
          const mod = require(path.join(ROOT, entry.routePath));
          const handler = mod[entry.method];
          assert.equal(typeof handler, "function", `${entry.routePath} missing ${entry.method}`);
          const req = new NextRequest(
            entry.url,
            entry.method === "POST"
              ? { method: "POST", body: JSON.stringify({}), headers: { "content-type": "application/json" } }
              : undefined
          );
          if (entry.params) {
            return await handler(req, { params: Promise.resolve(entry.params) });
          }
          return await handler(req);
        }
      );

      assert.equal(res.status, 403, `${entry.routePath} must return 403 for ${kind}, got ${res.status}`);
    }
  }
});

test("2b. School-only sub-actions and query parameters return 403 for COLLEGE and ACADEMY", async () => {
  const handleAdminApiError = createApiErrorHandler();

  for (const kind of ["COLLEGE", "ACADEMY"] as const) {
    const baseMocks = {
      "@/lib/security/school-gate": {
        getInstitutionTypeById: async () => kind,
        isSchoolInstitutionId: async () => false,
        requireSchoolInstitution: async () => {
          throw new MockForbiddenError("Forbidden: School only.");
        },
      },
      "@/lib/security/admin-auth": {
        resolveAdminContext: async () => ({
          institutionId: INST_ID,
          userId: USER_ID,
          userRole: "INSTITUTION_ADMIN",
          permissions: ["ADMIN_ALL"],
          institutionType: kind,
        }),
        requireActiveSubscription: async () => ({
          institutionId: INST_ID,
          userId: USER_ID,
          userRole: "INSTITUTION_ADMIN",
          permissions: ["ADMIN_ALL"],
          institutionType: kind,
        }),
        handleAdminApiError,
      },
      "@/lib/security/division-context": {
        resolveDivisionContext: async () => ({
          institutionId: INST_ID,
          userId: USER_ID,
          userRole: "INSTITUTION_ADMIN",
          permissions: ["ADMIN_ALL"],
          isInstitutionWideAdmin: true,
          permittedDivisionIds: [],
          institutionType: kind,
        }),
      },
      "@/lib/auth/session": {
        ForbiddenError: MockForbiddenError,
        UnauthorizedError: class extends Error { status = 401; },
        requireAuth: async () => ({ userId: USER_ID, institutionId: INST_ID, role: "STUDENT", studentId: STUDENT_ID }),
      },
      "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
      "@/lib/super-admin/feature-access": { requireInstitutionFeatureAccess: async () => {} },
    };

    // Admissions sub-actions
    for (const payload of [
      { id: "app-1", action: "ASSESSMENT_UPDATE" },
      { id: "app-1", action: "SEND_COMMUNICATION" },
      { id: "app-1", status: "ASSESSMENT_INTERVIEW" },
      { id: "app-1", status: "WAITLISTED" },
    ]) {
      const res = await withMockedModules(baseMocks, ["app/api/admin/admissions/route.ts"], async () => {
        const { PUT } = require(path.join(ROOT, "app/api/admin/admissions/route.ts"));
        return await PUT(new NextRequest("http://localhost/api/admin/admissions", {
          method: "PUT",
          body: JSON.stringify(payload),
          headers: { "content-type": "application/json" },
        }));
      });
      assert.equal(res.status, 403, `admissions PUT ${JSON.stringify(payload)} must 403 for ${kind}`);
    }

    // Shared notifications ACKNOWLEDGE
    const ackRes = await withMockedModules(baseMocks, ["app/api/shared/notifications/route.ts"], async () => {
      const { POST } = require(path.join(ROOT, "app/api/shared/notifications/route.ts"));
      return await POST(new NextRequest("http://localhost/api/shared/notifications", {
        method: "POST",
        body: JSON.stringify({ notificationRecipientId: "nr-1", action: "ACKNOWLEDGE" }),
        headers: { "content-type": "application/json" },
      }));
    });
    assert.equal(ackRes.status, 403);

    // Fees instalment / transport-hostel rejection
    const feeRes = await withMockedModules(baseMocks, ["app/api/admin/fees/route.ts"], async () => {
      const { POST } = require(path.join(ROOT, "app/api/admin/fees/route.ts"));
      return await POST(new NextRequest("http://localhost/api/admin/fees", {
        method: "POST",
        body: JSON.stringify({
          type: "SAVE_STRUCTURE",
          name: "Term Fee",
          amount: 10000,
          instalments: [{ label: "Term 1", percentage: 50, dueDate: "2026-06-01" }],
        }),
        headers: { "content-type": "application/json" },
      }));
    });
    assert.equal(feeRes.status, 403);

    // Library relational views & actions
    for (const view of ["copies", "lookup", "reservations", "policy"]) {
      const r = await withMockedModules(baseMocks, ["app/api/admin/library/route.ts"], async () => {
        const { GET } = require(path.join(ROOT, "app/api/admin/library/route.ts"));
        return await GET(new NextRequest(`http://localhost/api/admin/library?view=${view}`));
      });
      assert.equal(r.status, 403, `admin/library?view=${view} must 403 for ${kind}`);
    }
    for (const actionType of ["ADD_COPIES", "CREATE_RESERVATION", "ARCHIVE_BOOK"]) {
      const r = await withMockedModules(baseMocks, ["app/api/admin/library/route.ts"], async () => {
        const { POST } = require(path.join(ROOT, "app/api/admin/library/route.ts"));
        return await POST(new NextRequest("http://localhost/api/admin/library", {
          method: "POST",
          body: JSON.stringify({ type: actionType, bookId: BOOK_ID }),
          headers: { "content-type": "application/json" },
        }));
      });
      assert.equal(r.status, 403, `admin/library POST ${actionType} must 403 for ${kind}`);
    }
    for (const actionType of ["RENEW_ISSUE", "MARK_LOST_OR_DAMAGED", "SETTLE_FINE", "CANCEL_RESERVATION", "UPSERT_POLICY"]) {
      const r = await withMockedModules(baseMocks, ["app/api/admin/library/route.ts"], async () => {
        const { PUT } = require(path.join(ROOT, "app/api/admin/library/route.ts"));
        return await PUT(new NextRequest("http://localhost/api/admin/library", {
          method: "PUT",
          body: JSON.stringify({ type: actionType, issueId: "iss-1" }),
          headers: { "content-type": "application/json" },
        }));
      });
      assert.equal(r.status, 403, `admin/library PUT ${actionType} must 403 for ${kind}`);
    }
    const stuLibRes = await withMockedModules(baseMocks, ["app/api/student/library/route.ts"], async () => {
      const { POST } = require(path.join(ROOT, "app/api/student/library/route.ts"));
      return await POST(new NextRequest("http://localhost/api/student/library", {
        method: "POST",
        body: JSON.stringify({ action: "RESERVE", bookId: BOOK_ID }),
        headers: { "content-type": "application/json" },
      }));
    });
    assert.equal(stuLibRes.status, 403);

    // Transport SAVE_VEHICLE & UPDATE_MAINTENANCE
    for (const tType of ["SAVE_VEHICLE", "UPDATE_MAINTENANCE"]) {
      const trRes = await withMockedModules(baseMocks, ["app/api/admin/transport/route.ts"], async () => {
        const { POST } = require(path.join(ROOT, "app/api/admin/transport/route.ts"));
        return await POST(new NextRequest("http://localhost/api/admin/transport", {
          method: "POST",
          body: JSON.stringify({ type: tType, vehicleNumber: "KA-01-1234" }),
          headers: { "content-type": "application/json" },
        }));
      });
      assert.equal(trRes.status, 403, `admin/transport ${tType} must 403 for ${kind}`);
    }

    // Reports executive & at-risk
    for (const repType of ["executive", "at-risk"]) {
      const repRes = await withMockedModules(baseMocks, ["app/api/admin/reports/route.ts"], async () => {
        const { GET } = require(path.join(ROOT, "app/api/admin/reports/route.ts"));
        return await GET(new NextRequest(`http://localhost/api/admin/reports?type=${repType}`));
      });
      assert.equal(repRes.status, 403, `admin/reports?type=${repType} must 403 for ${kind}`);
    }
  }
});

// ============================================================================
// 3. Role & Permission Filtering (4 School Roles + 19 School Permissions)
// ============================================================================

test("3. School roles (4) and permissions (19) are excluded for COLLEGE/ACADEMY and active for SCHOOL", async () => {
  assert.deepEqual([...SCHOOL_ONLY_ROLES].sort(), [
    "INVENTORY_STAFF",
    "LIBRARIAN",
    "PRINCIPAL",
    "VICE_PRINCIPAL",
  ]);
  assert.equal(SCHOOL_ONLY_PERMISSIONS.size, 19);

  const taggedPerms = ASSIGNABLE_PERMISSION_DEFINITIONS.filter((p) => p.schoolOnly);
  assert.equal(taggedPerms.length, 19);

  for (const perm of SCHOOL_ONLY_PERMISSIONS) {
    assert.equal(isSchoolOnlyPermission(perm), true);
  }
  const filteredCollege = filterPermissionsForInstitutionType([...SCHOOL_ONLY_PERMISSIONS, PERMISSIONS.STUDENTS_READ], "COLLEGE");
  assert.deepEqual(filteredCollege, [PERMISSIONS.STUDENTS_READ]);
  const filteredSchool = filterPermissionsForInstitutionType([...SCHOOL_ONLY_PERMISSIONS, PERMISSIONS.STUDENTS_READ], "SCHOOL");
  assert.equal(filteredSchool.length, 20);

  for (const role of SCHOOL_ONLY_ROLES) {
    assert.equal(isSchoolOnlyRole(role), true);
    assert.equal(isRoleAllowedForInstitutionType(role, "SCHOOL"), true);
    assert.equal(isRoleAllowedForInstitutionType(role, "COLLEGE"), false);
    assert.equal(isRoleAllowedForInstitutionType(role, "ACADEMY"), false);
    assert.equal(canAccessAdminPage(role, [...SCHOOL_ONLY_PERMISSIONS], "/admin", "COLLEGE"), false);
    assert.equal(isAdminPageAuthorized("/admin", role, [...SCHOOL_ONLY_PERMISSIONS], "COLLEGE"), false);
    assert.equal(portalRoleAllows("ADMIN", role, "COLLEGE"), false);
    assert.equal(portalRoleAllows("ADMIN", role, "SCHOOL"), true);
    assert.equal(resolvePostSetupLoginRedirect(role, "COLLEGE"), null);
    assert.equal(resolvePostSetupLoginRedirect(role, "SCHOOL"), "/admin/login");
  }
  assert.equal(getRoleLandingRoute("LIBRARIAN", "COLLEGE"), "/admin");
  assert.equal(getRoleLandingRoute("LIBRARIAN", "SCHOOL"), "/admin/library");
  assert.equal(getRoleLandingRoute("INVENTORY_STAFF", "ACADEMY"), "/admin");
  assert.equal(getRoleLandingRoute("INVENTORY_STAFF", "SCHOOL"), "/admin/inventory");

  // API enforcement on /api/admin/roles and /api/admin/staff
  const handleAdminApiError = createApiErrorHandler();
  for (const kind of ["COLLEGE", "ACADEMY"] as const) {
    const dbMock = {
      permission: { findMany: async () => [] },
      rolePermission: { findMany: async () => [] },
      role: { findMany: async () => [] },
      user: { findMany: async () => [] },
    };
    const roleRes = await withMockedModules(
      {
        "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
        "@/lib/security/admin-auth": {
          resolveAdminContext: async () => ({
            institutionId: INST_ID,
            userId: USER_ID,
            userRole: "ADMIN",
            permissions: ["ADMIN_ALL"],
            institutionType: kind,
          }),
          handleAdminApiError,
        },
        "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
      },
      ["app/api/admin/roles/route.ts"],
      async () => {
        const { GET } = require(path.join(ROOT, "app/api/admin/roles/route.ts"));
        const res = await GET(new NextRequest("http://localhost/api/admin/roles"));
        return res.json();
      }
    );
    const catalogCodes = (roleRes.permissionCatalog || []).map((p: any) => p.code);
    for (const sp of SCHOOL_ONLY_PERMISSIONS) {
      assert.equal(catalogCodes.includes(sp), false, `${kind} roles must omit ${sp}`);
    }

    const staffRes = await withMockedModules(
      {
        "@/lib/security/admin-auth": {
          resolveAdminContext: async () => ({
            institutionId: INST_ID,
            userId: USER_ID,
            userRole: "ADMIN",
            permissions: ["ADMIN_ALL"],
            institutionType: kind,
          }),
          requireActiveSubscription: async () => ({
            institutionId: INST_ID,
            userId: USER_ID,
            userRole: "ADMIN",
            permissions: ["ADMIN_ALL"],
            institutionType: kind,
          }),
          handleAdminApiError,
        },
        "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
        "@/lib/security/school-gate": { isSchoolInstitutionId: async () => false },
      },
      ["app/api/admin/staff/route.ts"],
      async () => {
        const { POST } = require(path.join(ROOT, "app/api/admin/staff/route.ts"));
        return await POST(new NextRequest("http://localhost/api/admin/staff", {
          method: "POST",
          body: JSON.stringify({ fullName: "Test Librarian", email: "lib@college.edu", role: "LIBRARIAN" }),
          headers: { "content-type": "application/json" },
        }));
      }
    );
    assert.equal(staffRes.status, 403, `${kind} POST /api/admin/staff must reject LIBRARIAN with 403`);
  }
});

// ============================================================================
// 4. UI / Sidebar / Executive Dashboard Gating Verification
// ============================================================================

test("4. UI sidebars, portal pages, and AdminDashboard gate School ERP features to isSchool", () => {
  const sidebarSrc = readSource("components/layout/Sidebar.tsx");
  assert.match(sidebarSrc, /isSchoolMode && item\.collegeOnly/);
  assert.match(sidebarSrc, /item\.schoolOnly && !isSchoolMode/);
  assert.match(sidebarSrc, /href: "\/student\/library", icon: BookOpen, schoolOnly: true/);
  assert.match(sidebarSrc, /href: "\/student\/certificates", icon: FileText \}/);
  assert.match(sidebarSrc, /href: "\/parent\/homework", icon: ClipboardList, schoolOnly: true/);
  assert.match(sidebarSrc, /href: "\/parent\/notices", icon: Bell, schoolOnly: true/);

  const adminSidebarSrc = readSource("components/layout/AdminSidebar.tsx");
  assert.match(adminSidebarSrc, /const effectiveSidebarKind =[\s\S]*institutionKind/);
  assert.match(adminSidebarSrc, /isFeatureEnabled\(effectiveSidebarKind,\s*"library"\)/);
  assert.match(adminSidebarSrc, /isFeatureEnabled\(effectiveSidebarKind,\s*"inventory"\)/);
  assert.match(adminSidebarSrc, /isFeatureEnabled\(effectiveSidebarKind,\s*"welfare"\)/);

  const teacherShellSrc = readSource("app/campus/[slug]/teacher/teacher-portal-shell.tsx");
  assert.match(teacherShellSrc, /isSchoolMode/);
  assert.match(teacherShellSrc, /isSchoolMode[\s\S]*href:\s*`\$\{base\}\/library`/);
  assert.match(teacherShellSrc, /isSchoolMode[\s\S]*href:\s*`\$\{base\}\/welfare`/);

  const dashboardSrc = readSource("components/admin/AdminDashboard.tsx");
  assert.match(dashboardSrc, /const effectiveTemplateKind =[\s\S]*institutionKind/);
  assert.match(dashboardSrc, /effectiveTemplateKind === "SCHOOL"\s*&&\s*dashboardData\?\.executiveAnalytics/);

  for (const uiFile of [
    "app/admin/settings/page.tsx",
    "app/admin/academics/academic-years/page.tsx",
    "app/admin/admissions/page.tsx",
    "app/admin/students/page.tsx",
    "app/admin/timetable/page.tsx",
    "app/admin/attendance/page.tsx",
    "app/admin/communication/page.tsx",
    "app/admin/fees/page.tsx",
    "app/admin/transport/page.tsx",
    "app/admin/reports/page.tsx",
  ]) {
    const src = readSource(uiFile);
    assert.match(src, /institutionKind === "SCHOOL"/, `${uiFile} must check institutionKind === "SCHOOL"`);
  }
});

// ============================================================================
// 5. Legacy Behaviour (COLLEGE/ACADEMY) vs School Behaviour (SCHOOL)
// ============================================================================

test("5a. Admissions seat capacity check runs for SCHOOL and is skipped for COLLEGE/ACADEMY", async () => {
  for (const instType of ["SCHOOL", "COLLEGE", "ACADEMY"] as InstitutionTypeKey[]) {
    let sectionForUpdateQueried = false;
    const dbMock = {
      institution: { findUnique: async () => ({ type: instType }) },
      $transaction: async (cb: any) => {
        const tx = {
          admissionApplication: {
            findFirst: async () => ({
              id: "app-1",
              institutionId: INST_ID,
              firstName: "Aarav",
              lastName: "Sharma",
              fullName: "Aarav Sharma",
              email: "aarav@example.com",
              phone: "9999999999",
              status: "APPROVED",
              convertedStudentId: null,
              courseId: "course-1",
              academicYearId: "ay-1",
              preferredSectionId: SECTION_ID,
            }),
            update: async () => ({}),
            updateMany: async () => ({ count: 1 }),
          },
          course: { findFirst: async () => ({ id: "course-1" }) },
          academicYear: { findFirst: async () => ({ id: "ay-1" }) },
          $queryRaw: async (strings: TemplateStringsArray) => {
            const sql = Array.isArray(strings) ? strings.join(" ") : String(strings || "");
            if (sql.includes('FROM "Section"') && sql.includes("FOR UPDATE")) {
              sectionForUpdateQueried = true;
              return [{ id: SECTION_ID, name: "A", maxCapacity: 30, classId: "cls-1" }];
            }
            if (sql.includes("information_schema.columns")) {
              return [{ exists: false }];
            }
            if (sql.includes("pg_attribute")) {
              return [];
            }
            return [];
          },
          student: {
            count: async () => 30,
            findFirst: async () => null,
          },
          $executeRaw: async () => 1,
        };
        return cb(tx);
      },
      $executeRaw: async () => 1,
    };

    const run = async () =>
      await withMockedModules(
        {
          "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
          "@/lib/billing/student-capacity": { assertStudentRegistrationCapacity: async () => {} },
          "@/lib/db/concurrency": {
            acquireInstitutionAdvisoryLock: async () => {},
            lockAdmissionForUpdate: async () => {},
            lockFeeInvoiceForUpdate: async () => {},
          },
        },
        ["lib/services/institution-admin.service.ts", "lib/security/school-gate.ts"],
        async () => {
          const svc = require(path.join(ROOT, "lib/services/institution-admin.service.ts"));
          return await svc.convertAdmissionApplicationToStudent(INST_ID, "app-1", { sectionId: SECTION_ID });
        }
      );

    if (instType === "SCHOOL") {
      await assert.rejects(run, /Seat capacity reached for Section A \(30\/30\)/);
      assert.equal(sectionForUpdateQueried, true);
    } else {
      const result = await run();
      assert.equal(result.success, true);
      assert.equal(sectionForUpdateQueried, false, `${instType} must not query Section FOR UPDATE capacity lock`);
    }
  }
});

test("5b. Attendance excludes holidays for SCHOOL and keeps all marked sessions for COLLEGE/ACADEMY", async () => {
  const holidayDate = new Date("2026-08-15T00:00:00.000Z");
  const workingDate = new Date("2026-08-14T00:00:00.000Z");
  const records = [
    { id: "r1", studentId: STUDENT_ID, institutionId: INST_ID, subjectId: SUBJ_ID, subject: { code: "MATH", name: "Math" }, date: workingDate, status: "PRESENT", recordedAt: workingDate },
    { id: "r2", studentId: STUDENT_ID, institutionId: INST_ID, subjectId: SUBJ_ID, subject: { code: "MATH", name: "Math" }, date: holidayDate, status: "ABSENT", recordedAt: holidayDate },
  ];

  for (const instType of ["SCHOOL", "COLLEGE"] as const) {
    const resJson = await withMockedModules(
      {
        "@/lib/security/division-context": {
          resolveAuthorizedDivisionFilter: async () => ({
            context: { institutionId: INST_ID, permissions: ["ADMIN_ALL"], userRole: "ADMIN", institutionType: instType },
            divisionId: undefined,
          }),
        },
        "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
        "@/lib/services/institution-admin.service": {
          getAttendanceRecords: async () => records,
          markStudentAttendance: async () => [],
        },
        "@/lib/services/attendance-calendar-context": {
          loadInstitutionCalendarExclusions: async () => ({
            holidayDates: ["2026-08-15"],
            weekendDays: [],
          }),
        },
      },
      ["app/api/admin/attendance/route.ts"],
      async () => {
        const { GET } = require(path.join(ROOT, "app/api/admin/attendance/route.ts"));
        const res = await GET(new NextRequest("http://localhost/api/admin/attendance"));
        return res.json();
      }
    );

    if (instType === "SCHOOL") {
      assert.equal(resJson.metrics.countableSessions, 1);
      assert.equal(resJson.metrics.percentage, 100);
      assert.ok(resJson.calendarExclusions);
    } else {
      assert.equal(resJson.metrics.countableSessions, 2);
      assert.equal(resJson.metrics.percentage, 50);
      assert.equal(resJson.calendarExclusions, undefined);
    }
  }
});

test("5c. Report cards use GradingScale/SchoolPolicy for SCHOOL and legacy rules/ranks for COLLEGE/ACADEMY", async () => {
  const dbMock = {
    student: {
      findMany: async () => [
        {
          id: STUDENT_ID,
          firstName: "Asha",
          lastName: "Rao",
          rollNumber: "R01",
          admissionNumber: "ADM1",
          currentDivision: { name: "High", type: "SCHOOL" },
          enrollments: [{ academicYearId: "ay-1", class: { name: "Grade 5", gradeLevel: "5", stream: null } }],
        },
      ],
    },
    academicTerm: { findFirst: async () => null },
    gradingScale: {
      findMany: async () => [
        { grade: "CUSTOM-PASS", minPercentage: 50, maxPercentage: 100, gradePoint: 9, isPassing: true, description: "Custom" },
        { grade: "CUSTOM-FAIL", minPercentage: 0, maxPercentage: 49.99, gradePoint: 0, isPassing: false, description: "Fail" },
      ],
    },
    schoolPolicy: {
      findFirst: async () => ({ minPassPercentage: 50, showRankOnReportCard: true, iaWeightage: 20, examWeightage: 80 }),
    },
    assessmentRecord: {
      findMany: async () => [
        {
          studentId: STUDENT_ID,
          subjectId: SUBJ_ID,
          assessmentName: "Term 1",
          maxMarks: 100,
          marksObtained: 40, // 40%: PASSED in legacy (33% rule), FAILED under SchoolPolicy (50% rule)
          remarks: null,
          subject: { id: SUBJ_ID, name: "Science", code: "SCI" },
        },
      ],
    },
    attendanceRecord: { findMany: async () => [] },
    examResult: { findMany: async () => [] },
  };

  for (const instType of ["SCHOOL", "COLLEGE"] as const) {
    const body = await withMockedModules(
      {
        "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
        "@/lib/security/division-context": {
          resolveDivisionContext: async () => ({ institutionId: INST_ID, userId: USER_ID }),
        },
        "@/lib/security/support-access": { requireReadReq: async () => {} },
        "@/lib/security/school-gate": {
          isSchoolInstitutionId: async () => instType === "SCHOOL",
        },
        "@/lib/services/attendance-calendar-context": {
          loadInstitutionCalendarExclusions: async () => ({ holidayDates: new Set(), weekendDays: new Set() }),
        },
      },
      ["app/api/admin/academics/report-cards/route.ts"],
      async () => {
        const { GET } = require(path.join(ROOT, "app/api/admin/academics/report-cards/route.ts"));
        const res = await GET(new NextRequest(`http://localhost/api/admin/academics/report-cards?studentId=${STUDENT_ID}`));
        return res.json();
      }
    );

    if (instType === "SCHOOL") {
      assert.equal(body.data[0].subjects[0].grade, "CUSTOM-FAIL");
      assert.equal(body.data[0].totals.resultStatus, "NEEDS_IMPROVEMENT");
      assert.ok(body.policy);
    } else {
      assert.equal(body.data[0].subjects[0].grade, "D"); // calculateGradeLetter(40) === "D"
      assert.equal(body.data[0].totals.resultStatus, "PASSED"); // >= 33%
      assert.equal(body.policy, undefined);
    }
  }
});

test("5d. Library routes legacy ApprovalRequest for COLLEGE/ACADEMY and Phase 6 relational tables for SCHOOL", async () => {
  let relationalCalls = 0;
  let legacyApprovalReads = 0;
  const dbMock = {
    approvalRequest: {
      findMany: async () => {
        legacyApprovalReads += 1;
        return [
          {
            id: BOOK_ID,
            institutionId: INST_ID,
            title: "Legacy Algorithms",
            requestedDataJson: JSON.stringify({ isbn: "978-1", author: "CLRS", category: "CS", totalCopies: 4, availableCopies: 3 }),
            createdAt: new Date(),
          },
        ];
      },
    },
  };

  for (const instType of ["SCHOOL", "COLLEGE", "ACADEMY"] as const) {
    relationalCalls = 0;
    legacyApprovalReads = 0;
    const isSchool = instType === "SCHOOL";

    const json = await withMockedModules(
      {
        "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
        "@/lib/security/school-gate": { isSchoolInstitutionId: async () => isSchool },
        "@/lib/security/admin-auth": {
          resolveAdminContext: async () => ({
            institutionId: INST_ID,
            userId: USER_ID,
            permissions: ["ADMIN_ALL"],
            userRole: "ADMIN",
            institutionType: instType,
          }),
          requireActiveSubscription: async () => ({
            institutionId: INST_ID,
            userId: USER_ID,
            permissions: ["ADMIN_ALL"],
            userRole: "ADMIN",
            institutionType: instType,
          }),
          handleAdminApiError: createApiErrorHandler(),
        },
        "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
        "@/lib/services/library.service": {
          getLibraryBooks: async () => {
            relationalCalls += 1;
            return [{ id: BOOK_ID, title: "School Relational Book", totalCopies: 5, availableCopies: 5 }];
          },
          getLegacyLibraryBooks: async (id: string, filters?: any) => {
            const legacy = require(path.join(ROOT, "lib/services/library-legacy.service.ts"));
            return legacy.getLegacyLibraryBooks(id, filters);
          },
        },
      },
      ["app/api/admin/library/route.ts", "lib/services/library-legacy.service.ts"],
      async () => {
        const { GET } = require(path.join(ROOT, "app/api/admin/library/route.ts"));
        const res = await GET(new NextRequest("http://localhost/api/admin/library"));
        return res.json();
      }
    );

    if (isSchool) {
      assert.equal(relationalCalls, 1);
      assert.equal(legacyApprovalReads, 0);
      assert.equal(json.data[0].title, "School Relational Book");
    } else {
      assert.equal(relationalCalls, 0);
      assert.equal(legacyApprovalReads, 1);
      assert.equal(json.data[0].title, "Legacy Algorithms");
    }
  }
});

test("5e. Transport omits vehicles/expiry/rosters and uses PlatformSetting for COLLEGE/ACADEMY", async () => {
  let settingKeyRead = "";
  const dbMock = {
    platformSetting: {
      findUnique: async ({ where }: any) => {
        settingKeyRead = where.key;
        return { value: [{ id: "cat-1", routeNumber: "R1", routeName: "North", vehicleNumber: "KA01", capacity: 40 }] };
      },
    },
    transportVehicle: { count: async () => 1 },
    transportRoute: {
      findMany: async () => [
        {
          id: "norm-1",
          routeNumber: "S1",
          routeName: "School Route",
          vehicleId: "veh-1",
          status: "ACTIVE",
          stops: [],
          updatedAt: new Date(),
          vehicle: {
            vehicleNumber: "KA02",
            seatingCapacity: 35,
            driverName: "Driver",
            driverContact: "999",
          },
        },
      ],
    },
  };

  for (const instType of ["SCHOOL", "COLLEGE"] as const) {
    settingKeyRead = "";
    const isSchool = instType === "SCHOOL";

    const catalog = await withMockedModules(
      {
        "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
        "@/lib/security/school-gate": { isSchoolInstitutionId: async () => isSchool },
        "@/lib/transport/schema-capabilities": {
          detectTransportSchemaCapabilities: async () => ({
            transportVehicleExtended: true,
            transportStopsTable: false,
          }),
        },
      },
      ["lib/services/institution-admin.service.ts", "lib/services/transport-legacy.service.ts", "lib/services/transport.service.ts"],
      async () => {
        const svc = require(path.join(ROOT, "lib/services/institution-admin.service.ts"));
        return await svc.getTransportCatalog(INST_ID);
      }
    );

    if (isSchool) {
      assert.equal(settingKeyRead, "");
      assert.equal(catalog[0].id, "norm-1");
    } else {
      assert.equal(settingKeyRead, `transport_catalog:${INST_ID}`);
      assert.equal(catalog[0].id, "cat-1");
    }
  }

  const collegeGet = await withMockedModules(
    {
      "@/lib/security/school-gate": { isSchoolInstitutionId: async () => false },
      "@/lib/security/admin-auth": {
        resolveAdminContext: async () => ({ institutionId: INST_ID, institutionType: "ACADEMY" }),
        requireActiveSubscription: async () => ({ institutionId: INST_ID, institutionType: "ACADEMY" }),
        handleAdminApiError: createApiErrorHandler(),
      },
      "@/lib/security/support-access": { requireReadReq: async () => {} },
      "@/lib/super-admin/feature-access": { requireInstitutionFeatureAccess: async () => {} },
      "@/lib/services/institution-admin.service": {
        getTransportAllocations: async () => [],
        getTransportCatalog: async () => [],
        getTransportMaintenance: async () => [],
      },
    },
    ["app/api/admin/transport/route.ts"],
    async () => {
      const { GET } = require(path.join(ROOT, "app/api/admin/transport/route.ts"));
      const res = await GET(new NextRequest("http://localhost/api/admin/transport"));
      return res.json();
    }
  );
  assert.equal("vehicles" in collegeGet, false);
  assert.equal("expiryAlerts" in collegeGet, false);
  assert.equal("rosters" in collegeGet, false);
});

test("5f. Fees single-invoice legacy path & receipt cancellation skip vs SCHOOL instalments & cancellation block", async () => {
  for (const instType of ["SCHOOL", "COLLEGE"] as const) {
    const createdInvoices: any[] = [];
    const dbMock = {
      institution: { findUnique: async () => ({ type: instType }) },
      student: { findMany: async () => [{ id: STUDENT_ID }] },
      transportAllocation: { findMany: async () => [] },
      hostelAllocation: { findMany: async () => [] },
      $transaction: async (cb: any) => {
        const tx = {
          feeInvoice: {
            count: async () => 0,
            create: async ({ data }: any) => {
              createdInvoices.push(data);
              return { id: `inv-${createdInvoices.length}`, ...data, items: [] };
            },
          },
        };
        return cb(tx);
      },
      $executeRaw: async () => 1,
    };
    const res = await withMockedModules(
      {
        "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
        "@/lib/db/concurrency": {
          acquireInstitutionAdvisoryLock: async () => {},
          lockAdmissionForUpdate: async () => {},
          lockFeeInvoiceForUpdate: async () => {},
        },
        "@/lib/security/school-gate": { isSchoolInstitutionId: async () => instType === "SCHOOL" },
      },
      ["lib/services/institution-admin.service.ts"],
      async () => {
        const svc = require(path.join(ROOT, "lib/services/institution-admin.service.ts"));
        return await svc.assignFeeStructure(INST_ID, {
          title: "Annual Tuition",
          totalAmount: 10000,
          dueDate: new Date("2026-06-01"),
          studentIds: [STUDENT_ID],
          instalments: [
            { label: "Term 1", percentage: 50, dueDate: "2026-06-01" },
            { label: "Term 2", percentage: 50, dueDate: "2026-09-01" },
          ],
        });
      }
    );
    assert.equal(res.assignedCount, instType === "SCHOOL" ? 2 : 1);
    assert.equal(createdInvoices.length, instType === "SCHOOL" ? 2 : 1);
  }

  const receiptDb = {
    feeReceipt: {
      findFirst: async () => ({ status: "CANCELLED", cancellationReason: "Typo" }),
    },
  };
  for (const instType of ["SCHOOL", "COLLEGE"] as const) {
    const res = await withMockedModules(
      {
        "@/lib/db": { __esModule: true, default: receiptDb, db: receiptDb },
        "@/lib/security/school-gate": { isSchoolInstitutionId: async () => instType === "SCHOOL" },
        "@/lib/security/admin-auth": {
          resolveAdminContext: async () => ({ institutionId: INST_ID, institutionType: instType }),
          handleAdminApiError: createApiErrorHandler(),
        },
        "@/lib/security/support-access": { requireReadReq: async () => {} },
        "@/lib/services/fee-receipt-pdf.service": {
          loadReceiptPdfModel: async () => ({ receipt: { receiptNumber: "REC-01" } }),
          renderFeeReceiptPdf: async () => Buffer.from("PDF"),
          renderFeeReceiptHtml: () => "<html/>",
        },
      },
      ["app/api/admin/fees/receipts/route.ts"],
      async () => {
        const { GET } = require(path.join(ROOT, "app/api/admin/fees/receipts/route.ts"));
        return await GET(new NextRequest("http://localhost/api/admin/fees/receipts?download=1&receiptNumber=REC-01"));
      }
    );
    assert.equal(res.status, instType === "SCHOOL" ? 409 : 200);
  }
});

test("5g. LMS allowDownload and assignment allowResubmission enforce for SCHOOL and bypass for COLLEGE/ACADEMY", async () => {
  const dbMock = {
    student: { findUnique: async () => ({ currentSemester: 1, currentSection: "A" }) },
    lmsCourseMaterial: {
      findMany: async () => [
        {
          id: "mat-1",
          title: "Notes",
          description: "Unit 1",
          fileUrl: "/api/shared/files?key=notes.pdf",
          fileType: "PDF",
          unitNumber: 1,
          allowDownload: false,
          uploadedAt: new Date(),
          subject: { code: "CS1", name: "Comp" },
        },
      ],
    },
    assignment: {
      findMany: async () => [],
      findFirst: async () => ({
        id: "asg-1",
        institutionId: INST_ID,
        dueDate: new Date(Date.now() + 86400000),
        allowResubmission: false,
      }),
    },
    assignmentSubmission: {
      findUnique: async () => ({ id: "sub-1", status: "SUBMITTED" }),
      upsert: async () => ({ id: "sub-1", status: "SUBMITTED" }),
    },
    quiz: { findMany: async () => [] },
    approvalRequest: { findMany: async () => [] },
  };

  for (const instType of ["SCHOOL", "COLLEGE"] as const) {
    const isSchool = instType === "SCHOOL";
    const mocks = {
      "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
      "@/lib/security/school-gate": { isSchoolInstitutionId: async () => isSchool },
      "@/lib/auth/session": {
        requireAuth: async () => ({ userId: USER_ID, institutionId: INST_ID, role: "STUDENT", studentId: STUDENT_ID }),
      },
      "@/lib/security/authorize": {
        assertStudentPasswordChanged: () => {},
        authorizeStudentOrParentAccess: async () => ({ studentId: STUDENT_ID }),
      },
    };

    const lmsJson = await withMockedModules(mocks, ["app/api/student/lms/route.ts"], async () => {
      const { GET } = require(path.join(ROOT, "app/api/student/lms/route.ts"));
      const res = await GET(new NextRequest("http://localhost/api/student/lms"));
      return res.json();
    });
    assert.equal(lmsJson.data.materials[0].fileUrl, isSchool ? null : "/api/shared/files?key=notes.pdf");

    const asgRes = await withMockedModules(mocks, ["app/api/student/assignments/route.ts"], async () => {
      const { POST } = require(path.join(ROOT, "app/api/student/assignments/route.ts"));
      return await POST(new NextRequest("http://localhost/api/student/assignments", {
        method: "POST",
        body: JSON.stringify({ assignmentId: "asg-1", textContent: "Updated" }),
        headers: { "content-type": "application/json" },
      }));
    });
    assert.equal(asgRes.status, isSchool ? 403 : 200);
  }
});

test("5h. Server-side portal page guards redirect COLLEGE/ACADEMY before rendering and allow SCHOOL", async () => {
  const {
    requireSchoolPortalPageWithDeps,
    requireSchoolTeacherPageWithDeps,
  } = require(path.join(ROOT, "lib/security/portal-page-guard-core.ts"));

  class RedirectSignal extends Error {
    constructor(public target: string) {
      super(`REDIRECT:${target}`);
    }
  }
  const makeRedirect = () => (url: string): never => {
    throw new RedirectSignal(url);
  };

  for (const role of ["STUDENT", "PARENT"] as const) {
    const expectedDash = role === "PARENT" ? "/parent/dashboard" : "/student/dashboard";

    for (const instType of ["COLLEGE", "ACADEMY"] as const) {
      await assert.rejects(
        () =>
          requireSchoolPortalPageWithDeps(role, {
            connection: async () => {},
            getSession: async () => ({ userId: USER_ID, role, passwordSig: "sig-ok" }),
            findUserById: async () => ({
              id: USER_ID,
              email: "u@test.edu",
              fullName: "Test User",
              role,
              institutionId: INST_ID,
              isActive: true,
              status: "ACTIVE",
              passwordHash: "hash",
            }),
            computePasswordSignature: () => "sig-ok",
            redirect: makeRedirect(),
            resolveBranding: async () => ({ institutionType: instType } as any),
          }),
        (err: any) => err instanceof RedirectSignal && err.target === expectedDash
      );
    }

    // Fallback check when resolveBranding returns null -> uses getInstitutionTypeById
    await assert.rejects(
      () =>
        requireSchoolPortalPageWithDeps(role, {
          connection: async () => {},
          getSession: async () => ({ userId: USER_ID, role, passwordSig: "sig-ok" }),
          findUserById: async () => ({
            id: USER_ID,
            email: "u@test.edu",
            fullName: "Test User",
            role,
            institutionId: INST_ID,
            isActive: true,
            status: "ACTIVE",
            passwordHash: "hash",
          }),
          computePasswordSignature: () => "sig-ok",
          redirect: makeRedirect(),
          resolveBranding: async () => null,
          getInstitutionTypeById: async () => "COLLEGE",
        }),
      (err: any) => err instanceof RedirectSignal && err.target === expectedDash
    );

    const okAuth = await requireSchoolPortalPageWithDeps(role, {
      connection: async () => {},
      getSession: async () => ({ userId: USER_ID, role, passwordSig: "sig-ok" }),
      findUserById: async () => ({
        id: USER_ID,
        email: "s@school.edu",
        fullName: "School User",
        role,
        institutionId: INST_ID,
        isActive: true,
        status: "ACTIVE",
        passwordHash: "hash",
      }),
      computePasswordSignature: () => "sig-ok",
      redirect: makeRedirect(),
      resolveBranding: async () => ({ institutionType: "SCHOOL" } as any),
    });
    assert.equal(okAuth.role, role);
  }

  for (const instType of ["COLLEGE", "ACADEMY"] as const) {
    await assert.rejects(
      () =>
        requireSchoolTeacherPageWithDeps("my-campus", {
          connection: async () => {},
          getTeacherSession: async () => ({ institution: { type: instType } }),
          redirect: makeRedirect(),
        }),
      (err: any) => err instanceof RedirectSignal && err.target === "/campus/my-campus/teacher"
    );
  }

  const okTeacher = await requireSchoolTeacherPageWithDeps("my-school", {
    connection: async () => {},
    getTeacherSession: async () => ({ institution: { type: "SCHOOL" } }),
    redirect: makeRedirect(),
  });
  assert.equal(okTeacher.institution?.type, "SCHOOL");

  const serverGuardedPages = [
    ["app/student/library/page.tsx", "requireSchoolPortalPage"],
    ["app/parent/homework/page.tsx", "requireSchoolPortalPage"],
    ["app/parent/study-materials/page.tsx", "requireSchoolPortalPage"],
    ["app/parent/examinations/page.tsx", "requireSchoolPortalPage"],
    ["app/parent/notices/page.tsx", "requireSchoolPortalPage"],
    ["app/campus/[slug]/teacher/library/page.tsx", "requireSchoolTeacherPage"],
    ["app/campus/[slug]/teacher/welfare/page.tsx", "requireSchoolTeacherPage"],
  ];
  for (const [relPath, expectedGuard] of serverGuardedPages) {
    const src = readSource(relPath);
    assert.doesNotMatch(src, /^["']use client["']/m, `${relPath} must be a Server Component`);
    assert.match(src, new RegExp(expectedGuard), `${relPath} must call ${expectedGuard}`);
  }
});

test("5i. GET /api/admin/timetable returns calendarConfig only for SCHOOL and omits it for COLLEGE/ACADEMY", async () => {
  for (const instType of ["SCHOOL", "COLLEGE", "ACADEMY"] as const) {
    let calendarLookups = 0;
    const dbMock = {
      timetableSlot: { findMany: async () => [], count: async () => 0 },
    };
    const json = await withMockedModules(
      {
        "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
        "@/lib/security/division-context": {
          resolveAuthorizedDivisionFilter: async () => ({
            context: { institutionId: INST_ID, permissions: ["ADMIN_ALL"], userRole: "ADMIN", institutionType: instType },
            divisionId: undefined,
          }),
        },
        "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
        "@/lib/security/school-gate": { isSchoolInstitutionId: async () => instType === "SCHOOL" },
        "@/lib/services/attendance-calendar-context": {
          loadInstitutionCalendarExclusions: async () => {
            calendarLookups += 1;
            return { holidayDates: ["2026-08-15"], weekendDays: ["SUNDAY"], workingDays: [], holidayTitlesByDate: {} };
          },
        },
      },
      ["app/api/admin/timetable/route.ts"],
      async () => {
        const { GET } = require(path.join(ROOT, "app/api/admin/timetable/route.ts"));
        const res = await GET(new NextRequest("http://localhost/api/admin/timetable"));
        return res.json();
      }
    );

    if (instType === "SCHOOL") {
      assert.equal(calendarLookups, 1);
      assert.ok(json.calendarConfig);
    } else {
      assert.equal(calendarLookups, 0);
      assert.equal(json.calendarConfig, undefined);
    }
  }
});

test("5j. Teacher timetable queries School tables/calendar only for SCHOOL and keeps legacy ApprovalRequest substitutions for COLLEGE/ACADEMY", async () => {
  for (const instType of ["SCHOOL", "COLLEGE", "ACADEMY"] as const) {
    const isSchool = instType === "SCHOOL";
    let dbSubCalls = 0;
    let periodConfigCalls = 0;
    let calendarCalls = 0;

    const todayWeekday = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", weekday: "long" })
      .format(new Date())
      .toUpperCase();
    const slotRow = {
      id: "slot-1",
      institutionId: INST_ID,
      academicYearId: SECTION_ID,
      teacherId: USER_ID,
      dayOfWeek: todayWeekday,
      startTime: "09:00",
      endTime: "10:00",
      roomNumber: "101",
      status: "ACTIVE",
      section: "A",
      sectionId: SECTION_ID,
      subjectId: SUBJ_ID,
      subject: { id: SUBJ_ID, code: "CS1", name: "Computing" },
      sectionRel: { id: SECTION_ID, name: "A", classId: "cls-1", class: { name: "Class 1" } },
      periodConfig: null,
    };

    const prismaMock = {
      teachers: { findFirst: async () => ({ id: USER_ID, userId: USER_ID, institutionId: INST_ID }) },
      staff: { findFirst: async () => null },
      users: { findFirst: async () => ({ id: USER_ID, institutionId: INST_ID, name: "Prof. Rao", fullName: "Prof. Rao", email: "rao@test.edu" }) },
      academic_years: { findFirst: async () => ({ id: SECTION_ID, name: "2026-27", startDate: new Date(), endDate: new Date(), isCurrent: true }) },
      timetable_slots: { findMany: async () => [slotRow] },
      approval_requests: {
        findMany: async ({ where }: any) => {
          if (where?.requestType === "TIMETABLE_SUBSTITUTION") {
            return [
              {
                requestedDataJson: JSON.stringify({
                  slotId: "slot-1",
                  absentTeacherId: USER_ID,
                  substituteTeacherId: "sub-t1",
                  substituteTeacherName: "Legacy Sub",
                }),
              },
            ];
          }
          return [];
        },
      },
      timetableSubstitution: {
        findMany: async () => {
          dbSubCalls += 1;
          return [];
        },
      },
      periodConfig: {
        findMany: async () => {
          periodConfigCalls += 1;
          return [{ periodNumber: 1, name: "Period 1", startTime: "09:00", endTime: "10:00", isBreak: false, type: "TEACHING" }];
        },
      },
    };

    const result = await withMockedModules(
      {
        "@/lib/db": { __esModule: true, prisma: prismaMock, default: prismaMock, db: prismaMock },
        "@/lib/prisma": { __esModule: true, prisma: prismaMock, default: prismaMock },
        "@/lib/security/school-gate": { isSchoolInstitutionId: async () => isSchool },
        "@/lib/services/attendance-calendar-context": {
          loadInstitutionCalendarExclusions: async () => {
            calendarCalls += 1;
            return { holidayDates: ["2026-08-15"], weekendDays: ["SUNDAY"], workingDays: [], holidayTitlesByDate: {} };
          },
        },
        "@/lib/auth/session": { getSession: async () => null },
        "@/lib/auth/teacher-session": {
          resolveInstitution: async () => ({ id: INST_ID, name: "Test Inst", slug: "test-inst", type: instType }),
          verifyTeacherSession: async () => null,
          getTeacherSessionToken: async () => null,
          getTeacherSession: async () => ({
            user: { id: USER_ID, email: "rao@test.edu", name: "Prof. Rao", fullName: "Prof. Rao" },
            teacher: { id: USER_ID, userId: USER_ID, institutionId: INST_ID },
            institution: { id: INST_ID, name: "Test Inst", slug: "test-inst", type: instType },
            profile: { employeeCode: "T1", departmentName: "CS", designation: "Teacher" },
            activeRole: "teacher",
            availableRoles: ["teacher"],
            academicYears: [{ id: SECTION_ID, name: "2026-27" }],
            currentAcademicYear: { id: SECTION_ID, name: "2026-27" },
          }),
          invalidateTeacherSessionCache: () => {},
          TeacherAuthError: class TeacherAuthError extends Error {},
        },
        "@/lib/auth/teacher-divisions": { getTeacherAssignedDivisions: async () => [] },
        "@/lib/services/audit.service": { recordAudit: async () => {} },
        "@/lib/services/notification.service": {
          filterVisiblePlatformAnnouncements: async (n: any[]) => n,
          notifyStudentAndParents: async () => {},
          sendNotification: async () => {},
        },
      },
      ["lib/services/teacher.service.ts"],
      async () => {
        const svc = require(path.join(ROOT, "lib/services/teacher.service.ts"));
        const pageData = await svc.getTimetablePageData("test-inst");
        return pageData;
      }
    );

    if (isSchool) {
      assert.equal(dbSubCalls, 1);
      assert.equal(periodConfigCalls, 2); // getWeeklyTimetable + getTimetablePageData
      assert.equal(calendarCalls, 1);
      assert.equal(result.periods.length, 1);
      assert.deepEqual(result.calendarConfig.holidayDates, ["2026-08-15"]);
    } else {
      assert.equal(dbSubCalls, 0);
      assert.equal(periodConfigCalls, 0);
      assert.equal(calendarCalls, 0);
      assert.deepEqual(result.periods, []);
      assert.deepEqual(result.calendarConfig.holidayDates, []);
      assert.equal(result.slots[0].isSubstituted, true);
      assert.match(result.slots[0].substitutedFor, /Legacy Sub/);
    }
  }

  const timetableClientSrc = readSource("app/campus/[slug]/teacher/timetable/timetable-client.tsx");
  assert.match(timetableClientSrc, /isSchoolMode/);
  assert.match(timetableClientSrc, /activeCalendarConfig/);
});

test("5k. Teacher assignment & LMS service methods persist and expose allowResubmission/allowDownload only for SCHOOL", async () => {
  for (const instType of ["SCHOOL", "COLLEGE", "ACADEMY"] as const) {
    const isSchool = instType === "SCHOOL";
    let lastAsgCreateData: any = null;
    let lastAsgMetaJson: any = null;
    let lastLmsCreateData: any = null;
    let lastLmsMetaJson: any = null;

    const prismaMock = {
      teachers: { findFirst: async () => ({ id: USER_ID, userId: USER_ID, institutionId: INST_ID }) },
      staff: { findFirst: async () => null },
      users: { findFirst: async () => ({ id: USER_ID, institutionId: INST_ID, name: "Faculty", fullName: "Faculty", email: "f@test.edu" }) },
      academic_years: { findFirst: async () => ({ id: SECTION_ID, name: "2026-27", startDate: new Date(), endDate: new Date(), isCurrent: true }) },
      subjects: { findFirst: async () => ({ id: SUBJ_ID, institutionId: INST_ID, name: "Physics", courseId: "cls-1", course: { name: "BSc" } }) },
      timetable_slots: {
        findFirst: async () => ({ id: "slot-1" }),
        findMany: async () => [
          {
            id: "slot-1",
            institutionId: INST_ID,
            teacherId: USER_ID,
            sectionId: SECTION_ID,
            subjectId: SUBJ_ID,
            dayOfWeek: "MONDAY",
            startTime: "09:00",
            endTime: "10:00",
            subject: { id: SUBJ_ID, name: "Physics", course: { id: "cls-1", name: "BSc" } },
            sectionRel: { id: SECTION_ID, name: "A", classId: "cls-1", class: { name: "Sem 1" } },
          },
        ],
      },
      students: { findMany: async () => [], groupBy: async () => [] },
      assignments: {
        findMany: async () => [
          {
            id: "asg-1",
            institutionId: INST_ID,
            subjectId: SUBJ_ID,
            title: "HW 1",
            description: "Solve Q1",
            dueDate: new Date(Date.now() + 86400000),
            totalPoints: 20,
            attachmentUrl: null,
            allowResubmission: true,
            createdAt: new Date(),
            subject: { name: "Physics", courseId: "cls-1", course: { name: "BSc" } },
            submissions: [],
          },
        ],
      },
      lms_course_materials: {
        findMany: async () => [
          {
            id: "lm-1",
            institutionId: INST_ID,
            subjectId: SUBJ_ID,
            title: "Unit Notes",
            description: "Notes",
            fileUrl: "/uploads/notes.pdf",
            fileType: "PDF",
            fileSizeBytes: 1024,
            unitNumber: 1,
            allowDownload: false,
            uploadedAt: new Date(),
            subject: { name: "Physics", courseId: "cls-1", course: { name: "BSc" } },
          },
        ],
      },
      approval_requests: {
        findMany: async ({ where }: any) => {
          if (where?.requestType === "ASSIGNMENT_META") {
            return [{ id: "m1", userId: USER_ID, requestedDataJson: JSON.stringify({ assignmentId: "asg-1", sectionId: SECTION_ID, section: "A", allowResubmission: true }) }];
          }
          if (where?.requestType === "LMS_MATERIAL_META") {
            return [{ requestedDataJson: JSON.stringify({ materialId: "lm-1", allowDownload: false }) }];
          }
          return [];
        },
      },
      $transaction: async (cb: any) =>
        cb({
          assignments: {
            create: async ({ data }: any) => {
              lastAsgCreateData = data;
              return data;
            },
          },
          lms_course_materials: {
            create: async ({ data }: any) => {
              lastLmsCreateData = data;
              return data;
            },
          },
          approval_requests: {
            create: async ({ data }: any) => {
              if (data.requestType === "ASSIGNMENT_META") lastAsgMetaJson = JSON.parse(data.requestedDataJson);
              if (data.requestType === "LMS_MATERIAL_META") lastLmsMetaJson = JSON.parse(data.requestedDataJson);
              return data;
            },
          },
          students: { findMany: async () => [] },
          assignment_submissions: { createMany: async () => ({ count: 0 }) },
          audit_logs: { create: async () => ({}) },
        }),
    };

    const futureDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const out = await withMockedModules(
      {
        "@/lib/db": { __esModule: true, prisma: prismaMock, default: prismaMock, db: prismaMock },
        "@/lib/prisma": { __esModule: true, prisma: prismaMock, default: prismaMock },
        "@/lib/security/school-gate": { isSchoolInstitutionId: async () => isSchool },
        "@/lib/auth/session": { getSession: async () => null },
        "@/lib/auth/teacher-session": {
          resolveInstitution: async () => ({ id: INST_ID, name: "Test Inst", slug: "test-inst", type: instType }),
          verifyTeacherSession: async () => ({ institutionSlug: "test-inst", institutionId: INST_ID }),
          getTeacherSessionToken: async () => "mock-teacher-token",
          getTeacherSession: async () => ({
            user: { id: USER_ID, email: "f@test.edu", name: "Faculty", fullName: "Faculty" },
            teacher: { id: USER_ID, userId: USER_ID, institutionId: INST_ID },
            institution: { id: INST_ID, name: "Test Inst", slug: "test-inst", type: instType },
            profile: { employeeCode: "T1", departmentName: "Physics", designation: "Teacher" },
            activeRole: "teacher",
            availableRoles: ["teacher"],
            academicYears: [{ id: SECTION_ID, name: "2026-27" }],
            currentAcademicYear: { id: SECTION_ID, name: "2026-27" },
          }),
          invalidateTeacherSessionCache: () => {},
          TeacherAuthError: class TeacherAuthError extends Error {},
        },
        "@/lib/auth/teacher-divisions": { getTeacherAssignedDivisions: async () => [] },
        "@/lib/services/audit.service": { recordAudit: async () => {} },
        "@/lib/services/notification.service": {
          filterVisiblePlatformAnnouncements: async (n: any[]) => n,
          notifyStudentAndParents: async () => {},
          sendNotification: async () => {},
        },
      },
      ["lib/services/teacher.service.ts"],
      async () => {
        const svc = require(path.join(ROOT, "lib/services/teacher.service.ts"));
        const listedAsg = await svc.getAssignments();
        const createdAsg = await svc.createAssignment({
          classId: "cls-1",
          className: "BSc",
          sectionId: SECTION_ID,
          section: "A",
          subjectId: SUBJ_ID,
          subjectName: "Physics",
          title: "Lab Report",
          description: "Write observations",
          dueDate: futureDate,
          maxMarks: 25,
          allowLateSubmission: true,
          allowResubmission: true,
        });
        const listedLms = await svc.getLearningMaterials();
        const createdLms = await svc.createLearningMaterial({
          classId: "cls-1",
          className: "BSc",
          section: "A",
          subjectId: SUBJ_ID,
          subjectName: "Physics",
          unit: "Unit 1",
          title: "Optics PDF",
          type: "PDF",
          fileUrl: "/uploads/optics.pdf",
          isPublished: false,
          allowDownload: false,
        });
        return { listedAsg, createdAsg, listedLms, createdLms };
      }
    );

    if (isSchool) {
      assert.equal(out.listedAsg[0].allowResubmission, true);
      assert.equal(out.createdAsg.allowResubmission, true);
      assert.equal(lastAsgCreateData.allowResubmission, true);
      assert.equal(lastAsgMetaJson.allowResubmission, true);
      assert.equal(out.listedLms[0].allowDownload, false);
      assert.equal(out.createdLms.allowDownload, false);
      assert.equal(lastLmsCreateData.allowDownload, false);
      assert.equal(lastLmsMetaJson.allowDownload, false);
    } else {
      assert.equal("allowResubmission" in out.listedAsg[0], false);
      assert.equal("allowResubmission" in out.createdAsg, false);
      assert.equal("allowResubmission" in lastAsgCreateData, false);
      assert.equal("allowResubmission" in lastAsgMetaJson, false);
      assert.equal("allowDownload" in out.listedLms[0], false);
      assert.equal("allowDownload" in out.createdLms, false);
      assert.equal("allowDownload" in lastLmsCreateData, false);
      assert.equal("allowDownload" in lastLmsMetaJson, false);
    }
  }
});

test("5l. Minor guards: updateStudent rejects TRANSFERRED & skips school health/pickup fields for non-school; NotificationDropdown gates alerts", async () => {
  for (const instType of ["SCHOOL", "COLLEGE"] as const) {
    const isSchool = instType === "SCHOOL";
    let writtenStudentData: any = null;
    const dbMock = {
      $transaction: async (cb: any) =>
        cb({
          student: {
            findFirst: async () => ({
              id: STUDENT_ID,
              institutionId: INST_ID,
              email: "s@test.edu",
              userId: USER_ID,
              user: { id: USER_ID, email: "s@test.edu", institutionId: INST_ID, role: "STUDENT" },
            }),
            update: async ({ data }: any) => {
              writtenStudentData = data;
              return { id: STUDENT_ID, ...data };
            },
          },
          user: { findFirst: async () => null, update: async () => ({}) },
          auditLog: { create: async () => ({}) },
          $executeRaw: async () => 1,
        }),
    };

    const runUpdate = (payload: any) =>
      withMockedModules(
        {
          "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
          "@/lib/security/school-gate": { isSchoolInstitutionId: async () => isSchool },
        },
        ["lib/services/institution-admin.service.ts"],
        async () => {
          const svc = require(path.join(ROOT, "lib/services/institution-admin.service.ts"));
          return svc.updateStudent(INST_ID, STUDENT_ID, payload, USER_ID);
        }
      );

    if (isSchool) {
      await runUpdate({ status: "TRANSFERRED", bloodGroup: "O+", allergies: "Peanuts" });
      assert.equal(writtenStudentData.status, "TRANSFERRED");
      assert.equal(writtenStudentData.bloodGroup, "O+");
      assert.equal(writtenStudentData.allergies, "Peanuts");
    } else {
      await assert.rejects(
        () => runUpdate({ status: "TRANSFERRED" }),
        (err: any) => err?.statusCode === 403
      );
      await runUpdate({ status: "WITHDRAWN", bloodGroup: "O+", allergies: "Peanuts", doctorName: "Dr. X" });
      assert.equal(writtenStudentData.status, "WITHDRAWN");
      assert.equal("bloodGroup" in writtenStudentData, false);
      assert.equal("allergies" in writtenStudentData, false);
      assert.equal("doctorName" in writtenStudentData, false);
    }
  }

  const notifSrc = readSource("components/shared/NotificationDropdown.tsx");
  const adminHeaderSrc = readSource("components/layout/AdminHeader.tsx");
  const headerSrc = readSource("components/layout/Header.tsx");
  assert.match(notifSrc, /showSchoolAlerts\s*&&\s*item\.isEmergency/);
  assert.match(notifSrc, /showSchoolAlerts\s*&&\s*item\.requiresAcknowledgement/);
  assert.match(adminHeaderSrc, /effectivePortalKind = resolvePortalKindFromConfig\(\s*institutionKind,\s*activeDivision\?\.type\s*\)/);
  assert.match(adminHeaderSrc, /showSchoolAlerts=\{effectivePortalKind === "SCHOOL"\}/);
  assert.match(headerSrc, /showSchoolAlerts=\{isSchoolInstitution\(institutionType\)\}/);
});

