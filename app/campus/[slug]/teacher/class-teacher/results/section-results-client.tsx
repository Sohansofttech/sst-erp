"use client"

import * as React from "react"
import Link from "next/link"
import {
  AlertCircle,
  ArrowLeft,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Globe,
  History,
  Loader2,
  Lock,
  RotateCcw,
  Save,
  Search,
  Send,
  Sparkles,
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
  StatusBadge,
} from "@/components/shared"
import { ReportCardPreviewModal } from "@/components/shared/ReportCardPreviewModal"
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
import { Label } from "@/components/ui/label"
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
import { Textarea } from "@/components/ui/textarea"
import { getSectionResultsWorkspaceData } from "@/lib/services/teacher.service"
import {
  publishApprovedSectionResultAction,
  saveSectionResultDraftAction,
  submitSectionResultToHodAction,
} from "@/lib/services/teacher-actions"
import { unwrapTeacherAction } from "@/lib/services/teacher-action-client"
import type {
  SectionExamOption,
  SectionResultCompilation,
  SectionResultStatus,
  SectionStudentCompiledRow,
  StandingTag,
  StudentReportCard,
} from "@/types/teacher"
import { useTeacherRole } from "../../teacher-role-context"

export type SectionResultsInitialData = Awaited<
  ReturnType<typeof getSectionResultsWorkspaceData>
>

function mapSectionStatusBadge(status: SectionResultStatus) {
  switch (status) {
    case "published":
      return "Published" as const
    case "locked":
      return "Locked" as const
    case "approved":
      return "Approved" as const
    case "submitted":
      return "Pending" as const
    case "returned":
      return "Rejected" as const
    default:
      return "Draft" as const
  }
}

function mapApprovalToBadge(status: string) {
  switch (status) {
    case "approved":
      return "Approved" as const
    case "locked":
      return "Locked" as const
    case "returned":
    case "rejected":
      return "Rejected" as const
    case "submitted":
    case "in_review":
      return "Pending" as const
    case "published":
      return "Published" as const
    default:
      return "Draft" as const
  }
}

function smartRemarkSuggestion(row: SectionStudentCompiledRow, totalSubjects: number): string {
  const evaluated = row.subjectMarks.filter((m) => m.totalMarks !== null || m.isAbsent)
  if (evaluated.length === 0) return "Subject marks pending compilation."
  const firstName = row.fullName.split(" ")[0] || "Student"
  const failed = evaluated.filter((m) => !m.isPassed).map((m) => m.subjectName)
  const attNote =
    row.attendancePercent !== null && row.attendancePercent < 75
      ? ` Attendance (${row.attendancePercent}%) is below 75%.`
      : ""
  if (failed.length > 0) {
    return `${firstName} needs remedial focus in ${failed.slice(0, 2).join(", ")} (${row.overallPercentage}% across ${evaluated.length}/${totalSubjects} subjects).${attNote}`.trim()
  }
  if (row.overallPercentage >= 85) {
    return `Excellent all-round performance by ${firstName} (${row.overallPercentage}%).${attNote}`.trim()
  }
  if (row.overallPercentage >= 70) {
    return `Good academic progress (${row.overallPercentage}%). Maintain consistency.${attNote}`.trim()
  }
  if (row.overallPercentage >= 50) {
    return `Satisfactory progress (${row.overallPercentage}%). Regular revision advised.${attNote}`.trim()
  }
  return `Requires close academic mentoring and practice (${row.overallPercentage}%).${attNote}`.trim()
}

export function SectionResultsClient({
  initialData = null,
}: {
  initialData?: SectionResultsInitialData | null
}) {
  const { slug, user, institutionName } = useTeacherRole()
  const [examOptions, setExamOptions] = React.useState<SectionExamOption[]>(
    initialData?.examOptions ?? []
  )
  const [compilation, setCompilation] = React.useState<SectionResultCompilation | null>(
    initialData?.compilation ?? null
  )
  const [sectionLabel, setSectionLabel] = React.useState<string>(
    initialData?.sectionLabel || user?.homeroomClass || "Assigned Homeroom"
  )

  const [standingTags, setStandingTags] = React.useState<Record<string, StandingTag>>({})
  const [remarks, setRemarks] = React.useState<Record<string, string>>({})
  const [overallNote, setOverallNote] = React.useState("")
  const [searchQuery, setSearchQuery] = React.useState("")
  const [statusFilter, setStatusFilter] = React.useState<"ALL" | "PASS" | "ATTENTION">("ALL")

  const [loading, setLoading] = React.useState(!initialData)
  const [switchingExam, setSwitchingExam] = React.useState(false)
  const [savingAction, setSavingAction] = React.useState<
    null | "draft" | "submit" | "publish"
  >(null)
  const saving = savingAction !== null
  const [showAllAuditLog, setShowAllAuditLog] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [previewCard, setPreviewCard] = React.useState<StudentReportCard | null>(null)

  const syncFromCompilation = React.useCallback((comp: SectionResultCompilation | null) => {
    setCompilation(comp)
    if (!comp) return
    const nextTags: Record<string, StandingTag> = {}
    const nextRemarks: Record<string, string> = {}
    for (const s of comp.students) {
      nextTags[s.studentId] = s.standingTag
      nextRemarks[s.studentId] = s.classTeacherRemark
    }
    setStandingTags(nextTags)
    setRemarks(nextRemarks)
    setOverallNote(comp.overallNote || "")
  }, [])

  React.useEffect(() => {
    if (initialData?.compilation) {
      syncFromCompilation(initialData.compilation)
    }
  }, [initialData, syncFromCompilation])

  const sectionResultsDirty = React.useMemo(() => {
    if (!compilation) return false
    if (overallNote !== (compilation.overallNote || "")) return true
    return compilation.students.some(
      (s) =>
        (standingTags[s.studentId] || s.standingTag) !== s.standingTag ||
        (remarks[s.studentId] ?? "") !== (s.classTeacherRemark ?? "")
    )
  }, [compilation, overallNote, remarks, standingTags])

  React.useEffect(() => {
    if (!sectionResultsDirty) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [sectionResultsDirty])

  const loadWorkspace = React.useCallback(
    async (examScheduleId?: string, isSwitch = false) => {
      if (isSwitch) setSwitchingExam(true)
      else setLoading(true)
      setError(null)
      try {
        const res = await getSectionResultsWorkspaceData(slug, examScheduleId)
        setExamOptions(res.examOptions)
        setSectionLabel(res.sectionLabel)
        syncFromCompilation(res.compilation)
      } catch (err: any) {
        setError(err?.message || "Failed to compile section results.")
      } finally {
        setLoading(false)
        setSwitchingExam(false)
      }
    },
    [slug, syncFromCompilation]
  )

  React.useEffect(() => {
    if (initialData) return
    loadWorkspace()
  }, [initialData, loadWorkspace])

  const buildPayloadEntries = () => {
    if (!compilation) return []
    return compilation.students.map((s) => ({
      studentId: s.studentId,
      standingTag: standingTags[s.studentId] || s.standingTag,
      classTeacherRemark: remarks[s.studentId] ?? s.classTeacherRemark ?? "",
    }))
  }

  const handleSaveDraft = async () => {
    if (!compilation || saving) return
    setSavingAction("draft")
    try {
      const updated = unwrapTeacherAction(
        await saveSectionResultDraftAction({
          slug,
          examScheduleId: compilation.examScheduleId,
          sectionId: compilation.sectionId,
          overallNote,
          entries: buildPayloadEntries(),
        })
      )
      syncFromCompilation(updated)
      toast.success("Section result draft, standing tags, and remarks saved.")
    } catch (err: any) {
      toast.error(err?.message || "Failed to save section result draft.")
    } finally {
      setSavingAction(null)
    }
  }

  const handleSubmitToHod = async () => {
    if (!compilation || saving) return
    setSavingAction("submit")
    try {
      const updated = unwrapTeacherAction(
        await submitSectionResultToHodAction({
          slug,
          examScheduleId: compilation.examScheduleId,
          sectionId: compilation.sectionId,
          overallNote,
          entries: buildPayloadEntries(),
        })
      )
      syncFromCompilation(updated)
      toast.success(
        `Submitted ${updated.className}-${updated.section} results (${updated.examName}) to HoD for approval.`
      )
      window.dispatchEvent(new Event("notificationsUpdated"))
    } catch (err: any) {
      toast.error(err?.message || "Could not submit section result to HoD.")
    } finally {
      setSavingAction(null)
    }
  }

  const handlePublishApproved = async () => {
    if (!compilation || saving) return
    setSavingAction("publish")
    try {
      const updated = unwrapTeacherAction(
        await publishApprovedSectionResultAction({
          slug,
          sectionResultKey: compilation.key,
          note: overallNote,
        })
      )
      syncFromCompilation(updated)
      toast.success(
        `Report cards published for ${updated.className}-${updated.section}! Students and parents have been notified.`
      )
      window.dispatchEvent(new Event("notificationsUpdated"))
    } catch (err: any) {
      toast.error(err?.message || "Failed to publish report cards.")
    } finally {
      setSavingAction(null)
    }
  }

  const handleAutoFillRemarks = () => {
    if (!compilation) return
    const totalSubs = compilation.subjects.length
    const next: Record<string, string> = { ...remarks }
    let updatedCount = 0
    for (const row of compilation.students) {
      next[row.studentId] = smartRemarkSuggestion(row, totalSubs)
      updatedCount++
    }
    setRemarks(next)
    toast.success(`Generated performance remarks for ${updatedCount} students. Remember to save or submit.`)
  }

  const openReportCardPreview = (row: SectionStudentCompiledRow) => {
    if (!compilation) return
    setPreviewCard({
      id: compilation.key,
      examScheduleId: compilation.examScheduleId,
      examName: compilation.examName,
      examType: compilation.examType,
      academicYearName: compilation.academicYearName,
      className: compilation.className,
      section: compilation.section,
      semester: compilation.semester,
      status: compilation.status === "locked" ? "locked" : "published",
      publishedAt: compilation.publishedAt || new Date().toISOString(),
      student: {
        id: row.studentId,
        fullName: row.fullName,
        rollNumber: row.rollNo,
        admissionNumber: row.admissionNo,
      },
      attendance: {
        presentDays: row.attendancePresentDays ?? 0,
        totalDays: row.attendanceTotalDays ?? 0,
        percentage: row.attendancePercent,
      },
      subjects: row.subjectMarks,
      totals: {
        obtainedMarks: row.obtainedTotal,
        maxMarks: row.maxTotal,
        percentage: row.overallPercentage,
        overallGrade: row.overallGrade,
        sgpa: row.sgpa,
        resultStatus: row.resultStatus,
        rank: row.rank,
        sectionSize: compilation.students.length,
      },
      standingTag: standingTags[row.studentId] || row.standingTag,
      classTeacherRemark: remarks[row.studentId] ?? row.classTeacherRemark,
      classTeacherName: compilation.submittedBy || user?.name || "Class Teacher",
      hodName: compilation.reviewedBy || "Head of Department",
      hodRemarks: compilation.hodRemarks,
    })
  }

  if (loading) {
    return (
      <LoadingState
        title="Compiling Section Results & Report Cards"
        description={`Collecting all subject marks, attendance standing, and report card drafts for ${sectionLabel}...`}
        rows={5}
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load Section Results"
        description={error}
        onRetry={() => loadWorkspace()}
      />
    )
  }

  if (!compilation) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={`Section Results & Report Cards — ${sectionLabel}`}
          subtitle="Compile all subjects' examination results, review student standing & remarks, and submit to HoD for report card publication."
        />
        <EmptyState
          title="No Examination Schedule Found"
          description="No examination schedule is available for this section yet. Ask the Institution Admin to create an exam schedule, or check Results."
          action={
            <Button asChild className="rounded-xl bg-[#123B5A] text-white">
              <Link href={`/campus/${slug}/teacher/results`} prefetch={false}>
                Open Results
              </Link>
            </Button>
          }
        />
      </div>
    )
  }

  const isPublishedOrLocked =
    compilation.status === "published" || compilation.status === "locked"
  const isEditable = !isPublishedOrLocked

  const stepStage =
    compilation.status === "locked"
      ? 5
      : compilation.status === "published"
        ? 4
        : compilation.status === "approved"
          ? 3
          : compilation.status === "submitted"
            ? 2
            : compilation.summary.evaluatedStudents > 0
              ? 1
              : 0

  const pipelineSteps = [
    "Collected Subject Marks",
    "Remarks Saved",
    "Sent to HoD",
    "Approved by HoD",
    "Published to Students",
  ]

  const filteredStudents = compilation.students.filter((s) => {
    const matchesSearch =
      s.fullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.rollNo.toLowerCase().includes(searchQuery.toLowerCase())
    if (!matchesSearch) return false
    if (statusFilter === "PASS") return s.resultStatus === "PASS"
    if (statusFilter === "ATTENTION") {
      const tag = standingTags[s.studentId] || s.standingTag
      return (
        s.resultStatus !== "PASS" ||
        tag === "Remedial Support" ||
        tag === "Parent Meeting"
      )
    }
    return true
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Section Results & Report Cards — ${compilation.className}-${compilation.section}`}
        subtitle={`Collect all subject results for ${compilation.examName}, assign standing tags & teacher remarks, submit to HoD for approval, and release report cards.`}
        action={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <Button
              asChild
              variant="outline"
              className="rounded-xl border-[#E5E9EF] text-[#202936] hover:bg-[#EEF1F5]"
            >
              <Link href={`/campus/${slug}/teacher/results`} prefetch={false}>
                <FileSpreadsheet className="mr-1.5 size-4 text-[#123B5A]" />
                Subject Marks Tracker
              </Link>
            </Button>
          </div>
        }
      />

      {/* Exam Selector & Pipeline Bar */}
      <Card id="ct-results-pipeline" className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
        <CardHeader className="flex flex-col gap-4 border-b border-[#E5E9EF] pb-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-lg font-bold text-[#202936]">
                {compilation.examName}
              </CardTitle>
              <StatusBadge status={mapSectionStatusBadge(compilation.status)} />
            </div>
            <CardDescription className="text-xs text-[#788391]">
              AY {compilation.academicYearName} · {compilation.className} - Section{" "}
              {compilation.section} · {compilation.subjects.length} subjects
            </CardDescription>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <div className="w-full sm:w-72">
              <Select
                value={compilation.examScheduleId}
                onValueChange={(val) => {
                  if (
                    sectionResultsDirty &&
                    !window.confirm("Discard unsaved standing tags or remarks?")
                  ) {
                    return
                  }
                  void loadWorkspace(val, true)
                }}
                disabled={switchingExam}
              >
                <SelectTrigger
                  aria-label="Select examination session"
                  className="w-full rounded-xl border-[#E5E9EF] bg-white text-xs font-semibold"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl border-[#E5E9EF]">
                  {examOptions.map((opt) => (
                    <SelectItem
                      key={opt.examScheduleId}
                      value={opt.examScheduleId}
                      className="text-xs"
                    >
                      {opt.examName} ({opt.examType})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {switchingExam && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#123B5A]">
                <Loader2 className="size-3.5 animate-spin" />
                Compiling...
              </span>
            )}
          </div>
        </CardHeader>
        <CardContent className="pt-4 space-y-4">
          <div className="flex gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-5">
            {pipelineSteps.map((step, idx) => {
              const reached = idx <= stepStage
              return (
                <div
                  key={step}
                  className={cn(
                    "flex shrink-0 min-w-[155px] sm:min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold",
                    reached
                      ? "border-[#123B5A]/30 bg-[#123B5A]/8 text-[#123B5A]"
                      : "border-[#E5E9EF] bg-[#EEF1F5] text-[#788391]"
                  )}
                >
                  <span
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                      reached ? "bg-[#123B5A] text-white" : "bg-white text-[#788391]"
                    )}
                  >
                    {idx + 1}
                  </span>
                  <span className="truncate">{step}</span>
                </div>
              )
            })}
          </div>

          {compilation.status === "returned" && (
            <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900">
              <RotateCcw className="mt-0.5 size-4 shrink-0 text-rose-600" />
              <div>
                <p className="font-bold">Returned by HoD for Corrections</p>
                <p className="mt-0.5">
                  {compilation.hodRemarks ||
                    "Please verify subject marks and remarks, then re-submit to HoD."}
                </p>
              </div>
            </div>
          )}

          {compilation.status === "submitted" && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <Clock className="mt-0.5 size-4 shrink-0 text-amber-600" />
              <div>
                <p className="font-bold">Awaiting HoD Approval</p>
                <p className="mt-0.5">
                  Submitted by {compilation.submittedBy || "Class Teacher"}. Students and parents cannot see report cards until HoD approves and publishes.
                </p>
              </div>
            </div>
          )}

          {compilation.status === "approved" && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                <div>
                  <p className="font-bold">Approved by HoD — Ready to Publish</p>
                  <p className="mt-0.5">
                    {compilation.reviewedBy || "Head of Department"} approved this section result.
                    {compilation.hodRemarks ? ` Note: ${compilation.hodRemarks}` : ""} Click{" "}
                    <strong>Publish Report Cards</strong> below to notify students and parents.
                  </p>
                </div>
              </div>
            </div>
          )}

          {isPublishedOrLocked && (
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
              <Globe className="mt-0.5 size-4 shrink-0 text-emerald-600" />
              <div>
                <p className="font-bold">
                  Report Cards {compilation.status === "locked" ? "Locked" : "Published"}
                </p>
                <p className="mt-0.5">
                  Students and parents can now view their complete report cards and download official PDFs.
                </p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 5 KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard
          label="Section Strength"
          value={compilation.summary.totalStudents}
          icon={<Users />}
          tone="neutral"
          description={`${compilation.summary.evaluatedStudents} evaluated · show all`}
          active={statusFilter === "ALL"}
          onClick={() => setStatusFilter("ALL")}
        />
        <StatCard
          label="Subjects Marked"
          value={`${compilation.summary.subjectsReadyCount}/${compilation.summary.totalSubjectsCount}`}
          icon={<ClipboardCheck />}
          tone={
            compilation.summary.subjectsReadyCount === compilation.summary.totalSubjectsCount &&
            compilation.summary.totalSubjectsCount > 0
              ? "success"
              : "warning"
          }
          description="With marks entered"
        />
        <StatCard
          label="Section Pass Rate"
          value={
            compilation.summary.isPartialCompilation
              ? `${compilation.summary.partialPassRate ?? compilation.summary.passRate}%`
              : `${compilation.summary.passRate}%`
          }
          icon={<Award />}
          tone={
            (compilation.summary.isPartialCompilation
              ? compilation.summary.partialPassRate ?? compilation.summary.passRate
              : compilation.summary.passRate) >= 75
              ? "success"
              : "warning"
          }
          description={
            compilation.summary.isPartialCompilation
              ? `Entered subjects (${compilation.summary.subjectsReadyCount}/${compilation.summary.totalSubjectsCount} ready)`
              : `${compilation.summary.passedStudents} passed · filter Pass`
          }
          active={statusFilter === "PASS"}
          onClick={() => setStatusFilter((f) => (f === "PASS" ? "ALL" : "PASS"))}
        />
        <StatCard
          label="Class Average"
          value={`${compilation.summary.classAveragePercent}%`}
          icon={<CheckCircle2 />}
          tone="primary"
          description="Filter Needs Attention"
          active={statusFilter === "ATTENTION"}
          onClick={() =>
            setStatusFilter((f) => (f === "ATTENTION" ? "ALL" : "ATTENTION"))
          }
        />
        <StatCard
          label="Student Visibility"
          value={isPublishedOrLocked ? "Visible" : "Hidden"}
          icon={isPublishedOrLocked ? <Globe /> : <Lock />}
          tone={isPublishedOrLocked ? "success" : "neutral"}
          description={isPublishedOrLocked ? "Report cards live" : "Blocked until published"}
        />
      </div>

      {/* Subject Readiness Matrix */}
      <Card id="ct-subject-collection" className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
        <CardHeader className="border-b border-[#E5E9EF] pb-4">
          <CardTitle className="text-base font-bold text-[#202936]">
            Subject-Wise Marks Collection ({compilation.subjects.length} Subjects)
          </CardTitle>
          <CardDescription className="text-xs text-[#788391]">
            Subject teachers enter marks in Results. All section subjects are automatically collected here.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {compilation.subjects.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No subjects mapped to this section"
                description="Assign subjects in timetable or exam schedule to collect section results."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="min-w-[780px]">
                <TableHeader className="bg-[#EEF1F5]/80">
                  <TableRow>
                    <TableHead className="font-bold text-[#788391]">Subject</TableHead>
                    <TableHead className="font-bold text-[#788391]">Faculty</TableHead>
                    <TableHead className="font-bold text-[#788391]">Marks Entered</TableHead>
                    <TableHead className="font-bold text-[#788391]">Avg / Pass %</TableHead>
                    <TableHead className="font-bold text-[#788391]">HoD Review</TableHead>
                    <TableHead className="font-bold text-[#788391]">Student Visibility</TableHead>
                    <TableHead className="text-right font-bold text-[#788391]">Subject Step</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-[#E5E9EF]">
                  {compilation.subjects.map((sub) => {
                    const isComplete = sub.totalStudents > 0 && sub.enteredCount >= sub.totalStudents
                    return (
                      <TableRow key={sub.subjectId} className="hover:bg-[#EEF1F5]/40">
                        <TableCell>
                          <p className="font-bold text-xs text-[#202936]">{sub.subjectName}</p>
                          <p className="font-mono text-[11px] text-[#788391]">
                            {sub.subjectCode} · Max {sub.maxTotalMarks}
                          </p>
                        </TableCell>
                        <TableCell className="text-xs text-[#202936]">{sub.teacherName}</TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={cn(
                              "font-mono text-xs font-bold rounded-full",
                              isComplete
                                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                : sub.enteredCount > 0
                                  ? "border-amber-300 bg-amber-50 text-amber-700"
                                  : "border-[#E5E9EF] bg-[#EEF1F5] text-[#788391]"
                            )}
                          >
                            {sub.enteredCount}/{sub.totalStudents}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-[#202936]">
                          {sub.averageMarks !== null
                            ? `${sub.averageMarks}/${sub.maxTotalMarks} (${sub.passRate ?? 0}%)`
                            : "Not entered"}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={mapApprovalToBadge(sub.entryStatus)} />
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={mapApprovalToBadge(sub.publicationStatus)} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            asChild
                            size="sm"
                            variant="outline"
                            className="h-8 rounded-lg border-[#E5E9EF] text-xs font-semibold text-[#123B5A]"
                          >
                            <Link
                              href={`/campus/${slug}/teacher/results?entryId=${encodeURIComponent(sub.resultEntryId)}`}
                              prefetch={false}
                            >
                              Open Register
                              <ExternalLink className="ml-1 size-3" />
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Consolidated Student Marksheet + Standing Tags + Remarks */}
      <Card id="ct-consolidated-marksheet" className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
        <CardHeader className="flex flex-col gap-3 border-b border-[#E5E9EF] pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle className="text-lg font-bold text-[#202936]">
              Consolidated Section Marksheet & Report Card Remarks ({filteredStudents.length})
            </CardTitle>
            <CardDescription className="text-xs text-[#788391]">
              Review every student across all subjects, assign standing tags, edit report card remarks, and preview individual report cards.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-[#788391]" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student or roll..."
                className="h-9 rounded-xl border-[#E5E9EF] pl-9 text-xs"
              />
            </div>
            <Select
              value={statusFilter}
              onValueChange={(v: "ALL" | "PASS" | "ATTENTION") => setStatusFilter(v)}
            >
              <SelectTrigger className="h-9 w-36 rounded-xl border-[#E5E9EF] text-xs font-semibold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl border-[#E5E9EF]">
                <SelectItem value="ALL" className="text-xs">All Students</SelectItem>
                <SelectItem value="PASS" className="text-xs">Passed Only</SelectItem>
                <SelectItem value="ATTENTION" className="text-xs">Needs Attention</SelectItem>
              </SelectContent>
            </Select>
            {isEditable && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAutoFillRemarks}
                className="h-9 rounded-xl border-[#E5E9EF] text-xs font-semibold text-[#123B5A]"
              >
                <Sparkles className="mr-1.5 size-3.5 text-[#F5A000]" />
                Auto-Fill Smart Remarks
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {filteredStudents.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No matching students"
                description="Try adjusting your search or filter criteria."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="min-w-[1120px]">
                <TableHeader className="bg-[#EEF1F5]/80">
                  <TableRow>
                    <TableHead className="w-32 min-w-[125px] font-bold text-[#788391]">
                      Roll No
                    </TableHead>
                    <TableHead className="min-w-[180px] font-bold text-[#788391]">
                      Student Name
                    </TableHead>
                    <TableHead className="font-bold text-[#788391]">Att %</TableHead>
                    {compilation.subjects.map((sub) => (
                      <TableHead
                        key={sub.subjectId}
                        className="min-w-[105px] text-center font-bold text-[#788391]"
                      >
                        <div className="truncate max-w-[110px]" title={sub.subjectName}>
                          {sub.subjectCode}
                        </div>
                        <div className="text-[10px] font-normal">/{sub.maxTotalMarks}</div>
                      </TableHead>
                    ))}
                    <TableHead className="text-center font-bold text-[#788391]">Grand Total</TableHead>
                    <TableHead className="text-center font-bold text-[#788391]">% / Grade</TableHead>
                    <TableHead className="text-center font-bold text-[#788391]">Verdict</TableHead>
                    <TableHead className="min-w-[165px] font-bold text-[#788391]">Standing Tag</TableHead>
                    <TableHead className="min-w-[230px] font-bold text-[#788391]">
                      Class Teacher Remark
                    </TableHead>
                    <TableHead className="text-right font-bold text-[#788391]">Card</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-[#E5E9EF]">
                  {filteredStudents.map((row) => {
                    const currentStanding = standingTags[row.studentId] || row.standingTag
                    const currentRemark = remarks[row.studentId] ?? row.classTeacherRemark
                    const displayRoll =
                      /^(PDF-)?TEMP-/i.test(String(row.rollNo || ""))
                        ? row.admissionNo && !/^(PDF-)?TEMP-/i.test(row.admissionNo)
                          ? row.admissionNo
                          : `#${String(row.rollNo).slice(-5).toUpperCase()}`
                        : row.rollNo
                    return (
                      <TableRow key={row.studentId} className="hover:bg-[#EEF1F5]/40">
                        <TableCell className="font-mono text-xs font-bold text-[#123B5A] max-w-[145px] truncate" title={row.rollNo}>
                          {displayRoll}
                        </TableCell>
                        <TableCell>
                          <p className="font-bold text-xs text-[#202936] whitespace-nowrap">
                            {row.fullName}
                          </p>
                          {row.rank && (
                            <p className="text-[10px] font-semibold text-[#788391]">
                              Rank #{row.rank} · SGPA {row.sgpa.toFixed(2)}
                            </p>
                          )}
                        </TableCell>
                        <TableCell>
                          <span
                            className={cn(
                              "font-mono text-xs font-bold",
                              row.attendancePercent !== null && row.attendancePercent < 75
                                ? "text-rose-600"
                                : "text-emerald-700"
                            )}
                          >
                            {row.attendancePercent !== null ? `${row.attendancePercent}%` : "N/A"}
                          </span>
                        </TableCell>
                        {compilation.subjects.map((sub) => {
                          const mark = row.subjectMarks.find((m) => m.subjectId === sub.subjectId)
                          if (!mark || (mark.totalMarks === null && !mark.isAbsent)) {
                            return (
                              <TableCell key={sub.subjectId} className="text-center text-xs text-[#788391]">
                                —
                              </TableCell>
                            )
                          }
                          return (
                            <TableCell key={sub.subjectId} className="text-center font-mono text-xs">
                              <span
                                className={cn(
                                  "font-bold",
                                  mark.isAbsent || !mark.isPassed ? "text-rose-600" : "text-[#202936]"
                                )}
                              >
                                {mark.isAbsent ? "AB" : mark.totalMarks}
                              </span>
                              <span className="ml-1 rounded bg-[#EEF1F5] px-1 py-0.5 text-[10px] font-bold text-[#123B5A]">
                                {mark.grade}
                              </span>
                            </TableCell>
                          )
                        })}
                        <TableCell className="text-center font-mono text-xs font-bold text-[#123B5A]">
                          {row.maxTotal > 0 ? `${row.obtainedTotal}/${row.maxTotal}` : "—"}
                        </TableCell>
                        <TableCell className="text-center">
                          <div className="font-mono text-xs font-bold text-[#202936]">
                            {row.maxTotal > 0 ? `${row.overallPercentage}%` : "—"}
                          </div>
                          <Badge
                            variant="outline"
                            className="mt-0.5 rounded-full border-[#E5E9EF] bg-[#EEF1F5] text-[10px] font-bold text-[#123B5A]"
                          >
                            {row.overallGrade}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge
                            variant="outline"
                            className={cn(
                              "rounded-full text-[11px] font-bold whitespace-nowrap",
                              row.resultStatus === "PASS"
                                ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                                : row.resultStatus === "INCOMPLETE"
                                  ? "border-[#E5E9EF] bg-[#EEF1F5] text-[#788391]"
                                  : "border-rose-300 bg-rose-50 text-rose-700"
                            )}
                          >
                            {row.resultStatus === "INCOMPLETE"
                              ? "Marks Pending"
                              : row.resultStatus === "NEEDS_REVIEW"
                                ? "Needs Review"
                                : row.resultStatus}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Select
                            disabled={!isEditable}
                            value={currentStanding}
                            onValueChange={(val: StandingTag) =>
                              setStandingTags((prev) => ({ ...prev, [row.studentId]: val }))
                            }
                          >
                            <SelectTrigger className="h-8 w-40 rounded-lg border-[#E5E9EF] text-xs">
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
                            disabled={!isEditable}
                            value={currentRemark}
                            onChange={(e) =>
                              setRemarks((prev) => ({
                                ...prev,
                                [row.studentId]: e.target.value,
                              }))
                            }
                            placeholder="Report card remark for student/parent..."
                            className="h-8 min-w-[210px] rounded-lg border-[#E5E9EF] text-xs"
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openReportCardPreview(row)}
                            className="h-8 rounded-lg border-[#E5E9EF] text-xs font-semibold text-[#123B5A]"
                          >
                            <Eye className="mr-1 size-3.5" />
                            Preview
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>

        <CardFooter className="flex flex-col items-stretch gap-4 border-t border-[#E5E9EF] bg-[#EEF1F5]/40 px-4 py-4 sm:px-6">
          <div className="space-y-1.5">
            <Label htmlFor="ct-overall-note" className="text-xs font-bold text-[#202936]">
              Class Teacher Section Summary Note (sent to HoD with submission)
            </Label>
            <Textarea
              id="ct-overall-note"
              rows={2}
              disabled={!isEditable}
              value={overallNote}
              onChange={(e) => setOverallNote(e.target.value)}
              placeholder="E.g., All subject marks verified; 2 remedial cases flagged for parent conference..."
              className="rounded-xl border-[#E5E9EF] bg-white text-xs"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#788391]">
              <AlertCircle className="size-4 shrink-0 text-[#123B5A]" />
              <span>
                Students & parents see nothing until the section result is approved and published.
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isEditable && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving}
                    onClick={handleSaveDraft}
                    className="rounded-xl border-[#E5E9EF] bg-white text-xs font-bold text-[#202936]"
                  >
                    {savingAction === "draft" ? (
                      <Loader2 className="mr-1.5 size-4 animate-spin" />
                    ) : (
                      <Save className="mr-1.5 size-4" />
                    )}
                    {savingAction === "draft" ? "Saving..." : "Save Draft & Remarks"}
                  </Button>
                  <Button
                    type="button"
                    disabled={saving || compilation.summary.evaluatedStudents === 0}
                    onClick={handleSubmitToHod}
                    className="rounded-xl bg-[#123B5A] text-xs font-bold text-white hover:bg-[#1B4D70]"
                  >
                    {savingAction === "submit" ? (
                      <Loader2 className="mr-1.5 size-4 animate-spin" />
                    ) : (
                      <Send className="mr-1.5 size-4" />
                    )}
                    {savingAction === "submit"
                      ? "Submitting..."
                      : compilation.status === "submitted"
                        ? "Re-Submit to HoD"
                        : "Send Section Result to HoD"}
                  </Button>
                </>
              )}

              {compilation.status === "approved" && (
                <Button
                  type="button"
                  disabled={saving}
                  onClick={handlePublishApproved}
                  className="rounded-xl bg-[#F5A000] text-xs font-bold text-[#123B5A] hover:bg-[#E09200]"
                >
                  {savingAction === "publish" ? (
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                  ) : (
                    <Globe className="mr-1.5 size-4" />
                  )}
                  {savingAction === "publish"
                    ? "Publishing..."
                    : "Publish Report Cards & Notify Parents"}
                </Button>
              )}
            </div>
          </div>
        </CardFooter>
      </Card>

      {/* Status Change Audit Log */}
      <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
        <CardHeader className="border-b border-[#E5E9EF] pb-3">
          <CardTitle className="flex items-center gap-2 text-base font-bold text-[#202936]">
            <History className="size-4 text-[#123B5A]" />
            Status Change &amp; Audit Log ({compilation.auditLog.length})
          </CardTitle>
          <CardDescription className="text-xs text-[#788391]">
            Immutable trail of draft saves, HoD submissions, returns, approvals, and report card publications.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {compilation.auditLog.length === 0 ? (
            <div className="p-5 text-xs text-[#788391]">
              No status changes recorded yet. Save a draft or submit to HoD to begin the audit trail.
            </div>
          ) : (
            <div>
              <div className="divide-y divide-[#E5E9EF]">
                {(showAllAuditLog
                  ? compilation.auditLog
                  : compilation.auditLog.slice(0, 5)
                ).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 py-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#123B5A]">{entry.action}</span>
                        {entry.previousStatus && (
                          <span className="text-[#788391]">
                            {entry.previousStatus} →{" "}
                            <strong className="text-[#202936]">{entry.newStatus}</strong>
                          </span>
                        )}
                      </div>
                      <p className="text-[#788391]">
                        By <strong className="text-[#202936]">{entry.actorName}</strong> ({entry.actorRole})
                        {entry.note ? ` — "${entry.note}"` : ""}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[#788391]">
                      {new Date(entry.timestamp).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
              {compilation.auditLog.length > 5 && (
                <div className="flex justify-center border-t border-[#E5E9EF] px-5 py-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowAllAuditLog((prev) => !prev)}
                    className="rounded-xl text-xs font-semibold"
                  >
                    {showAllAuditLog ? (
                      <>
                        <ChevronUp className="mr-1.5 size-3.5" />
                        Show Less
                      </>
                    ) : (
                      <>
                        <ChevronDown className="mr-1.5 size-3.5" />
                        View More ({compilation.auditLog.length - 5} more)
                      </>
                    )}
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <ReportCardPreviewModal
        open={Boolean(previewCard)}
        onOpenChange={(open) => !open && setPreviewCard(null)}
        reportCard={previewCard}
        institutionName={institutionName}
        isDraftPreview={!isPublishedOrLocked}
        pdfUrl={
          previewCard
            ? `/api/student/report-card/pdf?studentId=${encodeURIComponent(
                previewCard.student.id
              )}&examScheduleId=${encodeURIComponent(
                previewCard.examScheduleId
              )}&download=1${!isPublishedOrLocked ? "&preview=1" : ""}`
            : null
        }
      />
    </div>
  )
}
