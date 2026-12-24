"use client"

import * as React from "react"
import Link from "next/link"
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Globe,
  History,
  Loader2,
  Lock,
  RotateCcw,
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
import { Label } from "@/components/ui/label"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { getHodSectionResultApprovalsPageData } from "@/lib/services/teacher.service"
import { reviewSectionResultAsHodAction } from "@/lib/services/teacher-actions"
import { unwrapTeacherAction } from "@/lib/services/teacher-action-client"
import type {
  SectionResultCompilation,
  SectionResultStatus,
  SectionStudentCompiledRow,
  StudentReportCard,
} from "@/types/teacher"
import { useTeacherRole } from "../../teacher-role-context"

export type HodResultApprovalsInitialData = Awaited<
  ReturnType<typeof getHodSectionResultApprovalsPageData>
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

export function HodResultApprovalsClient({
  initialData = null,
}: {
  initialData?: HodResultApprovalsInitialData | null
}) {
  const { slug, user, institutionName } = useTeacherRole()
  const deptName = user?.department || "Department"
  const [compilations, setCompilations] = React.useState<SectionResultCompilation[]>(
    initialData?.compilations ?? []
  )
  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)

  const [inspectTarget, setInspectTarget] = React.useState<SectionResultCompilation | null>(null)
  const [actionTarget, setActionTarget] = React.useState<{
    comp: SectionResultCompilation
    action: "approve" | "return" | "publish" | "lock"
  } | null>(null)
  const [hodRemarks, setHodRemarks] = React.useState("")
  const [submitting, setSubmitting] = React.useState(false)
  const [previewCard, setPreviewCard] = React.useState<StudentReportCard | null>(null)

  const loadData = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getHodSectionResultApprovalsPageData(slug)
      setCompilations(res.compilations)
    } catch (err: any) {
      setError(err?.message || "Failed to load section result approval queue.")
    } finally {
      setLoading(false)
    }
  }, [slug])

  React.useEffect(() => {
    if (initialData) return
    loadData()
  }, [initialData, loadData])

  const openActionModal = (
    comp: SectionResultCompilation,
    action: "approve" | "return" | "publish" | "lock"
  ) => {
    setActionTarget({ comp, action })
    setHodRemarks(
      action === "approve"
        ? "Verified section marksheet, standing tags, and Class Teacher remarks."
        : action === "publish"
          ? "Approved and released official report cards to students and parents."
          : action === "lock"
            ? "Section result register permanently locked for official transcripts."
            : ""
    )
  }

  const handleConfirmAction = async () => {
    if (!actionTarget || submitting) return
    if (actionTarget.action === "return" && !hodRemarks.trim()) {
      toast.error("Please enter remarks explaining what the Class Teacher needs to correct.")
      return
    }
    setSubmitting(true)
    try {
      const updated = unwrapTeacherAction(
        await reviewSectionResultAsHodAction({
          slug,
          sectionResultKey: actionTarget.comp.key,
          action: actionTarget.action,
          hodRemarks,
        })
      )
      setCompilations((prev) => prev.map((c) => (c.key === updated.key ? updated : c)))
      if (inspectTarget?.key === updated.key) setInspectTarget(updated)
      toast.success(
        actionTarget.action === "publish"
          ? `Report cards published for ${updated.className}-${updated.section}! Students & parents notified.`
          : actionTarget.action === "approve"
            ? `Section result approved for ${updated.className}-${updated.section}.`
            : actionTarget.action === "lock"
              ? `Section result locked for ${updated.className}-${updated.section}.`
              : `Returned ${updated.className}-${updated.section} results to Class Teacher.`
      )
      setActionTarget(null)
    } catch (err: any) {
      toast.error(err?.message || "Failed to update section result.")
    } finally {
      setSubmitting(false)
    }
  }

  const openStudentPreview = (
    comp: SectionResultCompilation,
    row: SectionStudentCompiledRow
  ) => {
    setPreviewCard({
      id: comp.key,
      examScheduleId: comp.examScheduleId,
      examName: comp.examName,
      examType: comp.examType,
      academicYearName: comp.academicYearName,
      className: comp.className,
      section: comp.section,
      semester: comp.semester,
      status: comp.status === "locked" ? "locked" : "published",
      publishedAt: comp.publishedAt || new Date().toISOString(),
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
        sectionSize: comp.students.length,
      },
      standingTag: row.standingTag,
      classTeacherRemark: row.classTeacherRemark,
      classTeacherName: comp.submittedBy || "Class Teacher",
      hodName: comp.reviewedBy || user?.name || "Head of Department",
      hodRemarks: comp.hodRemarks,
    })
  }

  if (loading) {
    return (
      <LoadingState
        title="Loading Section Result Approvals"
        description={`Fetching compiled section results across ${deptName}...`}
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load Section Result Approvals"
        description={error}
        onRetry={loadData}
      />
    )
  }

  const pendingCount = compilations.filter((c) => c.status === "submitted").length
  const approvedCount = compilations.filter((c) => c.status === "approved").length
  const publishedCount = compilations.filter(
    (c) => c.status === "published" || c.status === "locked"
  ).length

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Section Result Approvals & Publish Gate — ${deptName}`}
        subtitle="Review consolidated section results submitted by Class Teachers, verify all subjects, approve or return for corrections, and publish report cards."
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Pending HoD Approval"
          value={pendingCount}
          icon={<ClipboardCheck />}
          tone={pendingCount > 0 ? "warning" : "neutral"}
          description="Submitted by Class Teachers"
        />
        <StatCard
          label="Approved (Ready to Publish)"
          value={approvedCount}
          icon={<CheckCircle2 />}
          tone="primary"
          description="Awaiting release"
        />
        <StatCard
          label="Published / Locked"
          value={publishedCount}
          icon={<Globe />}
          tone="success"
          description="Report cards live to families"
        />
      </div>

      <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
        <CardHeader className="border-b border-[#E5E9EF] pb-4">
          <CardTitle className="text-lg font-bold text-[#202936]">
            Section Result Submissions ({compilations.length})
          </CardTitle>
          <CardDescription className="text-xs text-[#788391]">
            Publishing a section result syncs subject registers, releases student/parent report cards, and dispatches notifications.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {compilations.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No section result submissions yet"
                description="When Class Teachers compile and submit section results, they will appear here for HoD approval."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="min-w-[820px]">
                <TableHeader className="bg-[#EEF1F5]/80">
                  <TableRow>
                    <TableHead className="font-bold text-[#788391]">Section & Exam</TableHead>
                    <TableHead className="font-bold text-[#788391]">Class Teacher</TableHead>
                    <TableHead className="font-bold text-[#788391]">Subjects Ready</TableHead>
                    <TableHead className="font-bold text-[#788391]">Pass % / Avg</TableHead>
                    <TableHead className="font-bold text-[#788391]">Status</TableHead>
                    <TableHead className="text-right font-bold text-[#788391]">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-[#E5E9EF]">
                  {compilations.map((comp) => (
                    <TableRow key={comp.key} className="hover:bg-[#EEF1F5]/40">
                      <TableCell>
                        <p className="font-bold text-xs text-[#123B5A]">
                          {comp.className} - {comp.section}
                        </p>
                        <p className="text-xs text-[#788391]">{comp.examName}</p>
                      </TableCell>
                      <TableCell className="text-xs text-[#202936]">
                        <p className="font-semibold">{comp.submittedBy || "Class Teacher"}</p>
                        {comp.submittedAt && (
                          <p className="text-[11px] text-[#788391]">
                            {new Date(comp.submittedAt).toLocaleDateString()}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs font-semibold text-[#202936]">
                        {comp.summary.subjectsReadyCount}/{comp.summary.totalSubjectsCount} subjects
                        <span className="block text-[11px] font-normal text-[#788391]">
                          {comp.summary.evaluatedStudents}/{comp.summary.totalStudents} students
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {comp.summary.isPartialCompilation ? (
                          <>
                            <span className="font-bold text-amber-700">
                              {comp.summary.partialPassRate ?? comp.summary.passRate}% pass (entered)
                            </span>
                            <span className="block text-[11px] text-[#788391]">
                              Partial ({comp.summary.subjectsReadyCount}/{comp.summary.totalSubjectsCount}) · Avg {comp.summary.classAveragePercent}%
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="font-bold text-emerald-700">{comp.summary.passRate}% pass</span>
                            <span className="block text-[11px] text-[#788391]">
                              Avg {comp.summary.classAveragePercent}%
                            </span>
                          </>
                        )}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={mapSectionStatusBadge(comp.status)} />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setInspectTarget(comp)}
                            className="h-8 rounded-lg border-[#E5E9EF] px-2.5 text-xs font-semibold text-[#123B5A]"
                          >
                            <Eye className="mr-1 size-3.5" />
                            Inspect
                          </Button>
                          {comp.status === "submitted" && (
                            <>
                              <Button
                                size="sm"
                                onClick={() => openActionModal(comp, "approve")}
                                className="h-8 rounded-lg bg-emerald-600 px-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                              >
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openActionModal(comp, "return")}
                                className="h-8 rounded-lg border-rose-200 px-2.5 text-xs text-rose-600 hover:bg-rose-50"
                              >
                                Return
                              </Button>
                            </>
                          )}
                          {comp.status === "approved" && (
                            <>
                              <Button
                                size="sm"
                                onClick={() => openActionModal(comp, "publish")}
                                className="h-8 rounded-lg bg-[#F5A000] px-2.5 text-xs font-bold text-[#123B5A] hover:bg-[#E09200]"
                              >
                                <Globe className="mr-1 size-3.5" />
                                Publish to Students
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openActionModal(comp, "return")}
                                className="h-8 rounded-lg border-rose-200 px-2.5 text-xs text-rose-600 hover:bg-rose-50"
                              >
                                Return
                              </Button>
                            </>
                          )}
                          {comp.status === "published" && (
                            <Button
                              size="sm"
                              onClick={() => openActionModal(comp, "lock")}
                              className="h-8 rounded-lg bg-[#123B5A] px-2.5 text-xs font-bold text-white hover:bg-[#1B4D70]"
                            >
                              <Lock className="mr-1 size-3.5" />
                              Finalize &amp; Lock
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Inspect Full Section Marksheet Dialog */}
      <Dialog open={Boolean(inspectTarget)} onOpenChange={(o) => !o && setInspectTarget(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto w-[calc(100vw-2rem)] sm:max-w-5xl rounded-2xl bg-white border-[#E5E9EF]">
          {inspectTarget && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-lg font-bold text-[#123B5A]">
                  <Award className="size-5 text-[#F5A000]" />
                  {inspectTarget.className}-{inspectTarget.section} · {inspectTarget.examName}
                </DialogTitle>
                <DialogDescription className="text-xs text-[#788391]">
                  {inspectTarget.summary.evaluatedStudents}/{inspectTarget.summary.totalStudents} students evaluated ·{" "}
                  {inspectTarget.summary.isPartialCompilation
                    ? `${inspectTarget.summary.partialPassRate ?? inspectTarget.summary.passRate}% pass in entered subjects (${inspectTarget.summary.subjectsReadyCount}/${inspectTarget.summary.totalSubjectsCount} ready)`
                    : `${inspectTarget.summary.passRate}% pass rate`}{" "}
                  · Class Average {inspectTarget.summary.classAveragePercent}%
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                {inspectTarget.overallNote && (
                  <div className="rounded-xl border border-[#E5E9EF] bg-[#EEF1F5]/50 p-3 text-xs">
                    <span className="font-bold text-[#123B5A]">Class Teacher Note: </span>
                    <span className="text-[#202936]">{inspectTarget.overallNote}</span>
                  </div>
                )}

                <div className="overflow-x-auto rounded-xl border border-[#E5E9EF]">
                  <Table className="min-w-[780px]">
                    <TableHeader className="bg-[#EEF1F5]/80">
                      <TableRow>
                        <TableHead className="font-bold text-[#788391]">Roll</TableHead>
                        <TableHead className="font-bold text-[#788391]">Student</TableHead>
                        {inspectTarget.subjects.map((sub) => (
                          <TableHead key={sub.subjectId} className="text-center font-bold text-[#788391]">
                            {sub.subjectCode}
                          </TableHead>
                        ))}
                        <TableHead className="text-center font-bold text-[#788391]">Total</TableHead>
                        <TableHead className="text-center font-bold text-[#788391]">%</TableHead>
                        <TableHead className="font-bold text-[#788391]">Standing & Remark</TableHead>
                        <TableHead className="text-right font-bold text-[#788391]">Card</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="divide-y divide-[#E5E9EF]">
                      {inspectTarget.students.map((row) => (
                        <TableRow key={row.studentId}>
                          <TableCell className="font-mono text-xs font-bold text-[#123B5A]">
                            {row.rollNo}
                          </TableCell>
                          <TableCell className="text-xs font-bold text-[#202936] whitespace-nowrap">
                            {row.fullName}
                          </TableCell>
                          {inspectTarget.subjects.map((sub) => {
                            const m = row.subjectMarks.find((x) => x.subjectId === sub.subjectId)
                            return (
                              <TableCell key={sub.subjectId} className="text-center font-mono text-xs">
                                {m?.isAbsent ? "AB" : m?.totalMarks !== null && m?.totalMarks !== undefined ? m.totalMarks : "—"}
                              </TableCell>
                            )
                          })}
                          <TableCell className="text-center font-mono text-xs font-bold text-[#123B5A]">
                            {row.maxTotal > 0 ? `${row.obtainedTotal}/${row.maxTotal}` : "—"}
                          </TableCell>
                          <TableCell className="text-center font-mono text-xs font-bold">
                            {row.maxTotal > 0 ? `${row.overallPercentage}%` : "—"}
                          </TableCell>
                          <TableCell className="text-xs">
                            <Badge variant="outline" className="mb-1 rounded-full text-[10px] font-bold">
                              {row.standingTag}
                            </Badge>
                            <p className="max-w-xs truncate text-[11px] text-[#788391]">
                              {row.classTeacherRemark}
                            </p>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openStudentPreview(inspectTarget, row)}
                              className="h-7 rounded-lg text-xs"
                            >
                              Card
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {inspectTarget.auditLog.length > 0 && (
                  <div className="rounded-xl border border-[#E5E9EF] p-3">
                    <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[#123B5A]">
                      <History className="size-3.5" />
                      Recent Status Changes
                    </p>
                    <div className="space-y-1.5 text-[11px] text-[#788391]">
                      {inspectTarget.auditLog.slice(0, 5).map((a) => (
                        <div key={a.id} className="flex justify-between gap-2">
                          <span>
                            <strong className="text-[#202936]">{a.action}</strong> by {a.actorName}
                            {a.note ? ` — "${a.note}"` : ""}
                          </span>
                          <span className="font-mono shrink-0">
                            {new Date(a.timestamp).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setInspectTarget(null)} className="rounded-xl">
                  Close
                </Button>
                {inspectTarget.status === "submitted" && (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => openActionModal(inspectTarget, "return")}
                      className="rounded-xl border-rose-200 text-rose-600 hover:bg-rose-50"
                    >
                      Return for Correction
                    </Button>
                    <Button
                      onClick={() => openActionModal(inspectTarget, "approve")}
                      className="rounded-xl bg-emerald-600 font-bold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="mr-1.5 size-4" />
                      Approve Results
                    </Button>
                  </>
                )}
                {inspectTarget.status === "approved" && (
                  <Button
                    onClick={() => openActionModal(inspectTarget, "publish")}
                    className="rounded-xl bg-[#F5A000] font-bold text-[#123B5A] hover:bg-[#E09200]"
                  >
                    <Globe className="mr-1.5 size-4" />
                    Publish to Students
                  </Button>
                )}
                {inspectTarget.status === "published" && (
                  <Button
                    onClick={() => openActionModal(inspectTarget, "lock")}
                    className="rounded-xl bg-[#123B5A] font-bold text-white hover:bg-[#1B4D70]"
                  >
                    <Lock className="mr-1.5 size-4" />
                    Finalize &amp; Lock
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirm Review / Publish Dialog */}
      <Dialog open={Boolean(actionTarget)} onOpenChange={(o) => !o && setActionTarget(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto w-[calc(100vw-2rem)] sm:max-w-md rounded-2xl bg-white border-[#E5E9EF]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#123B5A]">
              {actionTarget?.action === "approve"
                ? "Approve Section Results"
                : actionTarget?.action === "publish"
                  ? "Publish Report Cards to Students"
                  : actionTarget?.action === "lock"
                    ? "Finalize & Lock Official Result Register"
                    : "Return Section Results for Correction"}
            </DialogTitle>
            <DialogDescription className="text-xs text-[#788391]">
              {actionTarget?.comp.className}-{actionTarget?.comp.section} ·{" "}
              {actionTarget?.comp.examName}
              {actionTarget?.action === "lock"
                ? " — Locking freezes all report cards and marks permanently for official transcripts and prevents further edits."
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label className="text-xs font-bold text-[#202936]">
                HoD Remarks {actionTarget?.action === "return" ? "(Required)" : "(Optional)"}
              </Label>
              <Textarea
                rows={3}
                value={hodRemarks}
                onChange={(e) => setHodRemarks(e.target.value)}
                placeholder={
                  actionTarget?.action === "return"
                    ? "Explain which marks or remarks need correction..."
                    : "Optional approval note..."
                }
                className="mt-1 rounded-xl border-[#E5E9EF] text-xs"
              />
            </div>
          </div>
          <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setActionTarget(null)}
              className="rounded-xl border-[#E5E9EF]"
            >
              Cancel
            </Button>
            <Button
              disabled={submitting}
              onClick={handleConfirmAction}
              className={cn(
                "rounded-xl font-bold",
                actionTarget?.action === "publish"
                  ? "bg-[#F5A000] text-[#123B5A] hover:bg-[#E09200]"
                  : actionTarget?.action === "approve"
                    ? "bg-emerald-600 text-white hover:bg-emerald-700"
                    : actionTarget?.action === "lock"
                      ? "bg-[#123B5A] text-white hover:bg-[#1B4D70]"
                      : "bg-rose-600 text-white hover:bg-rose-700"
              )}
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                  Processing...
                </>
              ) : actionTarget?.action === "publish" ? (
                "Confirm & Publish"
              ) : actionTarget?.action === "approve" ? (
                "Confirm Approval"
              ) : actionTarget?.action === "lock" ? (
                "Confirm Finalize & Lock"
              ) : (
                "Return to Class Teacher"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReportCardPreviewModal
        open={Boolean(previewCard)}
        onOpenChange={(o) => !o && setPreviewCard(null)}
        reportCard={previewCard}
        institutionName={institutionName}
        isDraftPreview={
          inspectTarget?.status !== "published" && inspectTarget?.status !== "locked"
        }
        pdfUrl={
          previewCard
            ? `/api/student/report-card/pdf?studentId=${encodeURIComponent(
                previewCard.student.id
              )}&examScheduleId=${encodeURIComponent(
                previewCard.examScheduleId
              )}&download=1${
                inspectTarget?.status !== "published" && inspectTarget?.status !== "locked"
                  ? "&preview=1"
                  : ""
              }`
            : null
        }
      />
    </div>
  )
}
