import assert from "node:assert/strict";
import net from "node:net";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { PGlite } from "@electric-sql/pglite";
import { getRootPrismaClient } from "../lib/db";
import { adjudicateImportedStudentRecords } from "../lib/services/student-import-approval.service";
import { AUTH_COOKIE_NAME, computePasswordSignature, signToken } from "../lib/auth/jwt";
import { POST as validatePost } from "../app/api/admin/students/import/validate/route";
import { POST as executePost } from "../app/api/admin/students/import/execute/route";
import { GET as historyGet } from "../app/api/admin/students/import/history/route";
import {
  GET as importedApprovalsGet,
  POST as importedApprovalsPost,
} from "../app/api/admin/approvals/imported-students/route";
import {
  GET as setupPasswordGet,
  POST as setupPasswordPost,
} from "../app/api/auth/setup-password/route";

process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/test";

function isPrismaSqlObject(arg: unknown): arg is { strings: readonly string[]; values: readonly unknown[] } {
  return Boolean(
    arg &&
      typeof arg === "object" &&
      Array.isArray((arg as { strings?: unknown }).strings) &&
      Array.isArray((arg as { values?: unknown }).values),
  );
}

function buildParameterizedSql(strings: readonly string[], values: readonly unknown[]) {
  let sql = strings[0] ?? "";
  for (let i = 0; i < values.length; i += 1) {
    sql += `$${i + 1}${strings[i + 1] ?? ""}`;
  }
  return { sql, params: values.map((v) => (v instanceof Date ? v.toISOString() : v)) };
}

type QueryRunner = {
  query: <T = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ rows: T[]; rowCount?: number; affectedRows?: number }>;
};

async function startLocalSmtpSink() {
  const receivedMessages: Array<{ raw: string; from: string; to: string[] }> = [];
  let failNextConnections = false;

  const server = net.createServer((socket) => {
    if (failNextConnections) {
      socket.write("421 4.7.0 Temporary simulated SMTP outage\r\n");
      socket.end();
      return;
    }

    let buffer = "";
    let inData = false;
    let currentFrom = "";
    const currentTo: string[] = [];
    let currentBody = "";

    socket.write("220 localhost ESMTP Sink\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      while (true) {
        if (inData) {
          const endIdx = buffer.indexOf("\r\n.\r\n");
          if (endIdx === -1) break;
          currentBody += buffer.slice(0, endIdx);
          buffer = buffer.slice(endIdx + 5);
          inData = false;
          receivedMessages.push({
            raw: currentBody,
            from: currentFrom,
            to: [...currentTo],
          });
          currentBody = "";
          socket.write("250 2.0.0 OK queued\r\n");
          continue;
        }
        const lineEnd = buffer.indexOf("\r\n");
        if (lineEnd === -1) break;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const upper = line.toUpperCase();
        if (upper.startsWith("EHLO") || upper.startsWith("HELO")) {
          socket.write("250-localhost\r\n250 SIZE 10485760\r\n");
        } else if (upper.startsWith("MAIL FROM:")) {
          currentFrom = line.slice(10).trim();
          socket.write("250 2.1.0 OK\r\n");
        } else if (upper.startsWith("RCPT TO:")) {
          currentTo.push(line.slice(8).trim());
          socket.write("250 2.1.5 OK\r\n");
        } else if (upper === "DATA") {
          inData = true;
          socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
        } else if (upper === "QUIT") {
          socket.write("221 2.0.0 Bye\r\n");
          socket.end();
          break;
        } else {
          socket.write("250 OK\r\n");
        }
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address() as net.AddressInfo;

  return {
    port: address.port,
    receivedMessages,
    setFailMode(fail: boolean) {
      failNextConnections = fail;
    },
    close() {
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function createBulkImportPgHarness() {
  const pg = new PGlite();

  await pg.exec(`
    CREATE TABLE "institutions" (
      "id" UUID PRIMARY KEY
    );

    CREATE TABLE "Institution" (
      "id" UUID PRIMARY KEY,
      "name" TEXT NOT NULL,
      "code" TEXT NOT NULL,
      "slug" TEXT,
      "status" TEXT NOT NULL DEFAULT 'ACTIVE',
      "archivedAt" TIMESTAMPTZ
    );

    CREATE TABLE "users" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID,
      "email" TEXT NOT NULL UNIQUE,
      "fullName" TEXT,
      "name" TEXT,
      "phone" TEXT,
      "role" TEXT NOT NULL DEFAULT 'STUDENT',
      "status" TEXT NOT NULL DEFAULT 'ACTIVE',
      "isActive" BOOLEAN NOT NULL DEFAULT true,
      "passwordHash" TEXT,
      "passwordChangedAt" TIMESTAMPTZ,
      "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE "institution_memberships" (
      "id" UUID PRIMARY KEY,
      "userId" UUID NOT NULL,
      "email" TEXT NOT NULL,
      "institutionId" UUID NOT NULL,
      "role" TEXT NOT NULL,
      "isActive" BOOLEAN NOT NULL DEFAULT true
    );

    CREATE TABLE "academic_years" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID NOT NULL,
      "name" TEXT NOT NULL,
      "isCurrent" BOOLEAN NOT NULL DEFAULT false
    );

    CREATE TABLE "Department" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID NOT NULL,
      "code" TEXT NOT NULL,
      "name" TEXT NOT NULL
    );

    CREATE TABLE "Course" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID NOT NULL,
      "departmentId" UUID,
      "code" TEXT NOT NULL,
      "name" TEXT NOT NULL
    );

    CREATE TABLE "Section" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID NOT NULL,
      "batchName" TEXT
    );

    CREATE TABLE "students" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID NOT NULL,
      "userId" UUID UNIQUE,
      "firstName" TEXT NOT NULL,
      "lastName" TEXT NOT NULL,
      "fullName" TEXT,
      "email" TEXT,
      "rollNumber" TEXT NOT NULL,
      "admissionNumber" TEXT NOT NULL,
      "phone" TEXT,
      "gender" TEXT,
      "status" TEXT NOT NULL DEFAULT 'ACTIVE',
      "dateOfBirth" TIMESTAMPTZ,
      "currentCourseId" UUID,
      "currentAcademicYearId" UUID,
      "currentDepartmentId" UUID,
      "addressLine" TEXT,
      "city" TEXT,
      "state" TEXT,
      "postalCode" TEXT,
      "batch" TEXT,
      "currentSemester" INTEGER NOT NULL DEFAULT 1,
      "currentSection" TEXT NOT NULL DEFAULT 'A',
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE ("institutionId", "rollNumber"),
      UNIQUE ("institutionId", "admissionNumber")
    );

    CREATE TABLE "enrollments" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID NOT NULL,
      "studentId" UUID NOT NULL,
      "academicYearId" UUID NOT NULL,
      "courseId" UUID NOT NULL,
      "semester" INTEGER NOT NULL DEFAULT 1,
      "section" TEXT NOT NULL DEFAULT 'A',
      "status" TEXT NOT NULL DEFAULT 'ACTIVE',
      "enrolledDate" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE "student_import_jobs" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID NOT NULL,
      "actorUserId" TEXT NOT NULL,
      "fileName" TEXT NOT NULL,
      "fileType" TEXT NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'PENDING',
      "totalRows" INTEGER NOT NULL DEFAULT 0,
      "processedRows" INTEGER NOT NULL DEFAULT 0,
      "successCount" INTEGER NOT NULL DEFAULT 0,
      "skippedCount" INTEGER NOT NULL DEFAULT 0,
      "failedCount" INTEGER NOT NULL DEFAULT 0,
      "errorReportJson" TEXT,
      "submittedForApprovalAt" TIMESTAMPTZ,
      "submittedByUserId" TEXT,
      "approvalSummaryStatus" TEXT NOT NULL DEFAULT 'NOT_SUBMITTED',
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "completedAt" TIMESTAMPTZ
    );

    CREATE TABLE "student_import_records" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID NOT NULL,
      "importJobId" UUID NOT NULL REFERENCES "student_import_jobs"("id") ON DELETE CASCADE,
      "rowNumber" INTEGER NOT NULL,
      "operation" TEXT NOT NULL,
      "approvalStatus" TEXT NOT NULL DEFAULT 'DRAFT',
      "studentId" UUID,
      "fullName" TEXT NOT NULL,
      "rollNumber" TEXT NOT NULL,
      "admissionNumber" TEXT NOT NULL,
      "email" TEXT,
      "phone" TEXT,
      "gender" TEXT,
      "dateOfBirth" TIMESTAMPTZ,
      "academicYearId" UUID,
      "academicYearName" TEXT,
      "courseId" UUID,
      "courseCode" TEXT,
      "departmentId" UUID,
      "departmentName" TEXT,
      "semester" INTEGER NOT NULL DEFAULT 1,
      "section" TEXT NOT NULL DEFAULT 'A',
      "batch" TEXT,
      "addressLine" TEXT,
      "city" TEXT,
      "state" TEXT,
      "postalCode" TEXT,
      "changedFieldsJson" TEXT,
      "submittedAt" TIMESTAMPTZ,
      "submittedByUserId" TEXT,
      "reviewedByUserId" TEXT,
      "reviewedByName" TEXT,
      "reviewedAt" TIMESTAMPTZ,
      "rejectionReason" TEXT,
      "accountProvisionStatus" TEXT,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE ("institutionId", "importJobId", "rowNumber")
    );

    CREATE TABLE "email_outbox_jobs" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID NOT NULL,
      "studentImportRecordId" UUID REFERENCES "student_import_records"("id") ON DELETE SET NULL,
      "studentId" UUID,
      "userId" UUID,
      "recipientEmail" TEXT NOT NULL,
      "recipientName" TEXT,
      "purpose" TEXT NOT NULL,
      "subject" TEXT NOT NULL,
      "payloadJson" TEXT NOT NULL,
      "status" TEXT NOT NULL DEFAULT 'PENDING',
      "attempts" INTEGER NOT NULL DEFAULT 0,
      "maxAttempts" INTEGER NOT NULL DEFAULT 5,
      "providerUsed" TEXT,
      "providerMessageId" TEXT,
      "lastError" TEXT,
      "lastAttemptAt" TIMESTAMPTZ,
      "sentAt" TIMESTAMPTZ,
      "nextRetryAt" TIMESTAMPTZ,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE "audit_logs" (
      "id" UUID PRIMARY KEY,
      "institutionId" UUID NOT NULL,
      "userId" UUID,
      "actorUserId" TEXT,
      "action" TEXT NOT NULL,
      "entityType" TEXT NOT NULL,
      "entityId" TEXT,
      "newValuesJson" TEXT,
      "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  function createDelegates(runner: QueryRunner) {
    return {
      $queryRaw: async (stringsOrSql: any, ...values: unknown[]) => {
        const compiled = isPrismaSqlObject(stringsOrSql)
          ? buildParameterizedSql(stringsOrSql.strings, stringsOrSql.values)
          : buildParameterizedSql(stringsOrSql, values);
        if (compiled.sql.includes('FROM "Institution" pi')) {
          return [{ platformStatus: "ACTIVE", archivedAt: null, applicationStatus: "ACTIVE", applicationActive: true }];
        }
        const res = await runner.query(compiled.sql, compiled.params);
        return res.rows;
      },
      $queryRawUnsafe: async (sql: string, ...params: unknown[]) => {
        const res = await runner.query(sql, params);
        return res.rows;
      },
      $executeRaw: async () => 1,
      $executeRawUnsafe: async () => 1,
      institution: {
        findUnique: async (args: { where: { id: string } }) => {
          const res = await runner.query(
            `SELECT "id", "name", "code", "slug" FROM "Institution" WHERE "id" = $1::uuid LIMIT 1`,
            [args.where.id],
          );
          return res.rows[0] ?? null;
        },
      },
      platformUser: {
        findMany: async (args: { where: { email?: { equals?: string } | string } }) => {
          const email = typeof args.where?.email === "string" ? args.where.email : args.where?.email?.equals ?? "";
          const res = await runner.query(`SELECT "id" FROM "users" WHERE LOWER("email") = LOWER($1) LIMIT 2`, [email]);
          return res.rows;
        },
      },
      institutionMembership: {
        findFirst: async (args: { where: { userId?: string; institutionId: string } }) => {
          const res = await runner.query(
            `SELECT "id" FROM "institution_memberships" WHERE "userId" = $1::uuid AND "institutionId" = $2::uuid AND "isActive" = true LIMIT 1`,
            [args.where.userId, args.where.institutionId],
          );
          return res.rows[0] ?? null;
        },
      },
      userRoleAssignment: {
        findMany: async () => [],
      },
      platformSetting: {
        findUnique: async () => null,
      },
      institutionSubscription: {
        findFirst: async (args: { where: { institutionId: string } }) => ({
          id: `sub_${args.where.institutionId}`,
          institutionId: args.where.institutionId,
          status: "ACTIVE",
          startsAt: new Date(Date.now() - 86400_000 * 5),
          endsAt: new Date(Date.now() + 86400_000 * 25),
          plan: { name: "Pro", code: "PRO", priceMonthly: 1000, currency: "INR", studentLimit: null },
        }),
        findMany: async (args: { where: { institutionId: string } }) => [
          {
            id: `sub_${args.where.institutionId}`,
            institutionId: args.where.institutionId,
            status: "ACTIVE",
            startsAt: new Date(Date.now() - 86400_000 * 5),
            endsAt: new Date(Date.now() + 86400_000 * 25),
            createdAt: new Date(Date.now() - 86400_000 * 5),
            plan: { name: "Pro", code: "PRO", priceMonthly: 1000, currency: "INR", studentLimit: null },
            events: [],
          },
        ],
      },
      user: {
        count: async (args: { where?: { institutionId?: string } }) => {
          const res = args.where?.institutionId
            ? await runner.query<{ c: string }>(
                `SELECT COUNT(*)::text as c FROM "users" WHERE "institutionId" = $1::uuid`,
                [args.where.institutionId],
              )
            : await runner.query<{ c: string }>(`SELECT COUNT(*)::text as c FROM "users"`);
          return Number(res.rows[0].c);
        },
        findUnique: async (args: { where: { id?: string; email?: string }; include?: unknown; select?: Record<string, unknown> }) => {
          const res = args.where.id
            ? await runner.query(`SELECT * FROM "users" WHERE "id" = $1::uuid LIMIT 1`, [args.where.id])
            : await runner.query(`SELECT * FROM "users" WHERE LOWER("email") = LOWER($1) LIMIT 1`, [args.where.email]);
          const u = res.rows[0] as Record<string, unknown> | undefined;
          if (!u) return null;
          const instRow = u.institutionId
            ? (
                await runner.query(
                  `SELECT "id", "name", "slug", "code", "status" FROM "Institution" WHERE "id" = $1::uuid LIMIT 1`,
                  [u.institutionId],
                )
              ).rows[0]
            : null;
          const base = {
            ...u,
            institution: instRow ? { ...instRow, isActive: true } : null,
          };
          if (args.include) {
            const stuRes = await runner.query(
              `SELECT "id", "institutionId" FROM "students" WHERE "userId" = $1::uuid LIMIT 1`,
              [u.id],
            );
            return { ...base, studentProfile: stuRes.rows[0] ?? null };
          }
          return base;
        },
        findMany: async (args: { where: { email?: { in?: string[] } } }) => {
          const emails = args.where.email?.in || [];
          if (emails.length === 0) return [];
          const res = await runner.query(
            `SELECT "id", "email", "institutionId", "role" FROM "users" WHERE LOWER("email") = ANY($1::text[])`,
            [emails.map((e) => e.toLowerCase())],
          );
          return res.rows;
        },
        create: async (args: { data: Record<string, unknown> }) => {
          const id = (args.data.id as string) || randomUUID();
          const d = args.data;
          await runner.query(
            `INSERT INTO "users" ("id", "institutionId", "email", "fullName", "name", "phone", "role", "status", "isActive", "passwordHash")
             VALUES ($1::uuid, $2::uuid, $3, $4, $4, $5, $6, $7, $8, $9)`,
            [
              id,
              d.institutionId ?? null,
              d.email,
              d.fullName ?? null,
              d.phone ?? null,
              d.role ?? "STUDENT",
              d.status ?? "ACTIVE",
              d.isActive ?? false,
              d.passwordHash ?? null,
            ],
          );
          return { id, email: d.email, fullName: d.fullName };
        },
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          const d = args.data;
          const sets: string[] = [`"updatedAt" = NOW()`];
          const params: unknown[] = [args.where.id];
          for (const col of ["institutionId", "role", "passwordHash", "isActive", "status", "mustChangePassword", "passwordChangedAt"] as const) {
            if (col in d) {
              params.push(d[col] instanceof Date ? (d[col] as Date).toISOString() : d[col]);
              sets.push(`"${col}" = $${params.length}${col === "institutionId" ? "::uuid" : ""}`);
            }
          }
          await runner.query(`UPDATE "users" SET ${sets.join(", ")} WHERE "id" = $1::uuid`, params);
          return { id: args.where.id };
        },
      },
      academicYear: {
        findMany: async (args: { where: { institutionId: string } }) =>
          (await runner.query(`SELECT "id", "name", "isCurrent" FROM "academic_years" WHERE "institutionId" = $1::uuid`, [args.where.institutionId])).rows,
        findFirst: async (args: { where: { id: string; institutionId: string } }) =>
          (await runner.query(`SELECT "id", "name" FROM "academic_years" WHERE "id" = $1::uuid AND "institutionId" = $2::uuid LIMIT 1`, [args.where.id, args.where.institutionId])).rows[0] ?? null,
      },
      department: {
        findMany: async (args: { where: { institutionId: string } }) =>
          (await runner.query(`SELECT "id", "code", "name" FROM "Department" WHERE "institutionId" = $1::uuid`, [args.where.institutionId])).rows,
        findFirst: async (args: { where: { id: string; institutionId: string } }) =>
          (await runner.query(`SELECT "id", "code", "name" FROM "Department" WHERE "id" = $1::uuid AND "institutionId" = $2::uuid LIMIT 1`, [args.where.id, args.where.institutionId])).rows[0] ?? null,
      },
      course: {
        findMany: async (args: { where: { institutionId: string } }) =>
          (await runner.query(`SELECT "id", "code", "name", "departmentId" FROM "Course" WHERE "institutionId" = $1::uuid`, [args.where.institutionId])).rows,
        findFirst: async (args: { where: { id: string; institutionId: string } }) =>
          (await runner.query(`SELECT "id", "departmentId" FROM "Course" WHERE "id" = $1::uuid AND "institutionId" = $2::uuid LIMIT 1`, [args.where.id, args.where.institutionId])).rows[0] ?? null,
      },
      section: {
        findMany: async (args: { where: { institutionId: string } }) =>
          (await runner.query(`SELECT "id", "batchName" FROM "Section" WHERE "institutionId" = $1::uuid`, [args.where.institutionId])).rows,
      },
      student: {
        count: async (args: { where: { institutionId: string } }) => {
          const res = await runner.query<{ c: string }>(`SELECT COUNT(*)::text as c FROM "students" WHERE "institutionId" = $1::uuid`, [args.where.institutionId]);
          return Number(res.rows[0].c);
        },
        findMany: async (args: { where: { institutionId: string; id?: { in?: string[] } } }) => {
          if (args.where.id?.in) {
            if (args.where.id.in.length === 0) return [];
            const res = await runner.query(
              `SELECT s.*, u."isActive" as "u_isActive", u."status" as "u_status"
               FROM "students" s
               LEFT JOIN "users" u ON u."id" = s."userId"
               WHERE s."institutionId" = $1::uuid AND s."id" = ANY($2::uuid[])`,
              [args.where.institutionId, args.where.id.in],
            );
            return res.rows.map((r) => ({
              ...r,
              user: r.userId ? { id: r.userId, isActive: r.u_isActive, status: r.u_status } : null,
            }));
          }
          return (await runner.query(`SELECT * FROM "students" WHERE "institutionId" = $1::uuid`, [args.where.institutionId])).rows;
        },
        findFirst: async (args: { where: Record<string, unknown> }) => {
          const w = args.where;
          if (w.id) {
            if (w.userId) {
              const res = await runner.query(
                `SELECT s.*, u."id" AS "linkedUserId", u."email" AS "linkedUserEmail",
                        u."fullName" AS "linkedUserFullName", u."institutionId" AS "linkedUserInstitutionId",
                        u."role" AS "linkedUserRole", u."isActive" AS "linkedUserIsActive",
                        u."passwordHash" AS "linkedUserPasswordHash"
                 FROM "students" s
                 JOIN "users" u ON u."id" = s."userId"
                 WHERE s."id" = $1::uuid AND s."institutionId" = $2::uuid AND s."userId" = $3::uuid
                 LIMIT 1`,
                [w.id, w.institutionId, w.userId],
              );
              const row = res.rows[0] as Record<string, unknown> | undefined;
              if (!row) return null;
              return {
                ...row,
                user: {
                  id: row.linkedUserId,
                  email: row.linkedUserEmail,
                  fullName: row.linkedUserFullName,
                  institutionId: row.linkedUserInstitutionId,
                  role: row.linkedUserRole,
                  isActive: row.linkedUserIsActive,
                  passwordHash: row.linkedUserPasswordHash,
                },
              };
            }
            const res = await runner.query(
              `SELECT * FROM "students" WHERE "id" = $1::uuid AND "institutionId" = $2::uuid LIMIT 1`,
              [w.id, w.institutionId],
            );
            return res.rows[0] ?? null;
          }
          if (Array.isArray(w.OR)) {
            const [rFilter, aFilter] = w.OR as Array<{ rollNumber?: { equals: string }; admissionNumber?: { equals: string } }>;
            const roll = rFilter?.rollNumber?.equals || "";
            const adm = aFilter?.admissionNumber?.equals || "";
            const res = await runner.query(
              `SELECT * FROM "students"
               WHERE "institutionId" = $1::uuid AND (LOWER("rollNumber") = LOWER($2) OR LOWER("admissionNumber") = LOWER($3))
               LIMIT 1`,
              [w.institutionId, roll, adm],
            );
            return res.rows[0] ?? null;
          }
          return null;
        },
        create: async (args: { data: Record<string, unknown> }) => {
          const id = (args.data.id as string) || randomUUID();
          const d = args.data;
          await runner.query(
            `INSERT INTO "students" (
              "id", "institutionId", "userId", "firstName", "lastName", "fullName",
              "email", "rollNumber", "admissionNumber", "phone", "gender", "status",
              "dateOfBirth", "currentCourseId", "currentAcademicYearId", "currentDepartmentId",
              "addressLine", "city", "state", "postalCode", "batch", "currentSemester", "currentSection"
            ) VALUES (
              $1::uuid, $2::uuid, $3::uuid, $4, $5, $6,
              $7, $8, $9, $10, $11, $12,
              $13::timestamptz, $14::uuid, $15::uuid, $16::uuid,
              $17, $18, $19, $20, $21, $22, $23
            )`,
            [
              id,
              d.institutionId,
              d.userId ?? null,
              d.firstName,
              d.lastName,
              d.fullName ?? null,
              d.email ?? null,
              d.rollNumber,
              d.admissionNumber,
              d.phone ?? null,
              d.gender ?? null,
              d.status ?? "ACTIVE",
              d.dateOfBirth ? (d.dateOfBirth as Date).toISOString() : null,
              d.currentCourseId ?? null,
              d.currentAcademicYearId ?? null,
              d.currentDepartmentId ?? null,
              d.addressLine ?? null,
              d.city ?? null,
              d.state ?? null,
              d.postalCode ?? null,
              d.batch ?? null,
              d.currentSemester ?? 1,
              d.currentSection ?? "A",
            ],
          );
          return (await runner.query(`SELECT * FROM "students" WHERE "id" = $1::uuid`, [id])).rows[0];
        },
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          const d = args.data;
          const uuidCols = new Set(["userId", "currentCourseId", "currentAcademicYearId", "currentDepartmentId"]);
          const tsCols = new Set(["dateOfBirth"]);
          const sets: string[] = [`"updatedAt" = NOW()`];
          const params: unknown[] = [args.where.id];
          for (const [k, v] of Object.entries(d)) {
            params.push(v instanceof Date ? v.toISOString() : v ?? null);
            const cast = uuidCols.has(k) ? "::uuid" : tsCols.has(k) ? "::timestamptz" : "";
            sets.push(`"${k}" = $${params.length}${cast}`);
          }
          await runner.query(`UPDATE "students" SET ${sets.join(", ")} WHERE "id" = $1::uuid`, params);
          return (await runner.query(`SELECT * FROM "students" WHERE "id" = $1::uuid`, [args.where.id])).rows[0];
        },
      },
      enrollment: {
        findFirst: async (args: { where: { institutionId: string; studentId: string; academicYearId: string; courseId: string } }) => {
          const res = await runner.query(
            `SELECT "id" FROM "enrollments" WHERE "institutionId" = $1::uuid AND "studentId" = $2::uuid AND "academicYearId" = $3::uuid AND "courseId" = $4::uuid LIMIT 1`,
            [args.where.institutionId, args.where.studentId, args.where.academicYearId, args.where.courseId],
          );
          return res.rows[0] ?? null;
        },
        create: async (args: { data: Record<string, unknown> }) => {
          const id = (args.data.id as string) || randomUUID();
          const d = args.data;
          await runner.query(
            `INSERT INTO "enrollments" ("id", "institutionId", "studentId", "academicYearId", "courseId", "semester", "section", "status")
             VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7, $8)`,
            [id, d.institutionId, d.studentId, d.academicYearId, d.courseId, d.semester ?? 1, d.section ?? "A", d.status ?? "ACTIVE"],
          );
          return { id };
        },
        updateMany: async (args: { where: { institutionId: string; studentId: string; status?: string }; data: { status: string } }) => {
          const res = await runner.query(
            `UPDATE "enrollments" SET "status" = $1 WHERE "institutionId" = $2::uuid AND "studentId" = $3::uuid AND ($4::text IS NULL OR "status" = $4)`,
            [args.data.status, args.where.institutionId, args.where.studentId, args.where.status ?? null],
          );
          return { count: res.affectedRows ?? res.rowCount ?? 0 };
        },
      },
      studentImportJob: {
        create: async (args: { data: Record<string, unknown> }) => {
          const id = randomUUID();
          const d = args.data;
          await runner.query(
            `INSERT INTO "student_import_jobs" ("id", "institutionId", "actorUserId", "fileName", "fileType", "status", "totalRows")
             VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7)`,
            [id, d.institutionId, d.actorUserId, d.fileName, d.fileType, d.status ?? "PROCESSING", d.totalRows ?? 0],
          );
          return (await runner.query(`SELECT * FROM "student_import_jobs" WHERE "id" = $1::uuid`, [id])).rows[0];
        },
        findFirst: async (args: { where: { id: string; institutionId: string } }) => {
          const res = await runner.query(
            `SELECT * FROM "student_import_jobs" WHERE "id" = $1::uuid AND "institutionId" = $2::uuid LIMIT 1`,
            [args.where.id, args.where.institutionId],
          );
          return res.rows[0] ?? null;
        },
        findMany: async (args: { where: { institutionId: string }; take?: number }) => {
          const res = await runner.query(
            `SELECT * FROM "student_import_jobs" WHERE "institutionId" = $1::uuid ORDER BY "createdAt" DESC LIMIT $2`,
            [args.where.institutionId, args.take ?? 25],
          );
          return res.rows;
        },
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          const sets: string[] = [`"updatedAt" = NOW()`];
          const params: unknown[] = [args.where.id];
          for (const [k, v] of Object.entries(args.data)) {
            if (v && typeof v === "object" && "increment" in (v as Record<string, unknown>)) {
              params.push((v as { increment: number }).increment);
              sets.push(`"${k}" = "${k}" + $${params.length}`);
            } else {
              params.push(v instanceof Date ? v.toISOString() : v ?? null);
              sets.push(`"${k}" = $${params.length}${v instanceof Date ? "::timestamptz" : ""}`);
            }
          }
          await runner.query(`UPDATE "student_import_jobs" SET ${sets.join(", ")} WHERE "id" = $1::uuid`, params);
          return (await runner.query(`SELECT * FROM "student_import_jobs" WHERE "id" = $1::uuid`, [args.where.id])).rows[0];
        },
      },
      studentImportRecord: {
        upsert: async (args: { where: any; create: Record<string, unknown> }) => {
          const d = args.create;
          const id = (d.id as string) || randomUUID();
          await runner.query(
            `INSERT INTO "student_import_records" (
              "id", "institutionId", "importJobId", "rowNumber", "operation", "approvalStatus",
              "studentId", "fullName", "rollNumber", "admissionNumber", "email", "phone", "gender",
              "dateOfBirth", "academicYearId", "academicYearName", "courseId", "courseCode",
              "departmentId", "departmentName", "semester", "section", "batch",
              "addressLine", "city", "state", "postalCode", "changedFieldsJson"
            ) VALUES (
              $1::uuid, $2::uuid, $3::uuid, $4, $5, $6,
              $7::uuid, $8, $9, $10, $11, $12, $13,
              $14::timestamptz, $15::uuid, $16, $17::uuid, $18,
              $19::uuid, $20, $21, $22, $23,
              $24, $25, $26, $27, $28
            ) ON CONFLICT ("institutionId", "importJobId", "rowNumber") DO NOTHING`,
            [
              id,
              d.institutionId,
              d.importJobId,
              d.rowNumber,
              d.operation,
              d.approvalStatus ?? "DRAFT",
              d.studentId ?? null,
              d.fullName,
              d.rollNumber,
              d.admissionNumber,
              d.email ?? null,
              d.phone ?? null,
              d.gender ?? null,
              d.dateOfBirth ? (d.dateOfBirth as Date).toISOString() : null,
              d.academicYearId ?? null,
              d.academicYearName ?? null,
              d.courseId ?? null,
              d.courseCode ?? null,
              d.departmentId ?? null,
              d.departmentName ?? null,
              d.semester ?? 1,
              d.section ?? "A",
              d.batch ?? null,
              d.addressLine ?? null,
              d.city ?? null,
              d.state ?? null,
              d.postalCode ?? null,
              d.changedFieldsJson ?? null,
            ],
          );
          return { id };
        },
        updateMany: async (args: { where: { institutionId: string; importJobId: string; approvalStatus?: string }; data: Record<string, unknown> }) => {
          const d = args.data;
          const res = await runner.query(
            `UPDATE "student_import_records"
             SET "approvalStatus" = $1, "submittedAt" = $2::timestamptz, "submittedByUserId" = $3, "updatedAt" = NOW()
             WHERE "institutionId" = $4::uuid AND "importJobId" = $5::uuid AND "approvalStatus" = $6`,
            [
              d.approvalStatus,
              (d.submittedAt as Date).toISOString(),
              d.submittedByUserId,
              args.where.institutionId,
              args.where.importJobId,
              args.where.approvalStatus ?? "DRAFT",
            ],
          );
          return { count: res.affectedRows ?? res.rowCount ?? 0 };
        },
        count: async (args: { where: Record<string, any> }) => {
          const w = args.where;
          const statuses = typeof w.approvalStatus === "string" ? [w.approvalStatus] : w.approvalStatus?.in || ["PENDING_APPROVAL"];
          const res = await runner.query<{ c: string }>(
            `SELECT COUNT(*)::text as c FROM "student_import_records" WHERE "institutionId" = $1::uuid AND "importJobId" = $2::uuid AND "approvalStatus" = ANY($3::text[])`,
            [w.institutionId, w.importJobId, statuses],
          );
          return Number(res.rows[0].c);
        },
        findFirst: async (args: { where: { id: string; institutionId: string } }) => {
          const res = await runner.query(
            `SELECT * FROM "student_import_records" WHERE "id" = $1::uuid AND "institutionId" = $2::uuid LIMIT 1`,
            [args.where.id, args.where.institutionId],
          );
          return res.rows[0] ?? null;
        },
        findMany: async (args: { where: Record<string, any>; include?: unknown }) => {
          const w = args.where;
          const conds = [`r."institutionId" = $1::uuid`];
          const params: unknown[] = [w.institutionId];
          if (w.importJobId) {
            params.push(w.importJobId);
            conds.push(`r."importJobId" = $${params.length}::uuid`);
          }
          if (typeof w.approvalStatus === "string") {
            params.push(w.approvalStatus);
            conds.push(`r."approvalStatus" = $${params.length}`);
          } else if (Array.isArray(w.approvalStatus?.in)) {
            params.push(w.approvalStatus.in);
            conds.push(`r."approvalStatus" = ANY($${params.length}::text[])`);
          }
          const rows = (
            await runner.query(
              `SELECT r.*, j."fileName" as "j_fileName", j."fileType" as "j_fileType", j."createdAt" as "j_createdAt", j."approvalSummaryStatus" as "j_approvalSummaryStatus"
               FROM "student_import_records" r
               JOIN "student_import_jobs" j ON j."id" = r."importJobId"
               WHERE ${conds.join(" AND ")}
               ORDER BY r."createdAt" DESC, r."rowNumber" ASC`,
              params,
            )
          ).rows;
          if (!args.include) return rows;
          const enriched = [];
          for (const row of rows) {
            const emails = (
              await runner.query(
                `SELECT * FROM "email_outbox_jobs" WHERE "studentImportRecordId" = $1::uuid ORDER BY "createdAt" DESC LIMIT 1`,
                [row.id],
              )
            ).rows;
            enriched.push({
              ...row,
              importJob: {
                id: row.importJobId,
                fileName: row.j_fileName,
                fileType: row.j_fileType,
                createdAt: row.j_createdAt,
                approvalSummaryStatus: row.j_approvalSummaryStatus,
              },
              emailJobs: emails,
            });
          }
          return enriched;
        },
        groupBy: async (args: { by: string[]; where: Record<string, any> }) => {
          const w = args.where;
          if (args.by.includes("importJobId")) {
            const jobIds = w.importJobId?.in || [];
            if (jobIds.length === 0) return [];
            const res = await runner.query<{ importJobId: string; approvalStatus: string; c: string }>(
              `SELECT "importJobId", "approvalStatus", COUNT(*)::text as c
               FROM "student_import_records"
               WHERE "institutionId" = $1::uuid AND "importJobId" = ANY($2::uuid[])
               GROUP BY "importJobId", "approvalStatus"`,
              [w.institutionId, jobIds],
            );
            return res.rows.map((r) => ({
              importJobId: r.importJobId,
              approvalStatus: r.approvalStatus,
              _count: { _all: Number(r.c) },
            }));
          }
          const res = await runner.query<{ approvalStatus: string; c: string }>(
            `SELECT "approvalStatus", COUNT(*)::text as c FROM "student_import_records" WHERE "institutionId" = $1::uuid GROUP BY "approvalStatus"`,
            [w.institutionId],
          );
          return res.rows.map((r) => ({ approvalStatus: r.approvalStatus, _count: { _all: Number(r.c) } }));
        },
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          const d = args.data;
          const sets: string[] = [`"updatedAt" = NOW()`];
          const params: unknown[] = [args.where.id];
          for (const [k, v] of Object.entries(d)) {
            params.push(v instanceof Date ? v.toISOString() : v ?? null);
            const cast = k === "studentId" ? "::uuid" : k === "reviewedAt" ? "::timestamptz" : "";
            sets.push(`"${k}" = $${params.length}${cast}`);
          }
          await runner.query(`UPDATE "student_import_records" SET ${sets.join(", ")} WHERE "id" = $1::uuid`, params);
          return { id: args.where.id };
        },
      },
      emailOutboxJob: {
        create: async (args: { data: Record<string, unknown> }) => {
          const d = args.data;
          const id = (d.id as string) || randomUUID();
          await runner.query(
            `INSERT INTO "email_outbox_jobs" (
              "id", "institutionId", "studentImportRecordId", "studentId", "userId",
              "recipientEmail", "recipientName", "purpose", "subject", "payloadJson", "status"
            ) VALUES (
              $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
              $6, $7, $8, $9, $10, $11
            )`,
            [
              id,
              d.institutionId,
              d.studentImportRecordId ?? null,
              d.studentId ?? null,
              d.userId ?? null,
              d.recipientEmail,
              d.recipientName ?? null,
              d.purpose,
              d.subject,
              d.payloadJson,
              d.status ?? "PENDING",
            ],
          );
          return { id };
        },
        findMany: async (args: { where: Record<string, any> }) => {
          const w = args.where;
          const statuses = Array.isArray(w.status?.in) ? w.status.in : ["PENDING", "FAILED"];
          const ids = w.id?.in || null;
          const res = await runner.query(
            `SELECT * FROM "email_outbox_jobs"
             WHERE "institutionId" = $1::uuid
               AND "status" = ANY($2::text[])
               AND ($3::uuid[] IS NULL OR "id" = ANY($3::uuid[]))
             ORDER BY "createdAt" ASC`,
            [w.institutionId, statuses, ids],
          );
          return res.rows;
        },
        updateMany: async (args: { where: Record<string, any>; data: Record<string, unknown> }) => {
          const statuses = Array.isArray(args.where.status?.in) ? args.where.status.in : ["PENDING", "FAILED"];
          const res = await runner.query(
            `UPDATE "email_outbox_jobs"
             SET "status" = $1, "attempts" = "attempts" + 1, "lastAttemptAt" = NOW(), "updatedAt" = NOW()
             WHERE "id" = $2::uuid AND "institutionId" = $3::uuid AND "status" = ANY($4::text[])`,
            [args.data.status, args.where.id, args.where.institutionId, statuses],
          );
          return { count: res.affectedRows ?? res.rowCount ?? 0 };
        },
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          const sets: string[] = [`"updatedAt" = NOW()`];
          const params: unknown[] = [args.where.id];
          for (const [k, v] of Object.entries(args.data)) {
            params.push(v instanceof Date ? v.toISOString() : v ?? null);
            const cast = k === "sentAt" || k === "nextRetryAt" ? "::timestamptz" : "";
            sets.push(`"${k}" = $${params.length}${cast}`);
          }
          await runner.query(`UPDATE "email_outbox_jobs" SET ${sets.join(", ")} WHERE "id" = $1::uuid`, params);
          return { id: args.where.id };
        },
        groupBy: async (args: { where: { institutionId: string } }) => {
          const res = await runner.query<{ status: string; c: string }>(
            `SELECT "status", COUNT(*)::text as c FROM "email_outbox_jobs" WHERE "institutionId" = $1::uuid GROUP BY "status"`,
            [args.where.institutionId],
          );
          return res.rows.map((r) => ({ status: r.status, _count: { _all: Number(r.c) } }));
        },
      },
      auditLog: {
        create: async (args: { data: Record<string, unknown> }) => {
          const id = randomUUID();
          const d = args.data;
          await runner.query(
            `INSERT INTO "audit_logs" ("id", "institutionId", "userId", "actorUserId", "action", "entityType", "entityId", "newValuesJson")
             VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8)`,
            [
              id,
              d.institutionId,
              d.userId ?? null,
              d.actorUserId ?? null,
              d.action,
              d.entityType,
              d.entityId ?? null,
              d.newValuesJson ?? null,
            ],
          );
          return { id };
        },
      },
    };
  }

  let txChain = Promise.resolve();
  function runTransaction<T>(fn: (tx: unknown) => Promise<T>) {
    const exec = txChain.then(() =>
      pg.transaction(async (pgTx) => {
        const delegates = createDelegates(pgTx as unknown as QueryRunner);
        return fn(delegates);
      }),
    );
    txChain = exec.then(
      () => undefined,
      () => undefined,
    );
    return exec;
  }

  return { pg, root: createDelegates(pg as unknown as QueryRunner), runTransaction };
}

function patchDb(
  t: { after: (fn: () => Promise<void> | void) => void },
  harness: Awaited<ReturnType<typeof createBulkImportPgHarness>>,
) {
  const db = getRootPrismaClient();
  const propKeys = [
    "$queryRaw",
    "$queryRawUnsafe",
    "$executeRaw",
    "$executeRawUnsafe",
    "$transaction",
    "institution",
    "platformUser",
    "institutionMembership",
    "userRoleAssignment",
    "platformSetting",
    "institutionSubscription",
    "user",
    "academicYear",
    "department",
    "course",
    "section",
    "student",
    "enrollment",
    "studentImportJob",
    "studentImportRecord",
    "emailOutboxJob",
    "auditLog",
  ] as const;

  const saved = Object.fromEntries(
    propKeys.map((k) => [k, Object.getOwnPropertyDescriptor(db, k)]),
  );

  t.after(async () => {
    for (const k of propKeys) {
      if (saved[k]) Object.defineProperty(db, k, saved[k]!);
      else delete (db as unknown as Record<string, unknown>)[k];
    }
    await harness.pg.close();
  });

  Object.defineProperty(db, "$transaction", { value: harness.runTransaction, configurable: true, writable: true });
  for (const k of propKeys) {
    if (k === "$transaction") continue;
    Object.defineProperty(db, k, {
      value: (harness.root as Record<string, unknown>)[k],
      configurable: true,
      writable: true,
    });
  }
}

function makeCookieReq(url: string, method: "GET" | "POST", token?: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: {
      ...(body && !(body instanceof FormData) ? { "content-type": "application/json" } : {}),
      ...(token ? { cookie: `${AUTH_COOKIE_NAME}=${token}` } : {}),
    },
    body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
}

test("PDF approval preserves unknown demographics and rechecks names within the tenant", async (t) => {
  const harness = await createBulkImportPgHarness();
  patchDb(t, harness);
  const institutionId = randomUUID();
  const otherInstitution = randomUUID();
  const actor = randomUUID();
  const job = randomUUID();
  const first = randomUUID();
  const duplicate = randomUUID();
  await harness.pg.query(`INSERT INTO "institutions" ("id") VALUES ($1::uuid), ($2::uuid)`, [institutionId, otherInstitution]);
  await harness.pg.query(
    `INSERT INTO "student_import_jobs" ("id", "institutionId", "actorUserId", "fileName", "fileType")
     VALUES ($1::uuid, $2::uuid, $3, 'sample.pdf', 'PDF')`,
    [job, institutionId, actor],
  );
  await harness.pg.query(
    `INSERT INTO "student_import_records" ("id", "institutionId", "importJobId", "rowNumber", "operation", "approvalStatus", "fullName", "rollNumber", "admissionNumber", "phone")
     VALUES ($1::uuid, $3::uuid, $4::uuid, 1, 'CREATE', 'PENDING_APPROVAL', 'Single', 'R1', 'A1', '9876543210'),
            ($2::uuid, $3::uuid, $4::uuid, 2, 'CREATE', 'PENDING_APPROVAL', ' single ', 'R2', 'A2', NULL)`,
    [first, duplicate, institutionId, job],
  );
  const wrongTenant = await adjudicateImportedStudentRecords({
    institutionId: otherInstitution, recordIds: [first], decision: "APPROVE", actorUserId: actor, dispatchEmails: false,
  });
  assert.equal(wrongTenant.failedCount, 1);
  const result = await adjudicateImportedStudentRecords({
    institutionId, recordIds: [first, duplicate], decision: "APPROVE", actorUserId: actor, dispatchEmails: false,
  });
  assert.equal(result.approvedCount, 1);
  assert.equal(result.failedCount, 1);
  assert.match(result.results[1].error || "", /name already exists/i);
  const saved = await harness.pg.query<{ institutionId: string; firstName: string; lastName: string; phone: string; gender: string | null; dateOfBirth: Date | null }>(
    `SELECT "institutionId", "firstName", "lastName", "phone", "gender", "dateOfBirth" FROM "students"`,
  );
  assert.equal(saved.rows.length, 1);
  assert.equal(saved.rows[0].institutionId, institutionId);
  assert.equal(saved.rows[0].firstName, "Single");
  assert.equal(saved.rows[0].lastName, "");
  assert.equal(saved.rows[0].phone, "9876543210");
  assert.equal(saved.rows[0].gender, null);
  assert.equal(saved.rows[0].dateOfBirth, null);
});

test("spreadsheet approval rechecks name and phone and rolls back a duplicate", async (t) => {
  const harness = await createBulkImportPgHarness();
  patchDb(t, harness);
  const institutionId = randomUUID();
  const otherInstitution = randomUUID();
  const actor = randomUUID();
  const job = randomUUID();
  const otherJob = randomUUID();
  const first = randomUUID();
  const duplicate = randomUUID();
  const other = randomUUID();
  await harness.pg.query(`INSERT INTO "institutions" ("id") VALUES ($1::uuid), ($2::uuid)`, [institutionId, otherInstitution]);
  await harness.pg.query(
    `INSERT INTO "student_import_jobs" ("id", "institutionId", "actorUserId", "fileName", "fileType")
     VALUES ($1::uuid, $3::uuid, $5, 'one.xlsx', 'XLSX'),
            ($2::uuid, $4::uuid, $5, 'two.xlsx', 'XLSX')`,
    [job, otherJob, institutionId, otherInstitution, actor],
  );
  await harness.pg.query(
    `INSERT INTO "student_import_records" ("id", "institutionId", "importJobId", "rowNumber", "operation", "approvalStatus", "fullName", "rollNumber", "admissionNumber", "phone")
     VALUES ($1::uuid, $4::uuid, $6::uuid, 1, 'CREATE', 'PENDING_APPROVAL', 'Example Student', 'R1', 'A1', '9876543210'),
            ($2::uuid, $4::uuid, $6::uuid, 2, 'CREATE', 'PENDING_APPROVAL', ' example  STUDENT ', 'R2', 'A2', '98765-43210'),
            ($3::uuid, $5::uuid, $7::uuid, 1, 'CREATE', 'PENDING_APPROVAL', 'Example Student', 'R1', 'A1', '9876543210')`,
    [first, duplicate, other, institutionId, otherInstitution, job, otherJob],
  );
  const result = await adjudicateImportedStudentRecords({
    institutionId, recordIds: [first, duplicate], decision: "APPROVE", actorUserId: actor, dispatchEmails: false,
  });
  assert.equal(result.approvedCount, 1);
  assert.equal(result.failedCount, 1);
  assert.match(result.results[1].error || "", /same normalized name and phone/);
  const isolated = await adjudicateImportedStudentRecords({
    institutionId: otherInstitution, recordIds: [other], decision: "APPROVE", actorUserId: actor, dispatchEmails: false,
  });
  assert.equal(isolated.approvedCount, 1);
  const saved = await harness.pg.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM "students"`);
  assert.equal(saved.rows[0].count, "2");
});

test("Full E2E Bulk Student Import -> Create/Update -> Submit -> Bulk Approve/Reject -> Credential Setup -> Email Outbox Retry -> Cross-Tenant Isolation", async (t) => {
  const prevJwt = process.env.JWT_SECRET;
  const prevAppUrl = process.env.NEXT_PUBLIC_APP_URL;
  const prevHost = process.env.SMTP_HOST;
  const prevPort = process.env.SMTP_PORT;
  const prevFrom = process.env.EMAIL_FROM;

  const smtpSink = await startLocalSmtpSink();
  smtpSink.setFailMode(true); // Start with SMTP outage to test async outbox failure & retry

  process.env.JWT_SECRET = "bulk_import_e2e_jwt_secret_minimum_32_characters";
  process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3001";
  process.env.SMTP_HOST = "127.0.0.1";
  process.env.SMTP_PORT = String(smtpSink.port);
  process.env.EMAIL_FROM = "admissions@test-inst.edu";

  t.after(async () => {
    await smtpSink.close();
    if (prevJwt === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevJwt;
    if (prevAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = prevAppUrl;
    if (prevHost === undefined) delete process.env.SMTP_HOST;
    else process.env.SMTP_HOST = prevHost;
    if (prevPort === undefined) delete process.env.SMTP_PORT;
    else process.env.SMTP_PORT = prevPort;
    if (prevFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = prevFrom;
  });

  const harness = await createBulkImportPgHarness();
  patchDb(t, harness);

  const instA = randomUUID();
  const instB = randomUUID();
  const ayA = randomUUID();
  const deptA = randomUUID();
  const courseA = randomUUID();
  const officerA = randomUUID();
  const adminA = randomUUID();
  const accountantA = randomUUID();
  const adminB = randomUUID();
  const existingStuId = randomUUID();
  const existingStuUserId = randomUUID();
  const existingActivePwHash = await bcrypt.hash("ExistingStudent@123", 10);

  const actorPwHash = await bcrypt.hash("ActorPass@123", 10);

  await harness.pg.query(
    `INSERT INTO "Institution" ("id", "name", "code", "slug")
     VALUES ($1::uuid, 'Synthetic Alpha Tech', 'SAT', 'alpha-tech'),
            ($2::uuid, 'Synthetic Beta College', 'SBC', 'beta-college')`,
    [instA, instB],
  );
  await harness.pg.query(
    `INSERT INTO "institutions" ("id") VALUES ($1::uuid), ($2::uuid)`,
    [instA, instB],
  );
  await harness.pg.query(
    `INSERT INTO "users" ("id", "institutionId", "email", "fullName", "name", "role", "status", "isActive", "passwordHash")
     VALUES ($1::uuid, $5::uuid, 'officer@alpha.test', 'Admissions Officer', 'Admissions Officer', 'ADMISSIONS_OFFICER', 'ACTIVE', true, $9),
            ($2::uuid, $5::uuid, 'admin@alpha.test', 'Alpha Admin', 'Alpha Admin', 'INSTITUTION_ADMIN', 'ACTIVE', true, $9),
            ($3::uuid, $5::uuid, 'acc@alpha.test', 'Alpha Accountant', 'Alpha Accountant', 'ACCOUNTANT', 'ACTIVE', true, $9),
            ($4::uuid, $6::uuid, 'admin@beta.test', 'Beta Admin', 'Beta Admin', 'INSTITUTION_ADMIN', 'ACTIVE', true, $9),
            ($7::uuid, $5::uuid, 'existing.a@alpha.test', 'Existing Active Student', 'Existing Active Student', 'STUDENT', 'ACTIVE', true, $10),
            ($8::uuid, $6::uuid, 'foreign.student@beta.test', 'Foreign Student', 'Foreign Student', 'STUDENT', 'ACTIVE', true, $9)`,
    [officerA, adminA, accountantA, adminB, instA, instB, existingStuUserId, randomUUID(), actorPwHash, existingActivePwHash],
  );
  await harness.pg.query(
    `INSERT INTO "institution_memberships" ("id", "userId", "email", "institutionId", "role", "isActive")
     VALUES ($1::uuid, $5::uuid, 'admin@alpha.test', $3::uuid, 'INSTITUTION_ADMIN', true),
            ($2::uuid, $6::uuid, 'admin@beta.test', $4::uuid, 'INSTITUTION_ADMIN', true)`,
    [randomUUID(), randomUUID(), instA, instB, adminA, adminB],
  );
  await harness.pg.query(
    `INSERT INTO "academic_years" ("id", "institutionId", "name", "isCurrent") VALUES ($1::uuid, $2::uuid, '2026-27', true)`,
    [ayA, instA],
  );
  await harness.pg.query(
    `INSERT INTO "Department" ("id", "institutionId", "code", "name") VALUES ($1::uuid, $2::uuid, 'CSE', 'Computer Science')`,
    [deptA, instA],
  );
  await harness.pg.query(
    `INSERT INTO "Course" ("id", "institutionId", "departmentId", "code", "name") VALUES ($1::uuid, $2::uuid, $3::uuid, 'BTECH-CSE', 'B.Tech CSE')`,
    [courseA, instA, deptA],
  );
  await harness.pg.query(
    `INSERT INTO "students" ("id", "institutionId", "userId", "firstName", "lastName", "fullName", "email", "rollNumber", "admissionNumber", "phone", "currentCourseId", "currentAcademicYearId", "currentDepartmentId", "status")
     VALUES ($1::uuid, $2::uuid, $3::uuid, 'Existing', 'Student', 'Existing Active Student', 'existing.a@alpha.test', 'ROLL-EX-01', 'ADM-EX-01', '9000000001', $4::uuid, $5::uuid, $6::uuid, 'ACTIVE')`,
    [existingStuId, instA, existingStuUserId, courseA, ayA, deptA],
  );

  const tokenOfficer = await signToken({
    userId: officerA,
    email: "officer@alpha.test",
    fullName: "Admissions Officer",
    role: "ADMISSIONS_OFFICER",
    institutionId: instA,
    institutionName: "Synthetic Alpha Tech",
    passwordSig: computePasswordSignature(actorPwHash),
  });
  const tokenAdminA = await signToken({
    userId: adminA,
    email: "admin@alpha.test",
    fullName: "Alpha Admin",
    role: "INSTITUTION_ADMIN",
    institutionId: instA,
    institutionName: "Synthetic Alpha Tech",
    passwordSig: computePasswordSignature(actorPwHash),
  });
  const tokenAccountant = await signToken({
    userId: accountantA,
    email: "acc@alpha.test",
    fullName: "Alpha Accountant",
    role: "ACCOUNTANT",
    institutionId: instA,
    institutionName: "Synthetic Alpha Tech",
    passwordSig: computePasswordSignature(actorPwHash),
  });
  const tokenAdminB = await signToken({
    userId: adminB,
    email: "admin@beta.test",
    fullName: "Beta Admin",
    role: "INSTITUTION_ADMIN",
    institutionId: instB,
    institutionName: "Synthetic Beta College",
    passwordSig: computePasswordSignature(actorPwHash),
  });

  // 1. Admissions Officer uploads CSV with:
  // - Row 2: Existing student ROLL-EX-01 updated (new phone & city)
  // - Row 3: Brand new student ROLL-NEW-01
  // - Row 4: Brand new student ROLL-REJ-01 (for rejection flow)
  // - Row 5: Cross-institution email conflict (foreign.student@beta.test) -> ERROR
  const csvContent = [
    "fullName,rollNumber,admissionNumber,email,phone,gender,dateOfBirth,academicYear,courseCode,department,semester,section,batch,city",
    "Existing Active Student,ROLL-EX-01,ADM-EX-01,existing.a@alpha.test,+919111111111,MALE,2005-03-10,2026-27,BTECH-CSE,CSE,2,B,2025-2029,Mysuru",
    "Meera Nair,ROLL-NEW-01,ADM-NEW-01,meera.nair@alpha.test,+919222222222,FEMALE,2006-07-12,2026-27,BTECH-CSE,CSE,1,A,2026-2030,Bengaluru",
    "Rohan Verma,ROLL-REJ-01,ADM-REJ-01,rohan.verma@alpha.test,+919333333333,MALE,2006-08-15,2026-27,BTECH-CSE,CSE,1,A,2026-2030,Hubli",
    "Cross Tenant Attack,ROLL-BAD-01,ADM-BAD-01,foreign.student@beta.test,+919444444444,MALE,2006-01-01,2026-27,BTECH-CSE,CSE,1,A,2026-2030,Pune",
  ].join("\n");

  const csvFd = new FormData();
  csvFd.append("file", new File([csvContent], "intake-batch.csv", { type: "text/csv" }));
  const valRes = await validatePost(makeCookieReq("http://localhost/api/admin/students/import/validate", "POST", tokenOfficer, csvFd));
  assert.equal(valRes.status, 200);
  const valJson = await valRes.json();
  assert.equal(valJson.data.summary.existingStudents, 1);
  assert.equal(valJson.data.summary.valid, 2);
  assert.equal(valJson.data.summary.errors, 1);

  const matchedRow = valJson.data.results.find((r: any) => r.data.rollNumber === "ROLL-EX-01");
  assert.equal(matchedRow.status, "EXISTING_STUDENT");
  assert.equal(matchedRow.existingStudent.id, existingStuId);
  assert.ok(matchedRow.existingStudent.changedFields.includes("phone"));
  assert.ok(matchedRow.existingStudent.changedFields.includes("city"));

  // Cross-institution email row rejected at validation
  const foreignRow = valJson.data.results.find((r: any) => r.data.rollNumber === "ROLL-BAD-01");
  assert.equal(foreignRow.status, "ERROR");

  // Also test XLSX parsing with Admissions Officer
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Students");
  ws.addRow(["fullName", "rollNumber", "admissionNumber", "email", "academicYear", "courseCode", "department"]);
  ws.addRow(["Ananya Rao", "ROLL-XLSX-01", "ADM-XLSX-01", "ananya.rao@alpha.test", "2026-27", "BTECH-CSE", "CSE"]);
  const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());
  const xlsxFd = new FormData();
  xlsxFd.append("file", new File([xlsxBuf], "intake.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const xlsxValRes = await validatePost(makeCookieReq("http://localhost/api/admin/students/import/validate", "POST", tokenOfficer, xlsxFd));
  assert.equal(xlsxValRes.status, 200);
  assert.equal((await xlsxValRes.json()).data.summary.valid, 1);

  // 2. Officer executes CSV batch with explicit actions: UPDATE for ROLL-EX-01, CREATE for ROLL-NEW-01 & ROLL-REJ-01
  const startRes = await executePost(
    makeCookieReq("http://localhost/api/admin/students/import/execute", "POST", tokenOfficer, {
      action: "start",
      fileName: "intake-batch.csv",
      fileType: "CSV",
      totalRows: 3,
    }),
  );
  const jobId = (await startRes.json()).data.id;

  const execRows = valJson.data.results
    .filter((r: any) => r.status !== "ERROR")
    .map((r: any) => ({
      ...r.data,
      action: r.status === "EXISTING_STUDENT" ? "UPDATE" : "CREATE",
    }));

  const batchRes = await executePost(
    makeCookieReq("http://localhost/api/admin/students/import/execute", "POST", tokenOfficer, {
      action: "batch",
      jobId,
      rows: execRows,
    }),
  );
  assert.equal(batchRes.status, 200);
  const batchJson = await batchRes.json();
  assert.equal(batchJson.data.succeeded, 3);

  await executePost(
    makeCookieReq("http://localhost/api/admin/students/import/execute", "POST", tokenOfficer, {
      action: "finalize",
      jobId,
    }),
  );

  // Execution stages rows only; live student and enrollment records remain untouched until approval.
  const stu1AfterImport = await harness.pg.query<{ phone: string; city: string | null; userId: string }>(
    `SELECT "phone", "city", "userId" FROM "students" WHERE "id" = $1::uuid`,
    [existingStuId],
  );
  assert.equal(stu1AfterImport.rows[0].phone, "9000000001");
  assert.equal(stu1AfterImport.rows[0].city, null);
  assert.equal(stu1AfterImport.rows[0].userId, existingStuUserId);

  const meeraBeforeApprove = await harness.pg.query<{ id: string; userId: string | null }>(
    `SELECT "id", "userId" FROM "students" WHERE "institutionId" = $1::uuid AND "rollNumber" = 'ROLL-NEW-01'`,
    [instA],
  );
  assert.equal(meeraBeforeApprove.rows.length, 0);
  const enrollmentCountBeforeApprove = await harness.pg.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM "enrollments" WHERE "institutionId" = $1::uuid`,
    [instA],
  );
  assert.equal(Number(enrollmentCountBeforeApprove.rows[0].count), 0);

  // Submit batch for approval
  const submitRes = await executePost(
    makeCookieReq("http://localhost/api/admin/students/import/execute", "POST", tokenOfficer, {
      action: "submit_for_approval",
      jobId,
    }),
  );
  assert.equal(submitRes.status, 200);
  assert.equal((await submitRes.json()).data.pendingApprovalCount, 3);

  // 3. RBAC enforcement: Officer, Accountant, Unauth blocked from approvals API; Cross-tenant Admin B gets 0 Inst A records
  assert.equal((await importedApprovalsGet(makeCookieReq("http://localhost/api/admin/approvals/imported-students", "GET"))).status, 401);
  assert.equal((await importedApprovalsGet(makeCookieReq("http://localhost/api/admin/approvals/imported-students", "GET", tokenOfficer))).status, 403);
  assert.equal((await importedApprovalsGet(makeCookieReq("http://localhost/api/admin/approvals/imported-students", "GET", tokenAccountant))).status, 403);
  assert.equal(
    (await importedApprovalsPost(
      makeCookieReq("http://localhost/api/admin/approvals/imported-students", "POST", tokenOfficer, {
        action: "APPROVE",
        recordIds: [randomUUID()],
      }),
    )).status,
    403,
  );

  const betaList = await (
    await importedApprovalsGet(makeCookieReq("http://localhost/api/admin/approvals/imported-students", "GET", tokenAdminB))
  ).json();
  assert.equal(betaList.data.records.length, 0);

  // 4. Inst A Admin views approval queue & performs bulk Approve (on EX-01 + NEW-01) and Reject (on REJ-01)
  const queueRes = await importedApprovalsGet(
    makeCookieReq("http://localhost/api/admin/approvals/imported-students?status=PENDING_APPROVAL", "GET", tokenAdminA),
  );
  assert.equal(queueRes.status, 200);
  const queueJson = await queueRes.json();
  assert.equal(queueJson.data.records.length, 3);

  const recUpdateId = queueJson.data.records.find((r: any) => r.rollNumber === "ROLL-EX-01").id;
  const recCreateId = queueJson.data.records.find((r: any) => r.rollNumber === "ROLL-NEW-01").id;
  const recRejectId = queueJson.data.records.find((r: any) => r.rollNumber === "ROLL-REJ-01").id;

  // Cross-tenant approve attempt from Admin B fails cleanly for Inst A records
  const crossApprove = await (
    await importedApprovalsPost(
      makeCookieReq("http://localhost/api/admin/approvals/imported-students", "POST", tokenAdminB, {
        action: "APPROVE",
        recordIds: [recCreateId],
      }),
    )
  ).json();
  assert.equal(crossApprove.data.approvedCount, 0);
  assert.equal(crossApprove.data.failedCount, 1);

  // Bulk approve while SMTP is down -> Approval succeeds, outbox records FAILED
  const approveRes = await importedApprovalsPost(
    makeCookieReq("http://localhost/api/admin/approvals/imported-students", "POST", tokenAdminA, {
      action: "APPROVE",
      recordIds: [recUpdateId, recCreateId],
    }),
  );
  assert.equal(approveRes.status, 200);
  const approveJson = await approveRes.json();
  assert.equal(approveJson.data.approvedCount, 2, JSON.stringify(approveJson.data.results));
  assert.ok(approveJson.data.emailDispatch.failed >= 1);

  const stu1AfterApproval = await harness.pg.query<{ phone: string; city: string | null; userId: string }>(
    `SELECT "phone", "city", "userId" FROM "students" WHERE "id" = $1::uuid`,
    [existingStuId],
  );
  assert.equal(stu1AfterApproval.rows[0].phone, "+919111111111");
  assert.equal(stu1AfterApproval.rows[0].city, "Mysuru");
  assert.equal(stu1AfterApproval.rows[0].userId, existingStuUserId);
  const meeraAfterApproval = await harness.pg.query<{ id: string; userId: string | null }>(
    `SELECT "id", "userId" FROM "students" WHERE "institutionId" = $1::uuid AND "rollNumber" = 'ROLL-NEW-01'`,
    [instA],
  );
  assert.equal(meeraAfterApproval.rows.length, 1);
  assert.ok(meeraAfterApproval.rows[0].userId);
  const enrollmentCountAfterApprove = await harness.pg.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM "enrollments" WHERE "institutionId" = $1::uuid`,
    [instA],
  );
  assert.equal(Number(enrollmentCountAfterApprove.rows[0].count), 2);

  // Duplicate approve attempt is idempotent / blocked from double-creating
  const dupApprove = await (
    await importedApprovalsPost(
      makeCookieReq("http://localhost/api/admin/approvals/imported-students", "POST", tokenAdminA, {
        action: "APPROVE",
        recordIds: [recCreateId],
      }),
    )
  ).json();
  assert.equal(dupApprove.data.approvedCount, 0);
  assert.equal(dupApprove.data.skippedCount, 1);

  // Existing active student's password hash was NOT reset
  const existingUserAfter = await harness.pg.query<{ passwordHash: string; isActive: boolean }>(
    `SELECT "passwordHash", "isActive" FROM "users" WHERE "id" = $1::uuid`,
    [existingStuUserId],
  );
  assert.equal(existingUserAfter.rows[0].passwordHash, existingActivePwHash);
  assert.equal(existingUserAfter.rows[0].isActive, true);

  // Reject missing reason returns 400; valid reason rejects & marks student INACTIVE without creating login
  const badReject = await importedApprovalsPost(
    makeCookieReq("http://localhost/api/admin/approvals/imported-students", "POST", tokenAdminA, {
      action: "REJECT",
      recordIds: [recRejectId],
      rejectionReason: "   ",
    }),
  );
  assert.equal(badReject.status, 400);

  const rejectRes = await importedApprovalsPost(
    makeCookieReq("http://localhost/api/admin/approvals/imported-students", "POST", tokenAdminA, {
      action: "REJECT",
      recordIds: [recRejectId],
      rejectionReason: "Missing admission verification documents",
    }),
  );
  assert.equal(rejectRes.status, 200);
  assert.equal((await rejectRes.json()).data.rejectedCount, 1);

  const rejectedStudentState = await harness.pg.query<{ status: string; userId: string | null }>(
    `SELECT "status", "userId" FROM "students" WHERE "institutionId" = $1::uuid AND "rollNumber" = 'ROLL-REJ-01'`,
    [instA],
  );
  assert.equal(rejectedStudentState.rows.length, 0);

  // 5. Recover SMTP & Retry Failed Outbox Emails -> confirm real TCP delivery + extract setup token & activate student account
  smtpSink.setFailMode(false);
  const retryRes = await importedApprovalsPost(
    makeCookieReq("http://localhost/api/admin/approvals/imported-students", "POST", tokenAdminA, {
      action: "RETRY_EMAILS",
    }),
  );
  assert.equal(retryRes.status, 200);
  const retryJson = await retryRes.json();
  assert.ok(retryJson.data.sent >= 1);
  assert.equal(retryJson.data.failed, 0, JSON.stringify(retryJson.data));

  // Confirm delivered email contains activation link for Meera (and not stored in DB outbox payload / history API!)
  const meeraEmail = smtpSink.receivedMessages.find((m) => m.to.some((rcpt) => rcpt.includes("meera.nair@alpha.test")));
  assert.ok(meeraEmail, "Expected activation email delivered to local SMTP sink for meera.nair@alpha.test");
  const normalizedMime = meeraEmail!.raw
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  const tokenMatch = normalizedMime.match(/setup-password\?token=([A-Za-z0-9._%-]+)/);
  assert.ok(tokenMatch, "Expected one-time password setup token URL in delivered email");
  const setupToken = decodeURIComponent(tokenMatch![1]);

  // Verify history and approval APIs never leak password hashes or setup tokens
  const histRes = await (await historyGet(makeCookieReq("http://localhost/api/admin/students/import/history", "GET", tokenOfficer))).json();
  const histText = JSON.stringify(histRes);
  assert.equal(histText.includes(setupToken), false);
  assert.equal(histText.includes("passwordHash"), false);

  const postApproveQueue = await (
    await importedApprovalsGet(makeCookieReq("http://localhost/api/admin/approvals/imported-students?status=ALL", "GET", tokenAdminA))
  ).json();
  const queueText = JSON.stringify(postApproveQueue);
  assert.equal(queueText.includes(setupToken), false);
  assert.equal(queueText.includes("passwordHash"), false);

  // 6. Redeem setup token via real /api/auth/setup-password GET & POST -> user becomes active with hashed password
  const getSetupRes = await setupPasswordGet(
    makeCookieReq(`http://localhost:3001/api/auth/setup-password?token=${encodeURIComponent(setupToken)}`, "GET"),
  );
  assert.equal(getSetupRes.status, 200);

  const setPwRes = await setupPasswordPost(
    makeCookieReq("http://localhost:3001/api/auth/setup-password", "POST", undefined, {
      token: setupToken,
      newPassword: "StudentPortal#2026!",
      confirmPassword: "StudentPortal#2026!",
    }),
  );
  assert.equal(setPwRes.status, 200);

  const meeraUserAfter = await harness.pg.query<{ isActive: boolean; passwordHash: string }>(
    `SELECT "isActive", "passwordHash" FROM "users" WHERE "email" = 'meera.nair@alpha.test'`,
  );
  assert.equal(meeraUserAfter.rows[0].isActive, true);
  assert.ok(meeraUserAfter.rows[0].passwordHash.startsWith("$2"));
  assert.notEqual(meeraUserAfter.rows[0].passwordHash, "StudentPortal#2026!");

  // Reusing consumed token must fail cleanly
  const reuseRes = await setupPasswordGet(
    makeCookieReq(`http://localhost:3001/api/auth/setup-password?token=${encodeURIComponent(setupToken)}`, "GET"),
  );
  assert.ok(!reuseRes.ok && reuseRes.status >= 400);

  void createHash;
});
