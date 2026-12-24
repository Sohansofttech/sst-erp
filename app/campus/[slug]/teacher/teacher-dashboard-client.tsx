"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  Loader2,
  MapPin,
  Megaphone,
  Phone,
  Pin,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from "lucide-react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"
import { formatTime12h, formatTimeRange12h } from "@/lib/time-utils"
import {
  formatShortClassSection,
  formatShortRoom,
  formatShortSubject,
} from "@/lib/teacher/timetable-format"
import {
  EmptyState,
  ErrorState,
  LoadingState,
  StatCard,
  StatusBadge,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Separator } from "@/components/ui/separator"
import {
  getSectionStudents,
  getTeacherDashboardOverview,
  type TeacherDashboardOverview,
} from "@/lib/services/teacher.service"
import {
  reviewStudentLeaveRequestAction,
  submitAttendanceAction,
} from "@/lib/services/teacher-actions"
import { unwrapTeacherAction } from "@/lib/services/teacher-action-client"
import type {
  AttendanceStatus,
  InternalAssessment,
  LogBookEntry,
  StudentRosterItem,
  TeacherDashboardData,
  TimetableSlot,
} from "@/types/teacher"
import { useTeacherRole } from "./teacher-role-context"

const ATTENDANCE_STATUS_OPTIONS: Array<{
  value: AttendanceStatus
  label: string
}> = [
  { value: "present", label: "Present" },
  { value: "absent", label: "Absent" },
  { value: "late", label: "Late" },
]

export function TeacherDashboardClient({
  initialOverview,
  initialError = null,
}: {
  initialOverview: TeacherDashboardOverview | null
  initialError?: string | null
}) {
  const router = useRouter()
  const { role, academicYear, slug, user } = useTeacherRole()

  const [loading, setLoading] = React.useState(!initialOverview && !initialError)
  const [error, setError] = React.useState<string | null>(initialError)
  const [dashboard, setDashboard] = React.useState<TeacherDashboardData | null>(
    initialOverview?.data ?? null
  )
  const [todaySlots, setTodaySlots] = React.useState<TimetableSlot[]>(
    initialOverview?.slots ?? []
  )
  const [completedSectionIds, setCompletedSectionIds] = React.useState<
    Set<string>
  >(() => new Set(initialOverview?.completed ?? []))
  const [pendingAssessments, setPendingAssessments] = React.useState<
    InternalAssessment[]
  >(initialOverview?.pending ?? [])
  const [logBooks, setLogBooks] = React.useState<LogBookEntry[]>(
    initialOverview?.entries ?? []
  )
  const [lowAttendanceStudents, setLowAttendanceStudents] = React.useState<
    StudentRosterItem[]
  >(initialOverview?.alerts ?? [])
  const [processingLeaveId, setProcessingLeaveId] = React.useState<
    string | null
  >(null)

  const [attendanceSlot, setAttendanceSlot] =
    React.useState<TimetableSlot | null>(null)
  const [slotRoster, setSlotRoster] = React.useState<StudentRosterItem[]>([])
  const [slotStatuses, setSlotStatuses] = React.useState<
    Record<string, AttendanceStatus>
  >({})
  const [loadingRoster, setLoadingRoster] = React.useState(false)
  const [submittingAttendance, setSubmittingAttendance] = React.useState(false)

  const fetchDashboardData = React.useCallback(async () => {
    const result = await getTeacherDashboardOverview(slug)
    return {
      ...result,
      completed: new Set(result.completed),
    }
  }, [slug])

  const loadDashboard = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await fetchDashboardData()
      setDashboard(result.data)
      setTodaySlots(result.slots)
      setCompletedSectionIds(result.completed)
      setPendingAssessments(result.pending)
      setLogBooks(result.entries)
      setLowAttendanceStudents(result.alerts)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load teacher dashboard."
      )
    } finally {
      setLoading(false)
    }
  }, [fetchDashboardData])

  React.useEffect(() => {
    if (initialOverview || initialError) return
    let active = true
    fetchDashboardData()
      .then((result) => {
        if (!active) return
        setDashboard(result.data)
        setTodaySlots(result.slots)
        setCompletedSectionIds(result.completed)
        setPendingAssessments(result.pending)
        setLogBooks(result.entries)
        setLowAttendanceStudents(result.alerts)
        setError(null)
      })
      .catch((err) => {
        if (!active) return
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load teacher dashboard."
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [fetchDashboardData, initialOverview])

  const openMarkAttendance = async (slot: TimetableSlot) => {
    setAttendanceSlot(slot)
    setLoadingRoster(true)
    try {
      const students = await getSectionStudents(slot.sectionId)
      setSlotRoster(students)
      setSlotStatuses({})
    } catch {
      toast.error("Could not load section roster.")
      setAttendanceSlot(null)
    } finally {
      setLoadingRoster(false)
    }
  }

  const handleSaveSlotAttendance = async () => {
    if (!attendanceSlot || !dashboard) return
    const unmarked = slotRoster.filter((s) => !slotStatuses[s.studentId])
    if (unmarked.length > 0) {
      toast.error(
        `Please mark attendance for all students before submitting (${unmarked.length} unmarked).`
      )
      return
    }

    setSubmittingAttendance(true)
    const todayDate = new Date().toLocaleDateString("en-CA")
    try {
      unwrapTeacherAction(
        await submitAttendanceAction({
          institutionId: dashboard.profile.institutionId,
          academicYearId: academicYear,
          classId: attendanceSlot.classId,
          className: attendanceSlot.className,
          sectionId: attendanceSlot.sectionId,
          section: attendanceSlot.section,
          subjectId: attendanceSlot.subjectId,
          subjectName: attendanceSlot.subject,
          date: todayDate,
          period: attendanceSlot.period,
          status: "submitted",
          records: slotRoster.map((student) => ({
            studentId: student.studentId,
            rollNo: student.rollNo,
            studentName: student.fullName,
            status: slotStatuses[student.studentId] ?? "present",
          })),
        })
      )

      setCompletedSectionIds((prev) => {
        const next = new Set(prev)
        next.add(`${attendanceSlot.sectionId}-${attendanceSlot.period}`)
        next.add(attendanceSlot.sectionId)
        return next
      })
      toast.success(
        `Attendance submitted for ${attendanceSlot.className} - ${attendanceSlot.section} (Period ${attendanceSlot.period})`
      )
      setAttendanceSlot(null)
    } catch {
      toast.error("Failed to submit attendance.")
    } finally {
      setSubmittingAttendance(false)
    }
  }

  const handleLeaveDecision = async (
    requestId: string,
    decision: "approved" | "rejected"
  ) => {
    setProcessingLeaveId(requestId)
    try {
      unwrapTeacherAction(
        await reviewStudentLeaveRequestAction(
          requestId,
          decision,
          decision === "approved"
            ? "Approved by Class Teacher."
            : "Requires parent confirmation."
        )
      )
      setDashboard((prev) =>
        prev
          ? {
              ...prev,
              pendingStudentLeaves: prev.pendingStudentLeaves.filter(
                (l) => l.id !== requestId
              ),
              kpis: {
                ...prev.kpis,
                pendingApprovalsCount: Math.max(
                  0,
                  prev.kpis.pendingApprovalsCount - 1
                ),
              },
            }
          : prev
      )
      toast.success(
        `Student leave request ${decision === "approved" ? "approved" : "rejected"}.`
      )
    } catch {
      toast.error("Unable to update leave request.")
    } finally {
      setProcessingLeaveId(null)
    }
  }

  if (loading) {
    return null
  }

  if (error || !dashboard) {
    return (
      <ErrorState
        title="Unable to load dashboard"
        description={error ?? "An unexpected error occurred."}
        onRetry={() => void loadDashboard()}
      />
    )
  }

  const pendingAttendanceCount = todaySlots.filter(
    (slot) =>
      !completedSectionIds.has(`${slot.sectionId}-${slot.period}`) &&
      !completedSectionIds.has(slot.sectionId)
  ).length

  const base = `/campus/${slug}/teacher`
  const pendingLogbooks = logBooks.filter(
    (entry) => entry.status === "submitted" || entry.status === "draft"
  )

  return (
    <div className="space-y-6">
      <section
        aria-label="Welcome Banner"
        className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#123B5A] via-[#16466C] to-[#123B5A] p-6 sm:p-8 text-white shadow-sm border border-[#16466C]"
      >
        <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white backdrop-blur-xs">
                Academic Year {academicYear}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F5A000] px-3 py-1 text-xs font-bold text-[#123B5A] shadow-xs">
                {role === "hod" ? (
                  <>
                    <ShieldCheck className="size-3" /> HoD Oversight
                  </>
                ) : role === "class_teacher" ? (
                  <>
                    <UserCheck className="size-3" /> Class Teacher (
                    {user.homeroomClass || "Assigned Homeroom"})
                  </>
                ) : (
                  <>
                    <Sparkles className="size-3" /> Active Teacher
                  </>
                )}
              </span>
            </div>

            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                Welcome back, {dashboard.profile.fullName}!
              </h1>
              <p className="mt-1 text-[13.5px] font-medium text-white/80 sm:text-[14.5px]">
                Employee ID: {dashboard.profile.employeeCode || "Faculty"} ·{" "}
                {dashboard.profile.designation} ·{" "}
                {dashboard.profile.departmentName}
              </p>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-label="Key Metrics"
        className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
      >
        <StatCard
          label="Today's Classes"
          value={todaySlots.length}
          icon={<BookOpen />}
          tone="neutral"
          description={`${todaySlots.length - pendingAttendanceCount} attendance done`}
          onClick={() => router.push(`${base}/timetable`)}
        />
        <StatCard
          label="Pending Attendance Slots"
          value={pendingAttendanceCount}
          icon={<ClipboardCheck />}
          tone={pendingAttendanceCount > 0 ? "warning" : "success"}
          onClick={() => router.push(`${base}/attendance`)}
          trend={
            pendingAttendanceCount === 0
              ? { value: "All Clear", direction: "up", label: "for today" }
              : {
                  value: `${pendingAttendanceCount} open`,
                  direction: "neutral",
                  label: "submit before 5 PM",
                }
          }
        />
        <StatCard
          label="Pending Assignment Reviews"
          value={dashboard.kpis.pendingSubmissionsToGrade}
          icon={<FileCheck2 />}
          tone="primary"
          description="Submissions awaiting grading"
          onClick={() => router.push(`${base}/assignments`)}
        />
        <StatCard
          label="Today's Lectures"
          value={dashboard.todayTimetable.length}
          icon={<Calendar />}
          tone="brand"
          onClick={() => router.push(`${base}/logbook`)}
          description={
            dashboard.todayTimetable[0]
              ? `Next: ${formatTime12h(dashboard.todayTimetable[0].startTime)} · ${formatShortRoom(dashboard.todayTimetable[0].room)}`
              : "All scheduled lectures completed"
          }
        />
      </section>

      {role !== "teacher" && (
        <Card className="rounded-2xl border-[#E5E9EF] bg-white py-4 shadow-xs">
          <CardContent className="flex flex-col gap-3 px-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#123B5A]/10 text-[#123B5A]">
                {role === "hod" ? (
                  <ShieldCheck className="size-5" />
                ) : (
                  <UserCheck className="size-5" />
                )}
              </div>
              <div>
                <p className="text-[14px] font-bold text-[#202936]">
                  {role === "hod"
                    ? `HoD Oversight Active — ${user.department || "Department"}`
                    : `Class Teacher Mode Active — ${user.homeroomClass || "Assigned Homeroom"}`}
                </p>
                <p className="text-[13px] text-[#788391]">
                  {role === "hod"
                    ? `${pendingLogbooks.length} teacher log book entries and ${pendingAssessments.length} internal assessment draft(s) are queued for departmental oversight.`
                    : `You have direct approval authority for ${user.homeroomClass || "homeroom"} student leave requests and low-attendance parent outreach.`}
                </p>
              </div>
            </div>
            <Badge
              variant="outline"
              className="w-fit rounded-full border-[#F5A000]/30 bg-amber-50 text-[#F5A000] font-bold"
            >
              Active Role: {role === "hod" ? "HoD" : "Class Teacher"}
            </Badge>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2 rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-[#E5E9EF] pb-4">
            <div>
              <CardTitle className="text-[#202936]">
                Today&apos;s Schedule
              </CardTitle>
              <CardDescription className="text-[#788391]">
                Period-by-period timeline with quick attendance marking.
              </CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="text-[#123B5A] hover:text-[#0D2D46] hover:bg-[#EEF1F5]"
            >
              <Link href={`${base}/timetable`} prefetch={false} className="gap-1 font-bold">
                Full Timetable
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="pt-5">
            {todaySlots.length === 0 ? (
              <EmptyState
                compact
                title="No classes scheduled today"
                description="Your timetable has no teaching slots assigned for today."
              />
            ) : (
              <ol className="relative space-y-4 before:absolute before:top-3 before:bottom-3 before:left-[15px] before:w-px before:bg-[#E5E9EF]">
                {todaySlots.map((slot) => {
                  const isDone =
                    completedSectionIds.has(`${slot.sectionId}-${slot.period}`) ||
                    completedSectionIds.has(slot.sectionId)

                  return (
                    <li key={slot.id} className="relative flex gap-4 pl-10">
                      <span
                        aria-hidden="true"
                        className={cn(
                          "absolute top-2 left-1.5 flex size-5 items-center justify-center rounded-full border-2 text-[10px] font-bold",
                          isDone
                            ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                            : "border-[#123B5A] bg-[#123B5A] text-white"
                        )}
                      >
                        {slot.period}
                      </span>

                      <div
                        className={cn(
                          "flex flex-1 flex-col justify-between gap-3 rounded-2xl border border-[#E5E9EF] bg-white p-4 transition-colors sm:flex-row sm:items-center shadow-xs",
                          slot.isSubstituted && "border-amber-200 bg-amber-50/40"
                        )}
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[14.5px] font-bold text-[#202936]" title={slot.subject}>
                              {formatShortSubject(slot.subject, slot.subjectCode)}
                            </span>
                            <Badge
                              variant="secondary"
                              className="rounded-full bg-[#EEF1F5] text-[#202936] text-xs font-semibold"
                            >
                              {formatShortClassSection(slot.className, slot.section)}
                            </Badge>
                            {slot.isLab && (
                              <Badge
                                variant="outline"
                                className="rounded-full border-[#123B5A]/20 bg-[#123B5A]/5 text-[#123B5A] font-semibold"
                              >
                                Lab
                              </Badge>
                            )}
                            {slot.isSubstituted && (
                              <Badge className="rounded-full bg-amber-100 text-amber-800 border-amber-200">
                                Substituted
                              </Badge>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-4 text-[13px] text-[#788391]">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="size-3.5" />
                              {formatTimeRange12h(slot.startTime, slot.endTime)}
                            </span>
                            <span className="inline-flex items-center gap-1" title={slot.room || "Room not assigned"}>
                              <MapPin className="size-3.5" />
                              {formatShortRoom(slot.room)}
                            </span>
                          </div>
                          {slot.substitutedFor && (
                            <p className="text-[12.5px] text-[#123B5A] font-medium">
                              {slot.substitutedFor}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2 w-full sm:w-auto">
                          {isDone ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                              <CheckCircle2 className="size-3.5" />
                              Completed
                            </span>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              className="w-full sm:w-auto rounded-xl bg-[#F5A000] text-[#123B5A] font-bold hover:bg-[#E09200]"
                              onClick={() => void openMarkAttendance(slot)}
                            >
                              Mark Attendance
                            </Button>
                          )}
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
          <CardHeader className="flex-col items-stretch gap-1 border-b border-[#E5E9EF] pb-4">
            <CardTitle className="text-[#202936]">Action Required</CardTitle>
            <CardDescription className="text-[#788391]">
              {role === "teacher"
                ? "Pending IA updates and log book status."
                : "Pending approvals, IA corrections, and log book reviews."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            {role !== "teacher" && (
              <>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[13px] font-bold text-[#202936]">
                      Student Leave Requests
                    </p>
                    <Badge
                      variant="secondary"
                      className="rounded-full bg-[#EEF1F5] text-[#202936]"
                    >
                      {dashboard.pendingStudentLeaves.length} pending
                    </Badge>
                  </div>

                  {dashboard.pendingStudentLeaves.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-[#E5E9EF] p-3 text-[13px] text-[#788391]">
                      All student leave requests have been reviewed.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {dashboard.pendingStudentLeaves.map((leave) => (
                        <div
                          key={leave.id}
                          className="rounded-xl border border-[#E5E9EF] bg-[#EEF1F5]/40 p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-[13.5px] font-bold text-[#202936]">
                                {leave.studentName}
                              </p>
                              <p className="text-[12px] text-[#788391]">
                                {leave.className}-{leave.section} · {leave.leaveType}{" "}
                                ({leave.daysCount}d · {leave.fromDate})
                              </p>
                            </div>
                            <StatusBadge status="Pending" />
                          </div>
                          <p className="mt-1.5 text-[12.5px] text-[#788391]">
                            {leave.reason}
                          </p>
                          <div className="mt-2.5 flex items-center gap-2">
                            <Button
                              type="button"
                              size="xs"
                              className="rounded-lg bg-[#123B5A] text-white font-bold hover:bg-[#1B4D70]"
                              disabled={processingLeaveId === leave.id}
                              onClick={() =>
                                void handleLeaveDecision(leave.id, "approved")
                              }
                            >
                              {processingLeaveId === leave.id ? (
                                <>
                                  <Loader2 className="size-3 animate-spin" />
                                  Saving...
                                </>
                              ) : (
                                "Approve"
                              )}
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              className="rounded-lg border-[#E5E9EF] text-[#788391] hover:text-[#202936] hover:bg-white"
                              disabled={processingLeaveId === leave.id}
                              onClick={() =>
                                void handleLeaveDecision(leave.id, "rejected")
                              }
                            >
                              Reject
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <Separator />
              </>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[13px] font-bold text-[#202936]">
                  IA Marks & Corrections
                </p>
                <Badge
                  variant="secondary"
                  className="rounded-full bg-[#EEF1F5] text-[#202936]"
                >
                  {pendingAssessments.length}
                </Badge>
              </div>
              {pendingAssessments.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#E5E9EF] p-3 text-[13px] text-[#788391]">
                  No IA drafts or correction requests pending.
                </p>
              ) : (
                pendingAssessments.map((ia) => (
                  <div
                    key={ia.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E9EF] bg-[#EEF1F5]/30 p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-bold text-[#202936]">
                        {ia.title}
                      </p>
                      <p className="text-[12px] text-[#788391]">
                        {ia.className}-{ia.section} · Max {ia.maxMarks} marks
                      </p>
                    </div>
                    <StatusBadge
                      status={ia.status === "draft" ? "Draft" : "Pending"}
                    />
                  </div>
                ))
              )}
            </div>

            <Separator className="bg-[#E5E9EF]" />

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[13px] font-bold text-[#202936]">
                  Log Book Reviews {role === "hod" && "(HoD Queue)"}
                </p>
                <Badge
                  variant="secondary"
                  className="rounded-full bg-[#EEF1F5] text-[#202936]"
                >
                  {pendingLogbooks.length}
                </Badge>
              </div>
              {pendingLogbooks.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#E5E9EF] p-3 text-[13px] text-[#788391]">
                  All log book entries are up to date.
                </p>
              ) : (
                pendingLogbooks.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E9EF] bg-[#EEF1F5]/30 p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-bold text-[#202936]">
                        {entry.topicCovered}
                      </p>
                      <p className="text-[12px] text-[#788391]">
                        {entry.className}-{entry.section} · {entry.date} (P
                        {entry.period})
                      </p>
                    </div>
                    <StatusBadge
                      status={entry.status === "submitted" ? "Pending" : "Draft"}
                    />
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-[#E5E9EF] pb-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-[#202936]">
                <AlertTriangle className="size-4 text-rose-600" />
                Low Attendance Alerts
              </CardTitle>
              <CardDescription className="text-[#788391]">
                Students currently below the 75% minimum attendance threshold.
              </CardDescription>
            </div>
            <Badge
              variant="outline"
              className="rounded-full border-rose-200 bg-rose-50 text-rose-700 font-bold"
            >
              {lowAttendanceStudents.length} Flagged
            </Badge>
          </CardHeader>
          <CardContent className="pt-5">
            {lowAttendanceStudents.length === 0 ? (
              <EmptyState
                compact
                title="No attendance alerts"
                description="All students across your assigned sections are at or above 75% attendance."
              />
            ) : (
              <div className="space-y-3">
                {lowAttendanceStudents.map((student) => (
                  <div
                    key={student.studentId}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-[#E5E9EF] bg-[#EEF1F5]/30 p-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-bold text-[#202936]">
                          {student.fullName}
                        </span>
                        <Badge
                          variant="secondary"
                          className="rounded-full font-mono text-[11px] bg-[#EEF1F5] text-[#202936]"
                        >
                          {student.rollNo}
                        </Badge>
                      </div>
                      <p className="text-[12.5px] text-[#788391]">
                        {student.className} - {student.section} · Guardian:{" "}
                        {student.guardianContact.guardianName} (
                        {student.guardianContact.relation})
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      <div className="text-right">
                        <p className="text-[15px] font-extrabold text-rose-600">
                          {student.attendancePercent !== null &&
                          student.attendancePercent !== undefined
                            ? `${student.attendancePercent}%`
                            : "N/A"}
                        </p>
                        <p className="text-[11px] text-[#788391]">
                          IA Avg: {student.iaAverage}%
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="rounded-lg border-[#E5E9EF] text-[#202936] hover:bg-white"
                        onClick={() =>
                          toast.info(
                            `Guardian contact: ${student.guardianContact.guardianName}`,
                            {
                              description: student.guardianContact.phone,
                            }
                          )
                        }
                      >
                        <Phone className="size-3.5" />
                        Contact
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-[#E5E9EF] pb-4">
            <div>
              <CardTitle className="flex items-center gap-2 text-[#202936]">
                <Megaphone className="size-4 text-[#F5A000]" />
                Announcements & Events
              </CardTitle>
              <CardDescription className="text-[#788391]">
                Institutional notices and parent–teacher updates.
              </CardDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="text-[#123B5A] hover:text-[#0D2D46] hover:bg-[#EEF1F5]"
            >
              <Link href={`${base}/classes`} prefetch={false} className="gap-1 font-bold">
                Rosters
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-3 pt-5">
            {dashboard.announcements.length === 0 ? (
              <EmptyState
                compact
                title="No announcements yet"
                description="Institutional circulars and notices will appear here."
              />
            ) : (
              dashboard.announcements.map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    "rounded-xl border p-4 transition-colors",
                    item.isPinned
                      ? "border-[#F5A000]/40 bg-amber-50/30"
                      : "border-[#E5E9EF] bg-white"
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {item.isPinned && (
                        <Pin className="size-3.5 shrink-0 text-[#F5A000]" />
                      )}
                      <h3 className="text-[14.5px] font-bold text-[#202936]">
                        {item.title}
                      </h3>
                    </div>
                    <Badge
                      variant={
                        item.priority === "important" ? "brand" : "secondary"
                      }
                      className="rounded-full"
                    >
                      {item.audience}
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#788391]">
                    {item.content}
                  </p>
                  <div className="mt-2.5 flex items-center justify-between text-[12px] text-[#788391]">
                    <span>
                      {item.authorName} · {item.authorRole}
                    </span>
                    <span>{item.publishedAt}</span>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog
        open={Boolean(attendanceSlot)}
        onOpenChange={(open) => {
          if (!open) setAttendanceSlot(null)
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto w-[calc(100vw-2rem)] sm:max-w-2xl rounded-2xl border-[#E5E9EF] bg-white shadow-xl">
          <DialogHeader>
            <DialogTitle className="text-[#202936] text-lg font-bold">
              Mark Attendance — {attendanceSlot?.className}{" "}
              {attendanceSlot?.section}
            </DialogTitle>
            <DialogDescription className="text-[#788391]">
              Period {attendanceSlot?.period} · {attendanceSlot?.subject} (
              {formatTimeRange12h(attendanceSlot?.startTime, attendanceSlot?.endTime)})
            </DialogDescription>
          </DialogHeader>

          {loadingRoster ? (
            <LoadingState compact title="Loading section roster..." />
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-[#E5E9EF] pb-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-xl border-[#E5E9EF] text-xs font-semibold"
                  onClick={() => {
                    const next: Record<string, AttendanceStatus> = {}
                    for (const s of slotRoster) {
                      next[s.studentId] = "present"
                    }
                    setSlotStatuses(next)
                    toast.success(`Marked all ${slotRoster.length} students Present`)
                  }}
                >
                  <CheckCircle2 className="size-3.5 mr-1.5 text-emerald-600" />
                  Mark All Present
                </Button>
                <div>
                  {slotRoster.filter((s) => !slotStatuses[s.studentId]).length >
                  0 ? (
                    <Badge
                      variant="outline"
                      className="border-amber-400 bg-amber-50 text-[11px] font-bold text-amber-900"
                    >
                      {slotRoster.filter((s) => !slotStatuses[s.studentId]).length}{" "}
                      Unmarked
                    </Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className="border-emerald-300 bg-emerald-50 text-[11px] font-bold text-emerald-800"
                    >
                      All Reviewed
                    </Badge>
                  )}
                </div>
              </div>

              {slotRoster.map((student) => {
                const currentStatus = slotStatuses[student.studentId]
                return (
                  <div
                    key={student.studentId}
                    className={cn(
                      "flex flex-col justify-between gap-2 rounded-xl border border-[#E5E9EF] px-3 py-2 sm:flex-row sm:items-center shadow-xs transition-colors",
                      !currentStatus ? "bg-amber-50/25" : "bg-white"
                    )}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-xs font-bold text-[#788391]">
                        {student.rollNo}
                      </span>
                      <span className="text-[13.5px] font-bold text-[#202936]">
                        {student.fullName}
                      </span>
                      {!currentStatus && (
                        <Badge
                          variant="outline"
                          className="border-amber-400 bg-amber-50 text-[10px] font-bold text-amber-900"
                        >
                          Not Marked
                        </Badge>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5 w-full sm:w-auto">
                      {ATTENDANCE_STATUS_OPTIONS.map((opt) => {
                        const active = currentStatus === opt.value
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            data-button-style="preserve"
                            onClick={() =>
                              setSlotStatuses((prev) => ({
                                ...prev,
                                [student.studentId]: opt.value,
                              }))
                            }
                            className={cn(
                              "rounded-lg border px-2.5 py-1.5 min-h-[36px] text-xs font-bold transition-colors",
                              active
                                ? opt.value === "present"
                                  ? "border-emerald-600 bg-emerald-600 text-white"
                                  : opt.value === "absent"
                                    ? "border-rose-600 bg-rose-600 text-white"
                                    : opt.value === "late"
                                      ? "border-amber-500 bg-[#F5A000] text-[#123B5A] font-bold"
                                      : "border-[#123B5A] bg-[#123B5A] text-white"
                                : "border-[#E5E9EF] bg-[#EEF1F5] text-[#788391] hover:bg-slate-200"
                            )}
                          >
                            {opt.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <DialogFooter className="flex-col-reverse sm:flex-row gap-2 border-t border-[#E5E9EF] pt-4">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto rounded-xl border-[#E5E9EF] text-[#202936] hover:bg-[#EEF1F5]"
              onClick={() => setAttendanceSlot(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="w-full sm:w-auto rounded-xl bg-[#F5A000] text-[#123B5A] font-bold hover:bg-[#E09200]"
              disabled={
                loadingRoster ||
                submittingAttendance ||
                slotRoster.length === 0 ||
                slotRoster.some((s) => !slotStatuses[s.studentId])
              }
              onClick={() => void handleSaveSlotAttendance()}
            >
              {submittingAttendance ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Submitting...
                </>
              ) : (
                "Submit Attendance"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
