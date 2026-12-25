"use client";

import React, { useEffect, useState } from "react";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { Badge } from "@/components/shared/Badge";
import { Download, Printer } from "lucide-react";
import {
  computeSlotDurationMinutes,
  formatTimeRange12h,
  parseTimeToMinutes,
} from "@/lib/time-utils";
import {
  buildStudentTimetablePeriodRows,
  hasUsableStudentTimetableData,
  resolveStudentTimetablePeriod,
  selectStudentTimetableData,
} from "@/lib/student/timetable-view";
import { createDailyTimetablePdf, createWeeklyTimetablePdf } from "@/lib/student/timetable-pdf";

const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"] as const;
const DAY_LABELS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const DEMO_SEMESTER = 3;
const DEMO_SECTION = "A";

const DEMO_PERIODS = [
  { id: "demo-p1", period: "P1", periodNumber: 1, startTime: "09:00", endTime: "09:50" },
  { id: "demo-p2", period: "P2", periodNumber: 2, startTime: "09:55", endTime: "10:45" },
  { id: "demo-p3", period: "P3", periodNumber: 3, startTime: "10:50", endTime: "11:40" },
  { id: "demo-p4", period: "P4", periodNumber: 4, startTime: "11:45", endTime: "12:35" },
  { id: "demo-p5", period: "P5", periodNumber: 5, startTime: "12:40", endTime: "13:30" },
  { id: "demo-p6", period: "P6", periodNumber: 6, startTime: "14:00", endTime: "14:50" },
  { id: "demo-p7", period: "P7", periodNumber: 7, startTime: "14:55", endTime: "15:45" },
];

const DEMO_SUBJECTS = [
  { code: "MATH101", name: "Mathematics", teacher: "Dr. Sarah Chen", room: "101" },
  { code: "PHYS201", name: "Physics", teacher: "Prof. Robert Miller", room: "205" },
  { code: "CHEM101", name: "Chemistry", teacher: "Dr. Emily Watson", room: "302" },
  { code: "ENG101", name: "English Literature", teacher: "Ms. Laura Davis", room: "105" },
  { code: "CS201", name: "Computer Science", teacher: "Mr. James Wilson", room: "401" },
  { code: "HIST101", name: "World History", teacher: "Dr. Susan Taylor", room: "110" },
  { code: "BIO201", name: "Biology", teacher: "Prof. Michael Brown", room: "305" },
];

function createDemoSlot(
  dayOfWeek: string,
  period: (typeof DEMO_PERIODS)[number],
  subject: (typeof DEMO_SUBJECTS)[number],
  id: number
) {
  return {
    id: `demo-${dayOfWeek}-${period.period}-${id}`,
    periodConfigId: period.id,
    startTime: period.startTime,
    endTime: period.endTime,
    roomNumber: subject.room,
    subjectCode: subject.code,
    subjectName: subject.name,
    isElective: false,
    teacherName: subject.teacher,
    originalTeacherName: subject.teacher,
    isSubstituted: false,
    substituteTeacherName: null,
    handoverNotes: null,
    dayOfWeek,
  };
}

const DEMO_WEEKLY_SCHEDULE: Record<string, any[]> = {
  MONDAY: [
    createDemoSlot("MONDAY", DEMO_PERIODS[0], DEMO_SUBJECTS[0], 1),
    createDemoSlot("MONDAY", DEMO_PERIODS[1], DEMO_SUBJECTS[1], 2),
    createDemoSlot("MONDAY", DEMO_PERIODS[2], DEMO_SUBJECTS[2], 3),
    createDemoSlot("MONDAY", DEMO_PERIODS[3], DEMO_SUBJECTS[3], 4),
    createDemoSlot("MONDAY", DEMO_PERIODS[4], DEMO_SUBJECTS[4], 5),
    createDemoSlot("MONDAY", DEMO_PERIODS[6], DEMO_SUBJECTS[5], 6),
  ],
  TUESDAY: [
    createDemoSlot("TUESDAY", DEMO_PERIODS[0], DEMO_SUBJECTS[4], 1),
    createDemoSlot("TUESDAY", DEMO_PERIODS[1], DEMO_SUBJECTS[0], 2),
    createDemoSlot("TUESDAY", DEMO_PERIODS[2], DEMO_SUBJECTS[6], 3),
    createDemoSlot("TUESDAY", DEMO_PERIODS[4], DEMO_SUBJECTS[1], 4),
    createDemoSlot("TUESDAY", DEMO_PERIODS[5], DEMO_SUBJECTS[2], 5),
  ],
  WEDNESDAY: [
    createDemoSlot("WEDNESDAY", DEMO_PERIODS[0], DEMO_SUBJECTS[5], 1),
    createDemoSlot("WEDNESDAY", DEMO_PERIODS[1], DEMO_SUBJECTS[3], 2),
    createDemoSlot("WEDNESDAY", DEMO_PERIODS[2], DEMO_SUBJECTS[0], 3),
    createDemoSlot("WEDNESDAY", DEMO_PERIODS[3], DEMO_SUBJECTS[6], 4),
    createDemoSlot("WEDNESDAY", DEMO_PERIODS[5], DEMO_SUBJECTS[4], 5),
    createDemoSlot("WEDNESDAY", DEMO_PERIODS[6], DEMO_SUBJECTS[1], 6),
  ],
  THURSDAY: [
    createDemoSlot("THURSDAY", DEMO_PERIODS[0], DEMO_SUBJECTS[2], 1),
    createDemoSlot("THURSDAY", DEMO_PERIODS[1], DEMO_SUBJECTS[1], 2),
    createDemoSlot("THURSDAY", DEMO_PERIODS[3], DEMO_SUBJECTS[0], 3),
    createDemoSlot("THURSDAY", DEMO_PERIODS[4], DEMO_SUBJECTS[3], 4),
    createDemoSlot("THURSDAY", DEMO_PERIODS[5], DEMO_SUBJECTS[6], 5),
  ],
  FRIDAY: [
    createDemoSlot("FRIDAY", DEMO_PERIODS[0], DEMO_SUBJECTS[6], 1),
    createDemoSlot("FRIDAY", DEMO_PERIODS[1], DEMO_SUBJECTS[4], 2),
    createDemoSlot("FRIDAY", DEMO_PERIODS[2], DEMO_SUBJECTS[3], 3),
    createDemoSlot("FRIDAY", DEMO_PERIODS[3], DEMO_SUBJECTS[2], 4),
    createDemoSlot("FRIDAY", DEMO_PERIODS[4], DEMO_SUBJECTS[5], 5),
    createDemoSlot("FRIDAY", DEMO_PERIODS[5], DEMO_SUBJECTS[0], 6),
  ],
  SATURDAY: [
    createDemoSlot("SATURDAY", DEMO_PERIODS[1], DEMO_SUBJECTS[1], 1),
    createDemoSlot("SATURDAY", DEMO_PERIODS[2], DEMO_SUBJECTS[0], 2),
    createDemoSlot("SATURDAY", DEMO_PERIODS[4], DEMO_SUBJECTS[4], 3),
    createDemoSlot("SATURDAY", DEMO_PERIODS[5], DEMO_SUBJECTS[2], 4),
  ],
  SUNDAY: [],
};

const DEMO_TIMETABLE = {
  semester: DEMO_SEMESTER,
  section: DEMO_SECTION,
  periodConfigs: DEMO_PERIODS.map((period) => ({
    id: period.id,
    periodNumber: period.periodNumber,
    label: period.period,
    startTime: period.startTime,
    endTime: period.endTime,
    type: "TEACHING",
    isBreak: false,
    isActive: true,
  })),
  weeklySchedule: DEMO_WEEKLY_SCHEDULE,
  dailySchedule: DEMO_WEEKLY_SCHEDULE.MONDAY,
};

export default function TimetablePage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"DAILY" | "WEEKLY">("WEEKLY");
  const [selectedDay, setSelectedDay] = useState("MONDAY");
  const [useDemoData, setUseDemoData] = useState(false);

  const fetchTimetable = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/student/timetable", { credentials: "include" });
      const json = await res.json();
      const selectedData = selectStudentTimetableData(
        json.success && json.data ? json.data : null,
        DEMO_TIMETABLE,
        hasUsableStudentTimetableData
      );
      setData(selectedData.data);
      setUseDemoData(selectedData.isDemo);
      if (!selectedData.isDemo) {
        const currentDay = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date().getDay()] as typeof DAYS[number];
        setSelectedDay(DAYS.includes(currentDay) ? currentDay : "MONDAY");
      } else {
        setSelectedDay("MONDAY");
      }
    } catch (e) {
      setData(DEMO_TIMETABLE);
      setUseDemoData(true);
      setSelectedDay("MONDAY");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTimetable();
    const handleChildChanged = () => {
      fetchTimetable();
    };
    window.addEventListener("activeChildChanged", handleChildChanged);
    return () => {
      window.removeEventListener("activeChildChanged", handleChildChanged);
    };
  }, []);

  if (loading) {
    return (
      <PortalLayout portalType="STUDENT" pageTitle="Class Timetable">
        <div className="py-20 text-center text-sm text-[#64748B]">Loading class schedule...</div>
      </PortalLayout>
    );
  }

  const { semester, section, weeklySchedule } = data || DEMO_TIMETABLE;

  /*------------------------------------------------------------------
   * Single shared data source for both Daily View and Weekly View.
   * Both views render from the same normalized `weeklySchedule` so
   * switching views never changes the underlying timetable data.
   *------------------------------------------------------------------*/
  const timetableWeeklySchedule = weeklySchedule;
  const currentDaySlots = (timetableWeeklySchedule?.[selectedDay] || []).slice().sort((a: any, b: any) => {
    const aMin = parseTimeToMinutes(a.startTime);
    const bMin = parseTimeToMinutes(b.startTime);
    if (aMin === null || bMin === null) return 0;
    return aMin - bMin;
  });

  const allSlots = DAYS.flatMap((d) => (timetableWeeklySchedule?.[d] || []));
  const periodRows = buildStudentTimetablePeriodRows(data?.periodConfigs || []);
  const unmatchedSlots = allSlots.filter((slot: any) => !resolveStudentTimetablePeriod(slot, periodRows));

  const slotsByDayPeriod = new Map<string, any[]>();
  DAYS.forEach((d) => {
    (timetableWeeklySchedule?.[d] || []).forEach((s: any) => {
      const period = resolveStudentTimetablePeriod(s, periodRows);
      if (!period) return;
      const key = `${d}|${period.id}`;
      const list = slotsByDayPeriod.get(key) || [];
      list.push(s);
      slotsByDayPeriod.set(key, list);
    });
  });

  function savePdf(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function getSelectedDate() {
    const today = new Date();
    const monday = new Date(today);
    monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    monday.setDate(monday.getDate() + Math.max(DAYS.indexOf(selectedDay as (typeof DAYS)[number]), 0));
    return monday;
  }

  function downloadWeeklyTimetablePdf() {
    if (!data) return;
    const blob = createWeeklyTimetablePdf({
      titleLines: ["Weekly Class Timetable", `Semester ${semester}  |  Section ${section}  |  Monday-Sunday`],
      days: [...DAYS],
      dayLabels: [...DAY_LABELS],
      periods: periodRows.map((row) => ({ id: row.id, period: row.period, startTime: row.startTime, endTime: row.endTime })),
      slotsByDayPeriod,
      unmatchedByDay: new Map(DAYS.map((day) => [
        day,
        (timetableWeeklySchedule?.[day] || []).filter((slot: any) => !resolveStudentTimetablePeriod(slot, periodRows)),
      ])),
    });
    savePdf(blob, "Student-Weekly-Timetable.pdf");
  }

  function downloadDailyTimetablePdf() {
    if (!data) return;
    const weekdayIndex = DAYS.indexOf(selectedDay as (typeof DAYS)[number]);
    const weekday = DAY_LABELS[weekdayIndex] || selectedDay;
    const dateLabel = getSelectedDate().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
    const blob = createDailyTimetablePdf({
      titleLines: [`${weekday} Timetable`, dateLabel, `Semester ${semester}  |  Section ${section}`],
      periods: periodRows.map((row) => ({ id: row.id, period: row.period, startTime: row.startTime, endTime: row.endTime })),
      slots: currentDaySlots,
      resolvePeriodId: (slot) => resolveStudentTimetablePeriod(slot, periodRows)?.id || null,
    });
    savePdf(blob, `Student-Daily-Timetable-${weekday}.pdf`);
  }

  const printTimetable = () => window.print();

  const isWeekly = viewMode === "WEEKLY";

  const dailyButtonClass = isWeekly
    ? "text-[#64748B] hover:bg-[#F5A000]/10 hover:text-[#123B5A]"
    : "bg-[#123B5A] text-white shadow-sm";
  const weeklyButtonClass = isWeekly
    ? "bg-[#123B5A] text-white shadow-sm"
    : "text-[#64748B] hover:bg-[#F5A000]/10 hover:text-[#123B5A]";

  return (
    <PortalLayout portalType="STUDENT" pageTitle="Timetable & Class Schedule">
      <div className="space-y-4 mb-6">
        {/* Top row: Semester/Section left, toggle buttons right */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Badge variant="brand">Semester {semester}</Badge>
            <Badge variant="neutral">Section {section}</Badge>
          </div>

          <div className="flex items-center gap-1 bg-white border border-[#E2E8F0] rounded-xl p-1 shadow-sm">
            <button
              onClick={() => setViewMode("DAILY")}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${dailyButtonClass}`}
            >
              Daily View
            </button>
            <button
              onClick={() => setViewMode("WEEKLY")}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${weeklyButtonClass}`}
            >
              Weekly View
            </button>
          </div>
        </div>

        {isWeekly && (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={printTimetable}
              className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E293B] transition-all hover:bg-[#F5A000]/10"
            >
              <Printer className="size-3.5" /> Print
            </button>
            <button
              type="button"
              onClick={downloadWeeklyTimetablePdf}
              className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E293B] transition-all hover:bg-[#F5A000]/10"
            >
              <Download className="size-3.5" /> Download PDF
            </button>
          </div>
        )}

        {useDemoData && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
            DEMO DATA — Sample timetable displayed (no actual timetable data available from the API)
          </div>
        )}
        {!useDemoData && unmatchedSlots.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status">
            <p className="font-semibold">
              {unmatchedSlots.length} session{unmatchedSlots.length === 1 ? "" : "s"} could not be matched to a saved teaching period. They are not placed in the weekly grid.
            </p>
            <ul className="mt-1 list-inside list-disc">
              {unmatchedSlots.map((slot: any) => (
                <li key={slot.id}>
                  {slot.subjectCode} · {slot.dayOfWeek} · {slot.startTime}–{slot.endTime}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {isWeekly ? (
        <Card title="Weekly Timetable">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] text-[#1E293B]">
                  <th className="border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-center sticky left-0 z-10 bg-[#F8FAFC]">
                    Period
                  </th>
                  <th className="border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-center">
                    Time
                  </th>
                  {DAYS.map((d) => (
                    <th key={d} className="border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-center">
                      {DAY_LABELS[DAYS.indexOf(d)]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {periodRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="border border-[#E2E8F0] py-6 text-center text-xs text-[#64748B]">
                      No timetable periods scheduled.
                    </td>
                  </tr>
                ) : (
                  periodRows.map((row) => (
                    <tr key={row.period} className="hover:bg-[#F5A000]/10 transition-colors">
                      <td className="border border-[#E2E8F0] px-3 py-3 text-xs font-bold text-[#123B5A] text-center sticky left-0 z-10 bg-[#F8FAFC]">
                        {row.period}
                      </td>
                      <td className="border border-[#E2E8F0] px-3 py-3 text-[11px] font-medium text-[#64748B] text-center whitespace-nowrap">
                        {row.startTime && row.endTime ? formatTimeRange12h(row.startTime, row.endTime) : "—"}
                      </td>
                      {DAYS.map((d) => {
                        const slots = slotsByDayPeriod.get(`${d}|${row.id}`) || [];
                        if (slots.length === 0) {
                          return (
                            <td key={d} className="border border-[#E2E8F0] p-2 text-center align-middle">
                              <span className="inline-flex items-center rounded-md border border-dashed border-[#E2E8F0] px-2.5 py-0.5 text-[11px] font-medium text-[#94a3b8]">
                                Free
                              </span>
                            </td>
                          );
                        }
                        return (
                          <td key={d} className="border border-[#E2E8F0] p-1.5 align-top">
                            <div className="space-y-1.5">
                              {slots.map((s) => (
                                <div
                                  key={s.id}
                                  className="rounded-xl border px-2 py-2 text-center transition-all border-[#E2E8F0] bg-white hover:border-[#123B5A]/40 hover:bg-[#EEF1F5]/60"
                                >
                                  <span className="line-clamp-1 text-[11px] font-bold text-[#1E293B] block">
                                    {s.subjectName}
                                  </span>
                                  {s.isElective && (
                                    <Badge variant="brand" size="sm" className="inline-block mt-0.5">
                                      Elective
                                    </Badge>
                                  )}
                                  <span className="line-clamp-1 text-[10px] font-semibold text-[#123B5A] block">
                                    {s.subjectCode}
                                  </span>
                                  <span className="line-clamp-1 text-[9.5px] text-[#64748B] block">
                                    Room {s.roomNumber || "TBD"}
                                  </span>
                                  <div className="flex flex-col items-center gap-0.5">
                                    {s.isSubstituted ? (
                                      <>
                                        <Badge variant="warning" size="sm">Substituted</Badge>
                                        <span className="line-clamp-1 text-[9.5px] text-[#B45309] font-medium block">
                                          {s.substituteTeacherName || s.teacherName}
                                        </span>
                                        {s.originalTeacherName && (
                                          <span className="line-clamp-1 text-[8.5px] text-[#64748B] block">
                                            Regular teacher: {s.originalTeacherName}
                                          </span>
                                        )}
                                      </>
                                    ) : (
                                      <span className="line-clamp-1 text-[9.5px] text-[#64748B] block">
                                        {s.teacherName || "Faculty"}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {periodRows.length === 0 && (
            <p className="mt-4 text-xs text-[#64748B] text-center">No timetable periods scheduled for this week.</p>
          )}
        </Card>
      ) : (
        <div className="space-y-6">
          <div className="flex justify-between items-start overflow-x-auto pb-2 flex-wrap gap-4 sm:flex-nowrap sm:gap-2">
            <div className="flex gap-2 overflow-x-auto">
              {DAYS.map((d) => {
                const active = selectedDay === d;
                return (
                  <button
                    key={d}
                    onClick={() => setSelectedDay(d)}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all border cursor-pointer ${active
                      ? "bg-[#123B5A] text-white border-[#123B5A] shadow-sm"
                      : "bg-white text-[#64748B] border-[#E2E8F0] hover:bg-[#F5A000] hover:text-white hover:border-[#F5A000]"
                    }`}
                  >
                    {d}
                  </button>
                );
              })}
            </div>

            {!isWeekly && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={printTimetable}
                  className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E293B] transition-all hover:bg-[#F5A000]/10"
                >
                  <Printer className="size-3.5" /> Print
                </button>
                <button
                  type="button"
                  onClick={downloadDailyTimetablePdf}
                  className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E293B] transition-all hover:bg-[#F5A000]/10"
                >
                  <Download className="size-3.5" /> Download PDF
                </button>
              </div>
            )}
          </div>

          <Card title={`${selectedDay} Timetable`}>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] text-[#1E293B]">
                    <th className="border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-center w-[70px]" style={{ textAlign: 'center' }}>
                      Period
                    </th>
                    <th className="border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-center">
                      Time
                    </th>
                    <th className="border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-center">
                      Subject
                    </th>
                    <th className="border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-center">
                      Subject Code
                    </th>
                    <th className="border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-center">
                      Classroom
                    </th>
                    <th className="border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-center">
                      Teacher
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {currentDaySlots.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="border border-[#E2E8F0] py-6 text-center text-xs text-[#64748B]">
                        No classes scheduled for {selectedDay}.
                      </td>
                    </tr>
                  ) : (
                    currentDaySlots.map((slot: any) => {
                      const period = resolveStudentTimetablePeriod(slot, periodRows)?.period || "Unmatched";
                      return (
                        <tr key={slot.id} className="hover:bg-[#F5A000]/10 transition-colors border-b border-[#E2E8F0]/50">
                          <td className="border border-[#E2E8F0] px-3 py-3 text-xs font-bold text-[#123B5A] text-center w-[70px]" style={{ textAlign: 'center' }}>
                            <div className="flex items-center justify-center w-full">
                              {period}
                            </div>
                          </td>
                          <td className="border border-[#E2E8F0] px-3 py-3 text-[11px] font-medium text-[#64748B] text-center whitespace-nowrap">
                            {slot.startTime && slot.endTime ? formatTimeRange12h(slot.startTime, slot.endTime) : "—"}
                          </td>
                          <td className="border border-[#E2E8F0] px-3 py-3 text-xs text-[#1E293B] text-center">
                            {slot.subjectName}
                            {slot.isElective && <Badge variant="brand" size="sm">Elective</Badge>}
                          </td>
                          <td className="border border-[#E2E8F0] px-3 py-3 text-[11px] font-semibold text-[#123B5A] text-center">
                            {slot.subjectCode}
                          </td>
                          <td className="border border-[#E2E8F0] px-3 py-3 text-[11px] text-[#64748B] text-center">
                            {slot.roomNumber || "TBD"}
                          </td>
                          <td className="border border-[#E2E8F0] px-3 py-3 text-[11px] text-[#64748B] text-center">
                            {slot.isSubstituted ? (
                              <div className="flex flex-col items-center gap-1">
                                <Badge variant="warning" size="sm">Substituted</Badge>
                                <span className="block text-[#B45309] font-medium">
                                  {slot.substituteTeacherName || slot.teacherName}
                                </span>
                                {slot.originalTeacherName && (
                                  <span className="text-[9px] block">
                                    Regular teacher: {slot.originalTeacherName}
                                  </span>
                                )}
                              </div>
                            ) : (
                              slot.teacherName || "Faculty"
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </PortalLayout>
  );
}
