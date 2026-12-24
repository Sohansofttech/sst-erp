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

test("dashboard listing limits: Recent Activity capped at 5 with View All to /admin/audit-logs", () => {
  assert.match(dashboardSrc, /effectiveActivities\.slice\(0, 5\)/, "Recent Activity uses slice(0, 5)");
  assert.match(dashboardSrc, /href="\/admin\/audit-logs"/, "Recent Activity View All points to /admin/audit-logs");
});

test("dashboard listing limits: At-Risk Students capped at 5", () => {
  assert.match(dashboardSrc, /atRiskStudents\.slice\(0, 5\)/, "At-Risk Students uses slice(0, 5)");
});

test("dashboard listing limits: Enrollment classes capped at 5 with View All to /admin/academics/classes", () => {
  assert.match(dashboardSrc, /classes\.slice\(0, 5\)/, "Enrollment classes uses slice(0, 5)");
  assert.match(dashboardSrc, /href="\/admin\/academics\/classes"/, "Classes View All points to /admin/academics/classes");
  assert.match(dashboardSrc, /classes\.length > 5/, "Classes View All is conditional on length > 5");
});

test("dashboard listing limits: Class attendance capped at 5 with View All to /admin/attendance", () => {
  assert.match(dashboardSrc, /classAttendanceList\.slice\(0, 5\)/, "Class Attendance uses slice(0, 5)");
  assert.match(dashboardSrc, /href="\/admin\/attendance"/, "Class Attendance View All points to /admin/attendance");
  assert.match(dashboardSrc, /classAttendanceList\.length > 5/, "Class Attendance View All is conditional on length > 5");
});

test("dashboard listing limits: Multi-division breakdown capped at 5", () => {
  assert.match(dashboardSrc, /multiDivData\.divisions\.slice\(0, 5\)/, "Multi-division uses slice(0, 5)");
  assert.match(dashboardSrc, /href="\/admin\/divisions"/, "Multi-division View All points to /admin/divisions");
});

test("dashboard listing limits: Pending approvals capped at 5", () => {
  assert.match(dashboardSrc, /\.slice\(0, 5\)/, "At least one slice(0, 5) exists (pending approvals already capped)");
  // The pending approvals fetch already slices at 5 in the route handler
  assert.match(dashboardSrc, /json\.data\.slice\(0, 5\)/, "Pending approvals response sliced at 5");
});

test("dashboard empty states: border-dashed empty states present for classes and attendance", () => {
  assert.match(dashboardSrc, /border-dashed/, "Empty state cards use border-dashed (compact, no overflow)");
  assert.match(dashboardSrc, /classes\.length === 0/, "Classes empty state handled");
  assert.match(dashboardSrc, /classAttendanceList\.length === 0/, "Class attendance empty state handled");
});

test("dashboard service: getAuditLogs called with take=5 in getDashboardMetrics", () => {
  assert.match(serviceSrc, /getAuditLogs\(institutionId, 5\)/, "Dashboard audit-log fetch uses take=5");
});
