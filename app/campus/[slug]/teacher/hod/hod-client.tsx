"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Users,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { getHodDashboardData } from "@/lib/services/teacher.service"
import type {
  DepartmentFacultyLoad,
  InternalAssessment,
  LogBookEntry,
  TeacherLeaveRequest,
} from "@/types/teacher"
import { useTeacherRole } from "../teacher-role-context"

export type HodDashboardInitialData = Awaited<ReturnType<typeof getHodDashboardData>>

export function HodDashboardClient({
  initialData = null,
  initialError = null,
}: {
  initialData?: HodDashboardInitialData | null
  initialError?: string | null
}) {
  const router = useRouter()
  const { slug, user } = useTeacherRole()
  const deptName = user?.department || "Department"
  const [facultyLoad, setFacultyLoad] = React.useState<DepartmentFacultyLoad[]>(
    initialData?.facultyLoad ?? []
  )
  const [logbookEntries, setLogbookEntries] = React.useState<LogBookEntry[]>(
    initialData?.logbookEntries ?? []
  )
  const [loading, setLoading] = React.useState(!initialData && !initialError)
  const [error, setError] = React.useState<string | null>(initialError)

  const loadData = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const {
        facultyLoad: facs,
        logbookEntries: logs,
      } = await getHodDashboardData(slug)

      setFacultyLoad(facs)
      setLogbookEntries(logs ?? [])
    } catch (err: any) {
      setError(err?.message || "Failed to load department dashboard.")
    } finally {
      setLoading(false)
    }
  }, [slug])

  React.useEffect(() => {
    if (initialData || initialError) return
    loadData()
  }, [loadData, initialData, initialError])

  if (loading) {
    return null
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load HoD console"
        description={error}
        onRetry={loadData}
      />
    )
  }

  const base = `/campus/${slug}/teacher/hod`
  const pendingLogs = logbookEntries.filter(
    (l) => l.status === "submitted" || l.status === "in_review"
  )
  const totalWeeklyHours = Number(
    facultyLoad.reduce((acc, f) => acc + Number(f.weeklyHours || 0), 0).toFixed(1)
  )
  const totalWeeklyPeriods = facultyLoad.reduce(
    (acc, f) => acc + Number(f.weeklyPeriods ?? f.weeklyHours ?? 0),
    0
  )
  const avgSyllabus = facultyLoad.length > 0
    ? Number((facultyLoad.reduce((acc, f) => acc + f.syllabusAveragePercent, 0) / facultyLoad.length).toFixed(1))
    : 0
  const facultyWithAtt = facultyLoad.filter(
    (f) => f.attendanceAveragePercent !== null && f.attendanceAveragePercent !== undefined
  )
  const avgAttendance =
    facultyWithAtt.length > 0
      ? Number(
          (
            facultyWithAtt.reduce(
              (acc, f) => acc + (f.attendanceAveragePercent ?? 0),
              0
            ) / facultyWithAtt.length
          ).toFixed(1)
        )
      : null

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${deptName} — HoD Leadership`}
        subtitle="Departmental leadership workspace: section result approvals, lecture log verification, faculty workload balancing, and faculty leave substitution allocations."
      />

      {/* 5 Core KPIs Matching Demo Metrics */}
      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard
          label="Department Faculty"
          value={facultyLoad.length}
          icon={<Users />}
          tone="neutral"
          description={deptName}
          onClick={() => router.push(`${base}/faculty-attendance`)}
        />
        <StatCard
          label="Total Weekly Load"
          value={`${totalWeeklyPeriods} periods`}
          icon={<Clock />}
          tone="primary"
          description={`${totalWeeklyHours} clock hrs/wk`}
          onClick={() => router.push(`${base}/faculty-load`)}
        />
        <StatCard
          label="Lecture Log Reviews"
          value={pendingLogs.length}
          icon={<ClipboardCheck />}
          tone={pendingLogs.length > 0 ? "warning" : "primary"}
          description="Pending HoD verification"
          onClick={() => router.push(`${base}/logbook`)}
        />
        <StatCard
          label="Average Attendance"
          value={avgAttendance !== null ? `${avgAttendance}%` : "N/A"}
          icon={<CheckCircle2 />}
          tone="success"
          description="Dept-wide student average"
          onClick={() => router.push(`${base}/analytics`)}
        />
        <StatCard
          label="Average Syllabus"
          value={`${avgSyllabus}%`}
          icon={<BookOpen />}
          tone="primary"
          description="Published syllabus progress"
          onClick={() => router.push(`${base}/analytics`)}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Lecture Log Review Snapshot */}
        <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between border-b border-[#E5E9EF] pb-4">
            <div>
              <CardTitle className="text-base font-bold text-[#202936]">
                Lecture Log Verification Queue
              </CardTitle>
              <CardDescription className="text-xs text-[#788391]">
                Submitted faculty lecture & lab logs awaiting HoD review.
              </CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm" className="text-xs font-bold text-[#123B5A] hover:bg-[#EEF1F5] hover:text-[#0D2D46]">
              <Link href={`${base}/logbook`} prefetch={false} className="gap-1">
                View All Queue
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {pendingLogs.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No pending lecture logs"
                  description="All submitted faculty lecture and lab logs have been reviewed."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table className="min-w-[500px]">
                  <TableHeader className="bg-[#EEF1F5]/80">
                    <TableRow>
                      <TableHead className="font-bold text-[#788391]">Topic</TableHead>
                      <TableHead className="font-bold text-[#788391]">Faculty & Section</TableHead>
                      <TableHead className="font-bold text-[#788391]">Date</TableHead>
                      <TableHead className="text-right font-bold text-[#788391]">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-[#E5E9EF]">
                    {pendingLogs.slice(0, 4).map((entry) => (
                      <TableRow key={entry.id} className="hover:bg-[#EEF1F5]/50">
                        <TableCell className="font-bold text-[#202936]">
                          {entry.topicCovered}
                        </TableCell>
                        <TableCell className="font-semibold text-xs text-[#123B5A]">
                          {entry.teacherName || "Faculty"} · {entry.className}-{entry.section}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-[#788391]">
                          {entry.date}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button asChild size="sm" className="h-8 rounded-lg bg-[#123B5A] text-xs font-bold text-white hover:bg-[#1B4D70]">
                            <Link href={`${base}/logbook`} prefetch={false}>Review</Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Faculty Workload Snapshot */}
        <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between border-b border-[#E5E9EF] pb-4">
            <div>
              <CardTitle className="text-base font-bold text-[#202936]">
                Faculty Workload & Coverage
              </CardTitle>
              <CardDescription className="text-xs text-[#788391]">
                Weekly lecture hours allocated across {deptName} faculty.
              </CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm" className="text-xs font-bold text-[#123B5A] hover:bg-[#EEF1F5] hover:text-[#0D2D46]">
              <Link href={`${base}/faculty-load`} prefetch={false} className="gap-1">
                Full Workload
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-[#E5E9EF]">
              {facultyLoad.slice(0, 4).map((f) => (
                <div key={f.teacherId} className="p-3 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-[#202936]">{f.fullName}</p>
                    <p className="text-[11px] text-[#788391]">{f.designation}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs font-bold text-[#123B5A]">
                      {f.weeklyPeriods ?? f.weeklyHours} periods ({f.weeklyHours}h)
                    </span>
                    <Badge variant="outline" className="rounded-full text-[10px] text-emerald-700 bg-emerald-50 border-emerald-200">
                      {f.syllabusAveragePercent}% syllabus
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
