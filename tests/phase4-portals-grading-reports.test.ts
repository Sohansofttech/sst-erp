import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  calculateGradeLetter,
  computeWeightedAssessmentPercentage,
  resolveGradeFromScales,
  type DbGradingScaleBand,
} from "../lib/academics/school-grading";

const ROOT = process.cwd();

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("DB GradingScale resolver computes custom bands & minPassPercentage cleanly", () => {
  const customBands: DbGradingScaleBand[] = [
    { grade: "O", minPercentage: 90, maxPercentage: 100, gradePoint: 10, isPassing: true, description: "Outstanding" },
    { grade: "A", minPercentage: 75, maxPercentage: 89.99, gradePoint: 9, isPassing: true, description: "Distinction" },
    { grade: "P", minPercentage: 40, maxPercentage: 74.99, gradePoint: 6, isPassing: true, description: "Pass" },
    { grade: "F", minPercentage: 0, maxPercentage: 39.99, gradePoint: 0, isPassing: false, description: "Fail" },
  ];

  const distinction = resolveGradeFromScales(82, customBands, 40);
  assert.equal(distinction.grade, "A");
  assert.equal(distinction.gradePoint, 9);
  assert.equal(distinction.isPassing, true);

  // Percentage below policy minPassPercentage (40%) fails even if CBSE default would pass at 33%
  const failUnderPolicy = resolveGradeFromScales(36, customBands, 40);
  assert.equal(failUnderPolicy.grade, "F");
  assert.equal(failUnderPolicy.isPassing, false);

  // CBSE fallback when no custom DB bands exist
  assert.equal(calculateGradeLetter(92), "A1");
  const fallback = resolveGradeFromScales(74, [], 33);
  assert.equal(fallback.grade, "B1");
  assert.equal(fallback.isPassing, true);
});

test("Weighted assessment calculator applies configurable IA and Exam weightages", () => {
  const weighted = computeWeightedAssessmentPercentage({
    iaMarks: 18,
    iaMax: 20, // 90%
    examMarks: 60,
    examMax: 80, // 75%
    iaWeightage: 20,
    examWeightage: 80,
  });
  // (90 * 20 + 75 * 80) / 100 = 78
  assert.equal(weighted, 78);

  assert.equal(
    computeWeightedAssessmentPercentage({ iaMarks: null, iaMax: null, examMarks: 45, examMax: 50 }),
    90
  );
  assert.equal(computeWeightedAssessmentPercentage({}), null);
});

test("Parent notices-ptm & Student certificates APIs enforce verified child/student access", () => {
  const ptmApi = readWorkspaceFile("app/api/parent/notices-ptm/route.ts");
  assert.ok(ptmApi.includes("requireAuth"));
  assert.ok(ptmApi.includes("authorizeStudentOrParentAccess"));
  assert.ok(ptmApi.includes("ACKNOWLEDGE_NOTICE"));
  assert.ok(ptmApi.includes("CONFIRM_PTM"));

  const certApi = readWorkspaceFile("app/api/student/certificates/route.ts");
  assert.ok(certApi.includes("requireAuth"));
  assert.ok(certApi.includes("authorizeStudentOrParentAccess"));
  assert.ok(certApi.includes("assertStudentPasswordChanged"));
  assert.ok(certApi.includes("issuedCertificate"));
  assert.ok(certApi.includes("certificateApplication"));
});

test("Report cards and results APIs use DB GradingScale, SchoolPolicy, real attendance, and audit logs", () => {
  const reportCardsRoute = readWorkspaceFile("app/api/admin/academics/report-cards/route.ts");
  assert.ok(reportCardsRoute.includes("db.gradingScale.findMany"));
  assert.ok(reportCardsRoute.includes("db.schoolPolicy.findFirst"));
  assert.ok(reportCardsRoute.includes("showRankOnReportCard"));
  assert.ok(reportCardsRoute.includes("calculateAttendance"));
  assert.equal(reportCardsRoute.includes("workingDays: 90"), false);
  assert.equal(reportCardsRoute.includes("subjects.slice(0, 5)"), false);

  const sectionResults = readWorkspaceFile("lib/services/section-results.service.ts");
  assert.ok(sectionResults.includes("showRankOnReportCard"));
  assert.ok(sectionResults.includes("resolveGradeFromScales"));

  const resultsRoute = readWorkspaceFile("app/api/admin/results/route.ts");
  assert.ok(resultsRoute.includes("marksAuditLog"));
  assert.ok(resultsRoute.includes("resultAuditLog"));
  assert.ok(resultsRoute.includes("auditLogs: normalizedAudits"));
});

test("Sidebar includes Parent & Student Phase 4 routes and hides college-only items in SCHOOL mode", () => {
  const sidebar = readWorkspaceFile("components/layout/Sidebar.tsx");
  assert.ok(sidebar.includes("/parent/homework"));
  assert.ok(sidebar.includes("/parent/study-materials"));
  assert.ok(sidebar.includes("/parent/examinations"));
  assert.ok(sidebar.includes("/parent/notices"));
  assert.ok(sidebar.includes("/student/certificates"));
  assert.ok(sidebar.includes("isSchoolMode"));
  assert.ok(sidebar.includes("collegeOnly"));
});
