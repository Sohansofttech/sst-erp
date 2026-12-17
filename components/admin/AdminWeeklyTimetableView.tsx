"use client";

import React, { useMemo, useRef } from "react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FlaskConical,
  MapPin,
  Plus,
  Printer,
  Trash2,
  User,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCompactTimeRange, formatShortPeriodName } from "@/lib/teacher/timetable-format";
import {
  DAYS_OF_WEEK,
  type PeriodRowMeta,
  type TimetableCalendarConfig,
  formatShortMonthDay,
  formatWeekRangeLabel,
  getDateForWeekday,
  getDefaultDay,
  getSlotLocationInfo,
  getWeekStartMonday,
  isBreakTimetableEntry,
  isoDateString,
  resolveDayHolidayInfo,
} from "@/lib/teacher/timetable-view";
import {
  type ExportableTimetableCellEntry,
  downloadWeeklyTimetablePdf,
  openWeeklyTimetablePrintWindow,
} from "@/lib/timetable/pdf-export";
import { formatTimeRange12h, parseTimeToMinutes } from "@/lib/time-utils";
import type { PeriodConfig, TimetableDayOfWeek, TimetableSlot } from "@/types/institution";
import type { TimetableDay } from "@/types/teacher";

interface AdminWeeklyTimetableViewProps {
  className?: string;
  classLabel: string;
  sectionLabel: string;
  academicYearLabel: string;
  termLabel?: string;
  hasSelectedSection: boolean;
  isLoading: boolean;
  hasError: boolean;
  periodConfigs: PeriodConfig[];
  slots: TimetableSlot[];
  calendarConfig?: TimetableCalendarConfig | null;
  weekStart: Date;
  onSelectWeekStart: (nextMonday: Date) => void;
  onShiftWeek: (deltaWeeks: number) => void;
  onGoToToday: () => void;
  selectedDay: TimetableDayOfWeek;
  onSelectDay: (day: TimetableDayOfWeek) => void;
  onShiftDay: (deltaDays: number) => void;
  subView: "weekly" | "day";
  onSubViewChange: (mode: "weekly" | "day") => void;
  todayIso: string | null;
  canScheduleSlot: boolean;
  conflictingSlotIds: Set<string>;
  onAddSlot: (day?: TimetableDayOfWeek, periodConf?: PeriodConfig) => void;
  onEditSlot: (slot: TimetableSlot) => void;
  onDeleteSlot: (slotId: string, subjectCode: string, day: TimetableDayOfWeek) => void;
}

function toTeachingPeriodRows(
  periodConfigs: PeriodConfig[],
  slots: TimetableSlot[]
): Array<PeriodRowMeta & { sourceConfig?: PeriodConfig }> {
  const byNumber = new Map<number, PeriodConfig>();
  for (const pc of periodConfigs) {
    if (!byNumber.has(pc.periodNumber)) byNumber.set(pc.periodNumber, pc);
  }

  const slotSampleByPeriod = new Map<number, TimetableSlot>();
  for (const s of slots) {
    if (!slotSampleByPeriod.has(s.periodNumber)) slotSampleByPeriod.set(s.periodNumber, s);
  }

  const allNumbers = Array.from(
    new Set([
      ...periodConfigs.map((p) => p.periodNumber),
      ...slots.map((s) => s.periodNumber),
    ])
  );

  return allNumbers
    .map((periodNumber) => {
      const cfg = byNumber.get(periodNumber);
      const sample = slotSampleByPeriod.get(periodNumber);
      const name = cfg?.label || `Period ${periodNumber}`;
      const isBreak = isBreakTimetableEntry({
        isBreak: cfg?.isBreak,
        type: cfg?.type,
        name,
      });
      return {
        periodNumber,
        name,
        startTime: cfg?.startTime || sample?.startTime || "",
        endTime: cfg?.endTime || sample?.endTime || "",
        isBreak,
        sourceConfig: cfg,
      };
    })
    .filter((row) => !row.isBreak)
    .sort((a, b) => {
      const aMin = parseTimeToMinutes(a.startTime);
      const bMin = parseTimeToMinutes(b.startTime);
      if (aMin !== null && bMin !== null && aMin !== bMin) return aMin - bMin;
      return a.periodNumber - b.periodNumber;
    });
}

export function AdminWeeklyTimetableView({
  className,
  classLabel,
  sectionLabel,
  academicYearLabel,
  termLabel,
  hasSelectedSection,
  isLoading,
  hasError,
  periodConfigs,
  slots,
  calendarConfig,
  weekStart,
  onSelectWeekStart,
  onShiftWeek,
  onGoToToday,
  selectedDay,
  onSelectDay,
  onShiftDay,
  subView,
  onSubViewChange,
  todayIso,
  canScheduleSlot,
  conflictingSlotIds,
  onAddSlot,
  onEditSlot,
  onDeleteSlot,
}: AdminWeeklyTimetableViewProps) {
  const weekPickerRef = useRef<HTMLInputElement>(null);
  const dayPickerRef = useRef<HTMLInputElement>(null);

  const periodRows = useMemo(
    () => toTeachingPeriodRows(periodConfigs, slots),
    [periodConfigs, slots]
  );

  const slotLookup = useMemo(() => {
    const map = new Map<string, TimetableSlot[]>();
    const resolvePeriodNumberForSlot = (s: TimetableSlot): number => {
      const byConfig = periodRows.find(
        (r) => r.sourceConfig?.id && s.periodConfigId === r.sourceConfig.id
      );
      if (byConfig) return byConfig.periodNumber;
      const byTime = periodRows.find(
        (r) => r.startTime === s.startTime && r.endTime === s.endTime
      );
      if (byTime) return byTime.periodNumber;
      return s.periodNumber;
    };

    for (const s of slots) {
      const resolvedPeriod = resolvePeriodNumberForSlot(s);
      const key = `${s.dayOfWeek}-${resolvedPeriod}`;
      const existing = map.get(key) ?? [];
      existing.push(s);
      map.set(key, existing);
    }
    return map;
  }, [slots, periodRows]);

  const exportEntries = useMemo<ExportableTimetableCellEntry[]>(() => {
    const resolvePeriodNumberForSlot = (s: TimetableSlot): number => {
      const byConfig = periodRows.find(
        (r) => r.sourceConfig?.id && s.periodConfigId === r.sourceConfig.id
      );
      if (byConfig) return byConfig.periodNumber;
      const byTime = periodRows.find(
        (r) => r.startTime === s.startTime && r.endTime === s.endTime
      );
      if (byTime) return byTime.periodNumber;
      return s.periodNumber;
    };
    return slots.map((s) => ({
      id: s.id,
      day: s.dayOfWeek as TimetableDay,
      periodNumber: resolvePeriodNumberForSlot(s),
      subjectName: s.subjectName,
      subjectCode: s.subjectCode,
      secondaryLine: s.teacherName,
      room: s.roomNumber,
      isLab: Boolean(s.subjectType?.includes("Lab")),
    }));
  }, [slots, periodRows]);

  const classSectionDisplay =
    classLabel && sectionLabel
      ? `${classLabel} — ${sectionLabel}`
      : classLabel || sectionLabel || "Select Class & Section";

  const exportSubtitle = `Class & Section: ${classSectionDisplay} · Academic Year: ${academicYearLabel}${
    termLabel ? ` · ${termLabel}` : ""
  }`;

  const selectedDate = getDateForWeekday(weekStart, selectedDay as TimetableDay);
  const selectedDayHoliday = resolveDayHolidayInfo(
    selectedDay as TimetableDay,
    selectedDate,
    calendarConfig
  );

  const openNativePicker = (input: HTMLInputElement | null) => {
    if (!input) return;
    try {
      const pickerInput = input as HTMLInputElement & { showPicker?: () => void };
      if (typeof pickerInput.showPicker === "function") {
        pickerInput.showPicker();
        return;
      }
    } catch {
      // Fallback to focus/click
    }
    input.focus();
    input.click();
  };

  return (
    <Card className={cn("overflow-hidden rounded-2xl border-[#E2E8F0] bg-white shadow-xs", className)}>
      {/* Header Section */}
      <CardHeader className="flex flex-col gap-4 border-b border-[#E5E9EF] bg-white px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-start gap-3.5">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-[#123B5A]/15 bg-[#123B5A]/8 text-[#123B5A]">
            <Calendar className="size-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-xl font-bold tracking-tight text-[#202936]">
                Weekly Class Timetable
              </CardTitle>
              {hasSelectedSection && (
                <Badge variant="teal" className="text-xs">
                  {slots.length} sessions active
                </Badge>
              )}
            </div>
            <CardDescription className="flex flex-wrap items-center gap-2 text-[13px] text-[#64748B]">
              <span className="inline-flex items-center rounded-md bg-[#F1F5F9] px-2.5 py-0.5 text-xs font-semibold text-[#1E293B]">
                {classSectionDisplay}
              </span>
              <span className="inline-flex items-center rounded-md bg-[#EEF2FF] px-2.5 py-0.5 text-xs font-semibold text-[#123B5A]">
                Academic Year: {academicYearLabel || "—"}
              </span>
              {termLabel && (
                <span className="text-xs font-medium text-[#64748B]">{termLabel}</span>
              )}
            </CardDescription>
          </div>
        </div>

        {/* Daily View / Weekly View Buttons */}
        <div
          role="tablist"
          aria-label="Class timetable display mode"
          className="inline-flex w-full sm:w-auto items-center gap-1 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === "day"}
            data-button-style="preserve"
            onClick={() => onSubViewChange("day")}
            className={cn(
              "inline-flex flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer",
              subView === "day"
                ? "bg-[#123B5A] text-white shadow-xs"
                : "text-[#475569] hover:bg-white/80 hover:text-[#1E293B]"
            )}
          >
            <Clock className="size-3.5" aria-hidden="true" />
            <span>Daily View</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === "weekly"}
            data-button-style="preserve"
            onClick={() => onSubViewChange("weekly")}
            className={cn(
              "inline-flex flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer",
              subView === "weekly"
                ? "bg-[#123B5A] text-white shadow-xs"
                : "text-[#475569] hover:bg-white/80 hover:text-[#1E293B]"
            )}
          >
            <Calendar className="size-3.5" aria-hidden="true" />
            <span>Weekly View</span>
          </button>
        </div>
      </CardHeader>

      {/* Week Navigation & Print/PDF Toolbar */}
      <div className="flex flex-col gap-3 border-b border-[#E5E9EF] bg-[#F8FAFC] px-4 py-3 lg:flex-row lg:items-center lg:justify-between sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            onClick={() => onShiftWeek(-1)}
            aria-label="Previous week"
            title="Previous week"
            className="rounded-lg border-[#D7DEE8] bg-white hover:bg-[#EEF2F6]"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <div className="relative inline-flex items-center">
            <button
              type="button"
              data-button-style="preserve"
              onClick={() => openNativePicker(weekPickerRef.current)}
              className="inline-flex items-center gap-2 rounded-lg border border-[#D7DEE8] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E293B] shadow-2xs transition-colors hover:border-[#123B5A]/40 hover:bg-[#F8FAFC] cursor-pointer"
            >
              <Calendar className="size-3.5 text-[#123B5A]" aria-hidden="true" />
              <span>Week: {formatWeekRangeLabel(weekStart)}</span>
            </button>
            <input
              ref={weekPickerRef}
              id="admin-timetable-week-picker"
              type="date"
              aria-label="Select week date"
              value={isoDateString(weekStart)}
              onChange={(event) => {
                if (event.target.value) {
                  const picked = new Date(`${event.target.value}T12:00:00`);
                  onSelectWeekStart(getWeekStartMonday(picked));
                  onSelectDay(getDefaultDay(picked) as TimetableDayOfWeek);
                }
              }}
              className="pointer-events-none absolute inset-0 size-full opacity-0"
              tabIndex={-1}
            />
          </div>
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            onClick={() => onShiftWeek(1)}
            aria-label="Next week"
            title="Next week"
            className="rounded-lg border-[#D7DEE8] bg-white hover:bg-[#EEF2F6]"
          >
            <ChevronRight className="size-4" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onGoToToday}
            className="rounded-lg border-[#D7DEE8] bg-white text-xs font-semibold text-[#123B5A] hover:bg-[#123B5A]/5"
          >
            Today
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              openWeeklyTimetablePrintWindow({
                heading: "Weekly Class Timetable",
                subtitle: exportSubtitle,
                weekStart,
                periodRows,
                entries: exportEntries,
                calendarConfig,
              })
            }
            className="rounded-lg border-[#D7DEE8] bg-white text-xs font-semibold text-[#1E293B] hover:bg-[#EEF2F6]"
          >
            <Printer className="size-3.5" aria-hidden="true" />
            <span>Print</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              downloadWeeklyTimetablePdf({
                heading: "Weekly Class Timetable",
                subtitle: exportSubtitle,
                weekStart,
                periodRows,
                entries: exportEntries,
                calendarConfig,
                fileName: `class-timetable-${isoDateString(weekStart)}.pdf`,
              })
            }
            className="rounded-lg border-[#D7DEE8] bg-white text-xs font-semibold text-[#1E293B] hover:bg-[#EEF2F6]"
          >
            <Download className="size-3.5" aria-hidden="true" />
            <span>Download PDF</span>
          </Button>
        </div>
      </div>

      {/* Main Content */}
      <CardContent className="p-0">
        {isLoading && slots.length === 0 ? (
          <div className="space-y-3 p-5" role="status" aria-label="Loading timetable">
            <div className="h-9 animate-pulse rounded-[6px] bg-slate-100" />
            {DAYS_OF_WEEK.map((day) => (
              <div key={day} className="grid grid-cols-4 gap-2">
                <div className="h-16 animate-pulse rounded-[6px] bg-slate-100" />
                <div className="h-16 animate-pulse rounded-[6px] bg-slate-50" />
                <div className="h-16 animate-pulse rounded-[6px] bg-slate-100" />
                <div className="h-16 animate-pulse rounded-[6px] bg-slate-50" />
              </div>
            ))}
          </div>
        ) : !hasSelectedSection ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-slate-700">Select a section to view its timetable</p>
            <p className="mt-1 text-xs text-slate-500">Choose a course, class and section above.</p>
          </div>
        ) : subView === "weekly" ? (
          <div>
            {!hasError && slots.length === 0 && (
              <div className="m-4 flex flex-col gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/80 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-800">
                    No sessions scheduled for this section yet
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Choose an open period in the grid below or click Add first session to schedule classes.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={!canScheduleSlot}
                  onClick={() => onAddSlot()}
                  className="gap-1.5 rounded-lg bg-[#123B5A] text-white hover:bg-[#0D2F49]"
                >
                  <Plus className="h-4 w-4" />
                  Add first session
                </Button>
              </div>
            )}

            <div className="overflow-x-auto">
              <Table className="w-full min-w-[940px] table-fixed border-collapse">
                <TableHeader>
                  <TableRow className="border-b border-[#E5E9EF] bg-[#EEF4FA] hover:bg-[#EEF4FA]">
                    <TableHead className="w-[74px] border-r border-[#DCE4EE] bg-[#E8F0F8] px-2 py-3 text-center text-xs font-bold uppercase tracking-wide text-[#123B5A]">
                      Period
                    </TableHead>
                    <TableHead className="w-[124px] border-r border-[#DCE4EE] bg-[#E8F0F8] px-2 py-3 text-center text-xs font-bold uppercase tracking-wide text-[#123B5A]">
                      Time
                    </TableHead>
                    {DAYS_OF_WEEK.map((day) => {
                      const dayDate = getDateForWeekday(weekStart, day);
                      const isTodayCol = todayIso !== null && isoDateString(dayDate) === todayIso;
                      const holidayInfo = resolveDayHolidayInfo(day, dayDate, calendarConfig);
                      return (
                        <TableHead
                          key={day}
                          className={cn(
                            "border-r border-[#DCE4EE] px-2 py-2.5 last:border-r-0 text-center",
                            holidayInfo.isHoliday
                              ? "bg-slate-100/90 text-slate-600"
                              : isTodayCol
                                ? "bg-[#123B5A]/10 text-[#123B5A]"
                                : "text-[#1E293B]"
                          )}
                        >
                          <div className="text-xs font-bold">{day}</div>
                          <div
                            className={cn(
                              "mt-0.5 text-[11px] font-medium",
                              isTodayCol ? "text-[#123B5A]" : "text-[#64748B]"
                            )}
                          >
                            {formatShortMonthDay(dayDate)}
                          </div>
                        </TableHead>
                      );
                    })}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {periodRows.map((row) => {
                    const periodLabel = formatShortPeriodName(row.name, row.periodNumber);
                    const compactTime =
                      row.startTime && row.endTime
                        ? formatCompactTimeRange(formatTimeRange12h(row.startTime, row.endTime))
                        : "Time not set";

                    return (
                      <TableRow
                        key={`period-${row.periodNumber}`}
                        className="border-b border-[#E5E9EF] last:border-b-0 hover:bg-transparent"
                      >
                        <TableCell
                          className="border-r border-[#E5E9EF] bg-[#F4F7FB] px-2 py-3 text-center align-middle"
                          title={row.name}
                        >
                          <span className="inline-flex rounded-md bg-[#123B5A]/10 px-2 py-0.5 text-xs font-bold text-[#123B5A]">
                            {periodLabel}
                          </span>
                        </TableCell>
                        <TableCell className="border-r border-[#E5E9EF] bg-white px-2 py-3 text-center align-middle text-[11.5px] font-medium text-[#475569] whitespace-nowrap">
                          {compactTime}
                        </TableCell>

                        {DAYS_OF_WEEK.map((day) => {
                          const dayDate = getDateForWeekday(weekStart, day);
                          const holidayInfo = resolveDayHolidayInfo(day, dayDate, calendarConfig);
                          if (holidayInfo.isHoliday) {
                            return (
                              <TableCell
                                key={day}
                                title={holidayInfo.label || "Holiday"}
                                className="border-r border-[#E5E9EF] last:border-r-0 bg-slate-50/90 p-2 text-center align-middle"
                              >
                                <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[10.5px] font-bold tracking-wider text-slate-600 uppercase">
                                  HOLIDAY
                                </span>
                              </TableCell>
                            );
                          }

                          const cellSlots = slotLookup.get(`${day}-${row.periodNumber}`) ?? [];
                          if (cellSlots.length === 0) {
                            return (
                              <TableCell
                                key={day}
                                className="border-r border-[#E5E9EF] last:border-r-0 p-1.5 text-center align-middle"
                              >
                                {canScheduleSlot ? (
                                  <button
                                    type="button"
                                    data-button-style="preserve"
                                    onClick={() => onAddSlot(day as TimetableDayOfWeek, row.sourceConfig)}
                                    title={`Schedule period for ${day} ${row.name}`}
                                    className="group inline-flex w-full min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-400 transition hover:border-[#123B5A]/40 hover:bg-[#F8FAFC] hover:text-[#123B5A] cursor-pointer"
                                  >
                                    <span className="group-hover:hidden">Free</span>
                                    <span className="hidden items-center gap-1 font-semibold group-hover:inline-flex">
                                      <Plus className="size-3" /> Add
                                    </span>
                                  </button>
                                ) : (
                                  <span className="inline-flex rounded-md border border-dashed border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-400">
                                    Free
                                  </span>
                                )}
                              </TableCell>
                            );
                          }

                          return (
                            <TableCell
                              key={day}
                              className="border-r border-[#E5E9EF] last:border-r-0 p-1.5 align-top"
                            >
                              <div className="space-y-1.5">
                                {cellSlots.map((slot) => {
                                  const isConflict = conflictingSlotIds.has(slot.id);
                                  const { roomLabel, isLab } = getSlotLocationInfo({
                                    room: slot.roomNumber,
                                    isLab: Boolean(slot.subjectType?.includes("Lab")),
                                    subject: slot.subjectName,
                                  });

                                  return (
                                    <div key={slot.id} className="group relative">
                                      <button
                                        type="button"
                                        data-button-style="preserve"
                                        onClick={() => onEditSlot(slot)}
                                        title={`Edit ${slot.subjectName} (${slot.subjectCode}) · ${slot.teacherName}${roomLabel ? ` · ${roomLabel}` : ""}`}
                                        className={cn(
                                          "flex w-full flex-col items-start gap-1 rounded-xl border p-2 text-left transition-all cursor-pointer",
                                          isConflict
                                            ? "border-rose-300 bg-rose-50/70 hover:border-rose-500"
                                            : "border-[#DCE4EE] bg-[#FAFBFD] hover:border-[#123B5A]/45 hover:bg-white hover:shadow-2xs"
                                        )}
                                      >
                                        <div className="flex w-full items-start justify-between gap-1 pr-4">
                                          <span className="line-clamp-2 text-[12px] font-bold leading-snug text-[#1E293B]">
                                            {slot.subjectName}
                                          </span>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-1">
                                          {slot.subjectCode && (
                                            <span className="rounded bg-[#E8F0F8] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#123B5A]">
                                              {slot.subjectCode}
                                            </span>
                                          )}
                                          {isLab && (
                                            <Badge className="h-4 gap-0.5 rounded-full border border-teal-200 bg-teal-50 px-1.5 text-[9.5px] font-semibold text-teal-800">
                                              <FlaskConical className="size-2.5" aria-hidden="true" />
                                              Lab
                                            </Badge>
                                          )}
                                          {isConflict && (
                                            <Badge className="h-4 rounded-full bg-rose-100 px-1.5 text-[9.5px] font-bold text-rose-800">
                                              Conflict
                                            </Badge>
                                          )}
                                        </div>
                                        {roomLabel && (
                                          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#475569]">
                                            <MapPin className="size-3 shrink-0 text-[#64748B]" aria-hidden="true" />
                                            <span className="line-clamp-1">{roomLabel}</span>
                                          </span>
                                        )}
                                        {slot.teacherName && (
                                          <span className="inline-flex items-center gap-1 text-[10.5px] text-[#64748B]">
                                            <User className="size-2.5 shrink-0 text-[#94A3B8]" aria-hidden="true" />
                                            <span className="line-clamp-1">{slot.teacherName}</span>
                                          </span>
                                        )}
                                      </button>
                                      <button
                                        data-icon-only="true"
                                        type="button"
                                        onClick={() =>
                                          onDeleteSlot(slot.id, slot.subjectCode, day as TimetableDayOfWeek)
                                        }
                                        className="absolute right-1.5 top-1.5 rounded p-1 text-slate-400 opacity-75 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 cursor-pointer"
                                        title="Delete Session"
                                        aria-label={`Delete ${slot.subjectName} on ${day}`}
                                      >
                                        <Trash2 className="size-3" />
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </TableCell>
                          );
                        })}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        ) : (
          /* Daily View */
          <div className="space-y-4 p-4 sm:p-6">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex gap-2 overflow-x-auto pb-1.5 xl:flex-wrap xl:pb-0">
                {DAYS_OF_WEEK.map((day) => {
                  const dayDate = getDateForWeekday(weekStart, day);
                  const holidayInfo = resolveDayHolidayInfo(day, dayDate, calendarConfig);
                  const count = holidayInfo.isHoliday
                    ? 0
                    : slots.filter((s) => s.dayOfWeek === day).length;
                  const active = selectedDay === day;

                  return (
                    <button
                      key={day}
                      type="button"
                      data-button-style="preserve"
                      onClick={() => onSelectDay(day as TimetableDayOfWeek)}
                      className={cn(
                        "inline-flex shrink-0 items-center gap-2 rounded-xl border px-3 py-1.5 text-[12.5px] font-bold transition-all cursor-pointer",
                        active
                          ? "border-[#123B5A] bg-[#123B5A] text-white shadow-xs"
                          : holidayInfo.isHoliday
                            ? "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                            : "border-[#E5E9EF] bg-white text-[#202936] hover:bg-[#EEF1F5]"
                      )}
                    >
                      <span>
                        {day}{" "}
                        <span
                          className={cn(
                            "text-[11px] font-normal",
                            active ? "text-white/80" : "text-[#788391]"
                          )}
                        >
                          {formatShortMonthDay(dayDate)}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.5 text-[10.5px]",
                          active
                            ? "bg-white/20 text-white font-bold"
                            : holidayInfo.isHoliday
                              ? "bg-slate-200/80 text-slate-600 font-semibold"
                              : "bg-[#EEF1F5] text-[#788391]"
                        )}
                      >
                        {holidayInfo.isHoliday ? "HOLIDAY" : count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Daily Navigation: Previous Day / Date Picker / Next Day / Today */}
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onShiftDay(-1)}
                  aria-label="Previous day"
                  className="rounded-lg border-[#D7DEE8] bg-white text-xs font-semibold"
                >
                  <ChevronLeft className="size-3.5" />
                  Prev Day
                </Button>
                <div className="relative inline-flex items-center">
                  <button
                    type="button"
                    data-button-style="preserve"
                    onClick={() => openNativePicker(dayPickerRef.current)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D7DEE8] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1E293B] hover:border-[#123B5A]/40 cursor-pointer"
                  >
                    <Calendar className="size-3.5 text-[#123B5A]" />
                    <span>{formatShortMonthDay(selectedDate)}</span>
                  </button>
                  <input
                    ref={dayPickerRef}
                    type="date"
                    aria-label="Select date for daily view"
                    value={isoDateString(selectedDate)}
                    onChange={(event) => {
                      if (event.target.value) {
                        const picked = new Date(`${event.target.value}T12:00:00`);
                        onSelectWeekStart(getWeekStartMonday(picked));
                        onSelectDay(getDefaultDay(picked) as TimetableDayOfWeek);
                      }
                    }}
                    className="pointer-events-none absolute inset-0 size-full opacity-0"
                    tabIndex={-1}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onShiftDay(1)}
                  aria-label="Next day"
                  className="rounded-lg border-[#D7DEE8] bg-white text-xs font-semibold"
                >
                  Next Day
                  <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
              <span>
                Showing schedule for{" "}
                <strong className="text-[#202936]">
                  {selectedDay}, {formatShortMonthDay(selectedDate)}
                </strong>
              </span>
              {selectedDayHoliday.isHoliday && (
                <Badge className="rounded-full border border-slate-200 bg-slate-100 text-slate-700 font-bold uppercase tracking-wider">
                  HOLIDAY · {selectedDayHoliday.label}
                </Badge>
              )}
            </div>

            {selectedDayHoliday.isHoliday ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/90 p-8 text-center">
                <span className="inline-flex rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-bold tracking-wider text-slate-600 uppercase">
                  HOLIDAY
                </span>
                <p className="mt-3 text-sm font-semibold text-slate-800">
                  {selectedDay} ({formatShortMonthDay(selectedDate)}) is a non-working day
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Configured via institution {selectedDayHoliday.reason === "ACADEMIC_HOLIDAY" ? "academic holiday calendar" : "working-day policy"} ({selectedDayHoliday.label}).
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {periodRows.map((row) => {
                  const dayPeriodSlots = slotLookup.get(`${selectedDay}-${row.periodNumber}`) ?? [];
                  const compactTime =
                    row.startTime && row.endTime
                      ? formatTimeRange12h(row.startTime, row.endTime)
                      : "Time not set";

                  if (dayPeriodSlots.length === 0) {
                    return (
                      <div
                        key={`daily-p-${row.periodNumber}`}
                        className="flex flex-col justify-between gap-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50/40 px-5 py-3.5 sm:flex-row sm:items-center"
                      >
                        <div className="flex items-center gap-4">
                          <div className="flex size-11 shrink-0 flex-col items-center justify-center rounded-xl border border-[#E5E9EF] bg-white text-center font-bold text-[#64748B]">
                            <span className="text-[10px] uppercase">Period</span>
                            <span className="text-[15px] leading-none font-extrabold">
                              {row.periodNumber}
                            </span>
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-slate-500">Free Period</p>
                            <p className="text-xs text-slate-400">{compactTime}</p>
                          </div>
                        </div>
                        {canScheduleSlot && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => onAddSlot(selectedDay, row.sourceConfig)}
                            className="self-start sm:self-center rounded-lg text-xs font-semibold"
                          >
                            <Plus className="size-3.5 mr-1" />
                            Schedule Slot
                          </Button>
                        )}
                      </div>
                    );
                  }

                  return dayPeriodSlots.map((slot) => {
                    const { roomLabel, isLab } = getSlotLocationInfo({
                      room: slot.roomNumber,
                      isLab: Boolean(slot.subjectType?.includes("Lab")),
                      subject: slot.subjectName,
                    });
                    const isConflict = conflictingSlotIds.has(slot.id);

                    return (
                      <Card
                        key={slot.id}
                        className={cn(
                          "rounded-2xl border-[#E5E9EF] bg-white py-4 shadow-xs transition-all",
                          isConflict && "border-rose-300 bg-rose-50/40"
                        )}
                      >
                        <CardContent className="flex flex-col justify-between gap-3 px-5 sm:flex-row sm:items-center">
                          <div className="flex items-start gap-4">
                            <div className="flex size-11 shrink-0 flex-col items-center justify-center rounded-xl border border-[#E5E9EF] bg-[#EEF4FA] text-center font-bold text-[#123B5A]">
                              <span className="text-[10px] font-bold uppercase">Period</span>
                              <span className="text-[15px] leading-none font-extrabold">
                                {slot.periodNumber}
                              </span>
                            </div>
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[15px] font-bold text-[#202936]">
                                  {slot.subjectName}
                                </span>
                                {slot.subjectCode && (
                                  <Badge
                                    variant="secondary"
                                    className="rounded-md bg-[#E8F0F8] font-mono text-[11px] font-bold text-[#123B5A]"
                                  >
                                    {slot.subjectCode}
                                  </Badge>
                                )}
                                {isLab && (
                                  <Badge className="gap-1 rounded-full border border-teal-200 bg-teal-50 text-teal-800">
                                    <FlaskConical className="size-3" />
                                    Lab
                                  </Badge>
                                )}
                                {isConflict && (
                                  <Badge className="rounded-full bg-rose-100 text-rose-800 font-bold">
                                    Conflict
                                  </Badge>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-4 text-[13px] text-[#64748B]">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="size-3.5" />
                                  {compactTime}
                                </span>
                                {roomLabel && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="size-3.5" />
                                    {roomLabel}
                                  </span>
                                )}
                                {slot.teacherName && (
                                  <span className="inline-flex items-center gap-1">
                                    <User className="size-3.5" />
                                    {slot.teacherName}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-start sm:self-center">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => onEditSlot(slot)}
                              className="rounded-lg text-xs font-semibold"
                            >
                              Edit
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                onDeleteSlot(slot.id, slot.subjectCode, selectedDay)
                              }
                              aria-label={`Delete ${slot.subjectName}`}
                              className="rounded-lg text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  });
                })}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
