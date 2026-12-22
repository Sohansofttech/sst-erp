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

const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"] as const;
const DAY_LABELS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const DEMO_SEMESTER = 3;
const DEMO_SECTION = "A";

const DEMO_PERIODS = [
  { period: "P1", startTime: "09:00", endTime: "09:50" },
  { period: "P2", startTime: "09:55", endTime: "10:45" },
  { period: "P3", startTime: "10:50", endTime: "11:40" },
  { period: "P4", startTime: "11:45", endTime: "12:35" },
  { period: "P5", startTime: "12:40", endTime: "13:30" },
  { period: "P6", startTime: "14:00", endTime: "14:50" },
  { period: "P7", startTime: "14:55", endTime: "15:45" },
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
  weeklySchedule: DEMO_WEEKLY_SCHEDULE,
  dailySchedule: DEMO_WEEKLY_SCHEDULE.MONDAY,
};

function hasTimetableSlots(weeklySchedule: any): boolean {
  if (!weeklySchedule || typeof weeklySchedule !== "object") return false;
  return DAYS.some((d) => Array.isArray(weeklySchedule[d]) && weeklySchedule[d].length > 0);
}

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
      if (json.success && json.data && hasTimetableSlots(json.data.weeklySchedule)) {
        setData(json.data);
        setUseDemoData(false);
        const currentDay = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date().getDay()] as typeof DAYS[number];
        setSelectedDay(DAYS.includes(currentDay) ? currentDay : "MONDAY");
      } else {
        setData(DEMO_TIMETABLE);
        setUseDemoData(true);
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
  const periodStartTimes = Array.from(new Set(allSlots.map((s) => s.startTime).filter(Boolean))).sort();
  const periodRows = periodStartTimes.map((startTime, index) => {
    const slot = allSlots.find((s) => s.startTime === startTime);
    return {
      period: `P${index + 1}`,
      startTime,
      endTime: slot?.endTime ?? null,
    };
  });

  const slotsByDayPeriod = new Map<string, any[]>();
  DAYS.forEach((d) => {
    (timetableWeeklySchedule?.[d] || []).forEach((s: any) => {
      const key = `${d}|${s.startTime}`;
      const list = slotsByDayPeriod.get(key) || [];
      list.push(s);
      slotsByDayPeriod.set(key, list);
    });
  });

  const startTimeToPeriod = new Map<string, string>();
  periodRows.forEach((row) => {
    startTimeToPeriod.set(row.startTime, row.period);
  });

  function pdfText(value: string): string {
    return String(value)
      .normalize("NFKD")
      .replace(/[^\x20-\x7E]/g, "")
      .replace(/[\\()]/g, "\\$&");
  }

  function downloadTimetablePdf() {
    if (!data) return;
    const pageWidth = 595;
    const margin = 40;
    const tableWidth = pageWidth - margin * 2;
    const periodWidth = 44;
    const timeWidth = 64;
    const dayWidth = (tableWidth - periodWidth - timeWidth) / 7;
    const headerHeight = 20;
    const rowHeight = 24;
    const top = 720;
    const commands: string[] = [];
    const dt = (text: string, x: number, y: number, size = 8) => {
      commands.push(`BT /F1 ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${pdfText(text)}) Tj ET`);
    };

    dt("Weekly Class Timetable", margin, top + 42, 16);
    dt(`Semester ${semester} · Section ${section}`, margin, top + 26, 9);
    dt(`Weekly Timetable · Monday – Sunday`, margin, top + 14, 8);

    const xPositions = [margin, margin + periodWidth, margin + periodWidth + timeWidth];
    for (let i = 0; i <= 7; i++) xPositions.push(margin + periodWidth + timeWidth + dayWidth * i);
    const tableBottom = top - headerHeight - rowHeight * Math.max(periodRows.length, 1);

    commands.push("0.84 G 0.6 w");
    commands.push(`${margin} ${top} m ${margin + tableWidth} ${top} l S`);
    commands.push(`${margin} ${top - headerHeight} m ${margin + tableWidth} ${top - headerHeight} l S`);
    commands.push(`${margin} ${tableBottom} m ${margin + tableWidth} ${tableBottom} l S`);
    for (const x of xPositions) commands.push(`${x.toFixed(2)} ${top} m ${x.toFixed(2)} ${tableBottom} l S`);

    dt("Period", margin + 4, top - 14, 7);
    dt("Time", margin + periodWidth + 4, top - 14, 7);
    DAYS.forEach((d, i) => dt(DAY_LABELS[i], margin + periodWidth + timeWidth + dayWidth * i + 4, top - 14, 7));

    periodRows.forEach((row, ri) => {
      const rt = top - headerHeight - rowHeight * ri;
      const rb = rt - rowHeight;
      commands.push(`${margin} ${rb} m ${margin + tableWidth} ${rb} l S`);
      dt(row.period, margin + 4, rt - 13, 7);
      dt(
        row.startTime && row.endTime ? formatTimeRange12h(row.startTime, row.endTime) : "—",
        margin + periodWidth + 3,
        rt - 13,
        6
      );
      DAYS.forEach((d, di) => {
        const cellX = margin + periodWidth + timeWidth + dayWidth * di + 4;
        const slots = slotsByDayPeriod.get(`${d}|${row.startTime}`) || [];
        if (slots.length === 0) {
          dt("Free", cellX, rt - 13, 6.5);
          return;
        }
        slots.forEach((s, si) => {
          const off = si * 11;
          dt(`${s.subjectCode || ""} ${s.subjectName || ""}`.trim(), cellX, rt - 10 - off, 6.2);
          dt(`Room ${s.roomNumber || "TBD"}`, cellX, rt - 19 - off, 5.8);
          dt(
            s.isSubstituted ? `Sub: ${s.substituteTeacherName || s.teacherName}` : s.teacherName || "Faculty",
            cellX,
            rt - 28 - off,
            5.5
          );
        });
      });
    });

    const stream = commands.join("\n");
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    ];
    let pdf = "%PDF-1.4\n";
    const offsets = [0];
    objects.forEach((object, index) => {
      offsets.push(pdf.length);
      pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    });
    const xrefOffset = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i < offsets.length; i++) pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

    const url = URL.createObjectURL(new Blob([pdf], { type: "application/pdf" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `student-timetable-sem${semester}-sec${section}.pdf`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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
              onClick={downloadTimetablePdf}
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
                        const slots = slotsByDayPeriod.get(`${d}|${row.startTime}`) || [];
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
                  onClick={downloadTimetablePdf}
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
                      const period = startTimeToPeriod.get(slot.startTime) || "—";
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
