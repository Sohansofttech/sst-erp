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

test("Phase 6 relational schema, migration SQL, and rollback SQL replace ApprovalRequest JSON blobs", () => {
  const serviceSrc = readWorkspaceFile("lib/services/library.service.ts");
  assert.equal(serviceSrc.includes("approvalRequest"), false);
  assert.match(serviceSrc, /libraryBook/);
  assert.match(serviceSrc, /libraryBookCopy/);
  assert.match(serviceSrc, /libraryIssue/);
  assert.match(serviceSrc, /libraryReservation/);
  assert.match(serviceSrc, /libraryPolicy/);

  const schemaSrc = readWorkspaceFile("prisma/schema.prisma");
  for (const model of [
    "model LibraryPolicy",
    "model LibraryBook",
    "model LibraryBookCopy",
    "model LibraryIssue",
    "model LibraryReservation",
  ]) {
    assert.ok(schemaSrc.includes(model), `Missing ${model} in prisma/schema.prisma`);
  }

  const migrationSql = readWorkspaceFile(
    "prisma/migrations/20261216_phase6_library_relational_schema/migration.sql"
  );
  for (const tbl of [
    "library_policies",
    "library_books",
    "library_book_copies",
    "library_issues",
    "library_reservations",
  ]) {
    assert.match(migrationSql, new RegExp(`CREATE TABLE IF NOT EXISTS "${tbl}"`));
  }
  assert.match(migrationSql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migrationSql, /REVOKE ALL ON TABLE public\.%I FROM anon/);
  assert.match(migrationSql, /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.%I TO erp_app_user/);
  const sqlWithoutComments = migrationSql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");
  assert.equal(/\bDROP\b/i.test(sqlWithoutComments), false);

  const rollbackSql = readWorkspaceFile(
    "prisma/migrations/20261216_phase6_library_relational_schema/rollback.sql"
  );
  assert.match(rollbackSql, /DROP TABLE IF EXISTS "library_reservations"/);
  assert.match(rollbackSql, /DROP TABLE IF EXISTS "library_policies"/);
});

test("computeOverdueFine enforces grace days and daily fine rate accurately", async () => {
  const { computeOverdueFine } = await import("../lib/services/library.service");
  const due = new Date("2026-12-01T00:00:00.000Z");

  // Returned on time
  assert.deepEqual(
    computeOverdueFine(due, new Date("2026-12-01T00:00:00.000Z"), {
      dailyOverdueFine: 5,
      graceDays: 2,
    }),
    { daysOverdue: 0, fineAmount: 0 }
  );

  // Within grace days (2 days overdue, graceDays = 2)
  assert.deepEqual(
    computeOverdueFine(due, new Date("2026-12-03T00:00:00.000Z"), {
      dailyOverdueFine: 5,
      graceDays: 2,
    }),
    { daysOverdue: 2, fineAmount: 0 }
  );

  // Past grace days (5 days overdue, graceDays = 2 => 3 billable days * ₹10 = ₹30)
  assert.deepEqual(
    computeOverdueFine(due, new Date("2026-12-06T00:00:00.000Z"), {
      dailyOverdueFine: 10,
      graceDays: 2,
    }),
    { daysOverdue: 5, fineAmount: 30 }
  );
});

test("issueBook enforces student borrowing limits, renewBookIssue enforces maxRenewals & reservations, and returnBook handles LOST/RESERVATIONS", async () => {
  const INST_ID = "inst-lib-test";
  let bookAvailable = 1;
  let copyStatus = "AVAILABLE";
  let issueStatus = "ISSUED";
  let renewalCount = 0;
  let activeBorrowerIssueCount = 3; // equals studentMaxBooks = 3
  let pendingReservationExists = false;
  let promotedReservation = false;

  const db = {
    $transaction: async (cb: (tx: any) => Promise<any>) => {
      const tx = {
        $queryRaw: async () => [{ id: "book-1" }],
        libraryPolicy: {
          findFirst: async () => ({
            id: "pol-1",
            institutionId: INST_ID,
            divisionId: null,
            studentMaxBooks: 3,
            studentLoanDays: 14,
            staffMaxBooks: 5,
            staffLoanDays: 30,
            maxRenewals: 1,
            renewalDays: 7,
            dailyOverdueFine: 5,
            graceDays: 0,
            lostBookFineMultiplier: 1,
            lostBookProcessingFee: 100,
            reservationExpiryHours: 48,
            allowSelfReservation: true,
          }),
        },
        libraryBook: {
          findFirst: async () => ({
            id: "book-1",
            institutionId: INST_ID,
            title: "Clean Code",
            isbn: "9780132350884",
            price: 500,
            totalCopies: 2,
            availableCopies: bookAvailable,
            status: "ACTIVE",
          }),
          update: async ({ data }: any) => {
            if (data.availableCopies !== undefined) bookAvailable = data.availableCopies;
            return {};
          },
          updateMany: async ({ data }: any) => {
            if (data.availableCopies !== undefined) bookAvailable = data.availableCopies;
            return { count: 1 };
          },
        },
        libraryBookCopy: {
          findFirst: async () => ({
            id: "copy-1",
            institutionId: INST_ID,
            bookId: "book-1",
            accessionNumber: "ACC-CC-001",
            barcode: "LIBACC001",
            status: copyStatus,
          }),
          update: async ({ data }: any) => {
            copyStatus = data.status;
            return { id: "copy-1", status: copyStatus };
          },
        },
        libraryIssue: {
          findMany: async () =>
            Array.from({ length: activeBorrowerIssueCount }, (_, idx) => ({
              id: `other-iss-${idx}`,
              bookId: `other-book-${idx}`,
              status: "ISSUED",
            })),
          findFirst: async () => ({
            id: "iss-1",
            institutionId: INST_ID,
            bookId: "book-1",
            copyId: "copy-1",
            borrowerUserId: "stu-user-1",
            borrowerRole: "STUDENT",
            borrowerName: "Student A",
            issueDate: new Date("2026-12-01T00:00:00.000Z"),
            dueDate: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000), // 2 days overdue
            renewalCount,
            status: issueStatus,
            fineAmount: 0,
            book: {
              id: "book-1",
              title: "Clean Code",
              isbn: "9780132350884",
              price: 500,
              totalCopies: 2,
              availableCopies: bookAvailable,
            },
            copy: { accessionNumber: "ACC-CC-001", barcode: "LIBACC001" },
          }),
          create: async ({ data }: any) => ({
            id: "iss-new",
            ...data,
            renewalCount: 0,
            book: { title: "Clean Code", isbn: "9780132350884" },
            copy: { accessionNumber: "ACC-CC-001", barcode: "LIBACC001" },
          }),
          update: async ({ data }: any) => {
            if (data.status) issueStatus = data.status;
            if (data.renewalCount?.increment) renewalCount += data.renewalCount.increment;
            return {
              id: "iss-1",
              institutionId: INST_ID,
              bookId: "book-1",
              copyId: "copy-1",
              borrowerUserId: "stu-user-1",
              borrowerRole: "STUDENT",
              borrowerName: "Student A",
              issueDate: new Date("2026-12-01T00:00:00.000Z"),
              dueDate: data.dueDate || new Date(),
              returnDate: data.returnDate || null,
              renewalCount,
              status: issueStatus,
              fineAmount: data.fineAmount ?? 0,
              book: { title: "Clean Code", isbn: "9780132350884" },
              copy: { accessionNumber: "ACC-CC-001", barcode: "LIBACC001" },
            };
          },
        },
        libraryReservation: {
          findFirst: async () =>
            pendingReservationExists
              ? { id: "res-1", bookId: "book-1", requesterUserId: "stu-user-2", status: "PENDING" }
              : null,
          update: async ({ data }: any) => {
            if (data.status === "READY") promotedReservation = true;
            return {};
          },
        },
      };
      return cb(tx);
    },
    $executeRawUnsafe: async () => 1,
  };

  const restore = mockModules({
    "@/lib/db": { __esModule: true, default: db, db },
    "../db": { __esModule: true, default: db, db },
  });

  try {
    const libPath = require.resolve("../lib/services/library.service");
    delete require.cache[libPath];
    const lib = await import("../lib/services/library.service?mocked=" + Date.now());

    // 1. Borrowing limit enforced (3/3 student loans)
    await assert.rejects(
      () =>
        lib.issueBook(INST_ID, {
          bookId: "book-1",
          borrowerUserId: "stu-user-1",
          borrowerRole: "STUDENT",
          borrowerName: "Student A",
        }),
      /Borrowing limit reached/
    );

    // 2. Renewal blocked when pending reservation exists
    pendingReservationExists = true;
    await assert.rejects(
      () => lib.renewBookIssue(INST_ID, { issueId: "iss-1", actorUserId: "stu-user-1" }),
      /active reservation waiting/
    );

    // 3. Renewal succeeds once within maxRenewals, then blocks at maxRenewals=1
    pendingReservationExists = false;
    const ren = await lib.renewBookIssue(INST_ID, {
      issueId: "iss-1",
      actorUserId: "stu-user-1",
      isSelfService: true,
    });
    assert.equal(ren.renewalCount, 1);

    await assert.rejects(
      () => lib.renewBookIssue(INST_ID, { issueId: "iss-1", actorUserId: "stu-user-1" }),
      /Maximum renewal limit/
    );

    // 4. Return with pending reservation promotes copy to RESERVED / reservation to READY
    pendingReservationExists = true;
    const ret = await lib.returnBook(INST_ID, { issueId: "iss-1", conditionOnReturn: "GOOD" });
    assert.equal(ret.status, "RETURNED");
    assert.equal(copyStatus, "RESERVED");
    assert.equal(promotedReservation, true);

    // 5. Return as LOST assesses overdue + price*multiplier + processing fee and keeps copy LOST
    issueStatus = "ISSUED";
    pendingReservationExists = false;
    const lostRet = await lib.returnBook(INST_ID, {
      issueId: "iss-1",
      conditionOnReturn: "LOST",
      remarks: "Misplaced in transit",
    });
    assert.equal(lostRet.status, "LOST");
    assert.equal(copyStatus, "LOST");
    assert.ok(lostRet.fineAmount >= 600);
  } finally {
    restore();
  }
});

test("LIBRARIAN RBAC allows /admin/library and /admin/reports while blocking non-library modules", () => {
  const libPerms = getDefaultPermissionsForRole("LIBRARIAN");
  assert.equal(canAccessAdminPage("LIBRARIAN", libPerms, "/admin/library"), true);
  assert.equal(canAccessAdminPage("LIBRARIAN", libPerms, "/admin/reports"), true);
  assert.equal(canAccessAdminPage("LIBRARIAN", libPerms, "/admin/fees"), false);
  assert.equal(canAccessAdminPage("LIBRARIAN", libPerms, "/admin/inventory"), false);
  assert.ok(libPerms.includes(PERMISSIONS.LIBRARY_READ));
  assert.ok(libPerms.includes(PERMISSIONS.LIBRARY_WRITE));
});

test("Admin, Student/Teacher, and Reports portals wire Phase 6 library features", () => {
  const adminLib = readWorkspaceFile("app/admin/library/page.tsx");
  assert.match(adminLib, /Accession/);
  assert.match(adminLib, /RESERVATIONS|Reservations/);
  assert.match(adminLib, /UPDATE_POLICY/);

  const studentLib = readWorkspaceFile("app/student/library/page.tsx");
  assert.match(studentLib, /MemberLibraryPortal/);

  const teacherLib = readWorkspaceFile("app/campus/[slug]/teacher/library/page.tsx");
  assert.match(teacherLib, /requireSchoolTeacherPage/);
  assert.match(teacherLib, /blockedForAllRolesInSchool:\s*true/);
  assert.doesNotMatch(teacherLib, /MemberLibraryPortal/);

  const reportsPage = readWorkspaceFile("app/admin/reports/page.tsx");
  assert.match(reportsPage, /Library Circulation/);
  assert.match(reportsPage, /Overdue Loans/);
  assert.match(reportsPage, /type=library|type:\s*"library"/);
});
