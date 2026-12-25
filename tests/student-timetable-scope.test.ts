import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  buildStudentTimetablePeriodRows,
  buildStudentTimetableSlotWhere,
  hasUsableStudentTimetableData,
  resolveStudentTimetablePeriod,
  selectStudentTimetableData,
  type StudentTimetablePeriodConfig,
} from "../lib/student/timetable-view";
import {
  buildStudentTimetableSubstitutionIndex,
  getStudentTimetableWeekDates,
  resolveStudentTimetableSubstitution,
  type StudentTimetableSubstitutionRecord,
} from "../lib/student/timetable-substitution";

const ROOT = process.cwd();

function approvedBellSchedule(): StudentTimetablePeriodConfig[] {
  return [
    { id: "p1", periodNumber: 1, label: "P1", startTime: "09:00", endTime: "09:50", type: "TEACHING", isActive: true },
    { id: "p2", periodNumber: 2, label: "P2", startTime: "09:50", endTime: "10:40", type: "TEACHING", isActive: true },
    { id: "break-am", periodNumber: 3, label: "Break 1", startTime: "10:40", endTime: "11:00", type: "BREAK", isBreak: true, isActive: true },
    { id: "p3", periodNumber: 4, label: "Period 3", startTime: "11:00", endTime: "11:50", type: "TEACHING", isActive: true },
    { id: "p4", periodNumber: 5, label: "Period 4", startTime: "11:50", endTime: "12:40", type: "TEACHING", isActive: true },
    { id: "lunch", periodNumber: 6, label: "Lunch", startTime: "12:40", endTime: "13:30", type: "BREAK", isBreak: true, isActive: true },
    { id: "p5", periodNumber: 7, label: "Period 5", startTime: "13:30", endTime: "14:20", type: "TEACHING", isActive: true },
    { id: "p6", periodNumber: 8, label: "Period 6", startTime: "14:20", endTime: "15:10", type: "TEACHING", isActive: true },
    { id: "p7", periodNumber: 9, label: "Period 7", startTime: "15:10", endTime: "16:00", type: "TEACHING", isActive: true },
  ];
}

test("Student timetable query is scoped to institution, academic year, course, semester, and section", () => {
  const where = buildStudentTimetableSlotWhere({
    institutionId: "inst-1",
    academicYearId: "ay-2026-27",
    courseId: "course-pcmb1",
    semester: 1,
    sectionId: "section-a",
    section: "Section A",
  });

  assert.equal(where.institutionId, "inst-1");
  assert.equal(where.academicYearId, "ay-2026-27");
  assert.equal(where.courseId, "course-pcmb1");
  assert.equal(where.semester, 1);
  assert.deepEqual(where.OR, [
    { sectionId: "section-a" },
    { sectionId: null, section: "Section A" },
    { sectionId: null, section: "A" },
  ]);

  const apiRoute = fs.readFileSync(path.join(ROOT, "app/api/student/timetable/route.ts"), "utf8");
  assert.match(apiRoute, /where: slotWhere/);
  assert.match(apiRoute, /academicYearId: student\.currentAcademicYearId/);
  assert.match(apiRoute, /courseId: student\.currentCourseId/);
});

test("the Student API scope cannot match another academic year or course", () => {
  const where = buildStudentTimetableSlotWhere({
    institutionId: "inst-1",
    academicYearId: "ay-2026-27",
    courseId: "course-pcmb1",
    semester: 1,
    sectionId: "section-a",
    section: "A",
  });
  const rows = [
    { institutionId: "inst-1", academicYearId: "ay-2026-27", courseId: "course-pcmb1", semester: 1, sectionId: "section-a", section: "A" },
    { institutionId: "inst-1", academicYearId: "ay-2025-26", courseId: "course-pcmb1", semester: 1, sectionId: "section-a", section: "A" },
    { institutionId: "inst-1", academicYearId: "ay-2026-27", courseId: "course-other", semester: 1, sectionId: "section-a", section: "A" },
    { institutionId: "inst-1", academicYearId: "ay-2026-27", courseId: "course-pcmb1", semester: 1, sectionId: null, section: "A" },
  ];
  const matchesSection = (row: (typeof rows)[number]) =>
    where.OR.some((candidate) =>
      candidate.sectionId
        ? candidate.sectionId === row.sectionId
        : row.sectionId === null && "section" in candidate && candidate.section === row.section
    );
  const matched = rows.filter(
    (row) =>
      row.institutionId === where.institutionId &&
      row.academicYearId === where.academicYearId &&
      row.courseId === where.courseId &&
      row.semester === where.semester &&
      matchesSection(row)
  );

  assert.deepEqual(matched, [rows[0], rows[3]]);
});

test("Student teaching rows come from seven active PeriodConfig teaching periods and exclude breaks", () => {
  const rows = buildStudentTimetablePeriodRows([
    ...approvedBellSchedule(),
    { id: "inactive-p8", periodNumber: 8, label: "P8", startTime: "16:00", endTime: "16:50", type: "TEACHING", isActive: false },
  ]);
  assert.deepEqual(rows.map((row) => row.period), ["P1", "P2", "P3", "P4", "P5", "P6", "P7"]);
  assert.deepEqual(rows.map((row) => row.periodNumber), [1, 2, 4, 5, 7, 8, 9]);
  assert.deepEqual(
    rows.map((row) => [row.startTime, row.endTime]),
    [
      ["09:00", "09:50"],
      ["09:50", "10:40"],
      ["11:00", "11:50"],
      ["11:50", "12:40"],
      ["13:30", "14:20"],
      ["14:20", "15:10"],
      ["15:10", "16:00"],
    ]
  );
  assert.equal(rows.some((row) => /break|lunch/i.test(row.label)), false);
});

test("legacy sessions without periodConfigId map by exact time or greatest positive overlap", () => {
  const rows = buildStudentTimetablePeriodRows(approvedBellSchedule());
  const map = (startTime: string, endTime: string) =>
    resolveStudentTimetablePeriod({ periodConfigId: null, startTime, endTime }, rows)?.period;

  assert.equal(map("11:00", "11:45"), "P3");
  assert.equal(map("12:00", "12:45"), "P4");
  assert.equal(map("09:00", "09:45"), "P1");
  assert.equal(map("10:00", "10:45"), "P2");
});

test("periodConfigId takes precedence and unmatched sessions do not default to P1", () => {
  const rows = buildStudentTimetablePeriodRows(approvedBellSchedule());
  assert.equal(
    resolveStudentTimetablePeriod({ periodConfigId: "p4", startTime: "09:00", endTime: "09:45" }, rows)?.period,
    "P4"
  );
  assert.equal(resolveStudentTimetablePeriod({ periodConfigId: null, startTime: "17:00", endTime: "17:45" }, rows), null);
  assert.equal(resolveStudentTimetablePeriod({ periodConfigId: null, startTime: "", endTime: "" }, rows), null);
});

test("demo selection is exclusive and live Bell Schedule data prevents demo periods", () => {
  const liveData = {
    weeklySchedule: { MONDAY: [{ id: "live-1", subjectCode: "CHM-1PUC" }] },
    periodConfigs: approvedBellSchedule(),
  };
  const demoData = {
    weeklySchedule: { MONDAY: [{ id: "demo-1", subjectCode: "CHEM101" }] },
    periodConfigs: [],
  };
  const selectedLive = selectStudentTimetableData(liveData, demoData, hasUsableStudentTimetableData);
  assert.equal(selectedLive.data, liveData);
  assert.equal(selectedLive.isDemo, false);
  assert.deepEqual(selectedLive.data.weeklySchedule.MONDAY.map((slot) => slot.id), ["live-1"]);

  const selectedDemo = selectStudentTimetableData(null, demoData, hasUsableStudentTimetableData);
  assert.equal(selectedDemo.data, demoData);
  assert.equal(selectedDemo.isDemo, true);
  assert.equal(hasUsableStudentTimetableData({ weeklySchedule: {}, periodConfigs: approvedBellSchedule() }), true);
});

test("daily, weekly, print, and download views consume the same Bell Schedule period mapping", () => {
  const page = fs.readFileSync(path.join(ROOT, "app/student/timetable/page.tsx"), "utf8");
  assert.match(page, /const periodRows = buildStudentTimetablePeriodRows/);
  assert.match(page, /resolveStudentTimetablePeriod\(s, periodRows\)/);
  assert.match(page, /isWeekly \?/);
  assert.match(page, /const currentDaySlots = \(timetableWeeklySchedule\?\.\[selectedDay\] \|\| \[\]\)/);
  assert.match(page, /currentDaySlots\.map/);
  assert.match(page, /function downloadWeeklyTimetablePdf\(\)[\s\S]*?createWeeklyTimetablePdf\(/);
  assert.match(page, /function downloadDailyTimetablePdf\(\)[\s\S]*?createDailyTimetablePdf\(/);
  assert.match(page, /function downloadDailyTimetablePdf\(\)[\s\S]*?slots: currentDaySlots/);
  assert.match(page, /function downloadDailyTimetablePdf\(\)[\s\S]*?resolvePeriodId: \(slot\) => resolveStudentTimetablePeriod\(slot, periodRows\)/);
  assert.match(page, /onClick=\{downloadWeeklyTimetablePdf\}/);
  assert.match(page, /onClick=\{downloadDailyTimetablePdf\}/);
  assert.match(page, /window\.print\(\)/);
});

function substitutionRecord(
  timetableSlotId: string,
  date: string,
  options: { status?: string; fullName?: string | null; name?: string | null; notes?: string } = {}
): StudentTimetableSubstitutionRecord {
  return {
    timetableSlotId,
    date,
    status: options.status || "ASSIGNED",
    notes: options.notes,
    substituteTeacher: {
      user: { fullName: options.fullName || null, name: options.name || null },
    },
  };
}

test("substitutions require the exact timetable slot ID and weekday date", () => {
  const index = buildStudentTimetableSubstitutionIndex([
    substitutionRecord("slot-monday", "2026-12-21", { fullName: "Substitute One" }),
  ]);

  assert.equal(resolveStudentTimetableSubstitution("slot-monday", "2026-12-21", index)?.substituteTeacherName, "Substitute One");
  assert.equal(resolveStudentTimetableSubstitution("slot-tuesday", "2026-12-21", index), null);
  assert.equal(resolveStudentTimetableSubstitution("slot-monday", "2026-12-22", index), null);
});

test("a substitution for one slot does not affect another slot with the same original teacher", () => {
  const index = buildStudentTimetableSubstitutionIndex([
    substitutionRecord("slot-a", "2026-12-21", { name: "Cover Teacher" }),
  ]);

  assert.equal(resolveStudentTimetableSubstitution("slot-a", "2026-12-21", index)?.substituteTeacherName, "Cover Teacher");
  assert.equal(resolveStudentTimetableSubstitution("slot-b", "2026-12-21", index), null);
});

test("a Monday substitution does not affect the same recurring slot on another date", () => {
  const index = buildStudentTimetableSubstitutionIndex([
    substitutionRecord("recurring-monday-slot", "2026-12-21", { fullName: "Monday Cover" }),
  ]);

  assert.equal(resolveStudentTimetableSubstitution("recurring-monday-slot", "2026-12-21", index)?.substituteTeacherName, "Monday Cover");
  assert.equal(resolveStudentTimetableSubstitution("recurring-monday-slot", "2026-12-28", index), null);
});

test("cancelled substitutions are ignored", () => {
  const index = buildStudentTimetableSubstitutionIndex([
    substitutionRecord("slot-cancelled", "2026-12-21", { status: "CANCELLED", fullName: "Cancelled Cover" }),
  ]);

  assert.equal(resolveStudentTimetableSubstitution("slot-cancelled", "2026-12-21", index), null);
});

test("the original teacher remains when no substitution matches the slot and date", () => {
  const index = buildStudentTimetableSubstitutionIndex([
    substitutionRecord("another-slot", "2026-12-21", { fullName: "Other Cover" }),
  ]);
  const originalTeacherName = "Original Teacher";
  const match = resolveStudentTimetableSubstitution("slot-without-substitution", "2026-12-21", index);

  assert.equal(match?.substituteTeacherName || originalTeacherName, originalTeacherName);
});

test("substitute display name is resolved through the Teacher/User relation", () => {
  const index = buildStudentTimetableSubstitutionIndex([
    substitutionRecord("slot-name", "2026-12-21", { fullName: "Full User Name", name: "Short User Name" }),
    substitutionRecord("slot-name-fallback", "2026-12-21", { name: "Short User Name" }),
  ]);

  assert.equal(resolveStudentTimetableSubstitution("slot-name", "2026-12-21", index)?.substituteTeacherName, "Full User Name");
  assert.equal(resolveStudentTimetableSubstitution("slot-name-fallback", "2026-12-21", index)?.substituteTeacherName, "Short User Name");
});

test("Student API loads non-cancelled substitutions with the substitute Teacher/User relation", () => {
  const apiRoute = fs.readFileSync(path.join(ROOT, "app/api/student/timetable/route.ts"), "utf8");
  assert.match(apiRoute, /db\.timetableSubstitution\.findMany\(/);
  assert.match(apiRoute, /institutionId: student\.institutionId,[\s\S]*?date: \{ gte: weekStart, lte: weekEnd \},[\s\S]*?status: \{ not: "CANCELLED" \}/);
  assert.match(apiRoute, /substituteTeacher:\s*\{\s*select:\s*\{\s*user: \{ select: \{ fullName: true, name: true \} \}/);
  assert.match(apiRoute, /resolveStudentTimetableSubstitution\(slot\.id, slotDate, substitutionBySlotDate\)/);
  assert.match(apiRoute, /getStudentTimetableWeekDates\(\)/);
  assert.match(apiRoute, /const dailySchedule = weeklySchedule\[todayDay\]/);
  assert.doesNotMatch(apiRoute, /new Date\(\)\.getDay\(\)/);
});

test("Student timetable week dates use the project reporting timezone across IST midnight", () => {
  const beforeMidnight = getStudentTimetableWeekDates(new Date("2026-12-20T18:29:59.999Z"));
  const afterMidnight = getStudentTimetableWeekDates(new Date("2026-12-20T18:30:00.000Z"));

  assert.equal(beforeMidnight.todayDate, "2026-12-20");
  assert.equal(beforeMidnight.todayDay, "SUNDAY");
  assert.equal(beforeMidnight.dateByDay.get("MONDAY"), "2026-12-14");
  assert.equal(beforeMidnight.dateByDay.get("SUNDAY"), "2026-12-20");
  assert.equal(afterMidnight.todayDate, "2026-12-21");
  assert.equal(afterMidnight.todayDay, "MONDAY");
  assert.equal(afterMidnight.dateByDay.get("MONDAY"), "2026-12-21");
  assert.equal(afterMidnight.dateByDay.get("SUNDAY"), "2026-12-27");
  assert.equal(afterMidnight.weekStart.toISOString(), "2026-12-21T00:00:00.000Z");
  assert.equal(afterMidnight.weekEnd.toISOString(), "2026-12-27T00:00:00.000Z");
});

test("Student timetable week boundaries roll over at IST Monday midnight", () => {
  const beforeMonday = getStudentTimetableWeekDates(new Date("2026-12-27T18:29:59.999Z"));
  const atMonday = getStudentTimetableWeekDates(new Date("2026-12-27T18:30:00.000Z"));

  assert.equal(beforeMonday.todayDay, "SUNDAY");
  assert.equal(beforeMonday.dateByDay.get("MONDAY"), "2026-12-21");
  assert.equal(beforeMonday.dateByDay.get("SUNDAY"), "2026-12-27");
  assert.equal(atMonday.todayDay, "MONDAY");
  assert.equal(atMonday.dateByDay.get("MONDAY"), "2026-12-28");
  assert.equal(atMonday.dateByDay.get("SUNDAY"), "2027-01-03");
  assert.equal(atMonday.weekStart.toISOString(), "2026-12-28T00:00:00.000Z");
  assert.equal(atMonday.weekEnd.toISOString(), "2027-01-03T00:00:00.000Z");
});
