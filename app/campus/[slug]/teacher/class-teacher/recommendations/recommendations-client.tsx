"use client"

import * as React from "react"
import Link from "next/link"
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  FileBarChart2,
  Loader2,
  Save,
  Users,
} from "lucide-react"
import { toast } from "sonner"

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
import { getClassTeacherStudentsPageData, saveSectionStandingTags } from "@/lib/services/teacher.service"
import type { StandingTag, StudentRosterItem } from "@/types/teacher"
import { Input } from "@/components/ui/input"
import { useTeacherRole } from "../../teacher-role-context"

type RecommendationType = StandingTag

function defaultRecommendation(student: StudentRosterItem): RecommendationType {
  if ((student.attendancePercent !== null && student.attendancePercent < 75) || (student.iaAverage > 0 && student.iaAverage < 60)) return "Parent Meeting"
  if (student.iaAverage > 0 && student.iaAverage < 70) return "Remedial Support"
  if (student.attendancePercent !== null && student.attendancePercent < 82) return "Academic Watch"
  return "Good Standing"
}

export type SectionRecommendationsInitialData = Awaited<
  ReturnType<typeof getClassTeacherStudentsPageData>
>

function buildInitialRecommendations(roster: StudentRosterItem[]) {
  const recs: Record<string, RecommendationType> = {}
  const rems: Record<string, string> = {}
  for (const s of roster) {
    recs[s.studentId] = s.standingTag || defaultRecommendation(s)
    rems[s.studentId] = s.standingRemark || ""
  }
  return { recs, rems }
}

export function SectionRecommendationsClient({
  initialData = null,
}: {
  initialData?: SectionRecommendationsInitialData | null
}) {
  const { slug, user } = useTeacherRole()
  const homeroomName = user?.homeroomClass || "Assigned Homeroom"
  const initMaps = React.useMemo(
    () => buildInitialRecommendations(initialData?.students ?? []),
    [initialData]
  )
  const [students, setStudents] = React.useState<StudentRosterItem[]>(
    initialData?.students ?? []
  )
  const [recommendations, setRecommendations] = React.useState<Record<string, RecommendationType>>(
    initMaps.recs
  )
  const [remarks, setRemarks] = React.useState<Record<string, string>>(initMaps.rems)
  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  const loadData = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const { students: roster } = await getClassTeacherStudentsPageData(slug)
      setStudents(roster)
      const { recs, rems } = buildInitialRecommendations(roster)
      setRecommendations(recs)
      setRemarks(rems)
    } catch (err: any) {
      setError(err?.message || "Failed to load section data.")
    } finally {
      setLoading(false)
    }
  }, [slug])

  React.useEffect(() => {
    if (initialData) return
    loadData()
  }, [loadData, initialData])

  const handleRecommendationChange = (studentId: string, val: RecommendationType) => {
    setRecommendations((prev) => ({ ...prev, [studentId]: val }))
  }

  const handleSaveAll = async () => {
    if (saving) return
    setSaving(true)
    try {
      const entries = students.map((s) => ({
        studentId: s.studentId,
        standing: recommendations[s.studentId] || "Good Standing",
        remark: remarks[s.studentId] || undefined,
      }))
      const updatedMap = await saveSectionStandingTags({
        sectionName: homeroomName,
        entries,
      })
      setStudents((prev) =>
        prev.map((s) => {
          const entry = updatedMap[s.studentId]
          return entry
            ? { ...s, standingTag: entry.standing, standingRemark: entry.remark }
            : s
        })
      )
      toast.success("Section recommendations saved and synchronized to Student Profile, Parent Dashboard & Term Progress.")
    } catch (err: any) {
      toast.error(err?.message || "Failed to save section recommendations.")
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <LoadingState
        title="Loading Section Analytics"
        description={`Compiling ${homeroomName} cross-subject IA means and attendance recommendations...`}
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load summary"
        description={error}
        onRetry={loadData}
      />
    )
  }

  const goodStandingCount = Object.values(recommendations).filter((v) => v === "Good Standing").length
  const remedialCount = Object.values(recommendations).filter((v) => v === "Remedial Support").length
  const parentMeetingCount = Object.values(recommendations).filter((v) => v === "Parent Meeting").length

  return (
    <div className="space-y-6">
      <PageHeader
        title="Section Summary & Status Recommendations"
        subtitle={`${homeroomName} holistic evaluation: assign term recommendations, remedial clinic tags, and parent conference requests based on attendance and IA metrics.`}
        action={
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            <Button asChild variant="outline" className="w-full sm:w-auto rounded-xl border-[#E5E9EF] text-[#202936] hover:bg-[#EEF1F5]">
              <Link href={`/campus/${slug}/teacher/class-teacher`} prefetch={false}>
                <ArrowLeft className="mr-1.5 size-4 text-[#123B5A]" />
                Section Dashboard
              </Link>
            </Button>
            <Button
              onClick={handleSaveAll}
              disabled={saving}
              className="w-full sm:w-auto rounded-xl bg-[#F5A000] font-bold text-[#123B5A] hover:bg-[#E09200]"
            >
              {saving ? (
                <Loader2 className="mr-1.5 size-4 animate-spin" />
              ) : (
                <Save className="mr-1.5 size-4" />
              )}
              {saving ? "Saving..." : "Save Recommendations"}
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Strength"
          value={students.length}
          icon={<Users />}
          tone="neutral"
          description={`${homeroomName} (Homeroom)`}
        />
        <StatCard
          label="Good Standing"
          value={goodStandingCount}
          icon={<CheckCircle2 />}
          tone="success"
          description="Satisfying attendance & IA"
        />
        <StatCard
          label="Remedial Support"
          value={remedialCount}
          icon={<Award />}
          tone="warning"
          description="Allocated to doubt clinics"
        />
        <StatCard
          label="Parent Conference"
          value={parentMeetingCount}
          icon={<FileBarChart2 />}
          tone="error"
          description="Meeting required with CT"
        />
      </div>

      <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
        <CardHeader className="flex-col items-stretch gap-1 border-b border-[#E5E9EF] pb-4">
          <CardTitle className="text-lg font-bold text-[#202936]">
            Student Recommendation Roster ({students.length})
          </CardTitle>
          <CardDescription className="text-xs text-[#788391]">
            Selected statuses are surfaced in the official Term Progress Report and Parent Dashboard.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table className="min-w-[700px]">
              <TableHeader className="bg-[#EEF1F5]/80">
                <TableRow>
                  <TableHead className="font-bold text-[#788391] sticky left-0 z-10 bg-[#EEF1F5]">Roll No</TableHead>
                  <TableHead className="font-bold text-[#788391]">Student Name</TableHead>
                  <TableHead className="font-bold text-[#788391]">Attendance %</TableHead>
                  <TableHead className="font-bold text-[#788391]">IA Mean</TableHead>
                  <TableHead className="font-bold text-[#788391]">Class Teacher Recommendation</TableHead>
                  <TableHead className="font-bold text-[#788391]">Term Remark</TableHead>
                  <TableHead className="text-right font-bold text-[#788391]">Standing Tag</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-y divide-[#E5E9EF]">
                {students.map((s) => {
                  const rec = recommendations[s.studentId] || "Good Standing"

                  return (
                    <TableRow key={s.studentId} className="hover:bg-[#EEF1F5]/50">
                      <TableCell className="font-mono text-xs font-bold text-[#123B5A] sticky left-0 z-10 bg-white">
                        {s.rollNo}
                      </TableCell>
                    <TableCell className="font-bold text-[#202936]">
                      {s.fullName}
                    </TableCell>
                    <TableCell>
                      <span
                        className={cn(
                          "font-mono font-bold text-xs",
                          s.attendancePercent !== null && s.attendancePercent < 75 ? "text-rose-600" : "text-emerald-600"
                        )}
                      >
                        {s.attendancePercent !== null ? `${s.attendancePercent.toFixed(1)}%` : "N/A"}
                      </span>
                    </TableCell>
                    <TableCell className="font-mono text-xs font-semibold text-[#202936]">
                      {s.iaAverage}%
                    </TableCell>
                    <TableCell>
                      <Select
                        value={rec}
                        onValueChange={(val: RecommendationType) =>
                          handleRecommendationChange(s.studentId, val)
                        }
                      >
                        <SelectTrigger className="h-8 w-48 rounded-lg border-[#E5E9EF] text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-white border-[#E5E9EF]">
                          <SelectItem value="Good Standing">Good Standing</SelectItem>
                          <SelectItem value="Academic Watch">Academic Watch</SelectItem>
                          <SelectItem value="Remedial Support">Remedial Support</SelectItem>
                          <SelectItem value="Parent Meeting">Parent Meeting</SelectItem>
                        </SelectContent>
                      </Select>
                    </TableCell>
                    <TableCell>
                      <Input
                        value={remarks[s.studentId] || ""}
                        onChange={(e) =>
                          setRemarks((prev) => ({ ...prev, [s.studentId]: e.target.value }))
                        }
                        placeholder="Optional term note for student/parent..."
                        className="h-8 min-w-[180px] rounded-lg border-[#E5E9EF] text-xs"
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Badge
                        variant="outline"
                        className={cn(
                          "rounded-full text-xs font-bold",
                          rec === "Good Standing"
                            ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                            : rec === "Parent Meeting"
                              ? "border-rose-300 bg-rose-50 text-rose-700"
                              : "border-amber-300 bg-amber-50 text-amber-700"
                        )}
                      >
                        {rec}
                      </Badge>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
