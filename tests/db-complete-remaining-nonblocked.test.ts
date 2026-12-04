import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";

const INST_ID = "11111111-1111-4111-8111-111111111111";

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

test("DB-002 / DB-009: institution-admin.service.ts targets base tables instead of compatibility VIEWs in raw SQL", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "lib/services/institution-admin.service.ts"), "utf8");
  assert.doesNotMatch(src, /FROM\s+"AdmissionApplication"/);
  assert.doesNotMatch(src, /UPDATE\s+"AdmissionApplication"/);
  assert.doesNotMatch(src, /FROM\s+"Student"\b/);
  assert.doesNotMatch(src, /JOIN\s+"Course"\b/);
  assert.match(src, /UPDATE\s+admission_applications/);
  assert.match(src, /FROM\s+students\s+s/);
});

test("DB-014: obsolete draft SQL files are archived under prisma/migrations_draft/archived", () => {
  const draftDir = path.join(process.cwd(), "prisma/migrations_draft");
  const rootSql = fs.readdirSync(draftDir).filter((f) => f.endsWith(".sql")).sort();
  const archivedSql = fs.readdirSync(path.join(draftDir, "archived")).filter((f) => f.endsWith(".sql"));
  assert.deepEqual(rootSql, [
    "batch_11_institution_payment_gateways.sql",
    "batch_11_institution_payment_gateways_rollback.sql",
    "batch_7_visitor_gate_management.sql",
    "batch_8_institution_theme_customization.sql",
  ]);
  assert.equal(archivedSql.length, 12);
});

test("DB-030: student/events, student/lms, parent/children, and admin/timetable bound findMany queries with take", async () => {
  const capturedTakes: Record<string, number | undefined> = {};

  const dbMock = {
    event: {
      findMany: async (args: any) => {
        capturedTakes.events = args.take;
        return [];
      },
    },
    student: {
      findUnique: async () => ({ id: "stu-1", currentSemester: 1, currentSection: "A" }),
    },
    lmsCourseMaterial: {
      findMany: async (args: any) => {
        capturedTakes.lmsMaterials = args.take;
        return [];
      },
    },
    assignment: {
      findMany: async (args: any) => {
        capturedTakes.lmsAssignments = args.take;
        return [];
      },
    },
    quiz: {
      findMany: async (args: any) => {
        capturedTakes.lmsQuizzes = args.take;
        return [];
      },
    },
    guardianAccount: {
      findFirst: async () => ({ id: "grd-1" }),
    },
    guardianLink: {
      findMany: async (args: any) => {
        capturedTakes.parentChildren = args.take;
        return [];
      },
    },
    timetableSlot: {
      findMany: async (args: any) => {
        capturedTakes.adminTimetable = args.take;
        return [];
      },
      count: async () => 0,
    },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
    "@/lib/auth/session": {
      requireAuth: async () => ({
        userId: "u-1",
        institutionId: INST_ID,
        studentId: "stu-1",
        guardianAccountId: "grd-1",
        role: "PARENT",
      }),
      requireRole: async () => ({
        userId: "u-1",
        institutionId: INST_ID,
        studentId: "stu-1",
        guardianId: "grd-1",
        role: "STUDENT",
      }),
      assertStudentPasswordChanged: () => {},
      getAuthErrorStatus: () => null,
      UnauthorizedError: class extends Error {},
      ForbiddenError: class extends Error {},
    },
    "@/lib/security/authorize": {
      authorizeStudentOrParentAccess: async () => ({ studentId: "stu-1" }),
      assertStudentPasswordChanged: () => {},
    },
    "@/lib/security/division-context": {
      resolveAuthorizedDivisionFilter: async () => ({
        context: { institutionId: INST_ID, userId: "u-admin", userRole: "ADMIN" },
        divisionId: undefined,
      }),
    },
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => ({ institutionId: INST_ID, userId: "u-admin", userRole: "ADMIN" }),
      handleAdminApiError: (e: any) => new Response(e?.message, { status: 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
  });

  try {
    const eventsRoute = await import(`../app/api/student/events/route?t=${Date.now()}`);
    assert.equal((await eventsRoute.GET(new NextRequest("http://localhost/api/student/events"))).status, 200);

    const lmsRoute = await import(`../app/api/student/lms/route?t=${Date.now()}`);
    assert.equal((await lmsRoute.GET(new NextRequest("http://localhost/api/student/lms"))).status, 200);

    const childrenRoute = await import(`../app/api/parent/children/route?t=${Date.now()}`);
    assert.equal((await childrenRoute.GET(new NextRequest("http://localhost/api/parent/children"))).status, 200);

    const ttRoute = await import(`../app/api/admin/timetable/route?t=${Date.now()}`);
    assert.equal((await ttRoute.GET(new NextRequest("http://localhost/api/admin/timetable"))).status, 200);

    assert.equal(capturedTakes.events, 100);
    assert.equal(capturedTakes.lmsMaterials, 200);
    assert.equal(capturedTakes.lmsAssignments, 200);
    assert.equal(capturedTakes.lmsQuizzes, 200);
    assert.equal(capturedTakes.parentChildren, 50);
    assert.equal(capturedTakes.adminTimetable, 500);
  } finally {
    restore();
  }
});
