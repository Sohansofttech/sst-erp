"use client"

import * as React from "react"
import Link from "next/link"
import {
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Search,
  Users,
  XCircle,
} from "lucide-react"

import { cn } from "@/lib/utils"
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  StatCard,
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { getClassTeacherDailyAttendanceReport } from "@/lib/services/teacher.service"
import type {
  AttendanceStatus,
  ClassTeacherDailyAttendanceReport,
  FinalDayAttendanceStatus,
} from "@/types/teacher"
import { useTeacherRole } from "../../teacher-role-context"

function renderCellBadge(status: AttendanceStatus | "unmarked") {
  switch (status) {
    case "present":
      return (
        <Badge
          variant="outline"
          className="rounded-full border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700"
        >
          Present
        </Badge>
      )
    case "late":
      return (
        <Badge
          variant="outline"
          className="rounded-full border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800"
        >
          Late
        </Badge>
      )
    case "absent":
      return (
        <Badge
          variant="outline"
          className="rounded-full border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700"
        >
          Absent
        </Badge>
      )
    case "excused":
      return (
        <Badge
          variant="outline"
          className="rounded-full border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#123B5A]"
        >
          Approved Leave
        </Badge>
      )
    default:
      return (
        <Badge
          variant="outline"
          className="rounded-full border-[#E5E9EF] bg-[#EEF1F5] px-2.5 py-0.5 text-[11px] font-semibold text-[#788391]"
        >
          Pending
        </Badge>
      )
  }
}

function renderFinalDayBadge(status: FinalDayAttendanceStatus, label: string) {
  switch (status) {
    case "present":
      return (
        <Badge className="rounded-full bg-emerald-600 px-3 py-0.5 text-xs font-bold text-white">
          {label}
        </Badge>
      )
    case "partial":
      return (
        <Badge
          variant="outline"
          className="rounded-full border-amber-300 bg-amber-50 px-3 py-0.5 text-xs font-bold text-amber-800"
        >
          {label}
        </Badge>
      )
    case "absent":
      return (
        <Badge
          variant="outline"
          className="rounded-full border-rose-300 bg-rose-50 px-3 py-0.5 text-xs font-bold text-rose-700"
        >
          {label}
        </Badge>
      )
    case "excused":
      return (
        <Badge
          variant="outline"
          className="rounded-full border-blue-200 bg-blue-50 px-3 py-0.5 text-xs font-bold text-[#123B5A]"
        >
          {label}
        </Badge>
      )
    case "holiday":
      return (
        <Badge
          variant="outline"
          className="rounded-full border-slate-200 bg-slate-100 px-3 py-0.5 text-xs font-bold text-slate-600"
        >
          {label}
        </Badge>
      )
    default:
      return (
        <Badge
          variant="outline"
          className="rounded-full border-[#E5E9EF] bg-[#EEF1F5] px-3 py-0.5 text-xs font-bold text-[#64748B]"
        >
          {label}
        </Badge>
      )
  }
}

export function SectionFullDayAttendanceClient({
  initialReport = null,
  initialError = null,
}: {
  initialReport?: ClassTeacherDailyAttendanceReport | null
  initialError?: string | null
}) {
  const { slug } = useTeacherRole()
  const [report, setReport] = React.useState<ClassTeacherDailyAttendanceReport | null>(
    initialReport
  )
  const [selectedDate, setSelectedDate] = React.useState<string>(
    initialReport?.date || new Date().toISOString().slice(0, 10)
  )
  const [searchQuery, setSearchQuery] = React.useState("")
  const [statusFilter, setStatusFilter] = React.useState<
    "all" | "present" | "partial" | "absent" | "pending"
  >("all")
  const [loading, setLoading] = React.useState(!initialReport && !initialError)
  const [error, setError] = React.useState<string | null>(initialError)

  const loadReport = React.useCallback(
    async (dateValue: string) => {
      setLoading(true)
      setError(null)
      try {
        const res = await getClassTeacherDailyAttendanceReport(dateValue, slug)
        setReport(res)
        if (res?.date) setSelectedDate(res.date)
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load section full-day attendance report."
        )
      } finally {
        setLoading(false)
      }
    },
    [slug]
  )

  React.useEffect(() => {
    if (initialReport || initialError) return
    void loadReport(selectedDate)
  }, [initialReport, initialError, loadReport, selectedDate])

  if (loading && !report) {
    return (
      <LoadingState
        title="Loading Full-Day Attendance Report"
        description="Compiling subject-wise period attendance and Final Day Status for your section..."
      />
    )
  }

  if (error || !report) {
    return (
      <ErrorState
        title="Could not load full-day attendance report"
        description={error || "No report data available."}
        onRetry={() => void loadReport(selectedDate)}
      />
    )
  }

  const q = searchQuery.trim().toLowerCase()
  const filteredRows = report.rows.filter((row) => {
    if (statusFilter !== "all" && row.finalDayStatus !== statusFilter) {
      return false
    }
    if (!q) return true
    return (
      row.fullName.toLowerCase().includes(q) ||
      row.rollNo.toLowerCase().includes(q) ||
      row.admissionNo.toLowerCase().includes(q)
    )
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Section Full-Day Attendance — ${report.className} ${report.section}`}
        subtitle={`Read-only daily consolidation across all scheduled subjects for ${report.date} (${report.dayOfWeek}). Final Day Status is calculated for viewing only without altering subject attendance records or percentages.`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              asChild
              variant="outline"
              className="rounded-xl border-[#E5E9EF] text-[#123B5A] hover:bg-[#EEF1F5] hover:text-[#123B5A]"
            >
              <Link href={`/campus/${slug}/teacher/attendance`} prefetch={false}>
                Mark Subject Attendance
              </Link>
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard
          label="Total Students"
          value={report.summary.totalStudents}
          icon={<Users />}
          tone="neutral"
          description={`${report.className} - ${report.section}`}
          active={statusFilter === "all"}
          onClick={() => setStatusFilter("all")}
        />
        <StatCard
          label="Full-Day Present"
          value={report.summary.presentCount}
          icon={<CheckCircle2 />}
          tone="success"
          description="Present/Late in all classes"
          active={statusFilter === "present"}
          onClick={() => setStatusFilter((f) => (f === "present" ? "all" : "present"))}
        />
        <StatCard
          label="Partial Attendance"
          value={report.summary.partialCount}
          icon={<Clock />}
          tone="warning"
          description="Attended some classes"
          active={statusFilter === "partial"}
          onClick={() => setStatusFilter((f) => (f === "partial" ? "all" : "partial"))}
        />
        <StatCard
          label="Full-Day Absent"
          value={report.summary.absentCount}
          icon={<XCircle />}
          tone="error"
          description="Absent in all classes"
          active={statusFilter === "absent"}
          onClick={() => setStatusFilter((f) => (f === "absent" ? "all" : "absent"))}
        />
        <StatCard
          label="Pending Day Status"
          value={report.summary.pendingCount}
          icon={<CalendarCheck />}
          tone="neutral"
          description="Any class not yet marked"
          active={statusFilter === "pending"}
          onClick={() => setStatusFilter((f) => (f === "pending" ? "all" : "pending"))}
        />
      </div>

      {report.date !== new Date().toISOString().slice(0, 10) && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs font-medium text-amber-900"
        >
          <span>
            Showing attendance for <strong>{report.date}</strong> ({report.dayOfWeek}). Today has no marked subject classes yet.
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="rounded-lg border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
            onClick={() => {
              const today = new Date().toISOString().slice(0, 10)
              setSelectedDate(today)
              void loadReport(today)
            }}
          >
            Jump to Today
          </Button>
        </div>
      )}

      {report.isHoliday && (
        <div
          role="status"
          className="rounded-xl border border-[#123B5A]/20 bg-[#EEF1F5] px-4 py-3 text-xs font-medium text-[#123B5A]"
        >
          <strong>{report.holidayLabel || "Holiday"}</strong> is configured on the institution calendar for {report.date}.
        </div>
      )}

      <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between border-b border-[#E5E9EF] pb-4">
          <div>
            <CardTitle className="text-lg font-bold text-[#202936]">
              Daily Multi-Subject Attendance Register ({filteredRows.length} Students)
            </CardTitle>
            <CardDescription className="text-xs text-[#788391]">
              Present = Present/Late in all classes · Partial = Attended count / total classes · Pending = Unmarked class exists · Late counts as attended and stays shown per subject.
            </CardDescription>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
            <div className="space-y-1">
              <Label htmlFor="ct-daily-date" className="text-xs font-semibold text-[#202936]">
                Selected Date
              </Label>
              <Input
                id="ct-daily-date"
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  const next = e.target.value
                  setSelectedDate(next)
                  if (next) void loadReport(next)
                }}
                className="h-9 rounded-xl border-[#E5E9EF]"
              />
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#788391]" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student or roll no..."
                className="h-9 rounded-xl border-[#E5E9EF] pl-9"
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {report.columns.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title={
                  report.isHoliday
                    ? `${report.holidayLabel || "Holiday"} — No Scheduled Classes`
                    : "No scheduled classes or attendance records on this date"
                }
                description={`No timetable classes or marked attendance registers exist for ${report.className} ${report.section} on ${report.date}. Select another date above.`}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="min-w-[780px]">
                <TableHeader className="bg-[#EEF1F5]/80">
                  <TableRow>
                    <TableHead className="w-20 font-bold text-[#788391] sticky left-0 z-10 bg-[#EEF1F5]">
                      Roll No
                    </TableHead>
                    <TableHead className="min-w-[180px] font-bold text-[#788391] sticky left-20 z-10 bg-[#EEF1F5] shadow-xs">
                      Student
                    </TableHead>
                    {report.columns.map((col) => (
                      <TableHead key={col.key} className="min-w-[140px] font-bold text-[#788391]">
                        <div className="text-xs text-[#202936]">{col.subjectName}</div>
                        <div className="text-[11px] font-normal text-[#788391]">
                          {col.periodNumber ? `P${col.periodNumber}` : col.subjectCode || "Class"}
                          {col.startTime ? ` · ${col.startTime}` : ""}
                        </div>
                        <div
                          className={cn(
                            "text-[10.5px] font-semibold",
                            col.markedCount > 0 ? "text-emerald-700" : "text-amber-700"
                          )}
                        >
                          {col.markedCount}/{col.totalStudents} marked
                        </div>
                      </TableHead>
                    ))}
                    <TableHead className="min-w-[150px] text-right font-bold text-[#123B5A]">
                      Final Day Status
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-[#E5E9EF]">
                  {filteredRows.map((row) => (
                    <TableRow key={row.studentId} className="hover:bg-[#EEF1F5]/40">
                      <TableCell className="font-mono text-xs font-bold text-[#123B5A] sticky left-0 z-10 bg-white">
                        {row.rollNo}
                      </TableCell>
                      <TableCell className="sticky left-20 z-10 bg-white shadow-xs">
                        <p className="text-sm font-semibold text-[#202936]">
                          {row.fullName}
                        </p>
                        <p className="font-mono text-[11px] text-[#788391]">
                          {row.admissionNo}
                        </p>
                      </TableCell>
                      {report.columns.map((col) => {
                        const cell = row.cells[col.key] ?? row.cells[col.subjectId]
                        return (
                          <TableCell key={col.key}>
                            {renderCellBadge(cell?.status ?? "unmarked")}
                          </TableCell>
                        )
                      })}
                      <TableCell className="text-right">
                        {renderFinalDayBadge(row.finalDayStatus, row.finalDayLabel)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
