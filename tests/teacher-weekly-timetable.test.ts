import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"
import {
  DAYS_OF_WEEK,
  buildClassSectionSummary,
  buildWeeklyPeriodRows,
  filterTeachingSlots,
  formatWeekRangeLabel,
  getDateForWeekday,
  getSlotLocationInfo,
  getWeekStartMonday,
  isoDateString,
  shiftDaySelection,
  shiftWeekDate,
} from "../lib/teacher/timetable-view"
import type {
  SubjectAllocation,
  TeacherTimetablePeriod,
  TimetableSlot,
} from "../types/teacher"

const ROOT = process.cwd()

test("buildWeeklyPeriodRows excludes Short Break without shifting teaching period numbers or timings", () => {
  const configuredPeriods: TeacherTimetablePeriod[] = [
    { periodNumber: 1, name: "Period 1", startTime: "09:00", endTime: "09:45", isBreak: false, type: "teaching" },
    { periodNumber: 2, name: "Period 2", startTime: "09:45", endTime: "10:30", isBreak: false, type: "teaching" },
    { periodNumber: 3, name: "Short Break", startTime: "10:30", endTime: "10:45", isBreak: true, type: "break" },
    { periodNumber: 4, name: "Period 3", startTime: "10:45", endTime: "11:30", isBreak: false, type: "teaching" },
    { periodNumber: 5, name: "Computer Lab", startTime: "11:30", endTime: "12:15", isBreak: false, type: "lab" },
  ]

  const slots: TimetableSlot[] = [
    {
      id: "s-1",
      institutionId: "inst-1",
      academicYearId: "ay-1",
      teacherId: "t-1",
      day: "Monday",
      period: 4,
      startTime: "10:45",
      endTime: "11:30",
      subject: "Mathematics",
      subjectCode: "MATH101",
      classId: "c-1",
      className: "1st PUC",
      sectionId: "sec-1",
      section: "A",
      room: "Room 204",
      isSubstituted: false,
    },
  ]

  const rows = buildWeeklyPeriodRows(configuredPeriods, slots)
  assert.equal(rows.length, 4)
  assert.deepEqual(
    rows.map((r) => ({ periodNumber: r.periodNumber, name: r.name, startTime: r.startTime, endTime: r.endTime })),
    [
      { periodNumber: 1, name: "Period 1", startTime: "09:00", endTime: "09:45" },
      { periodNumber: 2, name: "Period 2", startTime: "09:45", endTime: "10:30" },
      { periodNumber: 4, name: "Period 3", startTime: "10:45", endTime: "11:30" },
      { periodNumber: 5, name: "Computer Lab", startTime: "11:30", endTime: "12:15" },
    ]
  )
  assert.equal(rows.some((r) => /break/i.test(r.name)), false)
})

test("filterTeachingSlots removes break entries while retaining teaching and lab slots", () => {
  const slots: TimetableSlot[] = [
    {
      id: "slot-teach",
      institutionId: "inst-1",
      academicYearId: "ay-1",
      teacherId: "t-1",
      day: "Tuesday",
      period: 1,
      startTime: "09:00",
      endTime: "09:45",
      subject: "Physics",
      classId: "c-1",
      className: "Class 11",
      sectionId: "sec-1",
      section: "B",
      room: "102",
      isSubstituted: false,
    },
    {
      id: "slot-break",
      institutionId: "inst-1",
      academicYearId: "ay-1",
      teacherId: "t-1",
      day: "Tuesday",
      period: 2,
      startTime: "10:30",
      endTime: "10:45",
      subject: "Short Break",
      periodName: "Short Break",
      periodType: "break",
      isBreak: true,
      classId: "c-1",
      className: "Class 11",
      sectionId: "sec-1",
      section: "B",
      room: "",
      isSubstituted: false,
    },
  ]

  const filtered = filterTeachingSlots(slots)
  assert.equal(filtered.length, 1)
  assert.equal(filtered[0].id, "slot-teach")
})

test("getSlotLocationInfo returns actual room/lab details without fabricating missing rooms", () => {
  assert.deepEqual(
    getSlotLocationInfo({ room: "101", isLab: false, subject: "English" }),
    { roomLabel: "Room 101", isLab: false }
  )
  assert.deepEqual(
    getSlotLocationInfo({ room: "Chemistry Lab - B2", isLab: true, periodType: "lab", subject: "Chemistry" }),
    { roomLabel: "Chemistry Lab - B2", isLab: true }
  )
  assert.deepEqual(
    getSlotLocationInfo({ room: "", isLab: false, subject: "History" }),
    { roomLabel: null, isLab: false }
  )
})

test("buildClassSectionSummary derives institution-real class sections from allocations or slots", () => {
  const allocations: SubjectAllocation[] = [
    {
      id: "a1",
      institutionId: "inst-1",
      academicYearId: "ay-1",
      teacherId: "t-1",
      subjectId: "s1",
      subjectCode: "CS101",
      subjectName: "Computer Science",
      classId: "c1",
      className: "1st PUC",
      sectionId: "sec1",
      section: "A",
      weeklyPeriods: 5,
      weeklyHours: 4,
      syllabusCompletionPercent: 50,
    },
    {
      id: "a2",
      institutionId: "inst-1",
      academicYearId: "ay-1",
      teacherId: "t-1",
      subjectId: "s2",
      subjectCode: "CS102",
      subjectName: "Data Structures",
      classId: "c2",
      className: "2nd PUC",
      sectionId: "sec2",
      section: "B",
      weeklyPeriods: 4,
      weeklyHours: 3,
      syllabusCompletionPercent: 60,
    },
  ]

  assert.equal(buildClassSectionSummary(allocations, []), "1st PUC-A, 2nd PUC-B")
  assert.equal(buildClassSectionSummary([], []), null)
})

test("week and daily navigation keep weekStart and selectedDay consistent across boundaries", () => {
  assert.equal(DAYS_OF_WEEK.length, 7)
  const mon = getWeekStartMonday(new Date(2026, 11, 16)) // Dec 16, 2026 (Wed) -> Mon Dec 14
  assert.equal(isoDateString(mon), "2026-12-14")
  assert.equal(formatWeekRangeLabel(mon), "14–20 Dec 2026")
  assert.equal(isoDateString(getDateForWeekday(mon, "Sunday")), "2026-12-20")

  const nextWeek = shiftWeekDate(mon, 1)
  assert.equal(isoDateString(nextWeek), "2026-12-21")

  const wrapForward = shiftDaySelection(mon, "Sunday", 1)
  assert.equal(wrapForward.selectedDay, "Monday")
  assert.equal(isoDateString(wrapForward.weekStart), "2026-12-21")

  const wrapBackward = shiftDaySelection(mon, "Monday", -1)
  assert.equal(wrapBackward.selectedDay, "Sunday")
  assert.equal(isoDateString(wrapBackward.weekStart), "2026-12-07")
})

test("Weekly Class Timetable UI removes Short Break & coffee icon while preserving period configuration", () => {
  const clientSource = fs.readFileSync(
    path.join(ROOT, "app/campus/[slug]/teacher/timetable/timetable-client.tsx"),
    "utf8"
  )
  assert.match(clientSource, /Weekly Class Timetable/)
  assert.match(clientSource, /Daily View/)
  assert.match(clientSource, /Weekly View/)
  assert.match(clientSource, /Previous week/)
  assert.match(clientSource, /Next week/)
  assert.match(clientSource, /Today/)
  assert.match(clientSource, /Print/)
  assert.match(clientSource, /Download PDF/)
  assert.equal(/\bCoffee\b/.test(clientSource), false)
  assert.equal(/print-break/.test(clientSource), false)
  assert.equal(/Short Break/i.test(clientSource), false)

  // Shared admin bell-schedule break handling remains untouched
  const periodScheduleSource = fs.readFileSync(
    path.join(ROOT, "lib/timetable/period-schedule.ts"),
    "utf8"
  )
  assert.match(periodScheduleSource, /PeriodKind = "Teaching" \| "Break" \| "Assembly" \| "Lab"/)
})
