import "dotenv/config";
import assert from "node:assert/strict";
if (!process.env.JWT_SECRET) {
  process.env.JWT_SECRET = "test-only-ephemeral-jwt-secret-key-for-unit-tests-123456";
}
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { GET as getAttendanceAudits } from "../app/api/admin/attendance/audits/route";
import { signToken, AUTH_COOKIE_NAME } from "../lib/auth/jwt";
import {
  applyAttendanceCorrectionWithDeps,
  CorrectionValidationError,
  parseAuditDateBoundary,
  queryAttendanceCorrectionAuditsWithDeps,
  VALID_ATTENDANCE_CORRECTION_STATUSES,
  type AttendanceAuditsQueryDeps,
  type AttendanceCorrectionDeps,
} from "../lib/services/attendance-correction-audit.service";
import { PaginationValidationError } from "../lib/pagination";

test("GET /api/admin/attendance/audits rejects unauthenticated requests with 401", async () => {
  const req = new NextRequest("http://localhost:3000/api/admin/attendance/audits");
  const res = await getAttendanceAudits(req);
  assert.equal(res.status, 401);
});

test("GET /api/admin/attendance/audits rejects non-admin roles (STUDENT) with 403", async () => {
  const token = await signToken({
    userId: "student-1",
    email: "student@test.edu",
    fullName: "Student User",
    role: "STUDENT",
    institutionId: "inst-1",
    institutionName: "Test Inst",
    passwordSig: "sig",
  });
  const req = new NextRequest("http://localhost:3000/api/admin/attendance/audits", {
    headers: { cookie: `${AUTH_COOKIE_NAME}=${token}` },
  });
  const res = await getAttendanceAudits(req);
  assert.equal(res.status, 403);
});

test("applyAttendanceCorrectionWithDeps rejects missing or blank reason", async () => {
  const deps: AttendanceCorrectionDeps = {
    runInTransaction: async () => {
      throw new Error("Transaction should not run when reason is missing");
    },
  };

  await assert.rejects(
    () =>
      applyAttendanceCorrectionWithDeps(
        {
          institutionId: "inst-1",
          userId: "admin-1",
          recordId: "rec-1",
          status: "PRESENT",
          reason: "   ",
        },
        deps
      ),
    (err: unknown) => err instanceof CorrectionValidationError && err.statusCode === 400
  );
});

test("applyAttendanceCorrectionWithDeps rejects invalid attendance statuses before DB lookup or update", async () => {
  let dbTouched = false;
  const deps: AttendanceCorrectionDeps = {
    runInTransaction: async () => {
      dbTouched = true;
      throw new Error("Transaction should not run when status is invalid");
    },
  };

  for (const invalidStatus of ["INVALID_STATUS", "DROPPED", "UNKNOWN", ""]) {
    await assert.rejects(
      () =>
        applyAttendanceCorrectionWithDeps(
          {
            institutionId: "inst-1",
            userId: "admin-1",
            recordId: "rec-1",
            status: invalidStatus,
            reason: "Valid reason",
          },
          deps
        ),
      (err: unknown) => err instanceof CorrectionValidationError && err.statusCode === 400
    );
  }
  assert.equal(dbTouched, false, "Invalid status must be rejected before querying or updating DB");

  // Verify all 7 valid statuses are in allowlist
  for (const valid of ["PRESENT", "ABSENT", "LATE", "EXCUSED", "ON_LEAVE", "ON_DUTY", "HALF_DAY"]) {
    assert.ok(VALID_ATTENDANCE_CORRECTION_STATUSES.has(valid));
  }
});

test("applyAttendanceCorrectionWithDeps rejects unchanged status", async () => {
  const deps: AttendanceCorrectionDeps = {
    runInTransaction: async (fn) =>
      fn({
        findExistingRecord: async () => ({
          id: "rec-1",
          studentId: "stu-1",
          date: new Date("2026-12-20T00:00:00.000Z"),
          status: "PRESENT",
          remarks: null,
          student: { fullName: "Aarav Sharma", firstName: "Aarav" },
        }),
        updateRecord: async () => {
          throw new Error("updateRecord should not run when status is unchanged");
        },
        findUpdatedRecord: async () => null,
        createAuditLog: async () => null,
      }),
  };

  await assert.rejects(
    () =>
      applyAttendanceCorrectionWithDeps(
        {
          institutionId: "inst-1",
          userId: "admin-1",
          recordId: "rec-1",
          status: "present",
          reason: "Valid reason",
        },
        deps
      ),
    (err: unknown) => err instanceof CorrectionValidationError && err.statusCode === 400
  );
});

test("applyAttendanceCorrectionWithDeps rolls back attendance update when audit insertion fails", async () => {
  let committedStatus = "ABSENT";

  const deps: AttendanceCorrectionDeps = {
    runInTransaction: async (fn) => {
      let pendingStatus = committedStatus;
      try {
        const result = await fn({
          findExistingRecord: async () => ({
            id: "rec-1",
            studentId: "stu-1",
            date: new Date("2026-12-20T00:00:00.000Z"),
            status: committedStatus,
            remarks: null,
            student: { fullName: "Aarav Sharma", firstName: "Aarav" },
          }),
          updateRecord: async ({ status }) => {
            pendingStatus = status;
            return 1;
          },
          findUpdatedRecord: async () => ({ id: "rec-1", status: pendingStatus }),
          createAuditLog: async () => {
            throw new Error("Simulated audit DB write failure");
          },
        });
        committedStatus = pendingStatus;
        return result;
      } catch (err) {
        pendingStatus = committedStatus;
        throw err;
      }
    },
  };

  await assert.rejects(
    () =>
      applyAttendanceCorrectionWithDeps(
        {
          institutionId: "inst-1",
          userId: "admin-1",
          recordId: "rec-1",
          status: "PRESENT",
          reason: "Medical certificate verified",
        },
        deps
      ),
    /Simulated audit DB write failure/
  );

  assert.equal(committedStatus, "ABSENT", "Attendance status must remain unchanged on audit failure");
});

test("applyAttendanceCorrectionWithDeps persists old/new status and authenticated userId", async () => {
  let savedAudit: any = null;
  const deps: AttendanceCorrectionDeps = {
    runInTransaction: async (fn) =>
      fn({
        findExistingRecord: async () => ({
          id: "rec-1",
          studentId: "stu-1",
          date: new Date("2026-12-20T00:00:00.000Z"),
          status: "ABSENT",
          remarks: "Original remark",
          student: { fullName: "Aarav Sharma", firstName: "Aarav" },
        }),
        updateRecord: async () => 1,
        findUpdatedRecord: async () => ({ id: "rec-1", status: "ON_LEAVE" }),
        createAuditLog: async (data) => {
          savedAudit = data;
          return data;
        },
      }),
  };

  const updated = await applyAttendanceCorrectionWithDeps(
    {
      institutionId: "inst-1",
      userId: "auth-admin-42",
      recordId: "rec-1",
      status: "ON_LEAVE",
      reason: "Medical slip approved",
    },
    deps
  );

  assert.deepEqual(updated, { id: "rec-1", status: "ON_LEAVE" });
  assert.equal(savedAudit.institutionId, "inst-1");
  assert.equal(savedAudit.userId, "auth-admin-42");
  assert.equal(savedAudit.actorUserId, "auth-admin-42");
  assert.equal(savedAudit.action, "ATTENDANCE_CORRECTED");
  assert.equal(savedAudit.entityType, "ATTENDANCE_RECORD");
  assert.deepEqual(JSON.parse(savedAudit.oldValuesJson), {
    status: "ABSENT",
    remarks: "Original remark",
  });
  const newVals = JSON.parse(savedAudit.newValuesJson);
  assert.equal(newVals.oldStatus, "ABSENT");
  assert.equal(newVals.newStatus, "ON_LEAVE");
  assert.equal(newVals.reason, "Medical slip approved");
});

test("applyAttendanceCorrectionWithDeps prevents concurrent corrections from recording stale oldStatus", async () => {
  let dbStatus = "ABSENT";
  const auditLogs: Array<{ oldStatus: string; newStatus: string; reason: string }> = [];
  let releaseFirstRead!: () => void;
  const firstReadBarrier = new Promise<void>((resolve) => {
    releaseFirstRead = resolve;
  });
  let readCount = 0;

  const deps: AttendanceCorrectionDeps = {
    runInTransaction: async (fn) =>
      fn({
        findExistingRecord: async () => {
          readCount += 1;
          const snapshotStatus = dbStatus;
          if (readCount === 1) {
            // Wait until second concurrent request also reads the initial status
            await firstReadBarrier;
          } else {
            releaseFirstRead();
          }
          return {
            id: "rec-1",
            studentId: "stu-1",
            date: new Date("2026-12-20T00:00:00.000Z"),
            status: snapshotStatus,
            remarks: null,
            student: { fullName: "Aarav Sharma", firstName: "Aarav" },
          };
        },
        updateRecord: async ({ expectedStatus, status }) => {
          // Conditional update: only succeeds if DB status still matches expectedStatus
          if (dbStatus !== expectedStatus) {
            return 0;
          }
          dbStatus = status;
          return 1;
        },
        findUpdatedRecord: async () => ({ id: "rec-1", status: dbStatus }),
        createAuditLog: async (data) => {
          const parsed = JSON.parse(data.newValuesJson);
          auditLogs.push({
            oldStatus: parsed.oldStatus,
            newStatus: parsed.newStatus,
            reason: parsed.reason,
          });
          return data;
        },
      }),
  };

  const results = await Promise.allSettled([
    applyAttendanceCorrectionWithDeps(
      {
        institutionId: "inst-1",
        userId: "admin-1",
        recordId: "rec-1",
        status: "PRESENT",
        reason: "First concurrent correction",
      },
      deps
    ),
    applyAttendanceCorrectionWithDeps(
      {
        institutionId: "inst-1",
        userId: "admin-2",
        recordId: "rec-1",
        status: "LATE",
        reason: "Second concurrent correction",
      },
      deps
    ),
  ]);

  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");

  assert.equal(fulfilled.length, 1, "Only one concurrent correction should succeed");
  assert.equal(rejected.length, 1, "Competing concurrent correction must fail with 409");
  assert.ok(
    rejected[0].reason instanceof CorrectionValidationError && rejected[0].reason.statusCode === 409
  );
  assert.ok(dbStatus === "PRESENT" || dbStatus === "LATE");
  assert.equal(auditLogs.length, 1);
  assert.equal(auditLogs[0].oldStatus, "ABSENT");
  assert.equal(auditLogs[0].newStatus, dbStatus);
});

test("applyAttendanceCorrectionWithDeps converts Prisma P2034 conflict into 409 without masking unrelated errors", async () => {
  const p2034Error = new Prisma.PrismaClientKnownRequestError(
    "Transaction failed due to a write conflict or a deadlock. Please retry your transaction",
    { code: "P2034", clientVersion: "7.10.1" }
  );

  const p2034Deps: AttendanceCorrectionDeps = {
    runInTransaction: async () => {
      throw p2034Error;
    },
  };

  await assert.rejects(
    () =>
      applyAttendanceCorrectionWithDeps(
        {
          institutionId: "inst-1",
          userId: "admin-1",
          recordId: "rec-1",
          status: "PRESENT",
          reason: "Valid correction reason",
        },
        p2034Deps
      ),
    (err: unknown) =>
      err instanceof CorrectionValidationError &&
      err.statusCode === 409 &&
      err.message.toLowerCase().includes("refresh") &&
      err.message.toLowerCase().includes("retry")
  );

  // Unrelated Prisma error (e.g. P2002) must NOT be converted into 409
  const unrelatedPrismaError = new Prisma.PrismaClientKnownRequestError(
    "Unique constraint failed",
    { code: "P2002", clientVersion: "7.10.1" }
  );
  const p2002Deps: AttendanceCorrectionDeps = {
    runInTransaction: async () => {
      throw unrelatedPrismaError;
    },
  };

  await assert.rejects(
    () =>
      applyAttendanceCorrectionWithDeps(
        {
          institutionId: "inst-1",
          userId: "admin-1",
          recordId: "rec-1",
          status: "PRESENT",
          reason: "Valid correction reason",
        },
        p2002Deps
      ),
    (err: unknown) =>
      err === unrelatedPrismaError && !(err instanceof CorrectionValidationError)
  );

  // Unrelated generic error must NOT be converted into 409
  const genericError = new Error("Database connection lost");
  const genericDeps: AttendanceCorrectionDeps = {
    runInTransaction: async () => {
      throw genericError;
    },
  };

  await assert.rejects(
    () =>
      applyAttendanceCorrectionWithDeps(
        {
          institutionId: "inst-1",
          userId: "admin-1",
          recordId: "rec-1",
          status: "PRESENT",
          reason: "Valid correction reason",
        },
        genericDeps
      ),
    (err: unknown) => err === genericError && !(err instanceof CorrectionValidationError)
  );
});

test("queryAttendanceCorrectionAuditsWithDeps enforces division isolation and searches beyond 500 records", async () => {
  // Build 650 records in inst-1 across div-a and div-b, plus 1 record in inst-2
  const records: Array<{
    id: string;
    institutionId: string;
    divisionId: string;
    studentId: string;
    date: Date;
    periodNumber: number;
    student: {
      id: string;
      fullName: string;
      firstName: string;
      lastName: string;
      rollNumber: string;
      admissionNumber: null;
    };
    subject: { id: string; name: string; code: string };
  }> = [];

  const logs: Array<{
    id: string;
    institutionId: string;
    entityId: string;
    userId: string;
    actorUserId: string;
    oldValuesJson: string;
    newValuesJson: string;
    createdAt: Date;
  }> = [];

  for (let i = 0; i < 650; i++) {
    const recId = `rec-${i}`;
    const divId = i % 2 === 0 ? "div-a" : "div-b";
    const isTargetOldRecord = i === 620; // Older than 500th record, in div-a
    records.push({
      id: recId,
      institutionId: "inst-1",
      divisionId: divId,
      studentId: isTargetOldRecord ? "stu-target" : `stu-${i}`,
      date: new Date("2026-12-01T00:00:00.000Z"),
      periodNumber: 1,
      student: {
        id: isTargetOldRecord ? "stu-target" : `stu-${i}`,
        fullName: isTargetOldRecord ? "Zoya Khan" : `Student ${i}`,
        firstName: isTargetOldRecord ? "Zoya" : "Student",
        lastName: isTargetOldRecord ? "Khan" : String(i),
        rollNumber: isTargetOldRecord ? "R-999" : `R-${i}`,
        admissionNumber: null,
      },
      subject: { id: "sub-1", name: "Mathematics", code: "MATH101" },
    });
    logs.push({
      id: `aud-${i}`,
      institutionId: "inst-1",
      entityId: recId,
      userId: "admin-1",
      actorUserId: "admin-1",
      oldValuesJson: JSON.stringify({ status: "ABSENT" }),
      newValuesJson: JSON.stringify({
        newStatus: "PRESENT",
        reason: isTargetOldRecord ? "Special historical approval" : `Routine update ${i}`,
        studentId: isTargetOldRecord ? "stu-target" : `stu-${i}`,
      }),
      createdAt: new Date(Date.UTC(2026, 11, 25, 0, 0, 0) - i * 60_000),
    });
  }

  // Record from another institution
  logs.push({
    id: "aud-other-inst",
    institutionId: "inst-2",
    entityId: "rec-other-inst",
    userId: "admin-2",
    actorUserId: "admin-2",
    oldValuesJson: JSON.stringify({ status: "ABSENT" }),
    newValuesJson: JSON.stringify({ newStatus: "PRESENT", reason: "Other inst secret", studentId: "stu-other" }),
    createdAt: new Date("2026-12-26T00:00:00.000Z"),
  });

  const filterLogs = (args: {
    institutionId: string;
    scopedRecordIds?: string[];
    search?: string;
    searchRecordIds?: string[];
    searchUserIds?: string[];
  }) => {
    return logs.filter((l) => {
      if (l.institutionId !== args.institutionId) return false;
      if (args.scopedRecordIds !== undefined && !args.scopedRecordIds.includes(l.entityId)) {
        return false;
      }
      if (args.search) {
        const s = args.search.toLowerCase();
        const matchesJson =
          l.newValuesJson.toLowerCase().includes(s) || l.oldValuesJson.toLowerCase().includes(s);
        const matchesRec = args.searchRecordIds?.includes(l.entityId) ?? false;
        const matchesUser =
          (args.searchUserIds?.includes(l.actorUserId) || args.searchUserIds?.includes(l.userId)) ??
          false;
        if (!matchesJson && !matchesRec && !matchesUser) return false;
      }
      return true;
    });
  };

  const deps: AttendanceAuditsQueryDeps = {
    findScopedRecordIds: async ({ institutionId, divisionId, studentId }) =>
      records
        .filter(
          (r) =>
            r.institutionId === institutionId &&
            (!divisionId || r.divisionId === divisionId) &&
            (!studentId || r.studentId === studentId)
        )
        .map((r) => r.id),
    findMatchingRecordIdsBySearch: async ({ institutionId, divisionId, studentId, search }) => {
      const s = search.toLowerCase();
      return records
        .filter(
          (r) =>
            r.institutionId === institutionId &&
            (!divisionId || r.divisionId === divisionId) &&
            (!studentId || r.studentId === studentId) &&
            (r.student.fullName.toLowerCase().includes(s) ||
              r.student.rollNumber.toLowerCase().includes(s) ||
              r.subject.name.toLowerCase().includes(s) ||
              r.subject.code.toLowerCase().includes(s))
        )
        .map((r) => r.id);
    },
    findMatchingUserIdsBySearch: async () => [],
    findAuditLogs: async (args) => filterLogs(args).slice(args.skip, args.skip + args.take),
    countAuditLogs: async (args) => filterLogs(args).length,
    findAttendanceRecords: async ({ ids, institutionId, divisionId }) =>
      records.filter(
        (r) =>
          r.institutionId === institutionId &&
          (!divisionId || r.divisionId === divisionId) &&
          ids.includes(r.id)
      ),
    findUsers: async () => [
      { id: "admin-1", fullName: "Dr. Meera Principal", name: null, email: "principal@inst1.edu" },
    ],
  };

  // 1. Division isolation: div-a only sees div-a's 325 records (never div-b or inst-2)
  const divARes = await queryAttendanceCorrectionAuditsWithDeps(
    { institutionId: "inst-1", divisionId: "div-a", page: 1, take: 25, skip: 0 },
    deps
  );
  assert.equal(divARes.pagination.total, 325);
  assert.equal(divARes.data.length, 25);
  assert.ok(divARes.data.every((d) => Number(d.attendanceRecordId.replace("rec-", "")) % 2 === 0));

  // 2. Search beyond 500-record mark finds Zoya Khan (index 620) in div-a
  const oldSearchDivA = await queryAttendanceCorrectionAuditsWithDeps(
    {
      institutionId: "inst-1",
      divisionId: "div-a",
      page: 1,
      take: 25,
      skip: 0,
      search: "Zoya Khan",
    },
    deps
  );
  assert.equal(oldSearchDivA.data.length, 1);
  assert.equal(oldSearchDivA.data[0].studentName, "Zoya Khan");
  assert.equal(oldSearchDivA.data[0].rollNumber, "R-999");

  // 3. Division-restricted user in div-b CANNOT see Zoya Khan (who belongs to div-a)
  const oldSearchDivB = await queryAttendanceCorrectionAuditsWithDeps(
    {
      institutionId: "inst-1",
      divisionId: "div-b",
      page: 1,
      take: 25,
      skip: 0,
      search: "Zoya Khan",
    },
    deps
  );
  assert.equal(oldSearchDivB.data.length, 0);
  assert.equal(oldSearchDivB.pagination.total, 0);

  // 4. Invalid date throws PaginationValidationError
  assert.throws(
    () => parseAuditDateBoundary("not-a-date", "start", "startDate"),
    (err: unknown) => err instanceof PaginationValidationError
  );
});

test("Audits route uses resolveAuthorizedDivisionFilter and UI implements debounce and updated labels", () => {
  const routeSource = fs.readFileSync(
    path.resolve(process.cwd(), "app/api/admin/attendance/audits/route.ts"),
    "utf8"
  );
  assert.ok(routeSource.includes("resolveAuthorizedDivisionFilter"));

  const pageSource = fs.readFileSync(
    path.resolve(process.cwd(), "app/admin/attendance/page.tsx"),
    "utf8"
  );
  assert.ok(pageSource.includes("/api/admin/attendance/audits"));
  assert.ok(!pageSource.includes("setCorrectionAuthor"));
  assert.ok(pageSource.includes("debouncedAuditSearch"));
  assert.ok(pageSource.includes("Corrected From"));
  assert.ok(pageSource.includes("Corrected To"));
  assert.ok(pageSource.includes("formatAuditStatusLabel"));
  assert.ok(pageSource.includes('"On Duty"') && pageSource.includes('"Half Day"'));

  const postRouteSource = fs.readFileSync(
    path.resolve(process.cwd(), "app/api/admin/attendance/route.ts"),
    "utf8"
  );
  assert.ok(
    postRouteSource.includes("resolveAuthorizedDivisionFilter(req, {\n      requiredPermission: PERMISSIONS.ATTENDANCE_WRITE") ||
      postRouteSource.includes("requiredPermission: PERMISSIONS.ATTENDANCE_WRITE")
  );
});

test("applyAttendanceCorrectionWithDeps enforces division isolation on lookup and conditional update", async () => {
  const records = [
    { id: "rec-div-a", institutionId: "inst-1", divisionId: "div-a", status: "ABSENT" },
    { id: "rec-div-b", institutionId: "inst-1", divisionId: "div-b", status: "ABSENT" },
  ];
  const createdAudits: any[] = [];
  const updateCalls: Array<{ recordId: string; divisionId?: string }> = [];

  const deps: AttendanceCorrectionDeps = {
    runInTransaction: async (fn) =>
      fn({
        findExistingRecord: async (recordId, institutionId, divisionId) => {
          const found = records.find(
            (r) =>
              r.id === recordId &&
              r.institutionId === institutionId &&
              (!divisionId || r.divisionId === divisionId)
          );
          return found
            ? {
                id: found.id,
                studentId: "stu-1",
                date: new Date("2026-12-20T00:00:00.000Z"),
                status: found.status,
                remarks: null,
                student: { fullName: "Student One", firstName: "Student" },
              }
            : null;
        },
        updateRecord: async ({ recordId, institutionId, divisionId, expectedStatus, status }) => {
          updateCalls.push({ recordId, divisionId });
          const target = records.find(
            (r) =>
              r.id === recordId &&
              r.institutionId === institutionId &&
              r.status === expectedStatus &&
              (!divisionId || r.divisionId === divisionId)
          );
          if (!target) return 0;
          target.status = status;
          return 1;
        },
        findUpdatedRecord: async (recordId) => records.find((r) => r.id === recordId) ?? null,
        createAuditLog: async (data) => {
          createdAudits.push(data);
          return data;
        },
      }),
  };

  // 1. Division-scoped user in div-a CANNOT correct rec-div-b
  await assert.rejects(
    () =>
      applyAttendanceCorrectionWithDeps(
        {
          institutionId: "inst-1",
          divisionId: "div-a",
          userId: "div-admin-a",
          recordId: "rec-div-b",
          status: "PRESENT",
          reason: "Attempt cross-division correction",
        },
        deps
      ),
    (err: unknown) => err instanceof CorrectionValidationError && err.statusCode === 404
  );
  assert.equal(records[1].status, "ABSENT");
  assert.equal(createdAudits.length, 0);

  // 2. Division-scoped user in div-a CAN correct rec-div-a, with divisionId enforced on update
  await applyAttendanceCorrectionWithDeps(
    {
      institutionId: "inst-1",
      divisionId: "div-a",
      userId: "div-admin-a",
      recordId: "rec-div-a",
      status: "PRESENT",
      reason: "Valid div-a correction",
    },
    deps
  );
  assert.equal(records[0].status, "PRESENT");
  assert.equal(updateCalls[0].divisionId, "div-a");
  assert.equal(createdAudits.length, 1);

  // 3. Institution-wide admin (divisionId undefined) CAN correct rec-div-b
  await applyAttendanceCorrectionWithDeps(
    {
      institutionId: "inst-1",
      divisionId: undefined,
      userId: "inst-admin",
      recordId: "rec-div-b",
      status: "LATE",
      reason: "Institution-wide admin correction",
    },
    deps
  );
  assert.equal(records[1].status, "LATE");
  assert.equal(createdAudits.length, 2);
});
