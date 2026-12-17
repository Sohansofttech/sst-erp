"use client"

import * as React from "react"
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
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
import {
  computeWeeklyTeachingHours,
  formatTimeRange12h,
  parseTimeToMinutes,
} from "@/lib/time-utils"
import {
  formatCompactTimeRange,
  formatShortClassSection,
  formatShortPeriodName,
  formatShortRoom,
  formatShortSubject,
} from "@/lib/teacher/timetable-format"
import type {
  DepartmentFacultySchedule,
  SubjectAllocation,
  TeacherTimetablePeriod,
  TimetableDay,
  TimetableSlot,
} from "@/types/teacher"
import { useTeacherRole } from "../teacher-role-context"

const DAYS_OF_WEEK: TimetableDay[] = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
]

function getDefaultDay(): TimetableDay {
  const idx = new Date().getDay()
  return DAYS_OF_WEEK[idx === 0 ? 6 : idx - 1]
}

function getMonday(date: Date): Date {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  return monday
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date)
}

function formatWeekRangeLabel(weekStart: Date): string {
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekStart.getDate() + 6)
  const sameMonth = weekStart.getMonth() === weekEnd.getMonth()
  const startDay = String(weekStart.getDate()).padStart(2, "0")
  const endDay = String(weekEnd.getDate()).padStart(2, "0")
  const endMonthYear = new Intl.DateTimeFormat(undefined, {
    month: "short",
    year: "numeric",
  }).format(weekEnd)
  if (sameMonth) {
    return `${startDay}–${endDay} ${endMonthYear}`
  }
  const startMonth = new Intl.DateTimeFormat(undefined, { month: "short" }).format(weekStart)
  return `${startDay} ${startMonth} – ${endDay} ${endMonthYear}`
}

function isoDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function pdfText(value: string): string {
  return value.normalize("NFKD").replace(/[^\x20-\x7E]/g, "").replace(/[\\()]/g, "\\$&")
}

interface PeriodRowMeta {
  periodNumber: number
  config?: TeacherTimetablePeriod
  slot?: TimetableSlot
  startTime: string
  endTime: string
  name: string
  isBreak: boolean
}

function buildPeriodRows(
  periods: TeacherTimetablePeriod[],
  slots: TimetableSlot[]
): PeriodRowMeta[] {
  const periodMap = new Map(periods.map((p) => [p.periodNumber, p]))
  const slotByPeriod = new Map<number, TimetableSlot>()
  for (const s of slots) {
    if (!slotByPeriod.has(s.period)) slotByPeriod.set(s.period, s)
  }

  const numbers = Array.from(
    new Set([...periods.map((p) => p.periodNumber), ...slots.map((s) => s.period)])
  )

  return numbers
    .map((periodNumber) => {
      const config = periodMap.get(periodNumber)
      const slot = slotByPeriod.get(periodNumber)
      const startTime = config?.startTime || slot?.startTime || ""
      const endTime = config?.endTime || slot?.endTime || ""
      const name =
        config?.name ||
        slot?.periodName ||
        `P${periodNumber}`
      const isBreak = Boolean(
        config?.isBreak ||
          config?.type === "break" ||
          /break|lunch/i.test(name) ||
          slot?.isBreak
      )
      return {
        periodNumber,
        config,
        slot,
        startTime,
        endTime,
        name,
        isBreak,
      }
    })
    .sort((a, b) => {
      const aMin = parseTimeToMinutes(a.startTime)
      const bMin = parseTimeToMinutes(b.startTime)
      if (aMin !== null && bMin !== null && aMin !== bMin) return aMin - bMin
      return a.periodNumber - b.periodNumber
    })
}

function downloadTimetablePdf(
  slots: TimetableSlot[],
  periods: TeacherTimetablePeriod[],
  academicYear: string,
  weekStart: Date
) {
  const periodRows = buildPeriodRows(periods, slots)
  const slotMap = new Map<string, TimetableSlot[]>()
  for (const slot of slots) {
    const key = `${slot.day}-${slot.period}`
    const list = slotMap.get(key) ?? []
    list.push(slot)
    slotMap.set(key, list)
  }

  const pageWidth = 842
  const margin = 24
  const tableWidth = pageWidth - margin * 2
  const periodWidth = 46
  const timeWidth = 68
  const dayWidth = (tableWidth - periodWidth - timeWidth) / 7
  const headerHeight = 22
  const rowHeight = Math.max(22, Math.min(38, 430 / Math.max(periodRows.length, 1)))
  const top = 520
  const commands: string[] = []
  const drawText = (text: string, x: number, y: number, size = 8) => {
    commands.push(`BT /F1 ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${pdfText(text)}) Tj ET`)
  }

  drawText("Weekly Class Timetable", margin, 565, 18)
  drawText(
    `Academic Year: ${academicYear}    Week of ${isoDate(weekStart)} - ${isoDate(
      new Date(weekStart.getTime() + 6 * 86400000)
    )}`,
    margin,
    547,
    9
  )

  const xPositions = [margin, margin + periodWidth, margin + periodWidth + timeWidth]
  for (let i = 0; i <= 7; i++) xPositions.push(margin + periodWidth + timeWidth + dayWidth * i)
  const tableBottom = top - headerHeight - rowHeight * Math.max(periodRows.length, 1)
  commands.push("0.84 G 0.6 w")
  commands.push(`${margin} ${top} m ${margin + tableWidth} ${top} l S`)
  commands.push(`${margin} ${top - headerHeight} m ${margin + tableWidth} ${top - headerHeight} l S`)
  commands.push(`${margin} ${tableBottom} m ${margin + tableWidth} ${tableBottom} l S`)
  for (const x of xPositions) commands.push(`${x.toFixed(2)} ${top} m ${x.toFixed(2)} ${tableBottom} l S`)
  drawText("Period", margin + 4, top - 15, 7)
  drawText("Time", margin + periodWidth + 4, top - 15, 7)
  DAYS_OF_WEEK.forEach((day, index) =>
    drawText(day, margin + periodWidth + timeWidth + dayWidth * index + 4, top - 15, 7)
  )

  if (periodRows.length === 0) {
    drawText("No timetable periods scheduled.", margin + 8, top - headerHeight - 15, 9)
  } else {
    periodRows.forEach((row, rowIndex) => {
      const rowTop = top - headerHeight - rowHeight * rowIndex
      const rowBottom = rowTop - rowHeight
      commands.push(`${margin} ${rowBottom} m ${margin + tableWidth} ${rowBottom} l S`)
      drawText(formatShortPeriodName(row.name, row.periodNumber).slice(0, 10), margin + 4, rowTop - 13, 6.5)
      drawText(
        row.startTime && row.endTime
          ? formatCompactTimeRange(formatTimeRange12h(row.startTime, row.endTime))
          : "Not set",
        margin + periodWidth + 3,
        rowTop - 13,
        5.8
      )

      if (row.isBreak) {
        commands.push(
          `0.94 g ${margin + periodWidth + timeWidth} ${rowBottom} ${tableWidth - periodWidth - timeWidth} ${rowHeight} re f 0.84 G`
        )
        drawText(
          `${row.name || "Break"}`,
          margin + periodWidth + timeWidth + 8,
          rowTop - rowHeight / 2 - 2,
          8
        )
        return
      }

      DAYS_OF_WEEK.forEach((day, dayIndex) => {
        const entries = slotMap.get(`${day}-${row.periodNumber}`) ?? []
        const cellX = margin + periodWidth + timeWidth + dayWidth * dayIndex + 4
        if (entries.length === 0) {
          drawText("Free", cellX, rowTop - 13, 6.5)
          return
        }
        const entry = entries[0]
        const suffix = entries.length > 1 ? ` (+${entries.length - 1})` : ""
        drawText(
          `${formatShortSubject(entry.subject, entry.subjectCode)}${suffix}`.slice(0, 20),
          cellX,
          rowTop - 9,
          6.2
        )
        drawText(
          formatShortClassSection(entry.className, entry.section).slice(0, 20),
          cellX,
          rowTop - 17,
          5.8
        )
        drawText(
          `${formatShortRoom(entry.room)}${
            entry.status === "cancelled"
              ? " CANCELLED"
              : entry.status === "rescheduled"
                ? " RESCHEDULED"
                : ""
          }`.slice(0, 24),
          cellX,
          rowTop - 25,
          5.2
        )
      })
    })
  }

  const stream = commands.join("\n")
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ]
  let pdf = "%PDF-1.4\n"
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xrefOffset = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i < offsets.length; i++) pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`

  const url = URL.createObjectURL(new Blob([pdf], { type: "application/pdf" }))
  const link = document.createElement("a")
  link.href = url
  link.download = `teacher-timetable-${isoDate(weekStart)}.pdf`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function detectLivePeriodId(slots: TimetableSlot[]): string | null {
  const now = new Date()
  const currentDay = getDefaultDay()
  const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`
  const live = slots.find(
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
  const { academicYear, slug, role, user } = useTeacherRole()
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
  const [selectedDay, setSelectedDay] = React.useState<TimetableDay>(
    getDefaultDay()
  )
  const [weekStart, setWeekStart] = React.useState(() => getMonday(new Date()))
  const [activeSlotId, setActiveSlotId] = React.useState<string | null>(() => {
    if (!initialData?.slots) return null
    const liveId = detectLivePeriodId(initialData.slots)
    const fallback =
      initialData.slots.find((s) => s.day === getDefaultDay() && s.status !== "cancelled") ??
      initialData.slots.find((s) => s.status !== "cancelled") ??
      null
    return liveId ?? fallback?.id ?? null
  })
  const hasLoadedBaseRef = React.useRef(Boolean(initialData))

  const loadTimetable = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [{ slots: tt, subjectAllocs: subs, periods: configuredPeriods }, deptRes] =
        await Promise.all([
          getTimetablePageData(slug),
          isHod
            ? getDepartmentTimetableAndAttendance(selectedDay).catch(() => null)
            : Promise.resolve(null),
        ])
      setSlots(tt)
      setAllocations(subs)
      setPeriods(
        (configuredPeriods ?? []).map((period) => ({
          ...period,
          type: period.type.toLowerCase() as TeacherTimetablePeriod["type"],
        }))
      )
      if (deptRes) setDeptSchedules(deptRes.schedules)
      hasLoadedBaseRef.current = true
      const liveId = detectLivePeriodId(tt)
      const fallback =
        tt.find((s) => s.day === getDefaultDay() && s.status !== "cancelled") ??
        tt.find((s) => s.status !== "cancelled") ??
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
      .then(([{ slots: tt, subjectAllocs: subs, periods: configuredPeriods }, deptRes]) => {
        if (!active) return
        setSlots(tt)
        setAllocations(subs)
        setPeriods(
          (configuredPeriods ?? []).map((period) => ({
            ...period,
            type: period.type.toLowerCase() as TeacherTimetablePeriod["type"],
          }))
        )
        if (deptRes) setDeptSchedules(deptRes.schedules)
        hasLoadedBaseRef.current = true
        const liveId = detectLivePeriodId(tt)
        const fallback =
          tt.find((s) => s.day === getDefaultDay() && s.status !== "cancelled") ??
          tt.find((s) => s.status !== "cancelled") ??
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
        title="Loading My Timetable"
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

  const daySlots = slots
    .filter((slot) => slot.day === selectedDay)
    .sort((a, b) => a.period - b.period)

  const totalPeriods = slots.length
  const totalHours = computeWeeklyTeachingHours(slots)
  const labPeriods = slots.filter((s) => s.isLab).length
  const mentoringPeriods = slots.filter(
    (s) => s.subjectCode === "MENTOR" || /mentor/i.test(s.subject)
  ).length
  const substitutedCount = slots.filter((s) => s.isSubstituted).length

  const slotLookup = new Map<string, TimetableSlot[]>()
  for (const slot of slots) {
    const key = `${slot.day}-${slot.period}`
    const existing = slotLookup.get(key) ?? []
    existing.push(slot)
    slotLookup.set(key, existing)
  }

  const periodRows = buildPeriodRows(periods, slots)
  const selectedDate = new Date(weekStart)
  selectedDate.setDate(weekStart.getDate() + DAYS_OF_WEEK.indexOf(selectedDay))
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekStart.getDate() + 6)

  const goToToday = () => {
    const today = new Date()
    setWeekStart(getMonday(today))
    setSelectedDay(getDefaultDay())
  }
  const shiftWeek = (amount: number) => {
    setWeekStart((current) => {
      const next = new Date(current)
      next.setDate(next.getDate() + amount * 7)
      return next
    })
  }
  const printTimetable = () => window.print()

  const summarySubtitle =
    isHod && user.department
      ? `${user.department} · Academic Year: ${academicYear}`
      : allocations.length > 0
        ? `${Array.from(new Set(allocations.map((a) => formatShortClassSection(a.className, a.section)))).slice(0, 3).join(", ")} · Academic Year: ${academicYear}`
        : `Academic Year: ${academicYear}`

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
            padding: 5px !important;
            vertical-align: top !important;
            word-break: break-word !important;
          }
          .teacher-timetable-print-only th {
            background: #f1f5f9 !important;
            font-weight: 700 !important;
          }
          .teacher-timetable-print-only .print-break {
            text-align: center !important;
            background: #f8fafc !important;
            font-weight: 600 !important;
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
            Week: {isoDate(weekStart)} – {isoDate(weekEnd)}
          </p>
        </div>
        <table>
          <thead>
            <tr>
              <th style={{ width: "8%" }}>Period</th>
              <th style={{ width: "12%" }}>Time</th>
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
                  {row.isBreak ? (
                    <td className="print-break" colSpan={7}>
                      {row.name} ·{" "}
                      {row.startTime && row.endTime
                        ? formatCompactTimeRange(formatTimeRange12h(row.startTime, row.endTime))
                        : "Time not set"}
                    </td>
                  ) : (
                    DAYS_OF_WEEK.map((day) => {
                      const entries = slotLookup.get(`${day}-${row.periodNumber}`) ?? []
                      if (entries.length === 0) {
                        return <td key={day}>Free</td>
                      }
                      return (
                        <td key={day}>
                          {entries.map((entry, idx) => (
                            <div
                              key={entry.id}
                              style={idx > 0 ? { marginTop: "4px", paddingTop: "4px", borderTop: "1px dashed #cbd5e1" } : undefined}
                            >
                              <strong>{formatShortSubject(entry.subject, entry.subjectCode)}</strong>
                              <br />
                              {formatShortClassSection(entry.className, entry.section)}
                              <br />
                              {formatShortRoom(entry.room)}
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
                          ))}
                        </td>
                      )
                    })
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Main Timetable Card (Matches Reference Layout) */}
      <Tabs defaultValue="weekly" className="w-full space-y-4">
        <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
          <CardHeader className="flex flex-col gap-4 border-b border-[#E5E9EF] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#123B5A]/10 text-[#123B5A]">
                <Calendar className="size-5" />
              </div>
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-xl font-bold text-[#202936]">
                    Weekly Class Timetable
                  </CardTitle>
                  {substitutedCount > 0 && (
                    <Badge variant="teal" className="gap-1">
                      <RefreshCw className="size-3" />
                      {substitutedCount} Substituted
                    </Badge>
                  )}
                </div>
                <CardDescription className="text-[13px] text-[#788391]">
                  {summarySubtitle}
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

          {/* Week Toolbar */}
          <div className="flex flex-col gap-3 border-b border-[#E5E9EF] bg-[#F8FAFC] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                onClick={() => shiftWeek(-1)}
                aria-label="Previous week"
                className="rounded-lg border-[#E5E9EF] bg-white"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <label className="inline-flex items-center gap-2 rounded-lg border border-[#E5E9EF] bg-white px-3 py-1.5 text-xs font-semibold text-[#202936]">
                <Calendar className="size-3.5 text-[#788391]" />
                <span>Week: {formatWeekRangeLabel(weekStart)}</span>
                <input
                  id="timetable-week-picker"
                  type="date"
                  aria-label="Select week start date"
                  value={isoDate(weekStart)}
                  onChange={(event) => {
                    if (event.target.value) {
                      setWeekStart(getMonday(new Date(`${event.target.value}T12:00:00`)))
                    }
                  }}
                  className="sr-only"
                />
              </label>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                onClick={() => shiftWeek(1)}
                aria-label="Next week"
                className="rounded-lg border-[#E5E9EF] bg-white"
              >
                <ChevronRight className="size-4" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={goToToday}
                className="rounded-lg border-[#E5E9EF] bg-white text-xs font-semibold"
              >
                Today
              </Button>
              {slots.length > 0 && (
                <div className="hidden md:flex items-center gap-2 pl-2">
                  <Select
                    value={activeSlotId ?? ""}
                    onValueChange={(val) => setActiveSlotId(val)}
                  >
                    <SelectTrigger size="sm" className="h-8 w-44 rounded-lg border-[#E5E9EF] bg-white text-xs">
                      <SelectValue placeholder="Highlight slot" />
                    </SelectTrigger>
                    <SelectContent align="start">
                      {slots.map((slot) => (
                        <SelectItem key={slot.id} value={slot.id}>
                          {slot.day.slice(0, 3)} P{slot.period} · {formatShortSubject(slot.subject, slot.subjectCode)} ({formatShortClassSection(slot.className, slot.section)})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={printTimetable}
                className="rounded-lg border-[#E5E9EF] bg-white text-xs font-semibold"
              >
                <Printer className="size-3.5" />
                Print
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => downloadTimetablePdf(slots, periods, academicYear, weekStart)}
                className="rounded-lg border-[#E5E9EF] bg-white text-xs font-semibold"
              >
                <Download className="size-3.5" />
                Download PDF
              </Button>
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
                  <Table className="w-full border-collapse">
                    <TableHeader>
                      <TableRow className="bg-[#F8FAFC] hover:bg-[#F8FAFC]">
                        <TableHead className="w-14 border-r border-[#E5E9EF] bg-[#F8FAFC] px-2 text-center text-xs font-bold text-[#202936]">
                          Period
                        </TableHead>
                        <TableHead className="w-[116px] border-r border-[#E5E9EF] bg-[#F8FAFC] px-2 text-center text-xs font-bold text-[#202936]">
                          Time
                        </TableHead>
                        {DAYS_OF_WEEK.map((day) => (
                          <TableHead
                            key={day}
                            className={cn(
                              "min-w-[84px] border-r border-[#E5E9EF] px-1.5 last:border-r-0 text-center text-xs font-bold text-[#202936]",
                              day === getDefaultDay() && "bg-[#123B5A]/5 text-[#123B5A]"
                            )}
                          >
                            {day}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {periodRows.map((row) => {
                        const shortPeriodLabel = formatShortPeriodName(
                          row.name,
                          row.periodNumber
                        )
                        const compactTime =
                          row.startTime && row.endTime
                            ? formatCompactTimeRange(
                                formatTimeRange12h(row.startTime, row.endTime)
                              )
                            : "Time not set"
                        if (row.isBreak) {
                          return (
                            <TableRow
                              key={`period-${row.periodNumber}`}
                              className="bg-slate-50/90 hover:bg-slate-50/90"
                            >
                              <TableCell className="border-r border-[#E5E9EF] bg-slate-100/90 px-2 text-center text-xs font-bold text-[#202936]">
                                {shortPeriodLabel}
                              </TableCell>
                              <TableCell className="border-r border-[#E5E9EF] px-2 text-center text-[11px] font-medium text-[#788391] whitespace-nowrap">
                                {compactTime}
                              </TableCell>
                              <TableCell colSpan={7} className="py-2.5 text-center">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                                  <Coffee className="size-3.5 text-[#123B5A]" />
                                  {row.name}
                                </span>
                              </TableCell>
                            </TableRow>
                          )
                        }

                        return (
                          <TableRow
                            key={`period-${row.periodNumber}`}
                            className="hover:bg-transparent"
                          >
                            <TableCell className="border-r border-[#E5E9EF] bg-[#F8FAFC] px-2 text-center align-middle text-xs font-bold text-[#123B5A]">
                              {shortPeriodLabel}
                            </TableCell>
                            <TableCell className="border-r border-[#E5E9EF] px-2 text-center align-middle text-[11px] font-medium text-[#788391] whitespace-nowrap">
                              {compactTime}
                            </TableCell>
                            {DAYS_OF_WEEK.map((day) => {
                              const cellSlots =
                                slotLookup.get(`${day}-${row.periodNumber}`) ?? []
                              if (cellSlots.length === 0) {
                                return (
                                  <TableCell
                                    key={day}
                                    className="border-r border-[#E5E9EF] last:border-r-0 p-1.5 text-center align-middle"
                                  >
                                    <span className="inline-flex rounded-md border border-dashed border-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-400">
                                      Free
                                    </span>
                                  </TableCell>
                                )
                              }

                              return (
                                <TableCell
                                  key={day}
                                  className="border-r border-[#E5E9EF] last:border-r-0 p-1.5 align-top"
                                >
                                  <div className="space-y-1.5">
                                    {cellSlots.map((slot) => {
                                      const isActiveSlot = slot.id === activeSlotId
                                      const shortSubject = formatShortSubject(
                                        slot.subject,
                                        slot.subjectCode
                                      )
                                      const shortClassSec = formatShortClassSection(
                                        slot.className,
                                        slot.section
                                      )
                                      const shortRoom = formatShortRoom(slot.room)
                                      return (
                                        <button
                                          key={slot.id}
                                          type="button"
                                          data-button-style="preserve"
                                          title={`${slot.subject} · ${slot.className}-${slot.section} · ${slot.room || "Room not assigned"}`}
                                          onClick={() => setActiveSlotId(slot.id)}
                                          className={cn(
                                            "flex w-full flex-col items-center gap-0.5 rounded-xl border px-1.5 py-2 text-center transition-all",
                                            slot.status === "cancelled"
                                              ? "border-rose-200 bg-rose-50/80 text-rose-900"
                                              : slot.status === "rescheduled"
                                                ? "border-violet-200 bg-violet-50/80 text-violet-900"
                                                : isActiveSlot
                                                  ? "border-[#F5A000] bg-amber-50/70 ring-2 ring-[#F5A000]/30 shadow-2xs"
                                                  : slot.isSubstituted
                                                    ? "border-teal-200 bg-teal-50/50 text-teal-950"
                                                    : "border-[#E5E9EF] bg-white hover:border-[#123B5A]/40 hover:bg-[#F8FAFC]"
                                          )}
                                        >
                                          <span className="line-clamp-1 text-[12px] font-bold text-[#202936]">
                                            {shortSubject}
                                          </span>
                                          <span className="line-clamp-1 text-[11px] font-semibold text-[#123B5A]">
                                            {shortClassSec}
                                          </span>
                                          <span className="line-clamp-1 text-[10.5px] text-[#788391]">
                                            {shortRoom}
                                          </span>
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
              <div className="flex gap-2 overflow-x-auto pb-1.5 sm:flex-wrap">
                {DAYS_OF_WEEK.map((day, dayIndex) => {
                  const count = slots.filter((s) => s.day === day).length
                  const active = selectedDay === day
                  const dayDate = new Date(
                    weekStart.getFullYear(),
                    weekStart.getMonth(),
                    weekStart.getDate() + dayIndex
                  )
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
                        <span className={cn("font-normal text-[11px]", active ? "text-white/80" : "text-[#788391]")}>
                          {formatDate(dayDate)}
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

              <p className="text-xs font-medium text-[#788391]">
                Showing schedule for <strong className="text-[#202936]">{selectedDay}, {formatDate(selectedDate)}</strong>
              </p>

              {daySlots.length === 0 ? (
                <EmptyState
                  compact
                  title={`No periods on ${selectedDay}`}
                  description="You have no scheduled teaching periods for this day."
                />
              ) : (
                <div className="space-y-3">
                  {daySlots.map((slot) => {
                    const isActiveSlot = slot.id === activeSlotId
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
                                <span className="text-[15px] font-bold text-[#202936]" title={slot.subject}>
                                  {slot.isBreak ? slot.periodName || "Break" : formatShortSubject(slot.subject, slot.subjectCode)}
                                </span>
                                {!slot.isBreak && (
                                  <Badge
                                    variant="secondary"
                                    className="rounded-full bg-[#EEF1F5] text-[#202936]"
                                  >
                                    {formatShortClassSection(slot.className, slot.section)}
                                  </Badge>
                                )}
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
                                {slot.isBreak && (
                                  <Badge className="border border-slate-200 bg-slate-100 text-slate-700">
                                    Break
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
                              <div className="flex flex-wrap items-center gap-4 text-[13px] text-[#788391]">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="size-3.5" />
                                  {slot.startTime && slot.endTime
                                    ? formatTimeRange12h(slot.startTime, slot.endTime)
                                    : "Time not set"}
                                </span>
                                <span className="inline-flex items-center gap-1" title={slot.room || "Room not assigned"}>
                                  <MapPin className="size-3.5" />
                                  {formatShortRoom(slot.room)}
                                </span>
                                {slot.subjectCode && (
                                  <span className="font-mono text-xs text-[#788391]">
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
                                    {formatShortSubject(slot.subjectName, slot.subjectCode)}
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

      {/* Workload Summary KPI Strip */}
      <section
        aria-label="Workload Summary"
        className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
      >
        <StatCard
          label="Weekly Periods"
          value={totalPeriods}
          icon={<Calendar />}
          tone="brand"
          description="Across Monday – Sunday"
        />
        <StatCard
          label="Teaching Hours / Week"
          value={`${totalHours} hrs`}
          icon={<Clock />}
          tone="primary"
          description="Computed from scheduled slots"
        />
        <StatCard
          label="Lab & Mentoring Slots"
          value={labPeriods + mentoringPeriods}
          icon={<Layers />}
          tone="teal"
          description={`${labPeriods} Lab · ${mentoringPeriods} Mentorship`}
        />
        <StatCard
          label="Substitutions Assigned"
          value={substitutedCount}
          icon={<RefreshCw />}
          tone="warning"
          description="Active schedule coverage"
        />
      </section>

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
              const sectionSlotCount = slots.filter(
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
