import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import {
  canAccessAdminPage,
  getDefaultPermissionsForRole,
  PERMISSIONS,
} from "../lib/security/rbac";
import {
  sanitizeCsvCell,
  buildSafeCsv,
  assertReportExportAuthorized,
} from "../lib/security/export-guard";
import {
  parseTimeToMinutes,
  timeRangesOverlap,
  getDayOfWeekFromDate,
} from "../lib/academics/timetable-conflicts";
import {
  buildInstalmentInvoiceDrafts,
  calculateOverdueLateFee,
} from "../lib/fees/school-finance-rules";
import {
  resolveGradeFromScales,
  computeWeightedAssessmentPercentage,
} from "../lib/academics/school-grading";

const ROOT = process.cwd();

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function mockModules(mocks: Record<string, unknown>) {
  const m = Module as any;
  const origLoad = m._load;
  m._load = function (request: string, parent: unknown, isMain: boolean) {
    if (request in mocks) return mocks[request];
    return origLoad.call(this, request, parent, isMain);
  };
  return () => {
    m._load = origLoad;
  };
}

test("Phase 8 Prisma schema and migration SQL define Student Welfare tables with TEXT tenant IDs and RLS", () => {
  const schema = readWorkspaceFile("prisma/schema.prisma");
  assert.ok(schema.includes("model StudentHealthIncident"));
  assert.ok(schema.includes("model StudentDisciplineRecord"));

  const migrationSql = readWorkspaceFile(
    "prisma/migrations/20261216_phase8_student_welfare_health_discipline/migration.sql"
  );
  const sqlWithoutComments = migrationSql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  assert.equal(/\bDROP\s+TABLE\b/i.test(sqlWithoutComments), false);
  assert.equal(/\bDELETE\s+FROM\b/i.test(sqlWithoutComments), false);
  assert.equal(/\bTRUNCATE\b/i.test(sqlWithoutComments), false);
  assert.match(migrationSql, /"institutionId"\s+TEXT\s+NOT\s+NULL/);
  assert.match(migrationSql, /"studentId"\s+TEXT\s+NOT\s+NULL/);
  assert.match(migrationSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migrationSql, /REVOKE ALL ON TABLE public\.%I FROM PUBLIC/);
});

test("RBAC restricts /admin/welfare to WELFARE_READ holders (Principal/VP allowed, dept staff blocked)", () => {
  const principalPerms = getDefaultPermissionsForRole("PRINCIPAL");
  const vpPerms = getDefaultPermissionsForRole("VICE_PRINCIPAL");
  const librarianPerms = getDefaultPermissionsForRole("LIBRARIAN");
  const accountantPerms = getDefaultPermissionsForRole("ACCOUNTANT");
  const inventoryPerms = getDefaultPermissionsForRole("INVENTORY_STAFF");
  const transportPerms = getDefaultPermissionsForRole("TRANSPORT_OFFICER");

  assert.equal(canAccessAdminPage("PRINCIPAL", principalPerms, "/admin/welfare"), true);
  assert.equal(canAccessAdminPage("VICE_PRINCIPAL", vpPerms, "/admin/welfare"), true);
  assert.equal(canAccessAdminPage("LIBRARIAN", librarianPerms, "/admin/welfare"), false);
  assert.equal(canAccessAdminPage("ACCOUNTANT", accountantPerms, "/admin/welfare"), false);
  assert.equal(canAccessAdminPage("INVENTORY_STAFF", inventoryPerms, "/admin/welfare"), false);
  assert.equal(canAccessAdminPage("TRANSPORT_OFFICER", transportPerms, "/admin/welfare"), false);
});

test("Student Welfare privacy sanitization masks confidential notes for teachers and hides unshared records from parents", async () => {
  const { sanitizeHealthIncidentForViewer, sanitizeDisciplineRecordForViewer } = await import(
    "../lib/services/welfare.service"
  );

  const healthRecord = {
    id: "h-1",
    institutionId: "inst-1",
    studentId: "stu-1",
    category: "MENTAL_WELLBEING",
    severity: "HIGH",
    summary: "Reported anxiety before exams",
    actionTaken: "Referred to school counselor",
    confidentialNotes: "Private medical/family note",
    isConfidential: true,
    sharedWithParent: false,
    parentVisibleSummary: null as string | null,
    recordedByUserId: "nurse-1",
  };

  // Principal gets full record
  const principalView = sanitizeHealthIncidentForViewer(healthRecord, {
    userId: "prin-1",
    role: "PRINCIPAL",
    permissions: [PERMISSIONS.WELFARE_READ],
  });
  assert.equal(principalView?.confidentialNotes, "Private medical/family note");

  // Teacher cannot see confidentialNotes or mental-wellbeing summary/action
  const teacherView = sanitizeHealthIncidentForViewer(healthRecord, {
    userId: "teacher-2",
    role: "TEACHER",
    permissions: [],
  });
  assert.equal(teacherView?.confidentialNotes, null);
  assert.equal(teacherView?.actionTaken, null);
  assert.match(String(teacherView?.summary), /Confidential health\/wellbeing/);

  // Parent cannot see unshared record at all
  const parentBlocked = sanitizeHealthIncidentForViewer(healthRecord, {
    userId: "parent-1",
    role: "PARENT",
  });
  assert.equal(parentBlocked, null);

  // When explicitly sharedWithParent = true, parent gets ONLY parentVisibleSummary, never confidentialNotes
  const parentShared = sanitizeHealthIncidentForViewer(
    {
      ...healthRecord,
      sharedWithParent: true,
      parentVisibleSummary: "Student visited wellness room and rested for 20 minutes.",
    },
    { userId: "parent-1", role: "PARENT" }
  );
  assert.ok(parentShared);
  assert.equal(parentShared.summary, "Student visited wellness room and rested for 20 minutes.");
  assert.equal(parentShared.confidentialNotes, null);
  assert.equal(parentShared.actionTaken, null);

  // Discipline safeguarding record masks counsellingNotes & confidentialNotes from teachers
  const disciplineRecord = {
    id: "d-1",
    institutionId: "inst-1",
    studentId: "stu-1",
    recordType: "SAFEGUARDING",
    severity: "CRITICAL",
    title: "Sensitive home safety disclosure",
    summary: "Escalated to designated safeguarding lead",
    actionTaken: "Child welfare coordinator notified",
    counsellingNotes: "Deep clinical notes",
    confidentialNotes: "Casefile #99",
    isConfidential: true,
    sharedWithParent: false,
    reportedByUserId: "counsellor-1",
  };
  const teacherDisc = sanitizeDisciplineRecordForViewer(disciplineRecord, {
    userId: "teacher-9",
    role: "TEACHER",
  });
  assert.equal(teacherDisc?.counsellingNotes, null);
  assert.equal(teacherDisc?.confidentialNotes, null);
  assert.equal(teacherDisc?.actionTaken, null);
  assert.match(String(teacherDisc?.title), /Confidential Welfare/);
});

test("Welfare service enforces cross-tenant institutionId isolation on reads and writes", async () => {
  const dbMock = {
    student: {
      findFirst: async ({ where }: any) => {
        if (where.id === "stu-tenant-b" && where.institutionId === "inst-a") {
          return null;
        }
        return { id: where.id, currentDivisionId: null, fullName: "Student A" };
      },
    },
    studentHealthIncident: {
      create: async ({ data }: any) => ({ id: "h-created", ...data }),
      findFirst: async ({ where }: any) =>
        where.institutionId === "inst-a" && where.id === "h-b" ? null : null,
    },
    studentDisciplineRecord: {
      create: async ({ data }: any) => ({ id: "d-created", ...data }),
      findFirst: async () => null,
    },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
    "@/lib/services/institution-admin.service": {
      recordAuditLog: async () => {},
    },
  });

  try {
    const svcPath = require.resolve("../lib/services/welfare.service");
    delete require.cache[svcPath];
    const welfare = await import("../lib/services/welfare.service?mocked=" + Date.now());

    await assert.rejects(
      () =>
        welfare.createHealthIncident({
          institutionId: "inst-a",
          studentId: "stu-tenant-b",
          summary: "Cross-tenant write attempt",
          actor: { userId: "admin-a", role: "PRINCIPAL" },
        }),
      /does not belong to this institution/i
    );

    await assert.rejects(
      () =>
        welfare.updateWelfareRecord({
          institutionId: "inst-a",
          kind: "HEALTH",
          id: "h-b",
          status: "RESOLVED",
          actor: { userId: "admin-a", role: "PRINCIPAL" },
        }),
      /not found in this institution/i
    );
  } finally {
    restore();
  }
});

test("GuardianLink parent isolation permits only verified, portal-enabled same-tenant links", async () => {
  const dbMock = {
    student: {
      findUnique: async ({ where }: any) => {
        if (where.id === "stu-1") return { id: "stu-1", institutionId: "inst-1" };
        if (where.id === "stu-2") return { id: "stu-2", institutionId: "inst-1" };
        if (where.id === "stu-other") return { id: "stu-other", institutionId: "inst-2" };
        return null;
      },
    },
    guardianLink: {
      findFirst: async ({ where }: any) => {
        if (
          where.guardianAccountId === "guard-1" &&
          where.studentId === "stu-1" &&
          where.institutionId === "inst-1" &&
          where.isVerified === true &&
          where.canAccessPortal === true
        ) {
          return { id: "link-1" };
        }
        return null;
      },
    },
  };

  const restore = mockModules({
    "../db": { __esModule: true, default: dbMock, db: dbMock },
    "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
  });

  try {
    const authPath = require.resolve("../lib/security/authorize");
    delete require.cache[authPath];
    const authMod = await import("../lib/security/authorize?mocked=" + Date.now());

    const parentSession: any = {
      userId: "u-parent-1",
      guardianId: "guard-1",
      institutionId: "inst-1",
      role: "PARENT",
    };

    const allowed = await authMod.authorizeStudentOrParentAccess(parentSession, "stu-1");
    assert.equal(allowed.isParent, true);
    assert.equal(allowed.studentId, "stu-1");

    // Unlinked student in same school blocked
    await assert.rejects(
      () => authMod.authorizeStudentOrParentAccess(parentSession, "stu-2"),
      /not authorized to monitor this student/i
    );

    // Cross-tenant student blocked
    await assert.rejects(
      () => authMod.authorizeStudentOrParentAccess(parentSession, "stu-other"),
      /tenant|access|denied|belongs/i
    );
  } finally {
    restore();
  }
});

test("Seat capacity enforcement rejects conversion when Section reaches maxCapacity", async () => {
  const dbMock = {
    institution: {
      findUnique: async () => ({ type: "SCHOOL" }),
    },
    $transaction: async (cb: any) => {
      const tx = {
        admissionApplication: {
          findFirst: async () => ({
            id: "app-1",
            institutionId: "inst-1",
            status: "APPROVED",
            convertedStudentId: null,
            preferredSectionId: "11111111-1111-4111-8111-111111111111",
          }),
        },
        $queryRaw: async () => [
          {
            id: "11111111-1111-4111-8111-111111111111",
            name: "A",
            maxCapacity: 40,
            classId: "22222222-2222-4222-8222-222222222222",
          },
        ],
        student: {
          count: async () => 40,
        },
      };
      return cb(tx);
    },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
    "@/lib/billing/student-capacity": {
      assertStudentRegistrationCapacity: async () => {},
    },
    "@/lib/db/concurrency": {
      acquireInstitutionAdvisoryLock: async () => {},
      lockAdmissionForUpdate: async () => {},
      lockFeeInvoiceForUpdate: async () => {},
    },
  });

  try {
    const svcPath = require.resolve("../lib/services/institution-admin.service");
    delete require.cache[svcPath];
    const adminSvc = await import(
      "../lib/services/institution-admin.service?mocked=" + Date.now()
    );

    await assert.rejects(
      () =>
        adminSvc.convertAdmissionApplicationToStudent("inst-1", "app-1", {
          sectionId: "11111111-1111-4111-8111-111111111111",
        }),
      /Seat capacity reached for Section A \(40\/40\)/
    );
  } finally {
    restore();
  }
});

test("Timetable conflict helpers detect overlapping slots cleanly and allow adjacent periods", () => {
  assert.equal(parseTimeToMinutes("09:30 AM"), 570);
  assert.equal(parseTimeToMinutes("02:15 PM"), 855);
  assert.equal(parseTimeToMinutes("invalid"), null);

  assert.equal(timeRangesOverlap("09:00 AM", "09:45 AM", "09:30 AM", "10:15 AM"), true);
  assert.equal(timeRangesOverlap("09:00", "09:45", "09:45", "10:30"), false);
  assert.equal(getDayOfWeekFromDate("2026-12-16"), "WEDNESDAY");
});

test("Fee instalments, overdue late fees, and school grading calculations are exact", () => {
  const instalments = buildInstalmentInvoiceDrafts({
    title: "Annual Tuition",
    baseTotalAmount: 10000,
    defaultDueDate: new Date("2026-06-01T00:00:00Z"),
    transportFeeAmount: 2000,
    instalments: [
      { label: "Term 1", percentage: 33.33, dueDate: "2026-06-10" },
      { label: "Term 2", percentage: 33.33, dueDate: "2026-09-10" },
      { label: "Term 3", percentage: 33.34, dueDate: "2026-12-10" },
    ],
  });
  assert.equal(instalments.length, 3);
  const sum = instalments.reduce((acc, i) => acc + i.totalAmount, 0);
  assert.equal(Math.round(sum * 100) / 100, 12000);

  const late = calculateOverdueLateFee({
    outstandingAmount: 5000,
    dueDate: "2026-12-01",
    asOfDate: new Date("2026-12-16T00:00:00Z"),
    graceDays: 5,
    lateFeePerDay: 50,
    lateFeeMaxAmount: 400,
    alreadyAppliedLateFee: 100,
  });
  assert.equal(late.overdueDays, 15);
  assert.equal(late.chargeableDays, 10);
  assert.equal(late.targetLateFee, 400);
  assert.equal(late.incrementalLateFee, 300);

  const weighted = computeWeightedAssessmentPercentage({
    iaMarks: 18,
    iaMax: 20,
    examMarks: 64,
    examMax: 80,
    iaWeightage: 20,
    examWeightage: 80,
  });
  assert.equal(weighted, 82);
  const grade = resolveGradeFromScales(82);
  assert.equal(grade.grade, "A2");
  assert.equal(grade.isPassing, true);
});

test("Principal/VP executive analytics flags multi-factor at-risk students and export guards block injection & unauthorized downloads", async () => {
  // CSV formula neutralization
  assert.equal(sanitizeCsvCell("=CMD|' /C calc'!A0"), `"'=CMD|' /C calc'!A0"`);
  assert.equal(sanitizeCsvCell("+1234"), `"'+1234"`);
  assert.equal(sanitizeCsvCell(-45), `"-45"`);
  const csv = buildSafeCsv(["Name", "Formula"], [["Alice", "@SUM(1,2)"]]);
  assert.ok(csv.includes(`"'@SUM(1,2)"`));

  // Export RBAC guard
  assert.throws(
    () => assertReportExportAuthorized(getDefaultPermissionsForRole("LIBRARIAN"), "LIBRARIAN", "finance"),
    /Forbidden/
  );
  assert.doesNotThrow(() =>
    assertReportExportAuthorized(getDefaultPermissionsForRole("PRINCIPAL"), "PRINCIPAL", "academics")
  );

  // Executive analytics at-risk computation
  let rawCall = 0;
  const dbMock = {
    schoolPolicy: {
      findFirst: async () => ({ promotionMinAttendance: 75, minPassPercentage: 35 }),
    },
    student: {
      findMany: async () => [
        {
          id: "stu-risk",
          fullName: "Rohan Sharma",
          rollNumber: "101",
          currentSection: "A",
          currentClass: { name: "Class 9" },
        },
        {
          id: "stu-ok",
          fullName: "Ananya Verma",
          rollNumber: "102",
          currentSection: "A",
          currentClass: { name: "Class 9" },
        },
      ],
    },
    libraryIssue: { count: async () => 3 },
    $queryRaw: async () => {
      rawCall += 1;
      if (rawCall === 1) {
        return [
          { studentId: "stu-risk", countable: 20, attended: 12 }, // 60% < 75%
          { studentId: "stu-ok", countable: 20, attended: 19 }, // 95%
        ];
      }
      if (rawCall === 2) {
        return [
          { studentId: "stu-risk", avg_pct: 28 }, // 28% < 35%
          { studentId: "stu-ok", avg_pct: 88 },
        ];
      }
      if (rawCall === 3) return [{ studentId: "stu-risk", overdue_total: 4500 }];
      if (rawCall === 4) return [{ count: 2 }]; // low stock
      if (rawCall === 5) return [{ count: 1 }]; // transport expiry
      if (rawCall === 6) return [{ studentId: "stu-risk", count: 1 }]; // open health
      return [];
    },
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: dbMock, db: dbMock },
  });

  try {
    const execPath = require.resolve("../lib/services/executive-analytics.service");
    delete require.cache[execPath];
    const exec = await import(
      "../lib/services/executive-analytics.service?mocked=" + Date.now()
    );
    const report = await exec.getExecutiveAnalytics({ institutionId: "inst-1" });
    assert.equal(report.kpis.activeStudents, 2);
    assert.equal(report.kpis.atRiskStudentsCount, 1);
    assert.equal(report.kpis.criticalRiskCount, 1);
    assert.equal(report.kpis.libraryOverdueCount, 3);
    assert.equal(report.kpis.inventoryLowStockCount, 2);
    assert.equal(report.atRiskStudents[0].studentId, "stu-risk");
    assert.equal(report.atRiskStudents[0].riskLevel, "CRITICAL");
    assert.ok(report.atRiskStudents[0].riskReasons.length >= 3);
  } finally {
    restore();
  }
});
