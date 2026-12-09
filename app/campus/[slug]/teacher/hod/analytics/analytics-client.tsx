"use client"

import * as React from "react"
import Link from "next/link"
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  CheckCircle2,
  FileBarChart2,
  Users,
} from "lucide-react"

import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  StatCard,
} from "@/components/shared"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { getHodFacultyLoadPageData } from "@/lib/services/teacher.service"
import type { DepartmentFacultyLoad } from "@/types/teacher"
import { useTeacherRole } from "../../teacher-role-context"

export type HodAnalyticsInitialData = Awaited<
  ReturnType<typeof getHodFacultyLoadPageData>
>

export function HodAnalyticsClient({
  initialData = null,
}: {
  initialData?: HodAnalyticsInitialData | null
}) {
  const { slug, user } = useTeacherRole()
  const deptName = user?.department || "Department"
  const [facultyLoad, setFacultyLoad] = React.useState<DepartmentFacultyLoad[]>(
    initialData?.facultyLoad ?? []
  )
  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)

  const loadData = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const { facultyLoad: data } = await getHodFacultyLoadPageData(slug)
      setFacultyLoad(data)
    } catch (err: any) {
      setError(err?.message || "Failed to load departmental analytics.")
    } finally {
      setLoading(false)
    }
  }, [slug])

  React.useEffect(() => {
    if (initialData) return
    loadData()
  }, [loadData, initialData])

  if (loading) {
    return (
      <LoadingState
        title="Loading Department Analytics"
        description="Aggregating attendance distributions and syllabus completion metrics..."
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load analytics"
        description={error}
        onRetry={loadData}
      />
    )
  }

  const facultyWithAtt = facultyLoad.filter((f) => f.attendanceAveragePercent !== null)
  const avgAttendance = facultyWithAtt.length > 0
    ? Number((facultyWithAtt.reduce((acc, f) => acc + (f.attendanceAveragePercent ?? 0), 0) / facultyWithAtt.length).toFixed(1))
    : null

  const avgSyllabus = facultyLoad.length > 0
    ? Number((facultyLoad.reduce((acc, f) => acc + f.syllabusAveragePercent, 0) / facultyLoad.length).toFixed(1))
    : 0

  const totalWeeklyHours = Number(
    facultyLoad.reduce((acc, f) => acc + Number(f.weeklyHours || 0), 0).toFixed(1)
  )
  const totalWeeklyPeriods = facultyLoad.reduce(
    (acc, f) => acc + Number(f.weeklyPeriods ?? f.weeklyHours ?? 0),
    0
  )

  return (
    <div className="space-y-6">
      <PageHeader
        title="Department Attendance & Result Analytics"
        subtitle={`${deptName} aggregate academic performance: student attendance distribution, course syllabus coverage against term milestones, and faculty teaching load.`}
        action={
          <Button asChild variant="outline" className="w-full sm:w-auto rounded-xl border-[#E5E9EF] text-[#202936] hover:bg-[#EEF1F5]">
            <Link href={`/campus/${slug}/teacher/hod`}>
              <ArrowLeft className="mr-1.5 size-4 text-[#123B5A]" />
              Dept Dashboard
            </Link>
          </Button>
        }
      />

      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Dept Faculty Count"
          value={facultyLoad.length}
          icon={<Users />}
          tone="neutral"
          description="Active teaching faculty"
        />
        <StatCard
          label="Avg Student Attendance"
          value={avgAttendance !== null ? `${avgAttendance}%` : "N/A"}
          icon={<CheckCircle2 />}
          tone="success"
          description="Cross-course attendance mean"
        />
        <StatCard
          label="Avg Syllabus Completion"
          value={`${avgSyllabus}%`}
          icon={<BookOpen />}
          tone="primary"
          description={`Across ${facultyLoad.length} faculty`}
        />
        <StatCard
          label="Weekly Lecture Load"
          value={`${totalWeeklyPeriods} periods`}
          icon={<BarChart3 />}
          tone="warning"
          description={`${totalWeeklyHours} clock hrs/wk`}
        />
      </div>

      <div className="grid gap-6 grid-cols-1 lg:grid-cols-2">
        {/* Attendance Distribution Card */}
        <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
          <CardHeader className="flex-col items-stretch gap-1 border-b border-[#E5E9EF] pb-4">
            <CardTitle className="text-base font-bold text-[#202936]">
              Department Attendance Distribution
            </CardTitle>
            <CardDescription className="text-xs text-[#788391]">
              Average student attendance recorded across all {deptName} courses handled by faculty.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5 space-y-4">
            {facultyLoad.map((f) => (
              <div key={f.teacherId} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#202936]">{f.fullName}</span>
                  <span className="font-mono font-bold text-emerald-600">
                    {f.attendanceAveragePercent !== null ? `${f.attendanceAveragePercent}%` : "N/A"}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#EEF1F5] overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 rounded-full transition-all"
                    style={{ width: `${f.attendanceAveragePercent ?? 0}%` }}
                  />
                </div>
                <p className="text-[11px] text-[#788391]">
                  {f.subjects.join(", ")}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Syllabus Completion Card */}
        <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
          <CardHeader className="flex-col items-stretch gap-1 border-b border-[#E5E9EF] pb-4">
            <CardTitle className="text-base font-bold text-[#202936]">
              Curriculum & Syllabus Completion Progress
            </CardTitle>
            <CardDescription className="text-xs text-[#788391]">
              Course syllabus coverage against the CBSE academic term milestone.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5 space-y-4">
            {facultyLoad.map((f) => (
              <div key={f.teacherId} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#202936]">{f.fullName}</span>
                  <span className="font-mono font-bold text-[#123B5A]">
                    {f.syllabusAveragePercent}%
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#EEF1F5] overflow-hidden">
                  <div
                    className="h-full bg-[#123B5A] rounded-full transition-all"
                    style={{ width: `${f.syllabusAveragePercent}%` }}
                  />
                </div>
                <p className="text-[11px] text-[#788391]">
                  Weekly Load: {f.weeklyPeriods ?? f.weeklyHours} lecture periods ({f.weeklyHours} hrs/wk)
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
