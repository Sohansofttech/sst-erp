"use client"

import * as React from "react"
import Link from "next/link"
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  Save,
  Sparkles,
  UserCheck2,
  Users,
} from "lucide-react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"
import {
  formatShortClassSection,
  formatShortRoom,
  formatShortSubject,
} from "@/lib/teacher/timetable-format"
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
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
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
  getHodFacultyAttendancePageData,
  saveFacultyAttendance,
} from "@/lib/services/teacher.service"
import { formatTimeRange12h } from "@/lib/time-utils"
import type {
  DepartmentFacultySchedule,
  FacultyAttendanceEntry,
  FacultyAttendanceStatus,
} from "@/types/teacher"
import { useTeacherRole } from "../../teacher-role-context"

export type HodFacultyAttendanceInitialData = Awaited<
  ReturnType<typeof getHodFacultyAttendancePageData>
>

function buildDraftMaps(entries: FacultyAttendanceEntry[]) {
  const statusMap: Record<string, FacultyAttendanceStatus> = {}
  const remarksMap: Record<string, string> = {}
  for (const a of entries) {
    statusMap[a.teacherId] = a.status
    remarksMap[a.teacherId] = a.remarks || ""
  }
  return { statusMap, remarksMap }
}

export function HodFacultyAttendanceClient({
  initialData = null,
}: {
  initialData?: HodFacultyAttendanceInitialData | null
}) {
  const { slug, user } = useTeacherRole()
  const deptName = user?.department || "Department"

  const initDrafts = React.useMemo(
    () => buildDraftMaps(initialData?.attendance ?? []),
    [initialData]
  )

  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [todayDate, setTodayDate] = React.useState(initialData?.todayDate ?? "")
  const [activeDay, setActiveDay] = React.useState(initialData?.activeDay ?? "")
  const [schedules, setSchedules] = React.useState<DepartmentFacultySchedule[]>(
    initialData?.schedules ?? []
  )
  const [attendance, setAttendance] = React.useState<FacultyAttendanceEntry[]>(
    initialData?.attendance ?? []
  )
  const [draftStatuses, setDraftStatuses] = React.useState<Record<string, FacultyAttendanceStatus>>(
    initDrafts.statusMap
  )
  const [draftRemarks, setDraftRemarks] = React.useState<Record<string, string>>(
    initDrafts.remarksMap
  )

  const loadData = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getHodFacultyAttendancePageData(slug)
      setSchedules(res.schedules)
      setAttendance(res.attendance)
      setTodayDate(res.todayDate)
      setActiveDay(res.activeDay)
      const { statusMap, remarksMap } = buildDraftMaps(res.attendance)
      setDraftStatuses(statusMap)
      setDraftRemarks(remarksMap)
    } catch (err: any) {
      setError(err?.message || "Failed to load faculty attendance register.")
    } finally {
      setLoading(false)
    }
  }, [slug])

  React.useEffect(() => {
    if (initialData) return
    loadData()
  }, [loadData, initialData])

  const handleSave = async () => {
    setSaving(true)
    try {
      const payload = attendance.map((a) => ({
        teacherId: a.teacherId,
        status: draftStatuses[a.teacherId] || a.status,
        remarks: draftRemarks[a.teacherId]?.trim() || undefined,
      }))
      const updated = await saveFacultyAttendance(payload, todayDate)
      setAttendance(updated)
      toast.success(`Faculty attendance saved for ${deptName} (${todayDate}).`)
    } catch (err: any) {
      toast.error(err?.message || "Failed to save faculty attendance.")
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <LoadingState
        title="Loading Faculty Attendance"
        description={`Fetching ${deptName} faculty presence and live class schedule...`}
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load faculty attendance"
        description={error}
        onRetry={loadData}
      />
    )
  }

  const presentCount = attendance.filter(
    (a) => (draftStatuses[a.teacherId] || a.status) === "present"
  ).length
  const leaveOrSubCount = attendance.filter((a) => {
    const st = draftStatuses[a.teacherId] || a.status
    return st === "on_leave" || st === "absent"
  }).length
  const activeNowCount = schedules.filter((s) => Boolean(s.currentSlot)).length

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Department Faculty Attendance — ${deptName}`}
        subtitle={`Daily faculty attendance register (${activeDay}, ${todayDate}) synced with approved leaves, substitutions, and live periods.`}
        action={
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            <Button asChild variant="outline" className="w-full sm:w-auto rounded-xl border-[#E5E9EF] text-[#202936] hover:bg-[#EEF1F5]">
            <Link href={`/campus/${slug}/teacher/hod`} prefetch={false}>
              <ArrowLeft className="mr-1.5 size-4 text-[#123B5A]" />
              Dept Dashboard
            </Link>
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 grid-cols-1 sm:grid-cols-4">
        <StatCard
          label="Department Faculty"
          value={attendance.length}
          icon={<Users />}
          tone="neutral"
          description={deptName}
        />
        <StatCard
          label="Present Today"
          value={presentCount}
          icon={<CheckCircle2 />}
          tone="success"
          description="Available for classes"
        />
        <StatCard
          label="On Leave / Absent"
          value={leaveOrSubCount}
          icon={<Calendar />}
          tone={leaveOrSubCount > 0 ? "warning" : "neutral"}
          description="Synced with approved leaves"
        />
        <StatCard
          label="In Live Class Now"
          value={activeNowCount}
          icon={<Clock />}
          tone="primary"
          description="Current period active"
        />
      </div>

      <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
        <CardHeader className="flex-col items-stretch gap-1 border-b border-[#E5E9EF] pb-4">
          <CardTitle className="text-lg font-bold text-[#202936]">
            Daily Faculty Attendance &amp; Live Period Tracker
          </CardTitle>
          <CardDescription className="text-xs text-[#788391]">
            Verify daily presence of department faculty, see ongoing classes, and record manual attendance adjustments.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {attendance.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No department faculty records"
                description="Faculty assigned to this department will appear here."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="min-w-[780px]">
                <TableHeader className="bg-[#EEF1F5]/80">
                  <TableRow>
                    <TableHead className="font-bold text-[#788391] sticky left-0 z-10 bg-[#EEF1F5]">Faculty Member</TableHead>
                    <TableHead className="font-bold text-[#788391]">Periods Today</TableHead>
                    <TableHead className="font-bold text-[#788391]">Current Live Period</TableHead>
                    <TableHead className="font-bold text-[#788391]">Attendance Status</TableHead>
                    <TableHead className="font-bold text-[#788391]">Substitute / Remarks</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-[#E5E9EF]">
                  {attendance.map((entry) => {
                    const sched = schedules.find((s) => s.teacherId === entry.teacherId)
                    const currentVal = draftStatuses[entry.teacherId] || entry.status
                    return (
                      <TableRow key={entry.teacherId} className="hover:bg-[#EEF1F5]/50">
                        <TableCell className="sticky left-0 z-10 bg-white">
                          <p className="font-bold text-[#202936]">{entry.fullName}</p>
                          <p className="text-xs text-[#788391]">{entry.designation}</p>
                        </TableCell>
                        <TableCell className="font-mono text-xs font-semibold text-[#123B5A]">
                          {entry.scheduledPeriodsToday} periods
                          {sched && (
                            <span className="block text-[11px] font-normal text-[#788391]">
                              {sched.weeklyPeriods} periods/wk ({sched.weeklyHours} hrs)
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {sched?.currentSlot ? (
                            <div className="inline-flex flex-col gap-0.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1">
                              <span className="font-bold text-[#123B5A] flex items-center gap-1">
                                <Sparkles className="size-3 text-[#F5A000]" />
                                P{sched.currentSlot.period}: {formatShortClassSection(sched.currentSlot.className, sched.currentSlot.section)}
                              </span>
                              <span className="text-[11px] text-[#788391]" title={`${sched.currentSlot.subjectName} · ${sched.currentSlot.roomNumber}`}>
                                {formatShortSubject(sched.currentSlot.subjectName, sched.currentSlot.subjectCode)} · {formatShortRoom(sched.currentSlot.roomNumber)} ·{" "}
                                {formatTimeRange12h(sched.currentSlot.startTime, sched.currentSlot.endTime)}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[#788391]">Free / No active period</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Select
                            value={currentVal}
                            onValueChange={(val: FacultyAttendanceStatus) =>
                              setDraftStatuses((prev) => ({ ...prev, [entry.teacherId]: val }))
                            }
                          >
                            <SelectTrigger className="h-8 w-36 rounded-lg border-[#E5E9EF] text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent className="bg-white border-[#E5E9EF]">
                              <SelectItem value="present">Present</SelectItem>
                              <SelectItem value="half_day">Half Day</SelectItem>
                              <SelectItem value="on_leave">On Leave</SelectItem>
                              <SelectItem value="absent">Absent</SelectItem>
                            </SelectContent>
                          </Select>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            {entry.coveredBy && (
                              <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800 text-[11px]">
                                Covered by {entry.coveredBy}
                              </Badge>
                            )}
                            <Input
                              value={draftRemarks[entry.teacherId] || ""}
                              onChange={(e) =>
                                setDraftRemarks((prev) => ({
                                  ...prev,
                                  [entry.teacherId]: e.target.value,
                                }))
                              }
                              placeholder="Optional note / substitution ref..."
                              className="h-8 min-w-[180px] rounded-lg border-[#E5E9EF] text-xs"
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
        {attendance.length > 0 && (
          <CardFooter className="flex justify-end border-t border-[#E5E9EF] px-6 py-4">
            <Button
              onClick={handleSave}
              disabled={saving || attendance.length === 0}
              className="w-full sm:w-auto rounded-xl bg-[#F5A000] font-bold text-[#123B5A] hover:bg-[#E09200]"
            >
              {saving ? (
                <Loader2 className="mr-1.5 size-4 animate-spin" />
              ) : (
                <Save className="mr-1.5 size-4" />
              )}
              {saving ? "Saving..." : "Save Faculty Attendance"}
            </Button>
          </CardFooter>
        )}
      </Card>
    </div>
  )
}
