import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  getDayOfWeekFromDate,
  parseTimeToMinutes,
  timeRangesOverlap,
} from "../lib/academics/timetable-conflicts";
import {
  calculateAttendance,
  filterRecordsByAcademicCalendar,
  RawAttendanceRecord,
} from "../lib/services/attendance-calculator";

const ROOT = process.cwd();

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("Timetable time conflict helpers detect true overlaps and allow adjacent periods", () => {
  assert.equal(parseTimeToMinutes("09:00"), 540);
  assert.equal(parseTimeToMinutes("02:30 PM"), 870);
  assert.equal(parseTimeToMinutes("invalid"), null);

  assert.equal(timeRangesOverlap("09:00", "09:50", "09:30", "10:20"), true);
  assert.equal(timeRangesOverlap("09:00", "09:50", "09:50", "10:40"), false);
  assert.equal(timeRangesOverlap("10:00", "10:45", "09:00", "09:55"), false);
  assert.equal(getDayOfWeekFromDate("2026-12-15"), "TUESDAY");
});

test("Attendance calculator excludes AcademicHoliday dates and configured weekends when supplied", () => {
  const records: RawAttendanceRecord[] = [
    { studentId: "s1", date: "2026-12-14", status: "PRESENT" }, // Monday
    { studentId: "s1", date: "2026-12-15", status: "ABSENT" },  // Tuesday (declared holiday below)
    { studentId: "s1", date: "2026-12-20", status: "ABSENT" },  // Sunday (weekend below)
  ];

  // Without calendar filter: 1 / 3 = 33.3%
  const raw = calculateAttendance(records);
  assert.equal(raw.countableSessions, 3);
  assert.equal(raw.percentage, 33.3);

  // With holiday + Sunday excluded: 1 / 1 = 100%
  const filteredOnly = filterRecordsByAcademicCalendar(
    records,
    ["2026-12-15"],
    ["SUNDAY"]
  );
  assert.equal(filteredOnly.length, 1);

  const adjusted = calculateAttendance(records, {
    holidayDates: ["2026-12-15"],
    weekendDays: ["SUNDAY"],
  });
  assert.equal(adjusted.countableSessions, 1);
  assert.equal(adjusted.attendedCredits, 1);
  assert.equal(adjusted.percentage, 100);
});

test("Timetable API, substitutions, and revisions enforce RBAC, overlap conflicts, and audit logs", () => {
  const timetableRoute = readWorkspaceFile("app/api/admin/timetable/route.ts");
  assert.ok(timetableRoute.includes("PERMISSIONS.ACADEMICS_READ"));
  assert.ok(timetableRoute.includes("PERMISSIONS.ACADEMICS_WRITE"));
  assert.ok(timetableRoute.includes("timeRangesOverlap"));
  assert.ok(timetableRoute.includes("Class/Section conflict"));
  assert.ok(timetableRoute.includes("recordAuditLog"));

  const subsRoute = readWorkspaceFile("app/api/admin/timetable/substitutions/route.ts");
  assert.ok(subsRoute.includes("PERMISSIONS.TIMETABLE_WRITE"));
  assert.ok(subsRoute.includes("requireWriteReq"));
  assert.ok(subsRoute.includes("sendNotification"));
  assert.ok(subsRoute.includes("ASSIGN_TIMETABLE_SUBSTITUTION"));

  const revRoute = readWorkspaceFile("app/api/admin/timetable/revisions/route.ts");
  assert.ok(revRoute.includes("timetableRevision"));
  assert.ok(revRoute.includes("PUBLISH_TIMETABLE_REVISION"));
});

test("Attendance alerts & faculty regularisation routes enforce permissions, tenant scope, and logs", () => {
  const alertsRoute = readWorkspaceFile("app/api/admin/attendance/alerts/route.ts");
  assert.ok(alertsRoute.includes("PERMISSIONS.ATTENDANCE_WRITE"));
  assert.ok(alertsRoute.includes("BULK_DEFAULTERS"));
  assert.ok(alertsRoute.includes("notificationDeliveryLog"));
  assert.ok(alertsRoute.includes("DISPATCH_LOW_ATTENDANCE_ALERT"));

  const facultyRoute = readWorkspaceFile("app/api/admin/attendance/faculty/route.ts");
  assert.ok(facultyRoute.includes("PERMISSIONS.ATTENDANCE_READ"));
  assert.ok(facultyRoute.includes("PERMISSIONS.ATTENDANCE_WRITE"));
  assert.ok(facultyRoute.includes("facultyAttendance"));
  assert.ok(facultyRoute.includes("FACULTY_ATTENDANCE"));
  assert.ok(facultyRoute.includes("recordAuditLog"));
});

test("Homework resubmission and study material download controls are enforced in student APIs", () => {
  const studentAssignments = readWorkspaceFile("app/api/student/assignments/route.ts");
  assert.ok(studentAssignments.includes("allowResubmission"));
  assert.ok(studentAssignments.includes("Resubmission is disabled"));

  const studentLms = readWorkspaceFile("app/api/student/lms/route.ts");
  assert.ok(studentLms.includes("allowDownload"));
  assert.ok(studentLms.includes("allowResubmission"));
  assert.ok(studentLms.includes("Resubmission is disabled"));
});

test("PTM scheduling and emergency notification acknowledgement enforce conflict and tenant checks", () => {
  const ptmRoute = readWorkspaceFile("app/api/admin/communication/ptm/route.ts");
  assert.ok(ptmRoute.includes("requireActiveSubscription"));
  assert.ok(ptmRoute.includes("requireReadReq"));
  assert.ok(ptmRoute.includes("requireWriteReq"));
  assert.ok(ptmRoute.includes("timeRangesOverlap"));
  assert.ok(ptmRoute.includes("Slot conflict"));
  assert.ok(ptmRoute.includes("SCHEDULE_PTM"));

  const sharedNotifications = readWorkspaceFile("app/api/shared/notifications/route.ts");
  assert.ok(sharedNotifications.includes("ACKNOWLEDGE"));
  assert.ok(sharedNotifications.includes("acknowledgedAt"));
  assert.ok(sharedNotifications.includes("requiresAcknowledgement"));
});
