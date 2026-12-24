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

test("DB-039: lib/db.ts fails closed without DATABASE_URL and reuses global.prisma before creating Pool/PrismaPg", async () => {
  const saved = {
    DATABASE_URL: process.env.DATABASE_URL,
    POSTGRES_PRISMA_URL: process.env.POSTGRES_PRISMA_URL,
    POSTGRES_URL: process.env.POSTGRES_URL,
    SUPABASE_DATABASE_URL: process.env.SUPABASE_DATABASE_URL,
    globalPrisma: (global as any).prisma,
  };

  try {
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_PRISMA_URL;
    delete process.env.POSTGRES_URL;
    delete process.env.SUPABASE_DATABASE_URL;
    (global as any).prisma = undefined;

    const mod = await import(`../lib/db?t=${Date.now()}-missing-env`);
    assert.throws(
      () => mod.getRootPrismaClient(),
      /DATABASE_URL is required/
    );

    const sentinel = { $queryRaw: async () => [], $executeRaw: async () => 0 };
    (global as any).prisma = sentinel;
    const mod2 = await import(`../lib/db?t=${Date.now()}-reuse`);
    assert.equal(mod2.getRootPrismaClient(), sentinel);
  } finally {
    process.env.DATABASE_URL = saved.DATABASE_URL;
    process.env.POSTGRES_PRISMA_URL = saved.POSTGRES_PRISMA_URL;
    process.env.POSTGRES_URL = saved.POSTGRES_URL;
    process.env.SUPABASE_DATABASE_URL = saved.SUPABASE_DATABASE_URL;
    (global as any).prisma = saved.globalPrisma;
  }
});

test("DB-026: PaymentGatewayService webhook lease methods fail closed by default on DB errors", async () => {
  const failingDb = {
    $queryRaw: async () => {
      throw new Error("Simulated PostgreSQL outage");
    },
  };
  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: failingDb, db: failingDb },
    "../db": { __esModule: true, default: failingDb, db: failingDb },
  });

  try {
    const { PaymentGatewayService } = await import(
      `../lib/services/payment-gateway.service?t=${Date.now()}-fail-closed`
    );
    await assert.rejects(
      () => PaymentGatewayService.beginWebhookEvent("evt-1", INST_ID, "RAZORPAY"),
      /Simulated PostgreSQL outage/
    );
    await assert.rejects(
      () => PaymentGatewayService.completeWebhookEvent("evt-1", INST_ID, "RAZORPAY", "claim-1"),
      /Simulated PostgreSQL outage/
    );
  } finally {
    restore();
  }
});

test("DB-031: student/resources POST wraps booking and approval creation in $transaction and rolls back on failure", async () => {
  let committedBooking: any = null;
  const db = {
    $transaction: async (cb: (tx: any) => Promise<any>) => {
      let stagedBooking: any = null;
      const tx = {
        resourceBooking: {
          create: async ({ data }: any) => {
            stagedBooking = { id: "bk-1", ...data };
            return stagedBooking;
          },
        },
        approvalRequest: {
          create: async () => {
            throw new Error("Simulated approval insert failure");
          },
        },
      };
      const out = await cb(tx);
      committedBooking = stagedBooking;
      return out;
    },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: db, db },
    "@/lib/auth/session": {
      requireAuth: async () => ({
        userId: "u-1",
        institutionId: INST_ID,
        studentId: "stu-1",
        role: "STUDENT",
      }),
    },
    "@/lib/security/tenant": { assertTenant: () => {} },
    "@/lib/security/authorize": { authorizeStudentOrParentAccess: async () => {} },
    "@/lib/services/approval.service": { submitRequest: async () => ({}) },
  });

  try {
    const { POST } = await import(`../app/api/student/resources/route?t=${Date.now()}-tx`);
    const res = await POST(
      new NextRequest("http://localhost/api/student/resources", {
        method: "POST",
        body: JSON.stringify({
          resourceType: "LAB_WORKSTATION",
          resourceName: "Lab 1",
          bookingDate: "2026-12-10",
          timeSlot: "10:00-11:00",
          purpose: "Project",
        }),
      })
    );
    assert.equal(res.status, 500);
    assert.equal(committedBooking, null);
  } finally {
    restore();
  }
});

test("DB-040: prisma/seed.ts and prisma/seed-teacher.ts use PrismaPg adapter with Pool and local guard", () => {
  const seedSrc = fs.readFileSync(path.join(process.cwd(), "prisma/seed.ts"), "utf8");
  assert.match(seedSrc, /from "@prisma\/adapter-pg"/);
  assert.match(seedSrc, /new PrismaClient\(\{ adapter: new PrismaPg\(seedPool\) \}\)/);

  const teacherSeedSrc = fs.readFileSync(path.join(process.cwd(), "prisma/seed-teacher.ts"), "utf8");
  assert.match(teacherSeedSrc, /from "@prisma\/adapter-pg"/);
  assert.match(teacherSeedSrc, /new PrismaClient\(\{ adapter: new PrismaPg\(seedPool\) \}\)/);
  assert.match(teacherSeedSrc, /abortIfNotLocalTestDb\(\)/);
  assert.match(teacherSeedSrc, /await seedPool\.end\(\)/);
});

test("DB-041: getStudents defaults to ACTIVE and exposes inactive students when status=ALL", async () => {
  const capturedWheres: any[] = [];
  const dbMock = {
    platformSetting: {
      findUnique: async () => null,
    },
    student: {
      findMany: async (args: any) => {
        capturedWheres.push(args.where);
        return args.where.status === "ACTIVE"
          ? []
          : [{ id: "stu-archived", institutionId: INST_ID, status: "INACTIVE", userId: "user-archived" }];
      },
      findFirst: async () => ({
        id: "stu-1",
        fullName: "Test Student",
        rollNumber: "R001",
        userId: null,
      }),
    },
    attendanceRecord: {
      count: async () => {
        throw new Error("Simulated attendance count outage");
      },
    },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
  });

  try {
    const svc = await import(`../lib/services/institution-admin.service?t=${Date.now()}-db041`);
    await svc.getStudents(INST_ID);
    assert.equal(capturedWheres[0].status, "ACTIVE");

    const allStatuses = await svc.getStudents(INST_ID, { status: "ALL" });
    assert.equal(capturedWheres[1].status, undefined);
    assert.equal(allStatuses[0].status, "INACTIVE");
    assert.equal("isArchived" in allStatuses[0], false);

    await assert.rejects(
      () =>
        svc.assignFeeStructure(INST_ID, {
          title: "Term Fee",
          totalAmount: 1000,
          dueDate: new Date("2026-12-31"),
          studentIds: ["stu-inactive"],
        }),
      /No eligible students found/
    );
    assert.equal(capturedWheres[2].status, "ACTIVE");

  } finally {
    restore();
  }
});

test("DB-042: fees, attendance, and timetable APIs enforce division scoping and reject unauthorized cross-division access", async () => {
  const DIV_A = "22222222-2222-4222-8222-222222222222";
  const DIV_B = "33333333-3333-4333-8333-333333333333";

  let lastFeeWhere: any = null;
  let lastTimetableWhere: any = null;

  const dbMock = {
    institutionDivision: {
      findMany: async () => [{ id: DIV_A, code: "A", name: "Div A", type: "SCHOOL", isDefault: true }],
      findUnique: async () => ({ institutionId: INST_ID, name: "Div B", status: "ACTIVE" }),
    },
    divisionMembership: {
      findMany: async () => [
        {
          divisionId: DIV_A,
          division: {
            id: DIV_A,
            code: "A",
            name: "Div A",
            type: "SCHOOL",
            status: "ACTIVE",
            institutionId: INST_ID,
          },
        },
      ],
    },
    userDivisionMembership: {
      findMany: async () => [
        {
          divisionId: DIV_A,
          division: {
            id: DIV_A,
            code: "A",
            name: "Div A",
            type: "SCHOOL",
            status: "ACTIVE",
            institutionId: INST_ID,
          },
        },
      ],
    },
    feeInvoice: {
      findMany: async (args: any) => {
        lastFeeWhere = args.where;
        return [];
      },
    },
    attendanceRecord: {
      findMany: async () => [],
    },
    timetableSlot: {
      findMany: async (args: any) => {
        lastTimetableWhere = args.where;
        return [];
      },
      count: async () => 0,
    },
    platformSetting: {
      findUnique: async () => null,
    },
  };

  const adminAuthMock = {
    resolveAdminContext: async () => ({
      institutionId: INST_ID,
      userId: "u-div",
      userRole: "PRINCIPAL",
    }),
    requireActiveSubscription: async () => {},
    handleAdminApiError: (err: any) =>
      new Response(JSON.stringify({ success: false, error: err?.message }), {
        status: err?.name === "ForbiddenError" ? 403 : 500,
      }),
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
    "../db": { __esModule: true, default: dbMock, db: dbMock },
    "@/lib/security/support-access": { requireReadReq: async () => {}, requireWriteReq: async () => {} },
    "@/lib/services/institution-admin.service": {
      getFeeInvoices: async (institutionId: string, _studentId?: string, divisionId?: string) =>
        dbMock.feeInvoice.findMany({
          where: { institutionId, ...(divisionId ? { divisionId } : {}) },
        }),
      getFeeStructures: async () => [],
      getFeeRefunds: async () => [],
    },
    "@/lib/security/admin-auth": adminAuthMock,
    "./admin-auth": adminAuthMock,
  });

  try {
    const feesRoute = await import(`../app/api/admin/fees/route?t=${Date.now()}-db042`);
    const ttRoute = await import(`../app/api/admin/timetable/route?t=${Date.now()}-db042`);

    const feeResOk = await feesRoute.GET(new NextRequest(`http://localhost/api/admin/fees?divisionId=${DIV_A}`));
    assert.equal(feeResOk.status, 200, await feeResOk.clone().text());
    assert.ok(JSON.stringify(lastFeeWhere).includes(DIV_A));

    const feeResForbidden = await feesRoute.GET(new NextRequest(`http://localhost/api/admin/fees?divisionId=${DIV_B}`));
    assert.equal(feeResForbidden.status, 403);

    const ttResAllForbidden = await ttRoute.GET(new NextRequest("http://localhost/api/admin/timetable?divisionId=__ALL__"));
    assert.equal(ttResAllForbidden.status, 403);

    const ttResOk = await ttRoute.GET(new NextRequest(`http://localhost/api/admin/timetable?divisionId=${DIV_A}`));
    assert.equal(ttResOk.status, 200);
    assert.ok(JSON.stringify(lastTimetableWhere).includes(DIV_A));

    for (const uiPath of [
      "app/admin/fees/page.tsx",
      "app/admin/attendance/page.tsx",
      "app/admin/timetable/page.tsx",
    ]) {
      const uiSrc = fs.readFileSync(path.join(process.cwd(), uiPath), "utf8");
      assert.match(uiSrc, /useDivision/);
      assert.match(uiSrc, /divisionId=/);
    }
  } finally {
    restore();
  }
});

test("DB-029: teacher.service.ts getClassAllocations batches student and attendance queries across multiple classes", async () => {
  let studentFindManyCalls = 0;
  let attendanceFindManyCalls = 0;

  const prismaMock = {
    institutions: {
      findFirst: async () => ({ id: INST_ID, code: "demo", name: "Demo", isActive: true }),
    },
    users: {
      findFirst: async () => ({
        id: "u-t1",
        institutionId: INST_ID,
        role: "TEACHER",
        isActive: true,
        status: "ACTIVE",
        fullName: "Prof. Test",
        email: "t@demo.edu",
      }),
    },
    teachers: {
      findFirst: async () => ({ id: "t-1", userId: "u-t1", institutionId: INST_ID }),
    },
    academic_years: {
      findMany: async () => [],
    },
    timetable_slots: {
      findMany: async () => [
        {
          courseId: "c-1",
          semester: 1,
          section: "A",
          roomNumber: "101",
          subjectId: "sub-1",
          subject: { id: "sub-1", name: "Math", code: "M1" },
          course: { id: "c-1", name: "Class 10", code: "C10" },
        },
        {
          courseId: "c-1",
          semester: 1,
          section: "B",
          roomNumber: "102",
          subjectId: "sub-1",
          subject: { id: "sub-1", name: "Math", code: "M1" },
          course: { id: "c-1", name: "Class 10", code: "C10" },
        },
      ],
    },
    students: {
      findMany: async () => {
        studentFindManyCalls++;
        return [
          { id: "s-1", currentSemester: 1, currentSection: "A" },
          { id: "s-2", currentSemester: 1, currentSection: "B" },
        ];
      },
    },
    attendance_records: {
      findMany: async () => {
        attendanceFindManyCalls++;
        return [
          { studentId: "s-1", status: "PRESENT", date: new Date("2026-12-01"), subjectId: "sub-1" },
          { studentId: "s-2", status: "ABSENT", date: new Date("2026-12-01"), subjectId: "sub-1" },
        ];
      },
    },
  };

  const restore = mockModules({
    "../prisma": { __esModule: true, default: prismaMock, prisma: prismaMock },
    "@/lib/prisma": { __esModule: true, default: prismaMock, prisma: prismaMock },
    "@/lib/services/institution-lifecycle": {
      isInstitutionOperational: async () => true,
    },
    "@/lib/auth/session": {
      getSession: async () => ({
        userId: "u-t1",
        institutionId: INST_ID,
        role: "TEACHER",
      }),
      getServerSession: async () => ({
        userId: "u-t1",
        institutionId: INST_ID,
        role: "TEACHER",
      }),
    },
  });

  try {
    const teacherSvc = await import(`../lib/services/teacher.service?t=${Date.now()}-db029`);
    const allocations = await teacherSvc.getClassAllocations("t-1", INST_ID);
    assert.equal(allocations.length, 2);
    assert.equal(studentFindManyCalls, 1);
    assert.equal(attendanceFindManyCalls, 1);
  } finally {
    restore();
  }
});
