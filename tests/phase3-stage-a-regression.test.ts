import assert from "node:assert/strict";
import Module from "node:module";
import { test } from "node:test";
import { NextRequest } from "next/server";

const INST_ID = "11111111-1111-4111-8111-111111111111";
const DIV_A = "22222222-2222-4222-8222-222222222222";
const DIV_B = "33333333-3333-4333-8333-333333333333";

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

test("P3-TXN-01: promotions POST closes all ACTIVE enrollments for promoted students and denies cross-institution studentIds", async () => {
  const updatedWhereIds: string[][] = [];
  const createdEnrollments: any[] = [];
  const tx = {
    enrollment: {
      findMany: async ({ where }: any) => {
        if (where.status === "ACTIVE") {
          return [
            { id: "enr-1", studentId: "stu-1", semester: 2 },
            { id: "enr-2", studentId: "stu-1", semester: 1 },
          ];
        }
        return [];
      },
      updateMany: async ({ where }: any) => {
        updatedWhereIds.push(where.id.in);
        return { count: where.id.in.length };
      },
      createMany: async ({ data }: any) => {
        createdEnrollments.push(...data);
        return { count: data.length };
      },
    },
    promotionBatch: {
      updateMany: async () => ({ count: 1 }),
    },
  };
  const db = {
    promotionBatch: {
      findFirst: async () => ({
        id: "batch-1",
        institutionId: INST_ID,
        batchNumber: "PROMO-1",
        targetAcademicYearId: "ay-2",
        targetCourseId: "course-1",
        sourceCourseId: "course-1",
      }),
    },
    student: {
      findMany: async ({ where }: any) => {
        // Only stu-1 belongs to INST_ID; stu-other does not
        return (where.id.in as string[])
          .filter((id) => id === "stu-1")
          .map((id) => ({ id }));
      },
    },
    $transaction: async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: db, db },
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => ({ institutionId: INST_ID, userId: "admin-1", userRole: "ADMIN" }),
      handleAdminApiError: (e: any) => new Response(JSON.stringify({ error: e.message }), { status: 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/services/institution-admin.service": { getPromotionBatches: async () => [], getPromotionPolicies: async () => [] },
  });

  try {
    const { PUT } = await import("../app/api/admin/promotions/route");
    const crossRes = await PUT(
      new NextRequest("http://localhost/api/admin/promotions", {
        method: "PUT",
        body: JSON.stringify({ id: "batch-1", action: "EXECUTE", studentIds: ["stu-1", "stu-other"] }),
      })
    );
    assert.equal(crossRes.status, 403);

    const okRes = await PUT(
      new NextRequest("http://localhost/api/admin/promotions", {
        method: "PUT",
        body: JSON.stringify({ id: "batch-1", action: "EXECUTE", studentIds: ["stu-1"] }),
      })
    );
    assert.equal(okRes.status, 200);
    assert.deepEqual(updatedWhereIds[0], ["enr-1", "enr-2"]);
    assert.equal(createdEnrollments.length, 1);
    assert.equal(createdEnrollments[0].semester, 3);
  } finally {
    restore();
  }
});

test("P3-DIV-01: reports GET enforces division scoping on academics, library, campus and denies __ALL__ for division admins", async () => {
  const seenExamResultWheres: any[] = [];
  const seenHostelDivs: any[] = [];
  const seenTransportDivs: any[] = [];
  const seenLibraryDivs: any[] = [];

  let currentContext = {
    institutionId: INST_ID,
    isInstitutionWideAdmin: false,
    activeDivisionId: DIV_A,
    permittedDivisionIds: [DIV_A],
  };

  const db = {
    examSchedule: { findMany: async () => [] },
    examResult: {
      count: async ({ where }: any) => {
        seenExamResultWheres.push(where);
        return 5;
      },
    },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: db, db },
    "@/lib/security/division-context": {
      isValidUuid: (id: string) => /^[0-9a-f-]{36}$/i.test(id),
      resolveDivisionContext: async () => currentContext,
    },
    "@/lib/security/admin-auth": {
      handleAdminApiError: (e: any) => new Response(JSON.stringify({ error: e.message }), { status: 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/security/rbac": { PERMISSIONS: { REPORTS_FINANCE: "REPORTS_FINANCE" } },
    "@/lib/services/division-reporting.service": {
      getConsolidatedInstitutionReport: async () => ({ totalStudents: 100 }),
      getDivisionSpecificReport: async () => ({ divisionStudents: 40 }),
    },
    "@/lib/services/library.service": {
      getLibraryCirculationReport: async (_inst: string, div?: string) => {
        seenLibraryDivs.push(div);
        return { inventory: {}, circulation: {}, recentTransactions: [] };
      },
    },
    "@/lib/services/institution-admin.service": {
      getHostelAllocations: async (_inst: string, div?: string) => {
        seenHostelDivs.push(div);
        return [];
      },
      getTransportAllocations: async (_inst: string, div?: string) => {
        seenTransportDivs.push(div);
        return [];
      },
      getDashboardMetrics: async () => ({}),
    },
  });

  try {
    const { GET } = await import("../app/api/admin/reports/route");

    // Cross-division denial
    const crossDiv = await GET(new NextRequest(`http://localhost/api/admin/reports?type=academics&divisionId=${DIV_B}`));
    assert.equal(crossDiv.status, 403);

    // __ALL__ denied for division-scoped admin
    const allDenied = await GET(new NextRequest("http://localhost/api/admin/reports?type=academics&divisionId=__ALL__"));
    assert.equal(allDenied.status, 403);

    // Division-scoped academics, library, campus
    const acadRes = await GET(new NextRequest("http://localhost/api/admin/reports?type=academics"));
    assert.equal(acadRes.status, 200);
    assert.equal(seenExamResultWheres[0]?.student?.currentDivisionId, DIV_A);

    const libRes = await GET(new NextRequest("http://localhost/api/admin/reports?type=library"));
    assert.equal(libRes.status, 200);
    assert.equal(seenLibraryDivs[0], DIV_A);

    const campusRes = await GET(new NextRequest("http://localhost/api/admin/reports?type=campus"));
    assert.equal(campusRes.status, 200);
    assert.equal(seenHostelDivs[0], DIV_A);
    assert.equal(seenTransportDivs[0], DIV_A);

    // Institution-wide admin retains __ALL__ / consolidated access
    currentContext = {
      institutionId: INST_ID,
      isInstitutionWideAdmin: true,
      activeDivisionId: undefined as any,
      permittedDivisionIds: [DIV_A, DIV_B],
    };
    const wideRes = await GET(new NextRequest("http://localhost/api/admin/reports?type=consolidated&divisionId=__ALL__"));
    assert.equal(wideRes.status, 200);
  } finally {
    restore();
  }
});

test("P3-QRY-04: GET /api/admin/roles never calls permission.createMany while POST INITIALIZE_PERMISSIONS does", async () => {
  let createManyCalls = 0;
  const db = {
    role: { findMany: async () => [] },
    permission: {
      findMany: async () => [],
      createMany: async () => {
        createManyCalls++;
        return { count: 1 };
      },
    },
    userRoleAssignment: { groupBy: async () => [] },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: db, db },
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => ({ institutionId: INST_ID, userId: "admin-1" }),
      handleAdminApiError: (e: any) => new Response(JSON.stringify({ error: e.message }), { status: 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/services/institution-admin.service": { recordAuditLog: async () => {} },
  });

  try {
    const { GET, POST } = await import("../app/api/admin/roles/route");
    const getRes = await GET(new NextRequest("http://localhost/api/admin/roles"));
    assert.equal(getRes.status, 200);
    assert.equal(createManyCalls, 0);

    const postRes = await POST(
      new NextRequest("http://localhost/api/admin/roles", {
        method: "POST",
        body: JSON.stringify({ action: "INITIALIZE_PERMISSIONS" }),
      })
    );
    assert.equal(postRes.status, 200);
    assert.equal(createManyCalls, 1);
  } finally {
    restore();
  }
});

test("P3-TXN-02: report-cards POST uses $transaction and rolls back on failure", async () => {
  let committed: any[] = [];
  const db = {
    student: {
      findFirst: async () => ({ id: "stu-1", enrollments: [{ id: "enr-1" }] }),
    },
    subject: {
      findMany: async () => [{ id: "sub-1" }, { id: "sub-2" }],
    },
    $transaction: async (cb: (tx: any) => Promise<any>) => {
      const staged: any[] = [];
      let count = 0;
      const tx = {
        assessmentRecord: {
          create: async ({ data }: any) => {
            count++;
            if (count === 2) throw new Error("Simulated mid-flight DB failure");
            staged.push(data);
            return data;
          },
        },
      };
      const res = await cb(tx);
      committed = staged;
      return res;
    },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: db, db },
    "@/lib/security/division-context": {
      resolveDivisionContext: async () => ({ institutionId: INST_ID }),
    },
    "@/lib/security/admin-auth": {
      handleAdminApiError: (e: any) => new Response(JSON.stringify({ error: e.message }), { status: 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/academics/school-grading": { calculateGradeLetter: () => "A" },
  });

  try {
    const { POST } = await import("../app/api/admin/academics/report-cards/route");
    const res = await POST(
      new NextRequest("http://localhost/api/admin/academics/report-cards", {
        method: "POST",
        body: JSON.stringify({
          studentId: "stu-1",
          termName: "Term 1",
          subjectScores: [
            { subjectId: "sub-1", maxMarks: 100, marksObtained: 90 },
            { subjectId: "sub-2", maxMarks: 100, marksObtained: 85 },
          ],
        }),
      })
    );
    assert.equal(res.status, 500);
    assert.equal(committed.length, 0);
  } finally {
    restore();
  }
});

test("P3-TXN-02: issueBook runs in locked $transaction, blocks duplicates, and rolls back book decrement on failure", async () => {
  let copies = 1;
  let activeIssueExists = false;
  let lockIssued = false;
  let failUpdate = false;

  const db = {
    $transaction: async (cb: (tx: any) => Promise<any>) => {
      let pendingCopies = copies;
      const tx = {
        $queryRaw: async (strings: TemplateStringsArray) => {
          if (strings.join(" ").includes("FOR UPDATE")) lockIssued = true;
          return [{ id: "book-1" }];
        },
        libraryPolicy: {
          findFirst: async () => null,
        },
        libraryReservation: {
          findFirst: async () => null,
          update: async () => ({}),
        },
        libraryBook: {
          findFirst: async () => ({
            id: "book-1",
            institutionId: INST_ID,
            title: "Physics",
            isbn: "123",
            availableCopies: pendingCopies,
            totalCopies: 2,
            status: "ACTIVE",
          }),
          updateMany: async ({ data }: any) => {
            if (failUpdate) throw new Error("Simulated update failure");
            pendingCopies = data.availableCopies;
            return { count: 1 };
          },
        },
        libraryBookCopy: {
          findFirst: async () => ({
            id: "copy-1",
            institutionId: INST_ID,
            bookId: "book-1",
            accessionNumber: "ACC-123-001",
            barcode: "LIBACC123001",
            status: "AVAILABLE",
          }),
          update: async () => ({}),
        },
        libraryIssue: {
          findMany: async () =>
            activeIssueExists ? [{ id: "iss-0", bookId: "book-1", status: "ISSUED" }] : [],
          create: async ({ data }: any) => ({
            id: "iss-1",
            ...data,
            renewalCount: 0,
            book: { title: "Physics", isbn: "123" },
            copy: { accessionNumber: "ACC-123-001", barcode: "LIBACC123001" },
          }),
        },
      };
      const out = await cb(tx);
      copies = pendingCopies;
      return out;
    },
    $executeRawUnsafe: async () => 1,
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: db, db },
    "../db": { __esModule: true, default: db, db },
  });

  try {
    const { issueBook } = await import("../lib/services/library.service");

    // 1. Mid-flight failure rolls back availableCopies
    failUpdate = true;
    await assert.rejects(
      () =>
        issueBook(INST_ID, {
          bookId: "book-1",
          borrowerUserId: "user-1",
          borrowerRole: "STUDENT",
          borrowerName: "Student One",
        }),
      /Simulated update failure/
    );
    assert.equal(copies, 1);
    assert.equal(lockIssued, true);

    // 2. Clean issue decrements copies to 0
    failUpdate = false;
    await issueBook(INST_ID, {
      bookId: "book-1",
      borrowerUserId: "user-1",
      borrowerRole: "STUDENT",
      borrowerName: "Student One",
    });
    assert.equal(copies, 0);

    // 3. Zero copies blocks concurrent/second issue
    await assert.rejects(
      () =>
        issueBook(INST_ID, {
          bookId: "book-1",
          borrowerUserId: "user-2",
          borrowerRole: "STUDENT",
          borrowerName: "Student Two",
        }),
      /No copies currently available/
    );

    // 4. Duplicate active issue blocked when copies > 0
    copies = 2;
    activeIssueExists = true;
    await assert.rejects(
      () =>
        issueBook(INST_ID, {
          bookId: "book-1",
          borrowerUserId: "user-1",
          borrowerRole: "STUDENT",
          borrowerName: "Student One",
        }),
      /already has an active copy/
    );
  } finally {
    restore();
  }
});
