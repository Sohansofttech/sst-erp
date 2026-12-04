import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import { NextRequest, NextResponse } from "next/server";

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

test("DB-029: reconcileInstitutionStorage batches storageUploadReservation lookups and detects orphans", async () => {
  let findManyCalls = 0;
  let findFirstCalls = 0;
  let reconciledBytes: bigint | null = null;

  const dbMock = {
    storageUploadReservation: {
      findFirst: async () => {
        findFirstCalls++;
        return null;
      },
      findMany: async () => {
        findManyCalls++;
        return [{ objectPath: `${INST_ID}/syllabus.pdf` }];
      },
    },
    $transaction: async (cb: (tx: any) => Promise<any>) => cb(dbMock),
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
    "@/lib/supabase/storage": {
      COURSE_MATERIALS_BUCKET: "course-materials",
      getSupabaseStorageClient: () => ({
        storage: {
          from: () => ({
            list: async (dir: string) => {
              if (dir === INST_ID) {
                return {
                  data: [
                    { name: "syllabus.pdf", metadata: { size: 100 } },
                    { name: "orphan.pdf", metadata: { size: 250 } },
                  ],
                  error: null,
                };
              }
              return { data: [], error: null };
            },
          }),
        },
      }),
    },
    "@/lib/billing/storage-capacity": {
      reconcileStorageUsage: async (_tx: any, _instId: string, bytes: bigint) => {
        reconciledBytes = bytes;
      },
    },
  });

  try {
    const svc = await import(`../lib/services/storage-reconciliation.service?t=${Date.now()}`);
    const result = await svc.reconcileInstitutionStorage(INST_ID);
    assert.equal(findFirstCalls, 0);
    assert.equal(findManyCalls, 1);
    assert.equal(result.usedBytes, BigInt(350));
    assert.equal(reconciledBytes, BigInt(350));
    assert.deepEqual(result.orphans, [`${INST_ID}/orphan.pdf`]);
  } finally {
    restore();
  }
});

test("DB-030: student/dashboard, student/fees, and admin/credentials enforce bounded queries and pagination", async () => {
  const capturedTakes: Record<string, number | undefined> = {};

  const dbMock = {
    student: {
      findFirst: async () => ({
        id: "stu-1",
        institutionId: INST_ID,
        firstName: "Aarav",
        lastName: "K",
        fullName: "Aarav K",
        rollNumber: "R1",
        admissionNumber: "ADM1",
        currentSemester: 1,
        currentSection: "A",
        currentCourse: { name: "BSc" },
        currentAcademicYear: { name: "2026-27" },
      }),
      findUnique: async () => ({
        id: "stu-1",
        institutionId: INST_ID,
        firstName: "Aarav",
        lastName: "K",
        fullName: "Aarav K",
        rollNumber: "R1",
        admissionNumber: "ADM1",
        currentCourseId: "c-1",
        currentAcademicYearId: "ay-1",
        currentSemester: 1,
        currentSection: "A",
        currentCourse: { name: "BSc" },
        currentAcademicYear: { name: "2026-27" },
        enrollments: [
          {
            id: "enr-1",
            status: "ACTIVE",
            isPrimary: true,
            divisionId: null,
            course: { name: "BSc" },
            academicYear: { name: "2026-27" },
          },
        ],
      }),
      findMany: async (args: any) => {
        capturedTakes.credStudents = args.take;
        return [];
      },
      count: async () => 0,
    },
    attendanceRecord: {
      findMany: async (args: any) => {
        capturedTakes.dashboardAttendance = args.take;
        return [];
      },
    },
    timetableSlot: {
      findMany: async (args: any) => {
        capturedTakes.dashboardTimetable = args.take;
        return [];
      },
    },
    feeInvoice: {
      aggregate: async () => ({ _sum: { totalAmount: 5000, paidAmount: 2000, outstandingAmount: 3000 } }),
      findMany: async (args: any) => {
        capturedTakes.studentFeeInvoices = args.take;
        return [];
      },
      count: async () => 0,
    },
    feePayment: {
      aggregate: async () => ({ _sum: { amount: 2000 } }),
      findMany: async (args: any) => {
        capturedTakes.studentFeePayments = args.take;
        return [];
      },
      count: async () => 0,
    },
    examSchedule: { findMany: async () => [] },
    assignment: { findMany: async () => [] },
    notificationRecipient: { findMany: async () => [] },
    examResult: {
      findMany: async (args: any) => {
        capturedTakes.dashboardResults = args.take;
        return [];
      },
    },
    platformSetting: { findUnique: async () => null },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
    "@/lib/auth/session": {
      requireAuth: async () => ({ userId: "u-1", institutionId: INST_ID, studentId: "stu-1", role: "STUDENT" }),
      getAuthErrorStatus: () => null,
    },
    "@/lib/security/authorize": {
      authorizeStudentOrParentAccess: async () => ({ studentId: "stu-1" }),
    },
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => ({ institutionId: INST_ID, userId: "u-admin", userRole: "ADMIN" }),
      handleAdminApiError: (e: any) => NextResponse.json({ success: false, error: e?.message }, { status: 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
  });

  try {
    const dashRoute = await import(`../app/api/student/dashboard/route?t=${Date.now()}`);
    const dashRes = await dashRoute.GET(new NextRequest("http://localhost/api/student/dashboard"));
    assert.equal(dashRes.status, 200);
    const dashJson = await dashRes.json();
    assert.equal(dashJson.data.feeSummary.totalOutstanding, 3000);
    assert.equal(capturedTakes.dashboardAttendance, 500);
    assert.equal(capturedTakes.dashboardTimetable, 50);
    assert.equal(capturedTakes.dashboardResults, 200);

    const feesRoute = await import(`../app/api/student/fees/route?t=${Date.now()}`);
    const badFeesRes = await feesRoute.GET(new NextRequest("http://localhost/api/student/fees?take=-1"));
    assert.equal(badFeesRes.status, 400);

    const clampedFeesRes = await feesRoute.GET(new NextRequest("http://localhost/api/student/fees?take=999"));
    assert.equal(clampedFeesRes.status, 200);
    assert.equal(capturedTakes.studentFeeInvoices, 100);

    const okFeesRes = await feesRoute.GET(new NextRequest("http://localhost/api/student/fees?page=1&take=25"));
    assert.equal(okFeesRes.status, 200);
    const okFeesJson = await okFeesRes.json();
    assert.equal(okFeesJson.data.summary.totalFees, 5000);
    assert.equal(capturedTakes.studentFeeInvoices, 25);
    assert.equal(capturedTakes.studentFeePayments, 25);

    const credRoute = await import(`../app/api/admin/credentials/route?t=${Date.now()}`);
    const badCredRes = await credRoute.GET(
      new NextRequest("http://localhost/api/admin/credentials?type=batch&entityType=STUDENT&take=0")
    );
    assert.equal(badCredRes.status, 400);

    const clampedCredRes = await credRoute.GET(
      new NextRequest("http://localhost/api/admin/credentials?type=batch&entityType=STUDENT&take=500")
    );
    assert.equal(clampedCredRes.status, 200);
    assert.equal(capturedTakes.credStudents, 100);

    const okCredRes = await credRoute.GET(
      new NextRequest("http://localhost/api/admin/credentials?type=batch&entityType=STUDENT&page=1&take=20")
    );
    assert.equal(okCredRes.status, 200);
    assert.equal(capturedTakes.credStudents, 20);
  } finally {
    restore();
  }
});

test("DB-031: reviewRequest, montessori/milestones, and student/feedback execute writes atomically in $transaction", async () => {
  let committedApproval = false;
  let committedFeedback = false;
  let committedMilestone = false;

  const dbMock = {
    approvalRequest: {
      findUnique: async () => ({
        id: "req-1",
        institutionId: INST_ID,
        userId: "u-1",
        requestType: "PROFILE_CORRECTION",
        title: "Update Phone",
        requestedDataJson: JSON.stringify({ proposedCity: "Bengaluru" }),
      }),
    },
    student: {
      findFirst: async () => ({
        id: "stu-1",
        institutionId: INST_ID,
        enrollments: [{ id: "enr-1" }],
      }),
    },
    $transaction: async (cb: (tx: any) => Promise<any>) => {
      let approvalStaged = false;
      let feedbackStaged = false;
      let milestoneStaged = false;
      const tx = {
        approvalRequest: {
          update: async () => {
            approvalStaged = true;
            return { id: "req-1", status: "APPROVED" };
          },
          create: async () => {
            throw new Error("Simulated approvalRequest failure");
          },
        },
        student: {
          findFirst: async () => ({ id: "stu-1" }),
          updateMany: async () => {
            throw new Error("Simulated student update failure");
          },
        },
        subject: {
          findFirst: async () => ({ id: "sub-1" }),
        },
        assessmentRecord: {
          findFirst: async () => null,
          create: async () => {
            milestoneStaged = true;
            throw new Error("Simulated milestone failure");
          },
        },
        feedback: {
          create: async () => {
            feedbackStaged = true;
            return { id: "fb-1" };
          },
        },
      };
      const out = await cb(tx);
      committedApproval = approvalStaged;
      committedFeedback = feedbackStaged;
      committedMilestone = milestoneStaged;
      return out;
    },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
    "../db": { __esModule: true, default: dbMock, db: dbMock },
    "@/lib/auth/session": {
      requireAuth: async () => ({ userId: "u-1", institutionId: INST_ID, studentId: "stu-1", role: "STUDENT" }),
    },
    "@/lib/security/authorize": { authorizeStudentOrParentAccess: async () => {} },
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => ({ institutionId: INST_ID, userId: "u-admin", userRole: "ADMIN" }),
      handleAdminApiError: (e: any) => NextResponse.json({ success: false, error: e?.message }, { status: 500 }),
    },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/services/institution-admin.service": {
      getStudentFeedbacks: async () => [],
      globalFeedbacksRegistry: new Map(),
    },
    "@/lib/services/feedback-storage": { addOrUpdatePersistedFeedback: () => {}, loadAllPersistedFeedbacks: () => [] },
    "./notification.service": { sendNotification: async () => {} },
    "./audit.service": { recordAudit: async () => {} },
  });

  try {
    const approvalSvc = await import(`../lib/services/approval.service?t=${Date.now()}`);
    await assert.rejects(
      () =>
        approvalSvc.reviewRequest({
          requestId: "req-1",
          institutionId: INST_ID,
          adminUserId: "u-admin",
          status: "APPROVED",
        }),
      /Simulated student update failure/
    );
    assert.equal(committedApproval, false);

    const feedbackRoute = await import(`../app/api/student/feedback/route?t=${Date.now()}`);
    const fbRes = await feedbackRoute.POST(
      new NextRequest("http://localhost/api/student/feedback", {
        method: "POST",
        body: JSON.stringify({ category: "GENERAL", subject: "Lab", message: "Great lab" }),
      })
    );
    assert.equal(fbRes.status, 500);
    assert.equal(committedFeedback, false);

    const milestoneRoute = await import(`../app/api/admin/academics/montessori/milestones/route?t=${Date.now()}`);
    const msRes = await milestoneRoute.POST(
      new NextRequest("http://localhost/api/admin/academics/montessori/milestones", {
        method: "POST",
        body: JSON.stringify({ studentId: "stu-1", milestoneId: "pl-1", status: "MASTERED" }),
      })
    );
    assert.equal(msRes.status, 500);
    assert.equal(committedMilestone, false);
  } finally {
    restore();
  }
});

test("DB-015: local test DB check script and example env files enforce safe local-only configuration", async () => {
  const { checkLocalTestDbConnection } = await import(`../scripts/check-db-connection?t=${Date.now()}`);

  await assert.rejects(() => checkLocalTestDbConnection(""), /DATABASE_URL is required/);
  await assert.rejects(
    () => checkLocalTestDbConnection("postgresql://user:pass@prod.supabase.com:5432/postgres"),
    /Unsafe database hostname/
  );
  await assert.rejects(
    () => checkLocalTestDbConnection("postgresql://postgres:postgres@127.0.0.1:5432/erp_sst_test"),
    /Unexpected database port/
  );

  const envTestExample = fs.readFileSync(path.join(process.cwd(), ".env.test.example"), "utf8");
  const envMigExample = fs.readFileSync(path.join(process.cwd(), ".env.migration-test.example"), "utf8");
  assert.match(envTestExample, /127\.0\.0\.1:5434\/erp_sst_test/);
  assert.match(envMigExample, /127\.0\.0\.1:5434\/erp_sst_test/);
});

test("DB-040: seed-teacher.ts and tests/run-tests.ts align with User.email unique, DayOfWeek enums, and lib/db adapter", () => {
  const seedTeacherSrc = fs.readFileSync(path.join(process.cwd(), "prisma/seed-teacher.ts"), "utf8");
  assert.doesNotMatch(seedTeacherSrc, /institutionId_email/);
  assert.doesNotMatch(seedTeacherSrc, /day:\s*"(Monday|Tuesday|Wednesday|Thursday|Friday)"/);
  assert.match(seedTeacherSrc, /day:\s*"MONDAY"/);

  const runTestsSrc = fs.readFileSync(path.join(process.cwd(), "tests/run-tests.ts"), "utf8");
  assert.doesNotMatch(runTestsSrc, /new PrismaClient/);
  assert.match(runTestsSrc, /import db from "\.\.\/lib\/db"/);
});
