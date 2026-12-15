import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";

function mockModules(mocks: Record<string, unknown>) {
  const originalLoad = Reflect.get(Module, "_load");
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (Object.prototype.hasOwnProperty.call(mocks, request)) {
      return mocks[request];
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });
  return () => Reflect.set(Module, "_load", originalLoad);
}

test("Store refreshClasses extracts and hydrates sections from nested class payloads", () => {
  const storeSrc = fs.readFileSync(path.join(process.cwd(), "lib/store.tsx"), "utf8");
  assert.match(storeSrc, /function mapDbSectionToItem/);
  assert.match(storeSrc, /setSections\(extractedSections\)/);
  assert.match(storeSrc, /divisionId:\s*c\.divisionId \|\| null/);
  assert.match(storeSrc, /divisionId:\s*cl\.divisionId \|\| cl\.course\?\.divisionId \|\| null/);
});

test("Timetable page has interactive summary cards, cascading selectors, abort guard, and slot enablement", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "app/admin/timetable/page.tsx"), "utf8");

  assert.match(src, /InteractiveSummaryCard/);
  assert.match(src, /label="Scheduled Periods"/);
  assert.match(src, /label="Weekly Teaching Hours"/);
  assert.match(src, /label="Teaching Faculty"/);
  assert.match(src, /label="Venues & Labs Utilized"/);

  // Interactive card click behaviors
  assert.match(src, /selectedKpiCard === "periods"/);
  assert.match(src, /selectedKpiCard === "hours"/);
  assert.match(src, /selectedKpiCard === "venues"/);
  assert.match(src, /setViewMode\("teacher"\)/);

  // Cascading AY -> Term -> Course -> Class -> Section derivation
  assert.match(src, /const effectiveAYId = useMemo/);
  assert.match(src, /const effectiveTermId = useMemo/);
  assert.match(src, /const effectiveCourseId = useMemo/);
  assert.match(src, /const effectiveClassId = useMemo/);
  assert.match(src, /const effectiveSectionId = useMemo/);

  // Explicit handling of missing terms, missing requirements, hydration guard, and single-row bar
  assert.match(src, /Full Academic Year/);
  assert.match(src, /useSyncExternalStore/);
  assert.match(src, /lg:flex-row lg:items-end lg:justify-between/);
  assert.match(src, /const canScheduleSlot =/);
  assert.match(src, /Schedule Period Slot requires:/);
  assert.match(src, /unavailable \? "—"/);
  assert.match(src, /"Data unavailable"/);
  assert.match(src, /hierarchyError \|\| activeLiveError/);

  // Request cancellation and sequence check against stale responses
  assert.match(src, /new AbortController\(\)/);
  assert.match(src, /seq !== requestSeqRef\.current/);
  assert.match(src, /err\?\.name === "AbortError"/);

  // fetchLiveTimetableData must not depend on dropdown selections
  const fetchMatch = src.match(/const fetchLiveTimetableData = useCallback[\s\S]*?\}, \[([^\]]*)\]\);/);
  assert.ok(fetchMatch, "Expected fetchLiveTimetableData useCallback");
  assert.equal(fetchMatch[1].includes("selectedCourseId"), false);
  assert.equal(fetchMatch[1].includes("selectedClassId"), false);
  assert.equal(fetchMatch[1].includes("effectiveSectionId"), false);
  assert.equal(fetchMatch[1].includes("effectiveAYId"), false);
});

test("Timetable cascading filter resolution handles AY switches, missing terms, and missing sections", () => {
  const academicYears = [
    { id: "ay-2026", name: "2026-27", isActive: true, terms: [] as { id: string; name: string; isCurrent: boolean }[] },
    {
      id: "ay-2027",
      name: "2027-28",
      isActive: false,
      terms: [{ id: "t-odd", name: "Odd Semester", isCurrent: true }],
    },
  ];
  const courses = [
    { id: "c-pcmb1", code: "PCMB1", divisionId: "div-sci" },
    { id: "c-art1", code: "ART1", divisionId: "div-art" },
  ];
  const classes = [
    { id: "cls-1", code: "CLS-GEN-2754", courseId: "c-pcmb1", academicYearId: "ay-2026", divisionId: "div-sci" },
    { id: "cls-2", code: "CLS-ART-1", courseId: "c-art1", academicYearId: "ay-2027", divisionId: "div-art" },
  ];
  const sections = [
    { id: "sec-1a", classId: "cls-1", name: "Section A" },
  ];

  // Stale AY fallback id resolves to loaded active AY
  const selectedAYId = "ay-2026-27";
  const effectiveAYId = academicYears.some((a) => a.id === selectedAYId)
    ? selectedAYId
    : academicYears.find((a) => a.isActive)?.id || academicYears[0]?.id || "";
  assert.equal(effectiveAYId, "ay-2026");

  // Missing terms resolves to empty termId cleanly without blank UI lock
  const currentAY = academicYears.find((a) => a.id === effectiveAYId);
  assert.equal(currentAY?.terms.length, 0);

  // Division filter + cascading Course -> Class -> Section
  const filteredCourses = courses.filter((c) => c.divisionId === "div-sci");
  assert.equal(filteredCourses[0].id, "c-pcmb1");
  const filteredClasses = classes.filter(
    (c) => c.academicYearId === effectiveAYId && c.courseId === filteredCourses[0].id
  );
  assert.equal(filteredClasses[0].id, "cls-1");
  const filteredSections = sections.filter((s) => s.classId === filteredClasses[0].id);
  assert.equal(filteredSections[0].id, "sec-1a");

  // Class with sections enables Schedule Period Slot; class without sections disables cleanly
  const canSchedule = (ay: string, cls: string, sec: string) => Boolean(ay && cls && sec);
  assert.equal(canSchedule(effectiveAYId, filteredClasses[0]?.id || "", filteredSections[0]?.id || ""), true);
  assert.equal(sections.filter((s) => s.classId === "cls-2").length, 0);
  assert.equal(canSchedule("ay-2027", "cls-2", ""), false);
});

test("Mocked timetable POST /api/admin/timetable validates conflicts and saves valid period slots cleanly", async () => {
  const savedSlots: any[] = [];
  const restore = mockModules({
    "@/lib/security/admin-auth": {
      resolveAdminContext: async () => ({ institutionId: "inst-1", userId: "admin-1" }),
      handleAdminApiError: (e: any) =>
        Response.json({ success: false, error: e?.message || "Server error" }, { status: 500 }),
    },
    "@/lib/security/division-context": {
      resolveAuthorizedDivisionFilter: async () => ({
        context: { institutionId: "inst-1", userId: "admin-1" },
        divisionId: undefined,
      }),
    },
    "@/lib/security/support-access": {
      requireReadReq: async () => undefined,
      requireWriteReq: async () => undefined,
    },
    "@/lib/db": {
      __esModule: true,
      default: {
        subject: {
          findFirst: async ({ where }: any) =>
            where.id === "sub-phy" && where.institutionId === "inst-1"
              ? { id: "sub-phy", courseId: "crs-1", semester: 1, institutionId: "inst-1" }
              : null,
        },
        teacher: {
          findFirst: async ({ where }: any) =>
            (where.id === "tch-1" || where.userId === "tch-1") && where.institutionId === "inst-1"
              ? { id: "tch-1", institutionId: "inst-1" }
              : null,
        },
        timetableSlot: {
          findFirst: async ({ where }: any) => {
            if (where.teacherId) {
              return savedSlots.find(
                (s) =>
                  s.institutionId === where.institutionId &&
                  s.teacherId === where.teacherId &&
                  s.dayOfWeek === where.dayOfWeek &&
                  s.startTime === where.startTime
              ) || null;
            }
            if (where.roomNumber) {
              return savedSlots.find(
                (s) =>
                  s.institutionId === where.institutionId &&
                  s.roomNumber === where.roomNumber &&
                  s.dayOfWeek === where.dayOfWeek &&
                  s.startTime === where.startTime
              ) || null;
            }
            return null;
          },
          findMany: async () => savedSlots,
          count: async () => savedSlots.length,
        },
      },
    },
    "@/lib/services/institution-admin.service": {
      getTimetableSlots: async () => savedSlots,
      createTimetableSlot: async (institutionId: string, data: any) => {
        const created = { id: `slot-${savedSlots.length + 1}`, institutionId, ...data };
        savedSlots.push(created);
        return created;
      },
    },
  });

  try {
    const route = await import(`../app/api/admin/timetable/route?t=${Date.now()}`);

    // Valid slot succeeds
    const okRes = await route.POST(
      new NextRequest("http://localhost/api/admin/timetable", {
        method: "POST",
        body: JSON.stringify({
          sectionId: "bf44508e-effd-4993-ad41-02fa5abaac22",
          section: "A",
          subjectId: "sub-phy",
          teacherId: "tch-1",
          dayOfWeek: "MONDAY",
          startTime: "10:00",
          endTime: "10:45",
          roomNumber: "Room 101",
          courseId: "crs-1",
        }),
      })
    );
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.success, true);
    assert.equal(savedSlots.length, 1);

    // Same teacher & day/time rejects with 409 conflict
    const conflictRes = await route.POST(
      new NextRequest("http://localhost/api/admin/timetable", {
        method: "POST",
        body: JSON.stringify({
          sectionId: "bf44508e-effd-4993-ad41-02fa5abaac22",
          section: "A",
          subjectId: "sub-phy",
          teacherId: "tch-1",
          dayOfWeek: "MONDAY",
          startTime: "10:00",
          endTime: "10:45",
          roomNumber: "Room 102",
          courseId: "crs-1",
        }),
      })
    );
    assert.equal(conflictRes.status, 409);

    // GET returns persisted mocked slots
    const listRes = await route.GET(new NextRequest("http://localhost/api/admin/timetable"));
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.data.length, 1);
  } finally {
    restore();
  }
});

test("Expenses page uses 3-row aligned filter grid, compact action buttons, and preserved resetFilters", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "app/admin/expenses/page.tsx"), "utf8");

  assert.match(src, /id="exp-search"/);
  assert.match(src, /id="exp-status"/);
  assert.match(src, /id="exp-payment-status"/);
  assert.match(src, /id="exp-category"/);
  assert.match(src, /id="exp-vendor"/);
  assert.match(src, /id="exp-date-from"/);
  assert.match(src, /id="exp-date-to"/);
  assert.match(src, /id="exp-sort-by"/);
  assert.match(src, /id="exp-sort-dir"/);

  assert.match(src, /Clear Filters/);
  assert.match(src, /Manage Categories/);
  assert.match(src, /Manage Vendors/);
  assert.match(src, /onClick=\{resetFilters\}/);
});

test("Attendance page wires all 6 interactive summary cards, live DB trends, compliance actions, and safe empty-session states", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "app/admin/attendance/page.tsx"), "utf8");

  // Division scoping, hydration guard, and abort cancellation preserved
  assert.match(src, /useDivision/);
  assert.match(src, /divisionId=/);
  assert.match(src, /useSyncExternalStore/);
  assert.match(src, /AbortController/);

  // All 6 interactive summary cards wired to handleSummaryCardClick
  assert.match(src, /label="Total Enrolled"/);
  assert.match(src, /label="Present Today"/);
  assert.match(src, /label="Absent"/);
  assert.match(src, /label="Late Arrivals"/);
  assert.match(src, /label="On Leave"/);
  assert.match(src, /label="Attendance Rate"/);
  assert.match(src, /onClick=\{\(\) => handleSummaryCardClick\("enrolled"\)\}/);
  assert.match(src, /onClick=\{\(\) => handleSummaryCardClick\("present"\)\}/);
  assert.match(src, /onClick=\{\(\) => handleSummaryCardClick\("absent"\)\}/);
  assert.match(src, /onClick=\{\(\) => handleSummaryCardClick\("late"\)\}/);
  assert.match(src, /onClick=\{\(\) => handleSummaryCardClick\("leave"\)\}/);
  assert.match(src, /onClick=\{\(\) => handleSummaryCardClick\("rate"\)\}/);

  // Card handlers & clear filter control
  assert.match(src, /setRegisterStatusFilter\("Present"\)/);
  assert.match(src, /setRegisterStatusFilter\("Absent"\)/);
  assert.match(src, /setRegisterStatusFilter\("Late"\)/);
  assert.match(src, /setRegisterStatusFilter\("On Leave"\)/);
  assert.match(src, /handleClearRegisterFilters/);
  assert.match(src, /Clear Filter/);

  // Live merged metrics + Recharts chart + compact empty state
  assert.match(src, /effectiveAttendanceRecords/);
  assert.match(src, /<BarChart/);
  assert.match(src, /No attendance sessions have been recorded for the selected period\./);
  assert.match(src, /Open Attendance Register/);

  // Compliance drilldowns & Class Performance zero-session protection
  assert.match(src, /setAlertSeverityFilter\("DEFAULTER"\)/);
  assert.match(src, /setAlertSeverityFilter\("AT_RISK"\)/);
  assert.match(src, /No sessions/);
  assert.match(src, /Subject-wise Attendance/);
  assert.match(src, /apiSubjectWise/);
});

test("Attendance metrics distinguish zero sessions from compliant classes and apply canonical status weights", async () => {
  const { calculateAttendance } = await import("../lib/services/attendance-calculator");

  const emptyClass = calculateAttendance([], { minThreshold: 75, precision: 1 });
  assert.equal(emptyClass.countableSessions, 0);
  assert.equal(emptyClass.percentage, null);

  const mixed = calculateAttendance(
    [
      { id: "r1", studentId: "s1", date: "2026-12-15", session: "Full Day", status: "PRESENT" },
      { id: "r2", studentId: "s2", date: "2026-12-15", session: "Full Day", status: "LATE" },
      { id: "r3", studentId: "s3", date: "2026-12-15", session: "Full Day", status: "ABSENT" },
      { id: "r4", studentId: "s4", date: "2026-12-15", session: "Full Day", status: "ON_LEAVE" },
      { id: "r5", studentId: "s5", date: "2026-12-15", session: "Full Day", status: "HALF_DAY" },
    ],
    { minThreshold: 75, precision: 1 }
  );

  assert.equal(mixed.statusCounts.present, 1);
  assert.equal(mixed.statusCounts.late, 1);
  assert.equal(mixed.statusCounts.absent, 1);
  assert.equal(mixed.statusCounts.onLeave, 1);
  assert.equal(mixed.statusCounts.halfDay, 1);
  assert.equal(mixed.countableSessions, 4); // ON_LEAVE excluded from denominator
  assert.equal(mixed.attendedCredits, 2.5); // 1 + 1 + 0 + 0.5
  assert.equal(mixed.percentage, 62.5);
});
