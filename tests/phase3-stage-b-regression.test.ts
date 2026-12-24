import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";
import { NextRequest } from "next/server";
import {
  buildPaginationMeta,
  clampLimit,
  clampPage,
  PaginationValidationError,
  parsePaginationParams,
  PG_INT4_MAX,
} from "../lib/pagination";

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

test("Stage B pagination helper rejects invalid page/take and caps maxTake at 100", () => {
  for (const bad of ["0", "-1", "abc", "1.5", "10px"]) {
    assert.throws(
      () => parsePaginationParams(new URLSearchParams(`take=${bad}`)),
      PaginationValidationError
    );
    assert.throws(
      () => parsePaginationParams(new URLSearchParams(`page=${bad}`)),
      PaginationValidationError
    );
  }

  const capped = parsePaginationParams(new URLSearchParams("page=3&take=500"), {
    defaultTake: 50,
    maxTake: 100,
  });
  assert.deepEqual(capped, { page: 3, take: 100, skip: 200 });

  assert.equal(clampLimit(-10, 50, 100), 50);
  assert.equal(clampLimit(NaN, 50, 100), 50);
  assert.equal(clampLimit(1.5, 50, 100), 50);
  assert.equal(clampLimit(999, 50, 100), 100);
  assert.equal(clampPage(0, 1), 1);

  assert.deepEqual(buildPaginationMeta(1, 50, 0), {
    page: 1,
    take: 50,
    total: 0,
    totalPages: 0,
    hasMore: false,
  });
  assert.deepEqual(buildPaginationMeta(2, 50, 120), {
    page: 2,
    take: 50,
    total: 120,
    totalPages: 3,
    hasMore: true,
  });
});

test("Stage B: admin/students GET validates pagination, enforces maxTake=100, preserves filters & tenant isolation", async () => {
  const seenGetOpts: any[] = [];
  const seenCountOpts: any[] = [];
  const seenLifecycleCalls: any[] = [];
  const seenWriteScopes: string[] = [];

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: {}, db: {} },
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => ({ institutionId: INST_ID, userRole: "ADMIN" }),
      requireActiveSubscription: async () => ({ institutionId: INST_ID, userId: "admin-1" }),
      handleAdminApiError: (e: any) => new Response(JSON.stringify({ error: e.message }), { status: 500 }),
    },
    "@/lib/security/support-access": {
      requireReadReq: async () => {},
      requireWriteReq: async (_req: any, institutionId: string) => { seenWriteScopes.push(institutionId); },
    },
    "@/lib/security/rbac": { PERMISSIONS: { STUDENTS_READ: "STUDENTS_READ" }, isFullAdminRole: () => true },
    "@/lib/services/institution-admin.service": {
      getStudents: async (instId: string, opts: any) => {
        seenGetOpts.push({ instId, ...opts });
        return [];
      },
      getStudentsCount: async (instId: string, opts: any) => {
        seenCountOpts.push({ instId, ...opts });
        return 0;
      },
      deactivateStudent: async (...args: any[]) => {
        seenLifecycleCalls.push({ action: "DEACTIVATE", args });
        return { success: true, message: "Student deactivated", data: { status: "INACTIVE" } };
      },
      reactivateStudent: async (...args: any[]) => {
        seenLifecycleCalls.push({ action: "REACTIVATE", args });
        return { success: true, message: "Student reactivated", data: { status: "ACTIVE" } };
      },
      createStudent: async () => ({}),
      updateStudent: async () => ({}),
      projectStudentDirectoryItem: (x: any) => x,
    },
  });

  try {
    const route = await import("../app/api/admin/students/route");
    const { GET, PATCH } = route;

    const invalid = await GET(new NextRequest("http://localhost/api/admin/students?take=-5"));
    assert.equal(invalid.status, 400);

    const decimal = await GET(new NextRequest("http://localhost/api/admin/students?page=1.5"));
    assert.equal(decimal.status, 400);

    const large = await GET(
      new NextRequest("http://localhost/api/admin/students?page=2&take=9999&search=ada&status=ACTIVE")
    );
    assert.equal(large.status, 200);
    const body = await large.json();
    assert.equal(seenGetOpts[0].instId, INST_ID);
    assert.equal(seenGetOpts[0].take, 100);
    assert.equal(seenGetOpts[0].skip, 100);
    assert.equal(seenGetOpts[0].search, "ada");
    assert.equal(seenGetOpts[0].status, "ACTIVE");
    assert.equal(seenCountOpts[0].instId, INST_ID);
    assert.deepEqual(body.pagination, {
      page: 2,
      take: 100,
      total: 0,
      totalPages: 0,
      hasMore: false,
    });

    const deactivate = await PATCH(new NextRequest("http://localhost/api/admin/students", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "student-1", action: "DEACTIVATE" }),
    }));
    assert.equal(deactivate.status, 200);
    assert.deepEqual(seenLifecycleCalls[0], {
      action: "DEACTIVATE",
      args: [INST_ID, "student-1", "admin-1"],
    });

    const reactivate = await PATCH(new NextRequest("http://localhost/api/admin/students", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "student-1", action: "REACTIVATE" }),
    }));
    assert.equal(reactivate.status, 200);
    assert.deepEqual(seenLifecycleCalls[1], {
      action: "REACTIVATE",
      args: [INST_ID, "student-1", "admin-1"],
    });
    assert.deepEqual(seenWriteScopes, [INST_ID, INST_ID]);
    assert.equal((route as any).DELETE, undefined);
  } finally {
    restore();
  }
});

test("Stage B: admin/audit-logs, gate-management, and support reject invalid pagination and return bounded metadata", async () => {
  const seenAuditCalls: any[] = [];
  const seenGateCalls: any[] = [];
  const seenTicketCalls: any[] = [];

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: {}, db: {} },
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => ({ institutionId: INST_ID, userRole: "ADMIN" }),
      handleAdminApiError: (e: any) => new Response(JSON.stringify({ error: e.message }), { status: 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/security/rbac": { PERMISSIONS: { ADMIN_ALL: "ADMIN_ALL" } },
    "@/lib/services/institution-admin.service": {
      getAuditLogs: async (instId: string, take: number, page: number) => {
        seenAuditCalls.push({ instId, take, page });
        return [{ id: "log-1" }];
      },
      getAuditLogsCount: async () => 250,
      createAuditLog: async () => ({}),
      getCampusInOutLogs: async (instId: string, take: number, skip: number) => {
        seenGateCalls.push({ instId, take, skip });
        return [];
      },
      getCampusInOutLogsCount: async () => 120,
      createCampusInOutLog: async () => ({}),
      getVisitorPasses: async () => [],
      createVisitorPass: async () => ({}),
      checkoutVisitorPass: async () => ({}),
    },
    "@/lib/services/support-ticket.service": {
      createSupportTicket: async () => ({}),
      getInstitutionTickets: async (params: any) => {
        seenTicketCalls.push(params);
        return { tickets: [], total: 150, counts: { all: 150, open: 10, inProgress: 0, waitingForInstitution: 0, resolved: 0, closed: 0 } };
      },
    },
  });

  try {
    const auditRoute = await import("../app/api/admin/audit-logs/route");
    const gateRoute = await import("../app/api/admin/gate-management/route");
    const supportRoute = await import("../app/api/admin/support/route");

    assert.equal((await auditRoute.GET(new NextRequest("http://localhost/api/admin/audit-logs?take=0"))).status, 400);
    assert.equal((await gateRoute.GET(new NextRequest("http://localhost/api/admin/gate-management?take=abc"))).status, 400);
    assert.equal((await supportRoute.GET(new NextRequest("http://localhost/api/admin/support?limit=-1"))).status, 400);

    const auditOk = await auditRoute.GET(new NextRequest("http://localhost/api/admin/audit-logs?page=2&take=500"));
    assert.equal(auditOk.status, 200);
    assert.deepEqual(seenAuditCalls[0], { instId: INST_ID, take: 100, page: 2 });
    const auditJson = await auditOk.json();
    assert.deepEqual(auditJson.pagination, { page: 2, take: 100, total: 250, totalPages: 3, hasMore: true });

    const gateOk = await gateRoute.GET(new NextRequest("http://localhost/api/admin/gate-management?tab=campus_logs&page=2&take=25"));
    assert.equal(gateOk.status, 200);
    assert.deepEqual(seenGateCalls[0], { instId: INST_ID, take: 25, skip: 25 });

    const supportOk = await supportRoute.GET(new NextRequest("http://localhost/api/admin/support?page=2&limit=500"));
    assert.equal(supportOk.status, 200);
    assert.equal(seenTicketCalls[0].limit, 100);
    assert.equal(seenTicketCalls[0].page, 2);
  } finally {
    restore();
  }
});

test("Stage B review fix: parsePaginationParams blocks PostgreSQL INT4 skip overflow", () => {
  const maxSafePage = Math.floor(PG_INT4_MAX / 100) + 1; // 21474837 -> skip = 2,147,483,600 <= PG_INT4_MAX
  const ok = parsePaginationParams(new URLSearchParams(`page=${maxSafePage}&take=100`));
  assert.equal(ok.page, maxSafePage);
  assert.equal(ok.skip, (maxSafePage - 1) * 100);
  assert.ok(ok.skip <= PG_INT4_MAX);

  assert.throws(
    () => parsePaginationParams(new URLSearchParams(`page=${maxSafePage + 1}&take=100`)),
    PaginationValidationError
  );
  assert.throws(
    () => parsePaginationParams(new URLSearchParams("page=999999999999999999&take=50")),
    PaginationValidationError
  );
});

test("Stage B review fix: gate-management visitors GET uses getVisitorPassesCount for multi-page and empty metadata", async () => {
  let mockTotalVisitors = 5;
  let mockSlice: any[] = [{ id: "v1" }, { id: "v2" }];

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: {}, db: {} },
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => ({ institutionId: INST_ID, userRole: "ADMIN" }),
      handleAdminApiError: (e: any) => new Response(JSON.stringify({ error: e.message }), { status: 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/services/institution-admin.service": {
      getCampusInOutLogs: async () => [],
      getCampusInOutLogsCount: async () => 0,
      createCampusInOutLog: async () => ({}),
      getVisitorPasses: async () => mockSlice,
      getVisitorPassesCount: async () => mockTotalVisitors,
      createVisitorPass: async () => ({}),
      checkoutVisitorPass: async () => ({}),
    },
  });

  try {
    const gateRoute = await import(`../app/api/admin/gate-management/route?t=${Date.now()}-gate`);

    const multiRes = await gateRoute.GET(new NextRequest("http://localhost/api/admin/gate-management?tab=visitors&page=2&take=2"));
    assert.equal(multiRes.status, 200);
    const multiJson = await multiRes.json();
    assert.deepEqual(multiJson.pagination, {
      page: 2,
      take: 2,
      total: 5,
      totalPages: 3,
      hasMore: true,
    });

    mockTotalVisitors = 0;
    mockSlice = [];
    const emptyRes = await gateRoute.GET(new NextRequest("http://localhost/api/admin/gate-management?tab=visitors&page=1&take=10"));
    assert.equal(emptyRes.status, 200);
    const emptyJson = await emptyRes.json();
    assert.deepEqual(emptyJson.pagination, {
      page: 1,
      take: 10,
      total: 0,
      totalPages: 0,
      hasMore: false,
    });
  } finally {
    restore();
  }
});

test("Stage B: admin/email GET isolates failed updates with allSettled and picks newest AdmissionApplication per student", async () => {
  let seenOrderBy: any = null;
  const succeededIds: string[] = [];

  const db = {
    user: {
      findMany: async () => [
        {
          id: "u-fail",
          email: "fail@guardian.internal",
          fullName: "Fail Parent",
          role: "PARENT",
          guardianAccount: { guardianLinks: [{ studentId: "stu-1", student: { id: "stu-1", fullName: "S1" } }] },
        },
        {
          id: "u-ok",
          email: "ok@guardian.internal",
          fullName: "Ok Parent",
          role: "PARENT",
          guardianAccount: { guardianLinks: [{ studentId: "stu-2", student: { id: "stu-2", fullName: "S2" } }] },
        },
      ],
      updateMany: async ({ where, data }: any) => {
        if (where.id === "u-fail") {
          throw new Error("Unique constraint failed on email");
        }
        succeededIds.push(`${where.id}:${where.institutionId}:${data.email}`);
        return { count: 1 };
      },
    },
    admissionApplication: {
      findMany: async ({ orderBy }: any) => {
        seenOrderBy = orderBy;
        // Simulate newest-first ordering: newest application comes first for stu-2
        return [
          { convertedStudentId: "stu-1", guardianEmail: "dup@example.com" },
          { convertedStudentId: "stu-2", guardianEmail: "newest@example.com" },
          { convertedStudentId: "stu-2", guardianEmail: "older@example.com" },
        ];
      },
    },
    emailDispatchLog: { findMany: async () => [] },
    course: { findMany: async () => [] },
    student: { findMany: async () => [] },
    institution: { findUnique: async () => ({ name: "Test Inst", code: "TI" }) },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: db, db },
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => ({ institutionId: INST_ID, userId: "admin-1" }),
      handleAdminApiError: (e: any) => new Response(JSON.stringify({ error: e.message }), { status: 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/security/rbac": { PERMISSIONS: { COMMUNICATION_READ: "COMMUNICATION_READ", COMMUNICATION_SEND: "COMMUNICATION_SEND" } },
    "@/lib/services/email.service": { sendBulkEmail: async () => ({}), sendEmail: async () => ({}) },
    "@/lib/services/institution-admin.service": { recordAuditLog: async () => {} },
  });

  try {
    const { GET } = await import(`../app/api/admin/email/route?t=${Date.now()}-email-batch`);
    const res = await GET(new NextRequest("http://localhost/api/admin/email"));
    assert.equal(res.status, 200);
    assert.deepEqual(seenOrderBy, { createdAt: "desc" });
    assert.deepEqual(succeededIds, [`u-ok:${INST_ID}:newest@example.com`]);
  } finally {
    restore();
  }
});

test("Stage B: admin/email GET batches guardian auto-heal in a single findMany without N+1 findFirst", async () => {
  let findFirstCalls = 0;
  let findManyCalls = 0;
  const updateManyWheres: any[] = [];

  const db = {
    user: {
      findMany: async () => [
        {
          id: "u-1",
          email: "parent1@guardian.internal",
          fullName: "Parent One",
          role: "PARENT",
          guardianAccount: { guardianLinks: [{ studentId: "stu-1", student: { id: "stu-1", fullName: "S1" } }] },
        },
        {
          id: "u-2",
          email: "parent2@guardian.internal",
          fullName: "Parent Two",
          role: "PARENT",
          guardianAccount: { guardianLinks: [{ studentId: "stu-2", student: { id: "stu-2", fullName: "S2" } }] },
        },
      ],
      updateMany: async ({ where }: any) => {
        updateManyWheres.push(where);
        return { count: 1 };
      },
    },
    admissionApplication: {
      findFirst: async () => {
        findFirstCalls++;
        return null;
      },
      findMany: async () => {
        findManyCalls++;
        return [
          { convertedStudentId: "stu-1", guardianEmail: "real1@example.com" },
          { convertedStudentId: "stu-2", guardianEmail: "real2@example.com" },
        ];
      },
    },
    emailDispatchLog: { findMany: async () => [] },
    course: { findMany: async () => [] },
    student: { findMany: async () => [] },
    institution: { findUnique: async () => ({ name: "Test Inst", code: "TI" }) },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: db, db },
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => ({ institutionId: INST_ID, userId: "admin-1" }),
      handleAdminApiError: (e: any) => new Response(JSON.stringify({ error: e.message }), { status: 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/security/rbac": { PERMISSIONS: { COMMUNICATION_READ: "COMMUNICATION_READ", COMMUNICATION_SEND: "COMMUNICATION_SEND" } },
    "@/lib/services/email.service": { sendBulkEmail: async () => ({}), sendEmail: async () => ({}) },
    "@/lib/services/institution-admin.service": { recordAuditLog: async () => {} },
  });

  try {
    const { GET } = await import(`../app/api/admin/email/route?t=${Date.now()}-email-batch`);
    const res = await GET(new NextRequest("http://localhost/api/admin/email"));
    assert.equal(res.status, 200);
    assert.equal(findFirstCalls, 0);
    assert.equal(findManyCalls, 1);
    assert.equal(updateManyWheres.length, 2);
    assert.equal(updateManyWheres[0].institutionId, INST_ID);
    assert.equal(updateManyWheres[1].institutionId, INST_ID);
  } finally {
    restore();
  }
});
