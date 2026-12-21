import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const REPO_ROOT = process.cwd();

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

const dashboardSrc = readSource("components/admin/AdminDashboard.tsx");
const serviceSrc = fs.readFileSync(
  path.join(REPO_ROOT, "lib/services/institution-admin.service.ts"),
  "utf8"
);
const importSrc = fs.readFileSync(
  path.join(REPO_ROOT, "lib/services/student-import.service.ts"),
  "utf8"
);
const approvalSrc = fs.readFileSync(
  path.join(REPO_ROOT, "lib/services/student-import-approval.service.ts"),
  "utf8"
);

// ---------------------------------------------------------------------------
// Dashboard student card: total vs active count display
// ---------------------------------------------------------------------------

test("dashboard student card extracts activeStudents from stats", () => {
  assert.match(dashboardSrc, /const activeStudents =/, "activeStudents extracted from liveStats/stats");
});

test("dashboard student card shows active count alongside total", () => {
  assert.match(
    dashboardSrc,
    /activeStudents\.toLocaleString\(\).*active of.*totalStudents\.toLocaleString\(\).*total/,
    "Student card subtitle shows active count alongside total count"
  );
});

test("dashboard student card retains totalStudents as primary display", () => {
  assert.match(dashboardSrc, /totalStudents\.toLocaleString\(\)/, "Total students remains the primary card number");
});

// ---------------------------------------------------------------------------
// Student listing default filter: ACTIVE by default
// ---------------------------------------------------------------------------

test("student list defaults to ACTIVE status when no status param", () => {
  assert.match(
    serviceSrc,
    /: \{ status: "ACTIVE" \}/,
    "buildStudentListWhere defaults to { status: 'ACTIVE' } when no status and no includeArchived"
  );
});

test("student list returns all statuses when status=ALL", () => {
  assert.match(
    serviceSrc,
    /normalizedStatus === "ALL"/,
    "buildStudentListWhere treats 'ALL' as no status filter"
  );
});

test("student list returns all statuses when includeArchived=true", () => {
  assert.match(
    serviceSrc,
    /options\?.includeArchived/,
    "buildStudentListWhere respects includeArchived flag"
  );
});

// ---------------------------------------------------------------------------
// Import: staged records, not Student rows
// ---------------------------------------------------------------------------

test("import batch stages StudentImportRecord with studentId: null for CREATE operations", () => {
  assert.match(importSrc, /studentId: null/, "processStudentImportBatch sets studentId: null for CREATE operations");
  assert.ok(!importSrc.includes("tx.student.create("), "processStudentImportBatch does not call tx.student.create");
});

test("import finalize only updates job status, does not create students", () => {
  assert.match(importSrc, /finalizeImportJob/, "finalizeImportJob exists");
  assert.ok(!/finalizeImportJob[\s\S]{0,500}student\.create/.test(importSrc), "finalizeImportJob does not create Student rows");
});

// ---------------------------------------------------------------------------
// Approval: materializes students on approval with duplicate prevention
// ---------------------------------------------------------------------------

test("approval creates Student row only when approvalStatus is APPROVED", () => {
  assert.match(approvalSrc, /tx\.student\.create\(/, "Approval path creates Student row via tx.student.create");
  assert.match(approvalSrc, /approvalStatus === "APPROVED"/, "Student creation only on APPROVED status");
});

test("approval skips already-decided records (APPROVED or REJECTED)", () => {
  assert.match(
    approvalSrc,
    /rec\.approvalStatus === "APPROVED" \|\| rec\.approvalStatus === "REJECTED"/,
    "Already-decided records are skipped"
  );
});

test("approval checks for existing student with same rollNumber or admissionNumber before CREATE", () => {
  assert.match(
    approvalSrc,
    /existingStudent/,
    "Approval checks for existing student before creating"
  );
  assert.ok(
    approvalSrc.includes("rollNumber") && approvalSrc.includes("admissionNumber"),
    "Duplicate check covers both rollNumber and admissionNumber"
  );
});

test("approval rejects duplicate rollNumber or admissionNumber with 409", () => {
  assert.match(
    approvalSrc,
    /A student with this roll or admission number already exists/,
    "Duplicate roll/admission rejected with 409"
  );
});

// ---------------------------------------------------------------------------
// Dashboard service: returns both totalStudents and activeStudents
// ---------------------------------------------------------------------------

test("getDashboardMetrics stats includes totalStudents", () => {
  assert.match(serviceSrc, /totalStudents: studentsCount/, "Stats object includes totalStudents");
});

test("getDashboardMetrics stats includes activeStudents", () => {
  assert.match(serviceSrc, /activeStudents: activeStudentsCount/, "Stats object includes activeStudents");
});

test("dashboard SQL query counts all students and active students separately", () => {
  const countMatch = serviceSrc.match(/COUNT\(\*\)::int as count/);
  const activeMatch = serviceSrc.match(/COUNT\(\*\) FILTER \(WHERE status = 'ACTIVE'\)::int as active_count/);
  assert.ok(countMatch, "Dashboard SQL counts all students");
  assert.ok(activeMatch, "Dashboard SQL counts active students separately");
  assert.ok(
    serviceSrc.indexOf(countMatch![0]) < serviceSrc.indexOf(activeMatch![0]),
    "count comes before active_count in the query"
  );
});

test("dashboard SQL query is institution-scoped", () => {
  assert.match(
    serviceSrc,
    /WHERE "institutionId" = \${institutionId}/,
    "Dashboard student count query is filtered by institutionId"
  );
});

// ---------------------------------------------------------------------------
// Student model: unique constraints prevent duplicates at schema level
// ---------------------------------------------------------------------------

const schemaSrc = fs.readFileSync(path.join(REPO_ROOT, "prisma/schema.prisma"), "utf8");

test("Student model has unique constraint on rollNumber scoped to institution", () => {
  assert.match(
    schemaSrc,
    /@@unique\(\[institutionId, rollNumber\]\)/,
    "Student schema has @@unique([institutionId, rollNumber])"
  );
});

test("Student model has unique constraint on admissionNumber scoped to institution", () => {
  assert.match(
    schemaSrc,
    /@@unique\(\[institutionId, admissionNumber\]\)/,
    "Student schema has @@unique([institutionId, admissionNumber])"
  );
});

test("Student model has unique constraint on studentUniqueId scoped to institution", () => {
  assert.match(
    schemaSrc,
    /@@unique\(\[institutionId, studentUniqueId\]\)/,
    "Student schema has @@unique([institutionId, studentUniqueId])"
  );
});

// ---------------------------------------------------------------------------
// Students route: default status is undefined (ACTIVE default applied in service)
// ---------------------------------------------------------------------------

const studentsRouteSrc = readSource("app/api/admin/students/route.ts");

test("students route defaults status to undefined when not provided", () => {
  assert.match(
    studentsRouteSrc,
    /const status = req\.nextUrl\.searchParams\.get\("status"\) \|\| undefined/,
    "Students route defaults status to undefined"
  );
});

test("students route defaults includeArchived to false", () => {
  assert.match(
    studentsRouteSrc,
    /includeArchived.*=== "true"/,
    "Students route defaults includeArchived to false"
  );
});
