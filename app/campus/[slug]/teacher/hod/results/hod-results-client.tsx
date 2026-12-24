"use client"

import * as React from "react"
import Link from "next/link"
import {
  Award,
  CheckCircle2,
  ClipboardList,
  Eye,
  Globe,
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
import { getHodResultsModerationPageData } from "@/lib/services/teacher.service"
import {
  publishResultEntryAction,
  reviewSubjectResultAsHodAction,
} from "@/lib/services/teacher-actions"
import { unwrapTeacherAction } from "@/lib/services/teacher-action-client"
import type { ApprovalStatus } from "@/types/common"
import type { ResultEntry } from "@/types/teacher"
import { useTeacherRole } from "../../teacher-role-context"

export type HodResultsInitialData = Awaited<
  ReturnType<typeof getHodResultsModerationPageData>
>

function mapEntryStatusBadge(status: ApprovalStatus) {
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
    default:
      return "Draft" as const
  }
}

function mapPublicationBadge(status: ResultEntry["publicationStatus"]) {
  if (status === "published") return "Published" as const
  if (status === "locked") return "Locked" as const
  return "Draft" as const
}

export function HodResultsClient({
  initialData = null,
}: {
  initialData?: HodResultsInitialData | null
}) {
  const { slug, user } = useTeacherRole()
  const deptName = user?.department || "Department"
  const [entries, setEntries] = React.useState<ResultEntry[]>(
    initialData?.entries ?? []
  )
  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)
  const [filterStatus, setFilterStatus] = React.useState<
    "all" | "submitted" | "approved" | "returned" | "published"
  >("all")

  const [inspectEntry, setInspectEntry] = React.useState<ResultEntry | null>(null)
  const [actionModal, setActionModal] = React.useState<{
    entry: ResultEntry
    type: "approve" | "return" | "publish" | "lock"
  } | null>(null)
  const [remarks, setRemarks] = React.useState("")
  const [submitting, setSubmitting] = React.useState(false)

  const loadData = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await getHodResultsModerationPageData(slug)
      setEntries(res.entries)
    } catch (err: any) {
      setError(err?.message || "Failed to load subject result sheets for HoD review.")
    } finally {
      setLoading(false)
    }
  }, [slug])

  React.useEffect(() => {
    if (initialData) return
    void loadData()
  }, [initialData, loadData])

  const openAction = (
    entry: ResultEntry,
    type: "approve" | "return" | "publish" | "lock"
  ) => {
    setActionModal({ entry, type })
    setRemarks(
      type === "approve"
        ? "Marks verified against department evaluation guidelines."
        : type === "publish"
          ? "Subject marks approved and published to students."
          : type === "lock"
            ? "Subject result sheet permanently finalized and locked."
            : ""
    )
  }

  const handleConfirm = async () => {
    if (!actionModal || submitting) return
    if (actionModal.type === "return" && !remarks.trim()) {
      toast.error("Enter remarks explaining what the teacher must correct.")
      return
    }
    setSubmitting(true)
    try {
      let updated: ResultEntry
      if (actionModal.type === "approve" || actionModal.type === "return") {
        updated = unwrapTeacherAction(
          await reviewSubjectResultAsHodAction({
            slug,
            resultEntryId: actionModal.entry.id,
            decision: actionModal.type,
            hodRemarks: remarks,
          })
        )
        toast.success(
          actionModal.type === "approve"
            ? `Approved ${updated.subjectName} (${updated.className}-${updated.section}). Teacher notified.`
            : `Returned ${updated.subjectName} to teacher with remarks.`
        )
      } else {
        updated = unwrapTeacherAction(
          await publishResultEntryAction(
            actionModal.entry.id,
            actionModal.type === "lock" ? "locked" : "published",
            actionModal.type === "lock" ? "locked" : "approved"
          )
        )
        toast.success(
          actionModal.type === "lock"
            ? `Finalized and locked ${updated.subjectName} sheet.`
            : `Published ${updated.subjectName} marks to students.`
        )
      }

      setEntries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)))
      if (inspectEntry?.id === updated.id) setInspectEntry(updated)
      setActionModal(null)
      window.dispatchEvent(new Event("notificationsUpdated"))
    } catch (err: any) {
      toast.error(err?.message || "Failed to update subject result.")
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <LoadingState
        title="Loading Subject Results Approval"
        description={`Fetching ${deptName} teacher mark sheets awaiting HoD approval...`}
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load Subject Results Approval"
        description={error}
        onRetry={loadData}
      />
    )
  }

  const submittedCount = entries.filter(
    (e) => e.entryStatus === "submitted" || e.entryStatus === "in_review"
  ).length
  const approvedCount = entries.filter(
    (e) => e.entryStatus === "approved" && e.publicationStatus === "draft"
  ).length
  const returnedCount = entries.filter(
    (e) => e.entryStatus === "returned" || e.entryStatus === "rejected"
  ).length
  const publishedCount = entries.filter(
    (e) => e.publicationStatus === "published" || e.publicationStatus === "locked"
  ).length

  const visibleEntries = entries.filter((e) => {
    if (filterStatus === "all") return true
    if (filterStatus === "submitted")
      return e.entryStatus === "submitted" || e.entryStatus === "in_review"
    if (filterStatus === "approved")
      return e.entryStatus === "approved" && e.publicationStatus === "draft"
    if (filterStatus === "returned")
      return e.entryStatus === "returned" || e.entryStatus === "rejected"
    if (filterStatus === "published")
      return e.publicationStatus === "published" || e.publicationStatus === "locked"
    return true
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Subject Results Approval — ${deptName}`}
        subtitle="Review subject mark sheets sent by teachers, approve or return them for corrections, or publish standalone subject results."
        action={
          <Button
            asChild
            variant="outline"
            className="rounded-xl border-[#E5E9EF] text-[#123B5A] font-semibold hover:bg-[#EEF1F5]"
          >
            <Link href={`/campus/${slug}/teacher/hod/result-approvals`} prefetch={false}>
              <Award className="mr-1.5 size-4" />
              Section Result Approvals
            </Link>
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Pending HoD Review"
          value={submittedCount}
          icon={<ClipboardList />}
          tone={submittedCount > 0 ? "warning" : "neutral"}
          description="Sent by subject teachers"
          active={filterStatus === "submitted"}
          onClick={() =>
            setFilterStatus((prev) => (prev === "submitted" ? "all" : "submitted"))
          }
        />
        <StatCard
          label="Approved Sheets"
          value={approvedCount}
          icon={<CheckCircle2 />}
          tone="primary"
          description="Ready for report cards / publish"
          active={filterStatus === "approved"}
          onClick={() =>
            setFilterStatus((prev) => (prev === "approved" ? "all" : "approved"))
          }
        />
        <StatCard
          label="Returned for Correction"
          value={returnedCount}
          icon={<RotateCcw />}
          tone={returnedCount > 0 ? "warning" : "neutral"}
          description="Sent back to teacher"
          active={filterStatus === "returned"}
          onClick={() =>
            setFilterStatus((prev) => (prev === "returned" ? "all" : "returned"))
          }
        />
        <StatCard
          label="Published / Finalized"
          value={publishedCount}
          icon={<Globe />}
          tone="success"
          description="Visible to students"
          active={filterStatus === "published"}
          onClick={() =>
            setFilterStatus((prev) => (prev === "published" ? "all" : "published"))
          }
        />
      </div>

      <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#E5E9EF] pb-4">
          <div>
            <CardTitle className="text-lg font-bold text-[#202936]">
              Department Subject Mark Sheets ({visibleEntries.length})
            </CardTitle>
            <CardDescription className="text-xs text-[#788391]">
              Teachers submit subject marks from Final Results. Approved subject marks automatically feed into Section Results compilation.
            </CardDescription>
          </div>
          {filterStatus !== "all" && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilterStatus("all")}
              className="text-xs font-bold text-[#123B5A]"
            >
              Show All ({entries.length})
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {visibleEntries.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No subject mark sheets match this filter"
                description="Subject mark sheets submitted by teachers for HoD approval will appear here."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="min-w-[820px]">
                <TableHeader className="bg-[#EEF1F5]/80">
                  <TableRow>
                    <TableHead className="font-bold text-[#788391]">Class & Subject</TableHead>
                    <TableHead className="font-bold text-[#788391]">Exam</TableHead>
                    <TableHead className="font-bold text-[#788391]">Marks Entered</TableHead>
                    <TableHead className="font-bold text-[#788391]">Class Avg</TableHead>
                    <TableHead className="font-bold text-[#788391]">Approval Status</TableHead>
                    <TableHead className="font-bold text-[#788391]">Student Portal</TableHead>
                    <TableHead className="text-right font-bold text-[#788391]">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-[#E5E9EF]">
                  {visibleEntries.map((entry) => {
                    const enteredRows = entry.rows.filter(
                      (r) => r.isAbsent || r.theoryMarks !== null || r.totalMarks !== null
                    )
                    const scored = entry.rows.filter(
                      (r) => !r.isAbsent && r.totalMarks !== null
                    )
                    const avg =
                      scored.length > 0
                        ? Math.round(
                            (scored.reduce((acc, r) => acc + (r.totalMarks ?? 0), 0) /
                              scored.length) *
                              10
                          ) / 10
                        : null

                    return (
                      <TableRow key={entry.id} className="hover:bg-[#EEF1F5]/40">
                        <TableCell>
                          <p className="font-bold text-xs text-[#123B5A]">
                            {entry.className} - {entry.section} · {entry.subjectName}
                          </p>
                          {entry.submittedByName && (
                            <p className="text-[11px] text-[#788391]">
                              By {entry.submittedByName}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-[#202936]">
                          {entry.examName}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-[#202936]">
                          {enteredRows.length}/{entry.rows.length} students
                        </TableCell>
                        <TableCell className="font-mono text-xs font-semibold text-[#202936]">
                          {avg !== null ? `${avg}/${entry.maxTotalMarks}` : "—"}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={mapEntryStatusBadge(entry.entryStatus)} />
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={mapPublicationBadge(entry.publicationStatus)} />
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setInspectEntry(entry)}
                              className="h-8 rounded-lg border-[#E5E9EF] px-2.5 text-xs font-semibold text-[#123B5A]"
                            >
                              <Eye className="mr-1 size-3.5" />
                              Inspect
                            </Button>
                            {(entry.entryStatus === "submitted" ||
                              entry.entryStatus === "in_review") && (
                              <>
                                <Button
                                  size="sm"
                                  onClick={() => openAction(entry, "approve")}
                                  className="h-8 rounded-lg bg-emerald-600 px-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                                >
                                  Approve
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openAction(entry, "return")}
                                  className="h-8 rounded-lg border-rose-200 px-2.5 text-xs text-rose-600 hover:bg-rose-50"
                                >
                                  Return
                                </Button>
                              </>
                            )}
                            {entry.entryStatus === "approved" &&
                              entry.publicationStatus === "draft" && (
                                <>
                                  <Button
                                    size="sm"
                                    onClick={() => openAction(entry, "publish")}
                                    className="h-8 rounded-lg bg-[#F5A000] px-2.5 text-xs font-bold text-[#123B5A] hover:bg-[#E09200]"
                                  >
                                    <Globe className="mr-1 size-3.5" />
                                    Publish
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => openAction(entry, "return")}
                                    className="h-8 rounded-lg border-rose-200 px-2.5 text-xs text-rose-600 hover:bg-rose-50"
                                  >
                                    Return
                                  </Button>
                                </>
                              )}
                            {entry.publicationStatus === "published" && (
                              <Button
                                size="sm"
                                onClick={() => openAction(entry, "lock")}
                                className="h-8 rounded-lg bg-[#123B5A] px-2.5 text-xs font-bold text-white hover:bg-[#1B4D70]"
                              >
                                <Lock className="mr-1 size-3.5" />
                                Finalize &amp; Lock
                              </Button>
                            )}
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
      </Card>

      {/* Inspect Subject Marks Dialog */}
      <Dialog
        open={Boolean(inspectEntry)}
        onOpenChange={(open) => !open && setInspectEntry(null)}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto w-[calc(100vw-2rem)] sm:max-w-4xl rounded-2xl bg-white border-[#E5E9EF]">
          {inspectEntry && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-lg font-bold text-[#123B5A]">
                  <ClipboardList className="size-5 text-[#F5A000]" />
                  {inspectEntry.className}-{inspectEntry.section} · {inspectEntry.subjectName}
                </DialogTitle>
                <DialogDescription className="text-xs text-[#788391]">
                  {inspectEntry.examName} · Max Theory {inspectEntry.maxTheoryMarks}, Max Practical{" "}
                  {inspectEntry.maxPracticalMarks}, Total {inspectEntry.maxTotalMarks}
                </DialogDescription>
              </DialogHeader>

              {inspectEntry.reviewerRemarks && (
                <div className="rounded-xl border border-[#E5E9EF] bg-[#EEF1F5]/50 p-3 text-xs">
                  <span className="font-bold text-[#123B5A]">HoD Review Note: </span>
                  <span className="text-[#202936]">{inspectEntry.reviewerRemarks}</span>
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-[#E5E9EF]">
                <Table className="min-w-[640px]">
                  <TableHeader className="bg-[#EEF1F5]/80">
                    <TableRow>
                      <TableHead className="font-bold text-[#788391]">Roll No</TableHead>
                      <TableHead className="font-bold text-[#788391]">Student Name</TableHead>
                      <TableHead className="text-center font-bold text-[#788391]">
                        Theory (/ {inspectEntry.maxTheoryMarks})
                      </TableHead>
                      {inspectEntry.maxPracticalMarks > 0 && (
                        <TableHead className="text-center font-bold text-[#788391]">
                          Practical (/ {inspectEntry.maxPracticalMarks})
                        </TableHead>
                      )}
                      <TableHead className="text-center font-bold text-[#788391]">Total</TableHead>
                      <TableHead className="text-center font-bold text-[#788391]">Grade</TableHead>
                      <TableHead className="font-bold text-[#788391]">Remarks</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="divide-y divide-[#E5E9EF]">
                    {inspectEntry.rows.map((row) => (
                      <TableRow key={row.studentId}>
                        <TableCell className="font-mono text-xs font-bold text-[#123B5A]">
                          {row.rollNo}
                        </TableCell>
                        <TableCell className="text-xs font-bold text-[#202936]">
                          {row.studentName}
                        </TableCell>
                        <TableCell className="text-center font-mono text-xs">
                          {row.isAbsent ? "AB" : row.theoryMarks ?? "—"}
                        </TableCell>
                        {inspectEntry.maxPracticalMarks > 0 && (
                          <TableCell className="text-center font-mono text-xs">
                            {row.isAbsent ? "AB" : row.practicalMarks ?? "—"}
                          </TableCell>
                        )}
                        <TableCell className="text-center font-mono text-xs font-bold text-[#123B5A]">
                          {row.isAbsent
                            ? "AB"
                            : row.totalMarks !== null
                              ? `${row.totalMarks}/${inspectEntry.maxTotalMarks}`
                              : "—"}
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge variant="outline" className="rounded-full text-[11px] font-bold">
                            {row.grade || "—"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-[#788391]">
                          {row.remarks || "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <DialogFooter className="gap-2">
                <Button
                  variant="outline"
                  onClick={() => setInspectEntry(null)}
                  className="rounded-xl"
                >
                  Close
                </Button>
                {(inspectEntry.entryStatus === "submitted" ||
                  inspectEntry.entryStatus === "in_review") && (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => openAction(inspectEntry, "return")}
                      className="rounded-xl border-rose-200 text-rose-600 hover:bg-rose-50"
                    >
                      Return to Teacher
                    </Button>
                    <Button
                      onClick={() => openAction(inspectEntry, "approve")}
                      className="rounded-xl bg-emerald-600 font-bold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="mr-1.5 size-4" />
                      Approve Marks
                    </Button>
                  </>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirm Review / Publish Dialog */}
      <Dialog
        open={Boolean(actionModal)}
        onOpenChange={(open) => !open && setActionModal(null)}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto w-[calc(100vw-2rem)] sm:max-w-md rounded-2xl bg-white border-[#E5E9EF]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#123B5A]">
              {actionModal?.type === "approve"
                ? "Approve Subject Mark Sheet"
                : actionModal?.type === "publish"
                  ? "Publish Subject Marks to Students"
                  : actionModal?.type === "lock"
                    ? "Finalize & Lock Subject Mark Sheet"
                    : "Return Mark Sheet for Correction"}
            </DialogTitle>
            <DialogDescription className="text-xs text-[#788391]">
              {actionModal?.entry.className}-{actionModal?.entry.section} ·{" "}
              {actionModal?.entry.subjectName} ({actionModal?.entry.examName})
              {actionModal?.type === "lock"
                ? " — Finalizing locks marks permanently for official records and prevents further edits."
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label className="text-xs font-bold text-[#202936]">
                HoD Remarks {actionModal?.type === "return" ? "(Required)" : "(Optional)"}
              </Label>
              <Textarea
                rows={3}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder={
                  actionModal?.type === "return"
                    ? "Explain which student marks or remarks need correction..."
                    : "Optional review note..."
                }
                className="mt-1 rounded-xl border-[#E5E9EF] text-xs"
              />
            </div>
          </div>
          <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setActionModal(null)}
              className="rounded-xl border-[#E5E9EF]"
            >
              Cancel
            </Button>
            <Button
              disabled={submitting}
              onClick={handleConfirm}
              className={cn(
                "rounded-xl font-bold",
                actionModal?.type === "publish"
                  ? "bg-[#F5A000] text-[#123B5A] hover:bg-[#E09200]"
                  : actionModal?.type === "approve"
                    ? "bg-emerald-600 text-white hover:bg-emerald-700"
                    : actionModal?.type === "lock"
                      ? "bg-[#123B5A] text-white hover:bg-[#1B4D70]"
                      : "bg-rose-600 text-white hover:bg-rose-700"
              )}
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                  Processing...
                </>
              ) : actionModal?.type === "approve" ? (
                "Confirm Approval"
              ) : actionModal?.type === "publish" ? (
                "Confirm & Publish"
              ) : actionModal?.type === "lock" ? (
                "Confirm Finalize & Lock"
              ) : (
                "Return to Teacher"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
