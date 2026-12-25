import assert from "node:assert/strict"
import fs from "node:fs"
import Module from "node:module"
import path from "node:path"
import test from "node:test"
import { NextRequest } from "next/server"
import {
  DAYS_OF_WEEK,
  buildAdminTeachingPeriodRows,
  buildClassSectionSummary,
  buildWeeklyPeriodRows,
  filterTeachingSlots,
  formatWeekRangeLabel,
  getDateForWeekday,
  getPrimarySubjectLabel,
  getSlotLocationInfo,
  getWeekStartMonday,
  isoDateString,
  resolveAdminSlotPeriodNumber,
  resolveDayHolidayInfo,
  shiftDaySelection,
  shiftWeekDate,
} from "../lib/teacher/timetable-view"
import {
  buildWeeklyTimetablePdfBytes,
  buildWeeklyTimetablePrintHtml,
} from "../lib/timetable/pdf-export"
import { initialPeriodConfigs } from "../lib/defaults/institution-defaults"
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
  const mon = getWeekStartMonday(new Date(2026, 11, 16))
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

test("Multi-institution holiday resolution respects each institution's weekend and academic holiday config", () => {
  const weekMon = new Date(2026, 11, 14) // Mon Dec 14, 2026
  const satDate = getDateForWeekday(weekMon, "Saturday") // 2026-12-19
  const sunDate = getDateForWeekday(weekMon, "Sunday") // 2026-12-20
  const wedDate = getDateForWeekday(weekMon, "Wednesday") // 2026-12-16

  // Institution A: 5-day week (Sat + Sun off)
  const instACalendar = {
    workingDays: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"],
    weekendDays: ["SATURDAY", "SUNDAY"],
    holidayDates: [],
  }
  assert.equal(resolveDayHolidayInfo("Saturday", satDate, instACalendar).isHoliday, true)
  assert.equal(resolveDayHolidayInfo("Sunday", sunDate, instACalendar).isHoliday, true)
  assert.equal(resolveDayHolidayInfo("Wednesday", wedDate, instACalendar).isHoliday, false)

  // Institution B: 6-day week (Saturday working, Sunday off) + one mid-week holiday
  const instBCalendar = {
    workingDays: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"],
    weekendDays: ["SUNDAY"],
    holidayDates: ["2026-12-16"],
    holidayTitlesByDate: { "2026-12-16": "Annual Foundation Day" },
  }
  assert.equal(resolveDayHolidayInfo("Saturday", satDate, instBCalendar).isHoliday, false)
  assert.equal(resolveDayHolidayInfo("Sunday", sunDate, instBCalendar).isHoliday, true)
  const wedHol = resolveDayHolidayInfo("Wednesday", wedDate, instBCalendar)
  assert.equal(wedHol.isHoliday, true)
  assert.equal(wedHol.label, "Annual Foundation Day")
})

test("Shared Print HTML and PDF export omit Short Break, include real classes, and show HOLIDAY on configured days", () => {
  const weekMon = new Date(2026, 11, 14)
  const periodRows = [
    { periodNumber: 1, name: "Period 1", startTime: "08:30", endTime: "09:15", isBreak: false },
    { periodNumber: 2, name: "Short Break", startTime: "09:15", endTime: "09:30", isBreak: true },
    { periodNumber: 3, name: "Period 2", startTime: "09:30", endTime: "10:15", isBreak: false },
  ]
  const entries = [
    {
      id: "e1",
      day: "Monday" as const,
      periodNumber: 1,
      subjectName: "Mathematics",
      subjectCode: "MATH10",
      secondaryLine: "Dr. Meera",
      room: "101",
      isLab: false,
    },
    {
      id: "e2",
      day: "Saturday" as const,
      periodNumber: 1,
      subjectName: "Special Coding Workshop",
      subjectCode: "CSW10",
      secondaryLine: "Prof. Kiran",
      room: "Computer Lab 2",
      isLab: true,
    },
  ]

  // Institution A (Sat + Sun holiday): Saturday workshop is masked by HOLIDAY in display
  const instAOptions = {
    heading: "Weekly Class Timetable",
    subtitle: "Class 10 — Section A · Academic Year: 2026-27",
    weekStart: weekMon,
    periodRows,
    entries,
    calendarConfig: {
      workingDays: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY"],
      weekendDays: ["SATURDAY", "SUNDAY"],
      holidayDates: [],
    },
  }
  const htmlA = buildWeeklyTimetablePrintHtml(instAOptions)
  assert.match(htmlA, /Weekly Class Timetable/)
  assert.match(htmlA, /MATH10/)
  assert.equal(/Mathematics/.test(htmlA), false)
  assert.match(htmlA, /HOLIDAY/)
  assert.equal(/Short Break/i.test(htmlA), false)
  assert.equal(/CSW10/.test(htmlA), false)

  const pdfTextA = Buffer.from(buildWeeklyTimetablePdfBytes(instAOptions)).toString("latin1")
  assert.ok(pdfTextA.startsWith("%PDF-1.4"))
  assert.match(pdfTextA, /Weekly Class Timetable/)
  assert.match(pdfTextA, /MATH10/)
  assert.match(pdfTextA, /HOLIDAY/)
  assert.equal(/Short Break/i.test(pdfTextA), false)

  // Institution B (Saturday working, Sunday holiday): Saturday class appears cleanly without duplicating name + code
  const htmlB = buildWeeklyTimetablePrintHtml({
    ...instAOptions,
    calendarConfig: {
      workingDays: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"],
      weekendDays: ["SUNDAY"],
      holidayDates: [],
    },
  })
  assert.match(htmlB, /CSW10/)
  assert.equal(/Special Coding Workshop/.test(htmlB), false)
  assert.match(htmlB, /Computer Lab 2/)
  assert.equal(/Lab\b/.test(htmlB.replace("Computer Lab 2", "")), false)
})

test("Admin & Teacher Weekly Class Timetable views remove Short Break & preserve Faculty Workload and PeriodConfig", () => {
  const adminPageSource = fs.readFileSync(
    path.join(ROOT, "app/admin/timetable/page.tsx"),
    "utf8"
  )
  const adminViewSource = fs.readFileSync(
    path.join(ROOT, "components/admin/AdminWeeklyTimetableView.tsx"),
    "utf8"
  )
  const teacherClientSource = fs.readFileSync(
    path.join(ROOT, "app/campus/[slug]/teacher/timetable/timetable-client.tsx"),
    "utf8"
  )
  const periodScheduleSource = fs.readFileSync(
    path.join(ROOT, "lib/timetable/period-schedule.ts"),
    "utf8"
  )

  // Admin page uses AdminWeeklyTimetableView while preserving Faculty Workload & Schedule modals
  assert.match(adminPageSource, /AdminWeeklyTimetableView/)
  assert.match(adminPageSource, /Faculty Workload/)
  assert.match(adminPageSource, /Faculty Schedule:/)

  for (const source of [adminViewSource, teacherClientSource]) {
    assert.match(source, /Weekly Class Timetable/)
    assert.match(source, /Daily View/)
    assert.match(source, /Weekly View/)
    assert.match(source, /Previous week/)
    assert.match(source, /Next week/)
    assert.match(source, /Today/)
    assert.match(source, /Print/)
    assert.match(source, /Download PDF/)
    assert.match(source, /HOLIDAY/)
    assert.equal(/\bCoffee\b/.test(source), false)
    assert.equal(/print-break/.test(source), false)
    assert.equal(/Short Break/i.test(source), false)
  }

  // Underlying database bell-schedule break support remains intact
  assert.match(periodScheduleSource, /PeriodKind = "Teaching" \| "Break" \| "Assembly" \| "Lab"/)
})

test("GET /api/admin/timetable scopes calendarConfig strictly to authenticated institution", async () => {
  const originalLoad = Reflect.get(Module, "_load")
  let activeInst = "11111111-1111-4111-8111-111111111111"

  const policiesByInst: Record<string, string> = {
    "11111111-1111-4111-8111-111111111111": JSON.stringify([
      "MONDAY",
      "TUESDAY",
      "WEDNESDAY",
      "THURSDAY",
      "FRIDAY",
    ]),
    "22222222-2222-4222-8222-222222222222": JSON.stringify([
      "MONDAY",
      "TUESDAY",
      "WEDNESDAY",
      "THURSDAY",
      "FRIDAY",
      "SATURDAY",
      "SUNDAY",
    ]),
  }

  const mockDb = {
    timetableSlot: {
      findMany: async () => [],
      count: async () => 0,
    },
    academicHoliday: {
      findMany: async () => [],
    },
    schoolPolicy: {
      findMany: async ({ where }: any) => {
        const w = policiesByInst[where.institutionId]
        return w ? [{ divisionId: null, workingDaysJson: w }] : []
      },
    },
  }

  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {}
    if (request === "@/lib/db") return { __esModule: true, default: mockDb }
    if (request === "@/lib/security/division-context") {
      return {
        resolveAuthorizedDivisionFilter: async () => ({
          context: { institutionId: activeInst, institutionType: "SCHOOL" },
          divisionId: null,
        }),
      }
    }
    if (request === "@/lib/security/support-access") {
      return { requireReadReq: async () => {}, requireWriteReq: async () => {} }
    }
    return Reflect.apply(originalLoad, this, [request, ...args])
  })

  try {
    const routePath = require.resolve("../app/api/admin/timetable/route")
    delete require.cache[routePath]
    const calPath = require.resolve("../lib/services/attendance-calendar-context")
    delete require.cache[calPath]
    const { GET } = await import("../app/api/admin/timetable/route?tenant=" + Date.now())

    const resA = await GET(new NextRequest("http://localhost:3000/api/admin/timetable"))
    const jsonA = await resA.json()
    assert.equal(resA.status, 200)
    assert.equal(jsonA.institutionId, "11111111-1111-4111-8111-111111111111")
    assert.deepEqual(jsonA.calendarConfig.weekendDays, ["SUNDAY", "SATURDAY"])

    activeInst = "22222222-2222-4222-8222-222222222222"
    const resB = await GET(new NextRequest("http://localhost:3000/api/admin/timetable"))
    const jsonB = await resB.json()
    assert.equal(resB.status, 200)
    assert.equal(jsonB.institutionId, "22222222-2222-4222-8222-222222222222")
    assert.deepEqual(jsonB.calendarConfig.weekendDays, [])
  } finally {
    Reflect.set(Module, "_load", originalLoad)
    delete require.cache[require.resolve("../app/api/admin/timetable/route")]
    delete require.cache[require.resolve("../lib/services/attendance-calendar-context")]
  }
})

test("getPrimarySubjectLabel prefers DB subjectCode, falls back to subjectName, and surfaces same-cell conflicts", () => {
  assert.equal(getPrimarySubjectLabel("PHY-1PUC", "Physics"), "PHY-1PUC")
  assert.equal(getPrimarySubjectLabel("MAT-1PUC", "Mathematics"), "MAT-1PUC")
  assert.equal(getPrimarySubjectLabel("", "Physics"), "Physics")
  assert.equal(getPrimarySubjectLabel(null, "Chemistry"), "Chemistry")

  const html = buildWeeklyTimetablePrintHtml({
    heading: "Weekly Class Timetable",
    subtitle: "1st PUC — Section A",
    weekStart: new Date(2026, 11, 14),
    periodRows: [
      { periodNumber: 1, name: "Period 1", startTime: "09:00", endTime: "09:45", isBreak: false },
    ],
    entries: [
      {
        id: "dup-1",
        day: "Monday",
        periodNumber: 1,
        subjectName: "Physics",
        subjectCode: "PHY-1PUC",
        secondaryLine: "Dr. Rao",
        room: "",
      },
      {
        id: "dup-2",
        day: "Monday",
        periodNumber: 1,
        subjectName: "Mathematics",
        subjectCode: "",
        secondaryLine: "Prof. Nair",
        room: "101",
      },
    ],
  })

  assert.match(html, /Conflict \(2\)/)
  assert.match(html, /PHY-1PUC/)
  assert.equal(/Physics/.test(html), false)
  assert.match(html, /Mathematics/)
})

test("resolveAdminSlotPeriodNumber maps legacy sessions to the greatest overlapping teaching period", () => {
  const makeSlot = (
    id: string,
    dayOfWeek: "Monday" | "Saturday",
    startTime: string,
    endTime: string,
    subjectCode: string,
    periodNumber = 0,
    periodConfigId = ""
  ) => ({
    id,
    academicYearId: "ay-1",
    academicYearName: "2026-27",
    termId: "term-1",
    termName: "Term 1",
    courseId: "course-1",
    courseName: "Science",
    classId: "class-1",
    className: "1st PUC",
    sectionId: "sec-1",
    sectionName: "Section A",
    dayOfWeek,
    periodNumber,
    periodConfigId,
    startTime,
    endTime,
    subjectId: `sub-${id}`,
    subjectCode,
    subjectName: subjectCode,
    subjectType: "Core Theory" as const,
    teacherId: "t-1",
    teacherName: "Faculty",
    roomNumber: "",
    createdAt: "",
  })

  const institutionSlots = [
    makeSlot("physics", "Monday", "09:00", "09:45", "PHY-1PUC"),
    makeSlot("saturday-chemistry", "Saturday", "10:00", "10:45", "CHM-1PUC"),
    makeSlot("chemistry", "Monday", "11:00", "11:45", "CHM-1PUC"),
    makeSlot("mathematics", "Monday", "12:00", "12:45", "MAT-1PUC"),
  ]

  const teachingRows = buildAdminTeachingPeriodRows(initialPeriodConfigs, institutionSlots)
  assert.deepEqual(teachingRows.map((row) => row.periodNumber), [1, 2, 3, 4, 5, 6, 7])
  assert.equal(resolveAdminSlotPeriodNumber(institutionSlots[0], teachingRows), 1, "Physics 09:00–09:45 maps to P1")
  assert.equal(resolveAdminSlotPeriodNumber(institutionSlots[1], teachingRows), 2, "Saturday Chemistry 10:00–10:45 maps to P2")
  assert.equal(resolveAdminSlotPeriodNumber(institutionSlots[2], teachingRows), 3, "Chemistry 11:00–11:45 maps to P3")
  assert.equal(resolveAdminSlotPeriodNumber(institutionSlots[3], teachingRows), 4, "Mathematics 12:00–12:45 maps to P4")
})

test("resolveAdminSlotPeriodNumber uses the saved period number only without usable times", () => {
  const teachingRows = buildAdminTeachingPeriodRows(initialPeriodConfigs, [])
  const slot = {
    periodConfigId: "",
    periodNumber: 4,
    startTime: "",
    endTime: "invalid",
  }
  assert.equal(resolveAdminSlotPeriodNumber(slot, teachingRows), 4)
  assert.equal(resolveAdminSlotPeriodNumber({ ...slot, periodNumber: 99 }, teachingRows), 0)
})

test("resolveAdminSlotPeriodNumber never matches a break row or assigns a break-only session to a teaching row", () => {
  const rows = buildAdminTeachingPeriodRows(initialPeriodConfigs, [])
  const breakRow = {
    periodNumber: 0,
    name: "Lunch Break",
    startTime: "12:40",
    endTime: "13:30",
    isBreak: true,
    sourceConfig: initialPeriodConfigs.find((period) => period.isBreak),
  }
  const withBreak = [...rows, breakRow]
  assert.equal(
    resolveAdminSlotPeriodNumber(
      { periodConfigId: breakRow.sourceConfig?.id || "", periodNumber: 0, startTime: "12:40", endTime: "13:30" },
      withBreak
    ),
    0
  )
  assert.equal(
    resolveAdminSlotPeriodNumber(
      { periodConfigId: "", periodNumber: 4, startTime: "12:40", endTime: "13:30" },
      withBreak
    ),
    0
  )
})

test("Admin timetable page enforces strict classId/sectionId isolation without courseId bleed", () => {
  const adminPageSource = fs.readFileSync(
    path.join(ROOT, "app/admin/timetable/page.tsx"),
    "utf8"
  )
  const adminViewSource = fs.readFileSync(
    path.join(ROOT, "components/admin/AdminWeeklyTimetableView.tsx"),
    "utf8"
  )

  assert.equal(/activeClass\?\.courseId && slot\.courseId === activeClass\.courseId/.test(adminPageSource), false)
  assert.match(adminPageSource, /slot\.classId === effectiveClassId/)
  assert.match(adminViewSource, /Conflict \(\{cellSlots\.length\}\)/)
})
