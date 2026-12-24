"use client"

import * as React from "react"
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Layers,
  MapPin,
  Printer,
  RefreshCw,
  Sparkles,
  Users,
} from "lucide-react"

import { cn } from "@/lib/utils"
import {
  EmptyState,
  ErrorState,
  LoadingState,
  StatCard,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/shared"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  getDepartmentTimetableAndAttendance,
  getTimetablePageData,
} from "@/lib/services/teacher.service"
import { computeWeeklyTeachingHours, formatTimeRange12h } from "@/lib/time-utils"
import {
  formatCompactTimeRange,
  formatShortClassSection,
  formatShortPeriodName,
  formatShortRoom,
  formatShortSubject,
} from "@/lib/teacher/timetable-format"
import {
  DAYS_OF_WEEK,
  type TimetableCalendarConfig,
  buildClassSectionSummary,
  buildWeeklyPeriodRows,
  filterTeachingSlots,
  formatShortMonthDay,
  formatWeekRangeLabel,
  getDateForWeekday,
  getDefaultDay,
  getPrimarySubjectLabel,
  getSlotLocationInfo,
  getWeekStartMonday,
  isoDateString,
  resolveDayHolidayInfo,
  shiftDaySelection,
  shiftWeekDate,
} from "@/lib/teacher/timetable-view"
import { downloadWeeklyTimetablePdf } from "@/lib/timetable/pdf-export"
import type {
  DepartmentFacultySchedule,
  SubjectAllocation,
  TeacherTimetablePeriod,
  TimetableDay,
  TimetableSlot,
} from "@/types/teacher"
import { useTeacherRole } from "../teacher-role-context"

function detectLivePeriodId(slots: TimetableSlot[]): string | null {
  const now = new Date()
  const currentDay = getDefaultDay(now)
  const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`
  const live = filterTeachingSlots(slots).find(
    (s) =>
      s.day === currentDay &&
      hhmm >= s.startTime &&
      hhmm <= s.endTime &&
      s.status !== "cancelled"
  )
  return live?.id ?? null
}

export type TimetableInitialData = Awaited<ReturnType<typeof getTimetablePageData>>

export function TeacherTimetableClient({
  initialData = null,
}: {
  initialData?: TimetableInitialData | null
}) {
  const { academicYear, slug, role, user, isSchoolMode } = useTeacherRole()
  const isHod = role === "hod"

  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)
  const [slots, setSlots] = React.useState<TimetableSlot[]>(
    initialData?.slots ?? []
  )
  const [allocations, setAllocations] = React.useState<SubjectAllocation[]>(
    initialData?.subjectAllocs ?? []
  )
  const [deptSchedules, setDeptSchedules] = React.useState<DepartmentFacultySchedule[]>(
    initialData?.deptSchedules ?? []
  )
  const [periods, setPeriods] = React.useState<TeacherTimetablePeriod[]>(
    (initialData?.periods ?? []).map((period) => ({
      ...period,
      type: period.type.toLowerCase() as TeacherTimetablePeriod["type"],
    }))
  )
  const [calendarConfig, setCalendarConfig] = React.useState<TimetableCalendarConfig | null>(
    initialData?.calendarConfig ?? null
  )
  const [viewMode, setViewMode] = React.useState<"weekly" | "day" | "department">("weekly")
  const [highlightFilter, setHighlightFilter] = React.useState<
    "all" | "teaching" | "lab_mentoring" | "substituted" | null
  >(null)
  const [selectedDay, setSelectedDay] = React.useState<TimetableDay>(() =>
    getDefaultDay()
  )
  const [weekStart, setWeekStart] = React.useState(() => getWeekStartMonday(new Date()))
  const [todayIso, setTodayIso] = React.useState<string | null>(null)
  const [activeSlotId, setActiveSlotId] = React.useState<string | null>(() => {
    if (!initialData?.slots) return null
    const teaching = filterTeachingSlots(initialData.slots)
    const liveId = detectLivePeriodId(teaching)
    const fallback =
      teaching.find((s) => s.day === getDefaultDay() && s.status !== "cancelled") ??
      teaching.find((s) => s.status !== "cancelled") ??
      null
    return liveId ?? fallback?.id ?? null
  })
  const hasLoadedBaseRef = React.useRef(Boolean(initialData))
  const weekPickerRef = React.useRef<HTMLInputElement>(null)

  React.useEffect(() => {
    setTodayIso(isoDateString(new Date()))
  }, [])

  const loadTimetable = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [{ slots: tt, subjectAllocs: subs, periods: configuredPeriods, calendarConfig: cal }, deptRes] =
        await Promise.all([
          getTimetablePageData(slug),
          isHod
            ? getDepartmentTimetableAndAttendance(selectedDay).catch(() => null)
            : Promise.resolve(null),
        ])
      setSlots(tt)
      setAllocations(subs)
      setPeriods(
        isSchoolMode
          ? (configuredPeriods ?? []).map((period) => ({
              ...period,
              type: period.type.toLowerCase() as TeacherTimetablePeriod["type"],
            }))
          : []
      )
      if (isSchoolMode && cal) setCalendarConfig(cal)
      if (deptRes) setDeptSchedules(deptRes.schedules)
      hasLoadedBaseRef.current = true
      const teaching = filterTeachingSlots(tt)
      const liveId = detectLivePeriodId(teaching)
      const fallback =
        teaching.find((s) => s.day === getDefaultDay() && s.status !== "cancelled") ??
        teaching.find((s) => s.status !== "cancelled") ??
        null
      setActiveSlotId(liveId ?? fallback?.id ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load timetable.")
    } finally {
      setLoading(false)
    }
  }, [slug, isHod, selectedDay])

  React.useEffect(() => {
    if (hasLoadedBaseRef.current) return
    let active = true
    Promise.all([
      getTimetablePageData(slug),
      isHod
        ? getDepartmentTimetableAndAttendance(selectedDay).catch(() => null)
        : Promise.resolve(null),
    ])
      .then(([{ slots: tt, subjectAllocs: subs, periods: configuredPeriods, calendarConfig: cal }, deptRes]) => {
        if (!active) return
        setSlots(tt)
        setAllocations(subs)
        setPeriods(
          isSchoolMode
            ? (configuredPeriods ?? []).map((period) => ({
                ...period,
                type: period.type.toLowerCase() as TeacherTimetablePeriod["type"],
              }))
            : []
        )
        if (isSchoolMode && cal) setCalendarConfig(cal)
        if (deptRes) setDeptSchedules(deptRes.schedules)
        hasLoadedBaseRef.current = true
        const teaching = filterTeachingSlots(tt)
        const liveId = detectLivePeriodId(teaching)
        const fallback =
          teaching.find((s) => s.day === getDefaultDay() && s.status !== "cancelled") ??
          teaching.find((s) => s.status !== "cancelled") ??
          null
        setActiveSlotId(liveId ?? fallback?.id ?? null)
        setError(null)
      })
      .catch((err) => {
        if (!active) return
        setError(err instanceof Error ? err.message : "Failed to load timetable.")
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [slug, isHod, selectedDay])

  // When HoD changes selectedDay in Department view, refresh only department day schedules.
  React.useEffect(() => {
    if (!isHod || !hasLoadedBaseRef.current) return
    let active = true
    getDepartmentTimetableAndAttendance(selectedDay)
      .then((res) => {
        if (active && res?.schedules) setDeptSchedules(res.schedules)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [isHod, selectedDay])

  if (loading) {
    return (
      <LoadingState
        title="Loading Weekly Class Timetable"
        description="Fetching your weekly schedule and workload summary..."
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Unable to load timetable"
        description={error}
        onRetry={() => void loadTimetable()}
      />
    )
  }

  const teachingSlots = filterTeachingSlots(slots)
  const daySlots = teachingSlots
    .filter((slot) => slot.day === selectedDay)
    .sort((a, b) => a.period - b.period)

  const totalPeriods = teachingSlots.length
  const totalHours = computeWeeklyTeachingHours(teachingSlots)
  const labPeriods = teachingSlots.filter((s) => getSlotLocationInfo(s).isLab).length
  const mentoringPeriods = teachingSlots.filter(
    (s) => s.subjectCode === "MENTOR" || /mentor/i.test(s.subject)
  ).length
  const substitutedCount = teachingSlots.filter((s) => s.isSubstituted).length

  const slotLookup = new Map<string, TimetableSlot[]>()
  for (const slot of teachingSlots) {
    const key = `${slot.day}-${slot.period}`
    const existing = slotLookup.get(key) ?? []
    existing.push(slot)
    slotLookup.set(key, existing)
  }

  const activePeriods = isSchoolMode ? periods : []
  const activeCalendarConfig = isSchoolMode ? calendarConfig : null
  const periodRows = buildWeeklyPeriodRows(activePeriods, teachingSlots)
  const selectedDate = getDateForWeekday(weekStart, selectedDay)
  const weekEnd = getDateForWeekday(weekStart, "Sunday")

  const goToToday = () => {
    const today = new Date()
    const targetDay = getDefaultDay(today)
    const todayStr = isoDateString(today)
    setWeekStart(getWeekStartMonday(today))
    setSelectedDay(targetDay)
    setTodayIso(todayStr)
    if (viewMode === "department") {
      setViewMode("weekly")
    }
    const liveId = detectLivePeriodId(teachingSlots)
    const dayFallback =
      teachingSlots.find((s) => s.day === targetDay && s.status !== "cancelled") ??
      teachingSlots.find((s) => s.status !== "cancelled") ??
      null
    const targetSlotId = liveId ?? dayFallback?.id ?? null
    if (targetSlotId) {
      setActiveSlotId(targetSlotId)
    }
    window.requestAnimationFrame(() => {
      const targetEl =
        (targetSlotId ? document.getElementById(`tt-slot-${targetSlotId}`) : null) ??
        document.getElementById(`tt-day-col-${targetDay}`)
      targetEl?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" })
    })
  }
  const shiftWeek = (amount: number) => {
    setWeekStart((current) => shiftWeekDate(current, amount))
  }
  const shiftDay = (amount: number) => {
    const next = shiftDaySelection(weekStart, selectedDay, amount)
    setWeekStart(next.weekStart)
    setSelectedDay(next.selectedDay)
  }
  const handleSelectHighlightSlot = (val: string) => {
    setActiveSlotId(val)
    const matched = teachingSlots.find((s) => s.id === val)
    if (matched) {
      setSelectedDay(matched.day)
      if (viewMode === "department") {
        setViewMode("weekly")
      }
    }
    window.requestAnimationFrame(() => {
      const el = document.getElementById(`tt-slot-${val}`)
      el?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" })
    })
  }
  const openWeekPicker = () => {
    const input = weekPickerRef.current
    if (!input) return
    try {
      const pickerInput = input as HTMLInputElement & { showPicker?: () => void }
      if (typeof pickerInput.showPicker === "function") {
        pickerInput.showPicker()
        return
      }
    } catch {
      // Fallback to focus + click if browser blocks showPicker
    }
    input.focus()
    input.click()
  }
  const printTimetable = () => window.print()

  const toggleHighlightFilter = (
    nextFilter: "all" | "teaching" | "lab_mentoring" | "substituted"
  ) => {
    setHighlightFilter((current) => {
      const resolved = current === nextFilter ? null : nextFilter
      if (resolved && viewMode === "department") {
        setViewMode("weekly")
      }
      return resolved
    })
    window.requestAnimationFrame(() => {
      document
        .getElementById("teacher-timetable-matrix-card")
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" })
    })
  }

  const slotMatchesHighlight = (slot: TimetableSlot): boolean => {
    if (!highlightFilter) return false
    const isLabOrMentor =
      getSlotLocationInfo(slot).isLab ||
      slot.subjectCode === "MENTOR" ||
      /mentor/i.test(slot.subject)
    if (highlightFilter === "all") return true
    if (highlightFilter === "teaching") return !isLabOrMentor && slot.status !== "cancelled"
    if (highlightFilter === "lab_mentoring") return isLabOrMentor
    if (highlightFilter === "substituted") return Boolean(slot.isSubstituted)
    return false
  }

  const classSectionSummary = buildClassSectionSummary(allocations, teachingSlots)
  const summarySubtitleParts = [
    isHod && user.department ? user.department : null,
    classSectionSummary ? `Classes: ${classSectionSummary}` : null,
    `Academic Year: ${academicYear}`,
  ].filter(Boolean)
  const summarySubtitle = summarySubtitleParts.join(" · ")

  return (
    <div id="teacher-timetable-print-root" className="teacher-timetable-print-root space-y-6">
      <style>{`
        @page { size: landscape; margin: 10mm; }
        @media print {
          body { background: white !important; }
          #teacher-timetable-print-root > :not(.teacher-timetable-print-only) {
            display: none !important;
          }
          .teacher-timetable-print-only {
            display: block !important;
            position: static !important;
            width: 100% !important;
            background: white !important;
            color: #111827 !important;
          }
          .teacher-timetable-print-only table {
            width: 100% !important;
            table-layout: fixed !important;
            border-collapse: collapse !important;
            font-size: 8pt !important;
          }
          .teacher-timetable-print-only th,
          .teacher-timetable-print-only td {
            border: 1px solid #cbd5e1 !important;
            padding: 6px !important;
            vertical-align: top !important;
            word-break: break-word !important;
          }
          .teacher-timetable-print-only th {
            background: #f1f5f9 !important;
            font-weight: 700 !important;
          }
        }
      `}</style>

      {/* Dedicated Print-Only Timetable Container */}
      <div className="teacher-timetable-print-only hidden" aria-hidden="true">
        <div className="mb-3 flex items-baseline justify-between border-b border-slate-300 pb-2">
          <div>
            <h1 className="text-lg font-bold text-slate-900">Weekly Class Timetable</h1>
            <p className="text-xs text-slate-600">
              {user.name} · {summarySubtitle}
            </p>
          </div>
          <p className="text-xs text-slate-600">
            Week: {isoDateString(weekStart)} – {isoDateString(weekEnd)}
          </p>
        </div>
        <table>
          <thead>
            <tr>
              <th style={{ width: "8%" }}>Period</th>
              <th style={{ width: "13%" }}>Time</th>
              {DAYS_OF_WEEK.map((day) => (
                <th key={day}>{day}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {periodRows.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ textAlign: "center", padding: "16px" }}>
                  No timetable periods scheduled.
                </td>
              </tr>
            ) : (
              periodRows.map((row) => (
                <tr key={row.periodNumber}>
                  <th>{formatShortPeriodName(row.name, row.periodNumber)}</th>
                  <td>
                    {row.startTime && row.endTime
                      ? formatCompactTimeRange(formatTimeRange12h(row.startTime, row.endTime))
                      : "Time not set"}
                  </td>
                  {DAYS_OF_WEEK.map((day) => {
                    const dayDate = getDateForWeekday(weekStart, day)
                    const holidayInfo = resolveDayHolidayInfo(day, dayDate, activeCalendarConfig)
                    if (holidayInfo.isHoliday) {
                      return (
                        <td key={day} style={{ textAlign: "center", background: "#f8fafc", fontWeight: 700 }}>
                          HOLIDAY
                        </td>
                      )
                    }
                    const entries = slotLookup.get(`${day}-${row.periodNumber}`) ?? []
                    if (entries.length === 0) {
                      return <td key={day}>Free</td>
                    }
                    return (
                      <td key={day}>
                        {entries.map((entry, idx) => {
                          const { roomLabel } = getSlotLocationInfo(entry)
                          return (
                            <div
                              key={entry.id}
                              style={
                                idx > 0
                                  ? {
                                      marginTop: "4px",
                                      paddingTop: "4px",
                                      borderTop: "1px dashed #cbd5e1",
                                    }
                                  : undefined
                              }
                            >
                              <strong>{getPrimarySubjectLabel(entry.subjectCode, entry.subject, "Class")}</strong>
                              <br />
                              {formatShortClassSection(entry.className, entry.section)}
                              {roomLabel && (
                                <>
                                  <br />
                                  {roomLabel}
                                </>
                              )}
                              {entry.status && entry.status !== "active" && (
                                <>
                                  <br />
                                  <em>
                                    {entry.status === "cancelled"
                                      ? "Cancelled"
                                      : entry.status === "rescheduled"
                                        ? "Rescheduled"
                                        : entry.status}
                                  </em>
                                </>
                              )}
                            </div>
                          )
                        })}
                      </td>
                    )
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Workload Summary KPI Strip (Clickable only where filtering highlights slots) */}
      <section
        aria-label="Workload Summary"
        className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
      >
        <StatCard
          label="Weekly Periods"
          value={totalPeriods}
          icon={<Calendar />}
          tone="brand"
          description="Click to highlight all periods"
          active={highlightFilter === "all"}
          onClick={() => toggleHighlightFilter("all")}
        />
        <StatCard
          label="Teaching Hours / Week"
          value={`${totalHours} hrs`}
          icon={<Clock />}
          tone="primary"
          description="Scheduled weekly teaching hours"
        />
        <StatCard
          label="Lab & Mentoring Slots"
          value={labPeriods + mentoringPeriods}
          icon={<Layers />}
          tone="teal"
          description={`${labPeriods} Lab · ${mentoringPeriods} Mentorship`}
          active={labPeriods + mentoringPeriods > 0 ? highlightFilter === "lab_mentoring" : undefined}
          onClick={labPeriods + mentoringPeriods > 0 ? () => toggleHighlightFilter("lab_mentoring") : undefined}
        />
        <StatCard
          label="Substitutions Assigned"
          value={substitutedCount}
          icon={<RefreshCw />}
          tone="warning"
          description={substitutedCount > 0 ? "Click to highlight coverage slots" : "No substitutions assigned"}
          active={substitutedCount > 0 ? highlightFilter === "substituted" : undefined}
          onClick={substitutedCount > 0 ? () => toggleHighlightFilter("substituted") : undefined}
        />
      </section>

      {/* Main Timetable Card */}
      <Tabs
        value={viewMode}
        onValueChange={(value) => {
          if (value === "weekly" || value === "day" || value === "department") {
            setViewMode(value)
          }
        }}
        className="w-full space-y-4"
      >
        <Card
          id="teacher-timetable-matrix-card"
          className="overflow-hidden rounded-2xl border-[#E5E9EF] bg-white shadow-xs"
        >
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
                  {substitutedCount > 0 && (
                    <Badge variant="teal" className="gap-1">
                      <RefreshCw className="size-3" />
                      {substitutedCount} Substituted
                    </Badge>
                  )}
                </div>
                <CardDescription className="flex flex-wrap items-center gap-2 text-[13px] text-[#64748B]">
                  {isHod && user.department && (
                    <span className="inline-flex items-center rounded-md bg-[#F1F5F9] px-2 py-0.5 text-xs font-semibold text-[#123B5A]">
                      {user.department}
                    </span>
                  )}
                  <span className="inline-flex items-center rounded-md bg-[#F1F5F9] px-2 py-0.5 text-xs font-semibold text-[#1E293B]">
                    Class &amp; Section: {classSectionSummary || "All Assigned Classes"}
                  </span>
                  <span className="inline-flex items-center rounded-md bg-[#EEF2FF] px-2 py-0.5 text-xs font-semibold text-[#123B5A]">
                    Academic Year: {academicYear}
                  </span>
                </CardDescription>
              </div>
            </div>

            <div className="w-full sm:w-auto">
              <TabsList className="w-full sm:w-auto">
                <TabsTrigger value="day" icon={<Clock className="size-3.5" />}>
                  Daily View
                </TabsTrigger>
                <TabsTrigger value="weekly" icon={<Calendar className="size-3.5" />}>
                  Weekly View
                </TabsTrigger>
                {isHod && (
                  <TabsTrigger value="department" icon={<Users className="size-3.5" />}>
                    Department ({deptSchedules.length})
                  </TabsTrigger>
                )}
              </TabsList>
            </div>
          </CardHeader>

          {/* Week Navigation & Export Toolbar */}
          <div className="flex flex-col gap-3 border-b border-[#E5E9EF] bg-[#F8FAFC] px-4 py-3 lg:flex-row lg:items-center lg:justify-between sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                onClick={() => (viewMode === "day" ? shiftDay(-1) : shiftWeek(-1))}
                aria-label={viewMode === "day" ? "Previous day" : "Previous week"}
                title={viewMode === "day" ? "Previous day" : "Previous week"}
                className="rounded-lg border-[#D7DEE8] bg-white hover:bg-[#EEF2F6] hover:text-[#123B5A]"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <div className="relative inline-flex items-center">
                <button
                  type="button"
                  data-button-style="preserve"
                  onClick={openWeekPicker}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#D7DEE8] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E293B] shadow-2xs transition-colors hover:border-[#123B5A]/40 hover:bg-[#F8FAFC]"
                >
                  <Calendar className="size-3.5 text-[#123B5A]" aria-hidden="true" />
                  <span>Week: {formatWeekRangeLabel(weekStart)}</span>
                </button>
                <input
                  ref={weekPickerRef}
                  id="timetable-week-picker"
                  type="date"
                  aria-label="Select week date"
                  value={isoDateString(weekStart)}
                  onChange={(event) => {
                    if (event.target.value) {
                      const picked = new Date(`${event.target.value}T12:00:00`)
                      setWeekStart(getWeekStartMonday(picked))
                      setSelectedDay(getDefaultDay(picked))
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
                onClick={() => (viewMode === "day" ? shiftDay(1) : shiftWeek(1))}
                aria-label={viewMode === "day" ? "Next day" : "Next week"}
                title={viewMode === "day" ? "Next day" : "Next week"}
                className="rounded-lg border-[#D7DEE8] bg-white hover:bg-[#EEF2F6] hover:text-[#123B5A]"
              >
                <ChevronRight className="size-4" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={goToToday}
                className="rounded-lg border-[#D7DEE8] bg-white text-xs font-semibold text-[#123B5A] hover:bg-[#EEF1F5] hover:text-[#123B5A]"
              >
                Today
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={printTimetable}
                className="rounded-lg border-[#D7DEE8] bg-white text-xs font-semibold text-[#1E293B] hover:bg-[#EEF2F6]"
              >
                <Printer className="size-3.5" aria-hidden="true" />
                Print
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  downloadWeeklyTimetablePdf({
                    heading: "Weekly Class Timetable",
                    subtitle: summarySubtitle,
                    weekStart,
                    periodRows,
                    entries: teachingSlots.map((s) => ({
                      id: s.id,
                      day: s.day,
                      periodNumber: s.period,
                      subjectName: s.subject || s.subjectCode || "Class",
                      subjectCode: s.subjectCode,
                      secondaryLine: formatShortClassSection(s.className, s.section),
                      room: s.room,
                      isLab: getSlotLocationInfo(s).isLab,
                      status: s.status,
                    })),
                    calendarConfig: activeCalendarConfig,
                    fileName: `weekly-class-timetable-${isoDateString(weekStart)}.pdf`,
                  })
                }
                className="rounded-lg border-[#D7DEE8] bg-white text-xs font-semibold text-[#1E293B] hover:bg-[#EEF2F6]"
              >
                <Download className="size-3.5" aria-hidden="true" />
                Download PDF
              </Button>
              {highlightFilter && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setHighlightFilter(null)}
                  className="rounded-lg bg-amber-50 text-xs font-semibold text-[#123B5A] hover:bg-amber-100"
                >
                  Clear Highlight
                </Button>
              )}
            </div>
          </div>

          <CardContent className="p-0">
            {/* Weekly Matrix View */}
            <TabsContent value="weekly" className="mt-0">
              {periodRows.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    compact
                    title="No timetable periods scheduled"
                    description="Your weekly teaching periods have not been assigned for this academic year yet."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table className="w-full min-w-[920px] table-fixed border-collapse">
                    <TableHeader>
                      <TableRow className="border-b border-[#E5E9EF] bg-[#F8FAFC] hover:bg-[#F8FAFC]">
                        <TableHead className="w-[74px] border-r border-[#E5E9EF] bg-[#F8FAFC] px-2 py-3 text-center text-xs font-bold uppercase tracking-wide text-[#202936]">
                          Period
                        </TableHead>
                        <TableHead className="w-[126px] border-r border-[#E5E9EF] bg-[#F8FAFC] px-2.5 py-3 text-center text-xs font-bold uppercase tracking-wide text-[#202936]">
                          Time
                        </TableHead>
                        {DAYS_OF_WEEK.map((day) => {
                          const dayDate = getDateForWeekday(weekStart, day)
                          const isTodayColumn = todayIso !== null && isoDateString(dayDate) === todayIso
                          return (
                            <TableHead
                              key={day}
                              id={`tt-day-col-${day}`}
                              className={cn(
                                "border-r border-[#E5E9EF] px-2 py-2.5 last:border-r-0 text-center",
                                isTodayColumn
                                  ? "bg-[#123B5A]/10 text-[#123B5A]"
                                  : "text-[#202936]"
                              )}
                            >
                              <div className="flex items-center justify-center gap-1.5 text-xs font-bold">
                                <span>{day}</span>
                                {isTodayColumn && (
                                  <span className="rounded-full bg-[#F5A000] px-1.5 py-0.5 text-[9.5px] font-bold leading-none text-[#123B5A] uppercase">
                                    Today
                                  </span>
                                )}
                              </div>
                              <div
                                className={cn(
                                  "mt-0.5 text-[11px] font-medium",
                                  isTodayColumn ? "text-[#123B5A]" : "text-[#64748B]"
                                )}
                              >
                                {formatShortMonthDay(dayDate)}
                              </div>
                            </TableHead>
                          )
                        })}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {periodRows.map((row) => {
                        const periodLabel = formatShortPeriodName(
                          row.name,
                          row.periodNumber
                        )
                        const compactTime =
                          row.startTime && row.endTime
                            ? formatCompactTimeRange(
                                formatTimeRange12h(row.startTime, row.endTime)
                              )
                            : "Time not set"

                        return (
                          <TableRow
                            key={`period-${row.periodNumber}`}
                            className="border-b border-[#E5E9EF] last:border-b-0 hover:bg-transparent"
                          >
                            <TableCell
                              className="border-r border-[#E5E9EF] bg-[#F8FAFC]/90 px-2 py-3 text-center align-middle"
                              title={row.name}
                            >
                              <span className="inline-flex rounded-md bg-[#123B5A]/8 px-2 py-0.5 text-xs font-bold text-[#123B5A]">
                                {periodLabel}
                              </span>
                            </TableCell>
                            <TableCell className="border-r border-[#E5E9EF] bg-white px-2 py-3 text-center align-middle text-[11.5px] font-medium text-[#475569] whitespace-nowrap">
                              {compactTime}
                            </TableCell>
                            {DAYS_OF_WEEK.map((day) => {
                              const dayDate = getDateForWeekday(weekStart, day)
                              const holidayInfo = resolveDayHolidayInfo(day, dayDate, activeCalendarConfig)
                              if (holidayInfo.isHoliday) {
                                return (
                                  <TableCell
                                    key={day}
                                    title={holidayInfo.label || "Holiday"}
                                    className="border-r border-[#E5E9EF] last:border-r-0 bg-rose-50/40 p-2 text-center align-middle"
                                  >
                                    <span className="inline-flex items-center rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[10.5px] font-semibold tracking-wide text-rose-700">
                                      HOLIDAY
                                    </span>
                                  </TableCell>
                                )
                              }
                              const cellSlots =
                                slotLookup.get(`${day}-${row.periodNumber}`) ?? []
                              if (cellSlots.length === 0) {
                                return (
                                  <TableCell
                                    key={day}
                                    className="border-r border-[#E5E9EF] last:border-r-0 p-2 text-center align-middle"
                                  >
                                    <span className="text-[11px] font-medium text-slate-400">
                                      Free
                                    </span>
                                  </TableCell>
                                )
                              }

                              return (
                                <TableCell
                                  key={day}
                                  className="border-r border-[#E5E9EF] last:border-r-0 p-1.5 align-middle"
                                >
                                  <div className="space-y-1.5">
                                    {cellSlots.map((slot) => {
                                      const filterMatch = slotMatchesHighlight(slot)
                                      const isHighlighted = highlightFilter
                                        ? filterMatch
                                        : slot.id === activeSlotId
                                      const isDimmed = Boolean(highlightFilter && !filterMatch)
                                      const subjectTitle = getPrimarySubjectLabel(
                                        slot.subjectCode,
                                        slot.subject,
                                        "Scheduled Class"
                                      )
                                      const shortClassSec = formatShortClassSection(
                                        slot.className,
                                        slot.section
                                      )
                                      const { roomLabel } = getSlotLocationInfo(slot)

                                      return (
                                        <button
                                          key={slot.id}
                                          id={`tt-slot-${slot.id}`}
                                          type="button"
                                          data-button-style="preserve"
                                          title={`${slot.subject || subjectTitle}${slot.subjectCode ? ` (${slot.subjectCode})` : ""} · ${slot.className}-${slot.section}${roomLabel ? ` · ${roomLabel}` : ""}`}
                                          onClick={() => {
                                            setHighlightFilter(null)
                                            setActiveSlotId(slot.id)
                                          }}
                                          className={cn(
                                            "flex w-full flex-col items-center justify-center gap-0.5 rounded-lg border px-2 py-2 text-center transition-all",
                                            isDimmed && "opacity-40",
                                            slot.status === "cancelled"
                                              ? "border-rose-200 bg-rose-50/80 text-rose-950"
                                              : slot.status === "rescheduled"
                                                ? "border-violet-200 bg-violet-50/80 text-violet-950"
                                                : isHighlighted
                                                  ? "border-[#F5A000] bg-amber-50/90 ring-2 ring-[#F5A000]/40 shadow-2xs"
                                                  : slot.isSubstituted
                                                    ? "border-teal-200 bg-teal-50/60 text-teal-950"
                                                    : "border-transparent bg-transparent hover:border-[#123B5A]/30 hover:bg-[#F8FAFC]"
                                          )}
                                        >
                                          <span className="line-clamp-2 text-[12.5px] font-bold leading-snug text-[#1E293B]">
                                            {subjectTitle}
                                          </span>
                                          <span className="text-[11px] font-semibold text-[#123B5A]">
                                            {shortClassSec}
                                          </span>
                                          {roomLabel && (
                                            <span className="line-clamp-1 text-[10.5px] font-medium text-[#64748B]">
                                              {roomLabel}
                                            </span>
                                          )}
                                          {(slot.status === "cancelled" ||
                                            slot.status === "rescheduled" ||
                                            slot.isSubstituted) && (
                                            <div className="mt-0.5 flex flex-wrap items-center justify-center gap-1">
                                              {slot.status === "cancelled" && (
                                                <Badge className="h-4 rounded-full bg-rose-100 px-1.5 text-[9.5px] font-bold text-rose-800">
                                                  Cancelled
                                                </Badge>
                                              )}
                                              {slot.status === "rescheduled" && (
                                                <Badge className="h-4 rounded-full bg-violet-100 px-1.5 text-[9.5px] font-bold text-violet-800">
                                                  Rescheduled
                                                </Badge>
                                              )}
                                              {slot.isSubstituted && (
                                                <Badge className="h-4 rounded-full bg-teal-100 px-1.5 text-[9.5px] font-bold text-teal-800">
                                                  Sub
                                                </Badge>
                                              )}
                                            </div>
                                          )}
                                        </button>
                                      )
                                    })}
                                  </div>
                                </TableCell>
                              )
                            })}
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </TabsContent>

            {/* Daily View */}
            <TabsContent value="day" className="mt-0 space-y-4 p-4 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex gap-2 overflow-x-auto pb-1.5 sm:flex-wrap sm:pb-0">
                  {DAYS_OF_WEEK.map((day) => {
                    const count = teachingSlots.filter((s) => s.day === day).length
                    const active = selectedDay === day
                    const dayDate = getDateForWeekday(weekStart, day)
                    return (
                      <button
                        key={day}
                        type="button"
                        data-button-style="preserve"
                        onClick={() => setSelectedDay(day)}
                        className={cn(
                          "inline-flex shrink-0 items-center gap-2 rounded-xl border px-3 py-1.5 text-[13px] font-bold transition-all",
                          active
                            ? "border-[#123B5A] bg-[#123B5A] text-white shadow-xs"
                            : "border-[#E5E9EF] bg-white text-[#202936] hover:bg-[#EEF1F5]"
                        )}
                      >
                        <span>
                          {day}{" "}
                          <span
                            className={cn(
                              "font-normal text-[11px]",
                              active ? "text-white/80" : "text-[#788391]"
                            )}
                          >
                            {formatShortMonthDay(dayDate)}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-1.5 py-0.5 text-[11px]",
                            active
                              ? "bg-white/20 text-white font-bold"
                              : "bg-[#EEF1F5] text-[#788391]"
                          )}
                        >
                          {count}
                        </span>
                      </button>
                    )
                  })}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => shiftDay(-1)}
                    aria-label="Previous day"
                    className="rounded-lg border-[#D7DEE8] bg-white text-xs font-semibold"
                  >
                    <ChevronLeft className="size-3.5" />
                    Prev Day
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => shiftDay(1)}
                    aria-label="Next day"
                    className="rounded-lg border-[#D7DEE8] bg-white text-xs font-semibold"
                  >
                    Next Day
                    <ChevronRight className="size-3.5" />
                  </Button>
                </div>
              </div>

              <p className="text-xs font-medium text-[#64748B]">
                Showing schedule for{" "}
                <strong className="text-[#202936]">
                  {selectedDay}, {formatShortMonthDay(selectedDate)}
                </strong>
              </p>

              {resolveDayHolidayInfo(selectedDay, selectedDate, activeCalendarConfig).isHoliday ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50/90 p-8 text-center">
                  <span className="inline-flex rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-bold tracking-wider text-slate-600 uppercase">
                    HOLIDAY
                  </span>
                  <p className="mt-3 text-sm font-semibold text-slate-800">
                    {selectedDay} ({formatShortMonthDay(selectedDate)}) is a non-working day
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {resolveDayHolidayInfo(selectedDay, selectedDate, activeCalendarConfig).label}
                  </p>
                </div>
              ) : daySlots.length === 0 ? (
                <EmptyState
                  compact
                  title={`No periods on ${selectedDay}`}
                  description="You have no scheduled teaching periods for this day."
                />
              ) : (
                <div className="space-y-3">
                  {daySlots.map((slot) => {
                    const isActiveSlot = slot.id === activeSlotId
                    const subjectTitle = getPrimarySubjectLabel(
                      slot.subjectCode,
                      slot.subject,
                      "Scheduled Class"
                    )
                    const { roomLabel } = getSlotLocationInfo(slot)
                    return (
                      <Card
                        key={slot.id}
                        className={cn(
                          "py-4 rounded-2xl border-[#E5E9EF] bg-white shadow-xs transition-all",
                          slot.status === "cancelled"
                            ? "border-rose-200 bg-rose-50/40"
                            : slot.status === "rescheduled"
                              ? "border-violet-200 bg-violet-50/40"
                              : isActiveSlot
                                ? "border-[#F5A000] ring-2 ring-[#F5A000]/25"
                                : slot.isSubstituted
                                  ? "border-teal-200 bg-teal-50/40"
                                  : undefined
                        )}
                      >
                        <CardContent className="flex flex-col justify-between gap-3 px-5 sm:flex-row sm:items-center">
                          <div className="flex items-start gap-4">
                            <div
                              className={cn(
                                "flex size-11 shrink-0 flex-col items-center justify-center rounded-xl border text-center font-bold",
                                isActiveSlot
                                  ? "border-[#F5A000] bg-[#F5A000] text-[#123B5A]"
                                  : "border-[#E5E9EF] bg-[#EEF1F5] text-[#202936]"
                              )}
                            >
                              <span className="text-[10px] font-bold uppercase">Period</span>
                              <span className="text-[15px] leading-none font-extrabold">
                                {slot.period}
                              </span>
                            </div>

                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[15px] font-bold text-[#202936]">
                                  {subjectTitle}
                                </span>
                                <Badge
                                  variant="secondary"
                                  className="rounded-full bg-[#EEF1F5] text-[#202936]"
                                >
                                  {formatShortClassSection(slot.className, slot.section)}
                                </Badge>
                                {slot.status === "cancelled" && (
                                  <Badge className="border border-rose-200 bg-rose-50 text-rose-800">
                                    Cancelled
                                  </Badge>
                                )}
                                {slot.status === "rescheduled" && (
                                  <Badge className="border border-violet-200 bg-violet-50 text-violet-800">
                                    Rescheduled
                                  </Badge>
                                )}
                                {isActiveSlot && (
                                  <Badge className="gap-1 rounded-full bg-[#F5A000] text-[#123B5A] font-bold">
                                    <Sparkles className="size-3" />
                                    Active Slot
                                  </Badge>
                                )}
                                {slot.isSubstituted && (
                                  <Badge className="rounded-full border-teal-200 bg-teal-100 text-teal-800 font-bold">
                                    Substituted
                                  </Badge>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-4 text-[13px] text-[#64748B]">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="size-3.5" />
                                  {slot.startTime && slot.endTime
                                    ? formatTimeRange12h(slot.startTime, slot.endTime)
                                    : "Time not set"}
                                </span>
                                {roomLabel && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="size-3.5" />
                                    {roomLabel}
                                  </span>
                                )}
                                {slot.subjectCode && (
                                  <span className="font-mono text-xs text-[#64748B]">
                                    {slot.subjectCode}
                                  </span>
                                )}
                              </div>
                              {slot.notes &&
                                (slot.status === "cancelled" || slot.status === "rescheduled") && (
                                  <p className="text-xs text-muted-foreground">{slot.notes}</p>
                                )}
                              {slot.substitutedFor && (
                                <p className="text-[12.5px] font-bold text-[#123B5A]">
                                  Covering for {slot.substitutedFor}
                                  {slot.notes ? ` · ${slot.notes}` : ""}
                                </p>
                              )}
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    )
                  })}
                </div>
              )}
            </TabsContent>

            {/* Department & Faculty Daily Timetable (HoD View) */}
            {isHod && (
              <TabsContent value="department" className="mt-0 space-y-4 p-4 sm:p-6">
                <div className="flex gap-2 overflow-x-auto pb-1.5 sm:flex-wrap">
                  {DAYS_OF_WEEK.map((day) => {
                    const active = selectedDay === day
                    return (
                      <button
                        key={day}
                        type="button"
                        data-button-style="preserve"
                        onClick={() => setSelectedDay(day)}
                        className={cn(
                          "inline-flex shrink-0 items-center gap-2 rounded-xl border px-3 py-1.5 text-[13px] font-bold transition-all",
                          active
                            ? "border-[#123B5A] bg-[#123B5A] text-white shadow-xs"
                            : "border-[#E5E9EF] bg-white text-[#202936] hover:bg-[#EEF1F5]"
                        )}
                      >
                        {day}
                      </button>
                    )
                  })}
                </div>

                {deptSchedules.length === 0 ? (
                  <EmptyState
                    compact
                    title="No department faculty schedules found"
                    description="Timetable slots for department faculty will appear here."
                  />
                ) : (
                  <div className="space-y-3">
                    {deptSchedules.map((fac) => (
                      <Card
                        key={fac.teacherId}
                        className="rounded-2xl border-[#E5E9EF] bg-white py-4 shadow-xs"
                      >
                        <CardContent className="px-5 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-sm font-bold text-[#123B5A]">
                                  {fac.fullName}
                                </span>
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    "rounded-full text-[11px] font-bold",
                                    fac.attendanceStatus === "Present"
                                      ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                      : fac.attendanceStatus === "Substituted" ||
                                          fac.attendanceStatus === "On Leave"
                                        ? "border-amber-300 bg-amber-50 text-amber-800"
                                        : "border-[#E5E9EF] text-[#788391]"
                                  )}
                                >
                                  {fac.attendanceStatus}
                                </Badge>
                                {fac.currentSlot && (
                                  <Badge className="rounded-full bg-[#F5A000] text-[#123B5A] text-[11px] font-bold gap-1">
                                    <Sparkles className="size-3" />
                                    Live: P{fac.currentSlot.period} · {formatShortClassSection(fac.currentSlot.className, fac.currentSlot.section)}
                                  </Badge>
                                )}
                              </div>
                              <p className="text-xs text-[#788391] mt-0.5">
                                {fac.designation} · {fac.weeklyPeriods} periods/wk ({fac.weeklyHours} hrs)
                              </p>
                            </div>
                          </div>

                          {fac.todaySlots.length === 0 ? (
                            <p className="text-xs text-[#788391]">
                              No scheduled classes on {selectedDay}.
                            </p>
                          ) : (
                            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                              {fac.todaySlots.map((slot) => (
                                <div
                                  key={slot.slotId}
                                  className={cn(
                                    "rounded-xl border p-2.5 text-xs",
                                    slot.isCurrentPeriod
                                      ? "border-[#F5A000] bg-amber-50/70 ring-1 ring-[#F5A000]/40"
                                      : slot.isSubstituted
                                        ? "border-amber-200 bg-amber-50/40"
                                        : "border-[#E5E9EF] bg-[#EEF1F5]/30"
                                  )}
                                >
                                  <div className="flex items-center justify-between gap-1 font-bold text-[#123B5A]">
                                    <span>
                                      P{slot.period} · {formatShortClassSection(slot.className, slot.section)}
                                    </span>
                                    <span className="text-[11px] font-medium text-[#788391]" title={slot.roomNumber}>
                                      {formatShortRoom(slot.roomNumber)}
                                    </span>
                                  </div>
                                  <p className="text-[#202936] font-medium mt-0.5 truncate" title={slot.subjectName}>
                                    {slot.subjectName}
                                  </p>
                                  <p className="text-[11px] text-[#788391] mt-0.5">
                                    {formatTimeRange12h(slot.startTime, slot.endTime)}
                                  </p>
                                  {slot.isSubstituted && slot.substituteTeacherName && (
                                    <p className="text-[11px] font-semibold text-amber-800 mt-0.5">
                                      Covered by {slot.substituteTeacherName}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </TabsContent>
            )}
          </CardContent>
        </Card>
      </Tabs>

      {/* Subject Workload Breakdown */}
      {allocations.length > 0 && (
        <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
          <CardHeader className="flex-col items-stretch gap-1 border-b border-[#E5E9EF] pb-4">
            <CardTitle className="text-[#202936]">Workload Summary</CardTitle>
            <CardDescription className="text-[#788391]">
              Weekly allocation across classes &amp; subjects ({totalPeriods} periods · {totalHours} hrs/wk).
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 pt-5 sm:grid-cols-2 lg:grid-cols-3">
            {allocations.map((alloc) => {
              const sectionSlotCount = teachingSlots.filter(
                (s) =>
                  s.sectionId === alloc.sectionId &&
                  (s.subjectCode ? s.subjectCode === alloc.subjectCode : s.subject === alloc.subjectName)
              ).length
              return (
                <div
                  key={alloc.id}
                  className="space-y-1.5 rounded-xl border border-[#E5E9EF] bg-[#EEF1F5]/30 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[14px] font-semibold text-foreground">
                      {alloc.className} - {alloc.section}
                    </span>
                    <Badge variant="secondary" className="font-mono text-[11px]">
                      {alloc.subjectCode}
                    </Badge>
                  </div>
                  <p className="text-[13px] text-muted-foreground">
                    {alloc.subjectName}
                  </p>
                  <div className="flex items-center justify-between pt-1 text-[12px]">
                    <span className="text-muted-foreground">
                      Assigned: {alloc.weeklyPeriods ?? sectionSlotCount} periods ({alloc.weeklyHours} hrs/wk)
                    </span>
                    <span className="font-semibold text-brand">
                      {sectionSlotCount} slots mapped
                    </span>
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
