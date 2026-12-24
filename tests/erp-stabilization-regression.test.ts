import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";

const ROOT = process.cwd();

async function withMockedModules<T>(mocks: Record<string, unknown>, fn: () => Promise<T>): Promise<T> {
  const originalLoad = (Module as any)._load;
  const allMocks: Record<string, unknown> = { "server-only": {}, ...mocks };
  (Module as any)._load = function (request: string, parent: unknown, isMain: boolean) {
    if (Object.prototype.hasOwnProperty.call(allMocks, request)) {
      return allMocks[request];
    }
    return originalLoad.apply(this, [request, parent, isMain]);
  };
  try {
    return await fn();
  } finally {
    (Module as any)._load = originalLoad;
  }
}

test("Enum capability resolver handles legacy synonyms and fails closed with 503 when migration pending", async () => {
  const mod = await import("../lib/db/enum-capabilities");
  mod.resetEnumCapabilitiesForTests({
    PromotionBatchStatus: new Set(["DRAFT", "IN_REVIEW", "APPROVED", "REJECTED", "EXECUTED", "CANCELLED", "COMPLETED"]),
    PromotionDecision: new Set(["ELIGIBLE", "CONDITIONALLY_ELIGIBLE", "DETAINED", "ON_HOLD", "EXEMPTED"]),
    PromotionRecordStatus: new Set(["PENDING", "APPROVED", "REJECTED", "OVERRIDDEN"]),
    CertificateType: new Set(["BONAFIDE", "TRANSFER_CERTIFICATE", "CHARACTER", "COURSE_COMPLETION", "DEGREE", "PROVISIONAL_DEGREE", "TRANSCRIPT", "CUSTOM"]),
    CertificateApplicationStatus: new Set(["SUBMITTED", "UNDER_REVIEW", "APPROVED", "REJECTED", "GENERATED", "DISPATCHED"]),
    IssuedCertificateStatus: new Set(["ACTIVE", "REVOKED", "EXPIRED", "SUPERSEDED"]),
    DepartmentStatus: new Set(["ACTIVE", "INACTIVE", "ARCHIVED"]),
    SectionStatus: new Set(["ACTIVE", "INACTIVE", "ARCHIVED"]),
  });

  try {
    // Exact synonyms resolve cleanly to live DB labels
    assert.equal(await mod.resolvePromotionBatchStatusForDb("UNDER_REVIEW"), "IN_REVIEW");
    assert.equal(await mod.resolvePromotionBatchStatusForDb("DRAFT"), "DRAFT");
    assert.equal(await mod.resolveCertificateTypeForDb("CHARACTER_CERTIFICATE"), "CHARACTER");
    assert.equal(await mod.resolveCertificateTypeForDb("DEGREE_CERTIFICATE"), "DEGREE");
    assert.equal(await mod.resolveCertificateTypeForDb("TRANSCRIPT_SUMMARY"), "TRANSCRIPT");
    // Certificate UI labels are normalized before reaching PostgreSQL enum columns.
    assert.equal(await mod.resolveCertificateTypeForDb("Bonafide Certificate"), "BONAFIDE");
    assert.equal(await mod.resolveCertificateTypeForDb("Transfer Certificate (TC)"), "TRANSFER_CERTIFICATE");
    assert.equal(await mod.resolveCertificateTypeForDb("Study Certificate"), "CUSTOM");
    assert.equal(await mod.resolveCertificateTypeForDb("Transcript / Academic Record"), "TRANSCRIPT");
    assert.equal(await mod.resolveCertificateTypeForDb("OTHER"), "CUSTOM");
    assert.equal(await mod.resolveIssuedCertificateStatusForDb("REISSUED"), "SUPERSEDED");

    // Distinct missing enum labels fail closed with 503 SCHEMA_MIGRATION_PENDING (never silently mapped to wrong status)
    await assert.rejects(
      () => mod.resolvePromotionBatchStatusForDb("ELIGIBILITY_CHECKED"),
      (err: any) => err instanceof mod.EnumMigrationPendingError && err.statusCode === 503 && err.code === "SCHEMA_MIGRATION_PENDING"
    );
    await assert.rejects(
      () => mod.resolveCertificateTypeForDb("MIGRATION_CERTIFICATE"),
      (err: any) => err instanceof mod.EnumMigrationPendingError && err.statusCode === 503 && err.code === "SCHEMA_MIGRATION_PENDING"
    );

    // Invalid value fails with 400
    await assert.rejects(
      () => mod.resolveCertificateTypeForDb("TOTALLY_FAKE_TYPE"),
      (err: any) => err instanceof mod.InvalidEnumValueError && err.statusCode === 400
    );

    // Once DB enum migration is applied, target values pass straight through
    mod.resetEnumCapabilitiesForTests({
      PromotionBatchStatus: new Set(["DRAFT", "IN_REVIEW", "ELIGIBILITY_CHECKED", "UNDER_REVIEW", "APPROVED", "EXECUTING", "EXECUTED"]),
      CertificateType: new Set(["BONAFIDE", "CHARACTER_CERTIFICATE", "MIGRATION_CERTIFICATE"]),
      IssuedCertificateStatus: new Set(["ACTIVE", "REISSUED", "SUPERSEDED", "REVOKED"]),
    });
    assert.equal(await mod.resolvePromotionBatchStatusForDb("UNDER_REVIEW"), "UNDER_REVIEW");
    assert.equal(await mod.resolvePromotionBatchStatusForDb("ELIGIBILITY_CHECKED"), "ELIGIBILITY_CHECKED");
    assert.equal(await mod.resolveCertificateTypeForDb("MIGRATION_CERTIFICATE"), "MIGRATION_CERTIFICATE");
    assert.equal(await mod.resolveIssuedCertificateStatusForDb("REISSUED"), "REISSUED");
  } finally {
    mod.resetEnumCapabilitiesForTests(null);
  }
});

test("Prisma schema & additive enum migration align with live PostgreSQL text/enum types", () => {
  const schema = fs.readFileSync(path.join(ROOT, "prisma/schema.prisma"), "utf8");
  const migSql = fs.readFileSync(
    path.join(ROOT, "prisma/migrations/20261217_enum_and_schema_alignment/migration.sql"),
    "utf8"
  );

  // 1. AdmissionEnquiry.academicYear no longer uses SetNull on required institutionId
  const enqBlock = schema.match(/model AdmissionEnquiry \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.ok(enqBlock.includes("academicYear") && enqBlock.includes("onDelete: Restrict"), "AdmissionEnquiry.academicYear should use onDelete: Restrict");
  assert.ok(!enqBlock.includes("onDelete: SetNull"), "AdmissionEnquiry must not use onDelete: SetNull on required composite FK");

  // 2. DepartmentStatus & SectionStatus include ARCHIVED
  const deptEnum = schema.match(/enum DepartmentStatus \{[\s\S]*?\}/)?.[0] ?? "";
  const secEnum = schema.match(/enum SectionStatus \{[\s\S]*?\}/)?.[0] ?? "";
  assert.ok(deptEnum.includes("ARCHIVED"), "DepartmentStatus must include ARCHIVED");
  assert.ok(secEnum.includes("ARCHIVED"), "SectionStatus must include ARCHIVED");

  // 3. PG text-backed columns are String in Prisma to prevent 42883/42704 operator/type mismatches
  const ttBlock = schema.match(/model TimetableSlot \{[\s\S]*?\n\}/)?.[0] ?? "";
  const histBlock = schema.match(/model StudentEnrollmentHistory \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.ok(/status\s+String\s+@default\("ACTIVE"\)/.test(ttBlock), "TimetableSlot.status must be String");
  assert.ok(/status\s+String\s+@default\("ACTIVE"\)/.test(histBlock), "StudentEnrollmentHistory.status must be String");

  // 4. Migration SQL is additive only
  assert.ok(migSql.includes('ADD VALUE IF NOT EXISTS'), "Enum alignment migration must use ADD VALUE IF NOT EXISTS");
  assert.ok(!/\bDROP\b|\bDELETE\b|\bTRUNCATE\b/i.test(migSql), "Migration SQL must not drop or delete data");

  // 5. Promotion/Certificate getters must not swallow DB errors into fake [] and getAdmissionMeta excludes ARCHIVED
  const instService = fs.readFileSync(path.join(ROOT, "lib/services/institution-admin.service.ts"), "utf8");
  assert.ok(instService.includes("excludeArchivedAdmissionDepartments"), "getAdmissionMeta should filter out ARCHIVED departments in application code");
  const promoFnSlice = instService.slice(
    instService.indexOf("export async function getPromotionBatches"),
    instService.indexOf("export async function getIssuedCertificates")
  );
  assert.ok(!promoFnSlice.includes("return [];"), "Promotion/Certificate getters must not mask DB errors as empty arrays");
});

test("GET /api/student/transport uses legacy select when migration is pending and masks DB errors", async () => {
  const queries: any[] = [];
  await withMockedModules(
    {
      "@/lib/auth/session": {
        requireAuth: async () => ({
          userId: "user-stu-1",
          role: "STUDENT",
          institutionId: "inst-1",
          studentId: "stu-1",
        }),
      },
      "@/lib/security/authorize": {
        authorizeStudentOrParentAccess: async () => ({ studentId: "stu-1", institutionId: "inst-1" }),
      },
      "@/lib/services/transport.service": {
        detectTransportSchemaCapabilities: async () => ({
          transportAllocationExtended: false,
          transportAllocationReferences: false,
          transportVehicleExtended: false,
          transportDriversTable: false,
          transportAttendantsTable: false,
          transportStopsTable: false,
          transportSchedulesTable: false,
          transportVehicleDocumentsTable: false,
        }),
        LEGACY_TRANSPORT_ALLOCATION_SELECT: {
          id: true,
          institutionId: true,
          studentId: true,
          routeName: true,
          vehicleNumber: true,
        },
        buildTransportAllocationSelect: () => ({ id: true, institutionId: true, studentId: true, routeName: true, vehicleNumber: true }),
      },
      "@/lib/db": {
        __esModule: true,
        default: {
          transportAllocation: {
            findUnique: async (args: any) => {
              queries.push(args);
              return { id: "ta-1", institutionId: "inst-1", studentId: "stu-1", routeName: "Route 1", vehicleNumber: "KA-01" };
            },
          },
        },
      },
    },
    async () => {
      const route = await import(`../app/api/student/transport/route?legacy=${Date.now()}`);
      const res = await route.GET(new NextRequest("http://localhost/api/student/transport"));
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.success, true);
      assert.equal(body.data.routeName, "Route 1");
      assert.ok(queries[0]?.select, "Expected legacy explicit select instead of bare findUnique");
      assert.equal(queries[0]?.select?.startDate, undefined);
    }
  );

  // Error masking check when Prisma throws DB error
  await withMockedModules(
    {
      "@/lib/auth/session": {
        requireAuth: async () => ({
          userId: "user-stu-1",
          role: "STUDENT",
          institutionId: "inst-1",
          studentId: "stu-1",
        }),
      },
      "@/lib/security/authorize": {
        authorizeStudentOrParentAccess: async () => ({ studentId: "stu-1", institutionId: "inst-1" }),
      },
      "@/lib/services/transport.service": {
        detectTransportSchemaCapabilities: async () => ({ transportAllocationExtended: true, transportAllocationReferences: true }),
        LEGACY_TRANSPORT_ALLOCATION_SELECT: { id: true },
        buildTransportAllocationSelect: () => ({ id: true, institutionId: true, studentId: true }),
      },
      "@/lib/db": {
        __esModule: true,
        default: {
          transportAllocation: {
            findUnique: async () => {
              const err: any = new Error('column "secret_col" in table "transport_allocations" does not exist');
              err.name = "PrismaClientKnownRequestError";
              err.code = "P2022";
              throw err;
            },
          },
        },
      },
    },
    async () => {
      const route = await import(`../app/api/student/transport/route?err=${Date.now()}`);
      const res = await route.GET(new NextRequest("http://localhost/api/student/transport"));
      assert.equal(res.status, 500);
      const body = await res.json();
      assert.equal(body.success, false);
      assert.ok(!String(body.error).includes("secret_col"), "Must mask internal SQL/column names");
    }
  );
});

test("Hardened Teacher, Parent, and Student API routes preserve 401/403 and mask Prisma DB errors", async () => {
  const { UnauthorizedError, ForbiddenError } = await import("../lib/auth/errors");

  // 1. /api/teacher/welfare preserves 403 ForbiddenError (not 500)
  await withMockedModules(
    {
      "@/lib/auth/session": {
        UnauthorizedError,
        ForbiddenError,
        getSession: async () => {
          throw new ForbiddenError("This institution is not currently operational.");
        },
      },
      "@/lib/auth/teacher-session": {
        TEACHER_AUTH_COOKIE: "sst_teacher_session",
        verifyTeacherSession: async () => null,
      },
    },
    async () => {
      const route = await import(`../app/api/teacher/welfare/route?forbid=${Date.now()}`);
      const res = await route.GET(new NextRequest("http://localhost/api/teacher/welfare"));
      assert.equal(res.status, 403);
    }
  );

  // 2. /api/parent/hostel returns 401 on UnauthorizedError and 500 masked on DB error
  await withMockedModules(
    {
      "@/lib/auth/session": {
        UnauthorizedError,
        ForbiddenError,
        requireAuth: async () => {
          throw new UnauthorizedError("Authentication required.");
        },
      },
    },
    async () => {
      const route = await import(`../app/api/parent/hostel/route?unauth=${Date.now()}`);
      const res = await route.GET(new NextRequest("http://localhost/api/parent/hostel"));
      assert.equal(res.status, 401);
    }
  );

  // 3. /api/student/certificates masks internal Prisma errors
  await withMockedModules(
    {
      "@/lib/auth/session": {
        UnauthorizedError,
        ForbiddenError,
        requireAuth: async () => ({
          userId: "u-1",
          role: "STUDENT",
          institutionId: "inst-1",
          studentId: "stu-1",
        }),
      },
      "@/lib/security/authorize": {
        assertStudentPasswordChanged: () => {},
        authorizeStudentOrParentAccess: async () => ({ studentId: "stu-1" }),
      },
      "@/lib/db": {
        __esModule: true,
        default: {
          issuedCertificate: {
            findMany: async () => {
              const err: any = new Error('SELECT "internal_secret_col" FROM "IssuedCertificate" failed');
              err.name = "PrismaClientKnownRequestError";
              err.code = "P2022";
              throw err;
            },
          },
          certificateApplication: { findMany: async () => [] },
          certificateTemplate: { findMany: async () => [] },
        },
      },
    },
    async () => {
      const route = await import(`../app/api/student/certificates/route?dberr=${Date.now()}`);
      const res = await route.GET(new NextRequest("http://localhost/api/student/certificates"));
      assert.equal(res.status, 500);
      const body = await res.json();
      assert.ok(!String(body.error).includes("internal_secret_col"), "Must mask internal Prisma error");
    }
  );
});

test("Parent Requests rejects an unlinked parent with HTTP 403", async () => {
  const { ForbiddenError } = await import("../lib/auth/errors");
  await withMockedModules(
    {
      "@/lib/auth/session": { requireAuth: async () => ({ userId: "parent-1", institutionId: "inst-1", role: "PARENT" }) },
      "@/lib/security/authorize": {
        authorizeStudentOrParentAccess: async () => { throw new ForbiddenError("Parent is not linked or verified for this student."); },
      },
      "@/lib/services/query-management.service": { submitQuery: async () => { throw new Error("Should not be called"); }, getQueries: async () => [] },
      "@/lib/db": { __esModule: true, default: {} },
      "@/lib/services/audit.service": { recordAudit: async () => {} },
    },
    async () => {
      const route = await import(`../app/api/parent/requests/route?unlinked=${Date.now()}`);
      const response = await route.POST(new NextRequest("http://localhost/api/parent/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: "student-other", requestType: "GENERAL_INQUIRY", title: "Test", message: "Test request" }),
      }));
      assert.equal(response.status, 403);
      assert.match((await response.json()).error, /not linked|not authorized/i);
    }
  );
});

test("submitQuery preserves the typed forbidden error for an unlinked parent", async () => {
  const { ForbiddenError } = await import("../lib/auth/errors");
  await withMockedModules(
    {
      "../db": { __esModule: true, default: {
        user: { findFirst: async () => ({ id: "parent-1", fullName: "Parent", email: "parent@example.test" }) },
        guardianLink: { findFirst: async () => null },
      } },
      "../security/authorize": { authorizeStudentOrParentAccess: async () => { throw new ForbiddenError("Parent is not linked or verified for this student."); } },
      "./audit.service": { recordAudit: async () => {} },
      "./notification.service": { sendNotification: async () => {} },
    },
    async () => {
      const service = await import("../lib/services/query-management.service");
      await assert.rejects(
        () => service.submitQuery({
          institutionId: "inst-1", userId: "parent-1", role: "PARENT", category: "GENERAL",
          subject: "Test", description: "Test", studentId: "student-other",
        }),
        (error: any) => error instanceof ForbiddenError,
      );
    },
  );
});

test("Admission metadata filters archived departments regardless of enum availability", async () => {
  const { excludeArchivedAdmissionDepartments } = await import("../lib/services/department-compat");
  assert.deepEqual(
    excludeArchivedAdmissionDepartments([{ id: "active", status: "ACTIVE" }, { id: "old", status: "ARCHIVED" }]),
    [{ id: "active", status: "ACTIVE" }],
    "When ARCHIVED exists, archived departments are excluded",
  );
  assert.deepEqual(
    excludeArchivedAdmissionDepartments([{ id: "active", status: "ACTIVE" }]),
    [{ id: "active", status: "ACTIVE" }],
    "When the database enum lacks ARCHIVED, the query result remains valid",
  );
  const service = fs.readFileSync(path.join(ROOT, "lib/services/institution-admin.service.ts"), "utf8");
  const meta = service.slice(service.indexOf("export async function getAdmissionMeta"), service.indexOf("export async function getAdmissionSeatAvailability"));
  assert.doesNotMatch(meta, /status:\s*\{\s*not:\s*["']ARCHIVED/);
});

test("legacy institution reconciliation preserves unsupported values by rejecting them", async () => {
  const { requireLegacyEnumValue } = await import("../lib/subscriptions/legacy-institution-values");
  assert.equal(requireLegacyEnumValue("type", "SCHOOL", ["COLLEGE", "SCHOOL", "ACADEMY"], (message) => new Error(message)), "SCHOOL");
  assert.equal(requireLegacyEnumValue("status", "ACTIVE", ["PENDING", "ACTIVE", "SUSPENDED", "ARCHIVED"], (message) => new Error(message)), "ACTIVE");
  assert.throws(
    () => requireLegacyEnumValue("type", "VOCATIONAL", ["COLLEGE", "SCHOOL", "ACADEMY"], (message) => new Error(message)),
    /unsupported institution type "VOCATIONAL".*stored value was preserved/i,
  );
  assert.throws(
    () => requireLegacyEnumValue("status", "MIGRATING", ["PENDING", "ACTIVE", "SUSPENDED", "ARCHIVED"], (message) => new Error(message)),
    /unsupported institution status "MIGRATING".*stored value was preserved/i,
  );
});

test("enum-alignment migration includes every enum label added to the Prisma schema", () => {
  const migration = fs.readFileSync(
    path.join(ROOT, "prisma/migrations/20261217_enum_and_schema_alignment/migration.sql"),
    "utf8"
  );
  const requiredAdditions = [
    ['DepartmentStatus', 'ARCHIVED'],
    ['SectionStatus', 'ARCHIVED'],
    ['PromotionBatchStatus', 'IN_REVIEW'],
    ['PromotionDecision', 'ELIGIBLE'],
    ['PromotionDecision', 'CONDITIONALLY_ELIGIBLE'],
    ['PromotionDecision', 'ON_HOLD'],
    ['PromotionDecision', 'EXEMPTED'],
    ['CertificateType', 'CHARACTER'],
    ['CertificateType', 'DEGREE'],
    ['CertificateType', 'TRANSCRIPT'],
    ['CertificateType', 'CUSTOM'],
    ['CertificateApplicationStatus', 'UNDER_REVIEW'],
    ['CertificateApplicationStatus', 'GENERATED'],
    ['CertificateApplicationStatus', 'DISPATCHED'],
    ['IssuedCertificateStatus', 'SUPERSEDED'],
  ];

  for (const [enumName, label] of requiredAdditions) {
    assert.ok(
      migration.includes(`ALTER TYPE "${enumName}" ADD VALUE IF NOT EXISTS '${label}'`),
      `Migration must add ${enumName}.${label} idempotently`
    );
  }
});
