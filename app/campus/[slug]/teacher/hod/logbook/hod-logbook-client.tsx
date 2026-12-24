"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  RotateCcw,
  Search,
} from "lucide-react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"
import {
  EmptyState,
  ErrorState,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { getHodLogBookPageData } from "@/lib/services/teacher.service"
import { reviewTeacherLogBookEntryAction } from "@/lib/services/teacher-actions"
import { unwrapTeacherAction } from "@/lib/services/teacher-action-client"
import type { ApprovalStatus } from "@/types/common"
import type { LogBookEntry } from "@/types/teacher"
import { useTeacherRole } from "../../teacher-role-context"

export type HodLogBookInitialData = Awaited<ReturnType<typeof getHodLogBookPageData>>

function getStatusBadge(status: ApprovalStatus) {
  switch (status) {
    case "submitted":
    case "in_review":
      return (
        <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800">
          Pending Review
        </Badge>
      )
    case "approved":
    case "locked":
      return (
        <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700">
          Approved
        </Badge>
      )
    case "returned":
    case "rejected":
      return (
        <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700">
          Returned
        </Badge>
      )
    default:
      return <Badge variant="outline">{status}</Badge>
  }
}

export function HodLogBookClient({
  initialData = null,
}: {
  initialData?: HodLogBookInitialData | null
}) {
  const router = useRouter()
  const { slug, user } = useTeacherRole()
  const base = `/campus/${slug}/teacher/hod`

  const [entries, setEntries] = React.useState<LogBookEntry[]>(
    initialData?.entries ?? []
  )
  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)
  const [statusFilter, setStatusFilter] = React.useState<string>("all")
  const [searchQuery, setSearchQuery] = React.useState("")
  const [activeReview, setActiveReview] = React.useState<LogBookEntry | null>(null)
  const [reviewRemarks, setReviewRemarks] = React.useState("")
  const [submittingAction, setSubmittingAction] = React.useState<
    null | "approved" | "returned"
  >(null)

  const loadData = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getHodLogBookPageData(slug)
      setEntries(data.entries ?? [])
    } catch (err: any) {
      setError(err?.message || "Failed to load faculty lecture logs.")
    } finally {
      setLoading(false)
    }
  }, [slug])

  React.useEffect(() => {
    if (initialData) return
    loadData()
  }, [initialData, loadData])

  const filteredEntries = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return entries.filter((item) => {
      if (statusFilter === "pending" && item.status !== "submitted" && item.status !== "in_review") {
        return false
      }
      if (statusFilter === "approved" && item.status !== "approved" && item.status !== "locked") {
        return false
      }
      if (statusFilter === "returned" && item.status !== "returned" && item.status !== "rejected") {
        return false
      }
      if (!q) return true
      return (
        item.topicCovered.toLowerCase().includes(q) ||
        item.subjectName.toLowerCase().includes(q) ||
        (item.teacherName || "").toLowerCase().includes(q) ||
        `${item.className} ${item.section}`.toLowerCase().includes(q)
      )
    })
  }, [entries, statusFilter, searchQuery])

  const pendingCount = entries.filter(
    (e) => e.status === "submitted" || e.status === "in_review"
  ).length
  const approvedCount = entries.filter(
    (e) => e.status === "approved" || e.status === "locked"
  ).length
  const returnedCount = entries.filter(
    (e) => e.status === "returned" || e.status === "rejected"
  ).length

  async function handleReview(decision: "approved" | "returned") {
    if (!activeReview) return
    if (decision === "returned" && reviewRemarks.trim().length < 5) {
      toast.error("Please add at least 5 characters explaining what needs correction.")
      return
    }
    setSubmittingAction(decision)
    try {
      const updated = unwrapTeacherAction(
        await reviewTeacherLogBookEntryAction(
          activeReview.id,
          decision,
          reviewRemarks.trim() || undefined
        )
      )
      setEntries((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      )
      setActiveReview(null)
      setReviewRemarks("")
      toast.success(
        decision === "approved"
          ? `Lecture log verified & approved by ${user.name}`
          : "Lecture log returned to faculty with remarks"
      )
      router.refresh()
    } catch (err: any) {
      toast.error(err?.message || "Failed to submit lecture log review.")
    } finally {
      setSubmittingAction(null)
    }
  }

  if (loading) {
    return null
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load faculty lecture logs"
        description={error}
        onRetry={loadData}
      />
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Department Lecture Log Reviews"
        subtitle="Verify syllabus progress, lesson delivery notes, and lab topics submitted by department faculty."
      />

      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Submissions"
          value={entries.length}
          icon={<BookOpen />}
          tone="neutral"
          description="Click to show all logs"
          active={statusFilter === "all"}
          onClick={() => setStatusFilter("all")}
        />
        <StatCard
          label="Pending HoD Review"
          value={pendingCount}
          icon={<ClipboardCheck />}
          tone={pendingCount > 0 ? "warning" : "primary"}
          description="Click to filter pending logs"
          active={statusFilter === "pending"}
          onClick={() => setStatusFilter((f) => (f === "pending" ? "all" : "pending"))}
        />
        <StatCard
          label="Verified & Approved"
          value={approvedCount}
          icon={<CheckCircle2 />}
          tone="success"
          description="Click to filter approved logs"
          active={statusFilter === "approved"}
          onClick={() => setStatusFilter((f) => (f === "approved" ? "all" : "approved"))}
        />
        <StatCard
          label="Returned for Revision"
          value={returnedCount}
          icon={<RotateCcw />}
          tone="neutral"
          description="Click to filter returned logs"
          active={statusFilter === "returned"}
          onClick={() => setStatusFilter((f) => (f === "returned" ? "all" : "returned"))}
        />
      </div>

      <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#E5E9EF] pb-4">
          <div>
            <CardTitle className="text-base font-bold text-[#202936]">
              Faculty Lecture & Lab Log Queue
            </CardTitle>
            <CardDescription className="text-xs text-[#788391]">
              Review entries submitted via Teacher Log Book. Approving notifies the faculty member immediately.
            </CardDescription>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-[#788391]" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search faculty, subject, topic..."
                className="pl-8 sm:w-56 rounded-xl border-[#E5E9EF]"
              />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="sm:w-44 rounded-xl border-[#E5E9EF]">
                <SelectValue placeholder="Filter status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Submissions</SelectItem>
                <SelectItem value="pending">Pending Review</SelectItem>
                <SelectItem value="approved">Approved</SelectItem>
                <SelectItem value="returned">Returned</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filteredEntries.length === 0 ? (
            <div className="p-8">
              <EmptyState
                title="No matching lecture logs"
                description="Faculty submissions sent from the Teaching Log Book appear here automatically."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="min-w-[820px]">
                <TableHeader className="bg-[#EEF1F5]/80">
                  <TableRow>
                    <TableHead className="font-bold text-[#788391]">Date / Period</TableHead>
                    <TableHead className="font-bold text-[#788391]">Faculty</TableHead>
                    <TableHead className="font-bold text-[#788391]">Class & Subject</TableHead>
                    <TableHead className="font-bold text-[#788391]">Topic & Method</TableHead>
                    <TableHead className="font-bold text-[#788391]">Syllabus</TableHead>
                    <TableHead className="font-bold text-[#788391]">Status</TableHead>
                    <TableHead className="text-right font-bold text-[#788391]">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-[#E5E9EF]">
                  {filteredEntries.map((entry) => (
                    <TableRow key={entry.id} className="hover:bg-[#EEF1F5]/40">
                      <TableCell className="text-xs font-medium text-[#202936]">
                        <div>{entry.date}</div>
                        <div className="text-[#788391]">Period {entry.period}</div>
                      </TableCell>
                      <TableCell className="text-xs font-semibold text-[#123B5A]">
                        {entry.teacherName || "Faculty"}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-semibold text-[#202936]">
                          {entry.subjectName}
                        </div>
                        <div className="text-[#788391]">
                          {entry.className} - {entry.section}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-xs text-xs">
                        <div className="font-semibold text-[#202936] truncate">
                          {entry.topicCovered}
                        </div>
                        <div className="text-[#788391]">
                          {entry.unit ? `${entry.unit} • ` : ""}
                          {entry.teachingMethod}
                        </div>
                        {entry.reviewerRemarks ? (
                          <div className="mt-1 text-[11px] text-[#788391] italic">
                            Note: {entry.reviewerRemarks}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs font-mono font-semibold text-[#123B5A]">
                        {entry.syllabusProgressPercent}%
                      </TableCell>
                      <TableCell>{getStatusBadge(entry.status)}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant={
                            entry.status === "submitted" || entry.status === "in_review"
                              ? "default"
                              : "outline"
                          }
                          className={cn(
                            "h-8 rounded-lg text-xs font-bold",
                            entry.status === "submitted" || entry.status === "in_review"
                              ? "bg-[#123B5A] text-white hover:bg-[#0D2B42]"
                              : "border-[#E5E9EF] text-[#123B5A] hover:bg-[#EEF1F5]"
                          )}
                          onClick={() => {
                            setActiveReview(entry)
                            setReviewRemarks(entry.reviewerRemarks || "")
                          }}
                        >
                          {entry.status === "submitted" || entry.status === "in_review"
                            ? "Review"
                            : "View / Update"}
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

      <Dialog
        open={Boolean(activeReview)}
        onOpenChange={(open) => {
          if (!open && !submittingAction) {
            setActiveReview(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Review Lecture Log</DialogTitle>
            <DialogDescription>
              Verify topic delivery and syllabus progress submitted by{" "}
              {activeReview?.teacherName || "faculty"}.
            </DialogDescription>
          </DialogHeader>
          {activeReview ? (
            <div className="space-y-4 text-sm">
              <div className="rounded-xl border border-[#E5E9EF] bg-[#EEF1F5]/50 p-3 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#123B5A]">
                    {activeReview.subjectName} ({activeReview.className} - {activeReview.section})
                  </span>
                  <span className="text-xs font-mono text-[#788391]">
                    {activeReview.date} • Period {activeReview.period}
                  </span>
                </div>
                <p className="font-semibold text-[#202936]">{activeReview.topicCovered}</p>
                <p className="text-xs text-[#788391]">
                  {activeReview.unit ? `Unit: ${activeReview.unit} • ` : ""}
                  Method: {activeReview.teachingMethod} • Progress:{" "}
                  {activeReview.syllabusProgressPercent}%
                </p>
                {activeReview.homeworkAssigned ? (
                  <p className="text-xs text-[#202936]">
                    <span className="font-semibold">Homework / Task:</span>{" "}
                    {activeReview.homeworkAssigned}
                  </p>
                ) : null}
                {activeReview.remarks ? (
                  <p className="text-xs text-[#202936]">
                    <span className="font-semibold">Faculty Remarks:</span>{" "}
                    {activeReview.remarks}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="hod-logbook-remarks">
                  HoD Remarks (required if returning for revision)
                </Label>
                <Textarea
                  id="hod-logbook-remarks"
                  rows={3}
                  value={reviewRemarks}
                  onChange={(e) => setReviewRemarks(e.target.value)}
                  placeholder="Optional approval note or specific corrections needed..."
                />
              </div>
            </div>
          ) : null}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              variant="outline"
              disabled={Boolean(submittingAction)}
              onClick={() => handleReview("returned")}
              className="rounded-xl border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
            >
              {submittingAction === "returned" ? (
                <Loader2 className="mr-1.5 size-4 animate-spin" />
              ) : (
                <RotateCcw className="mr-1.5 size-4" />
              )}
              Return for Revision
            </Button>
            <Button
              disabled={Boolean(submittingAction)}
              onClick={() => handleReview("approved")}
              className="rounded-xl bg-[#123B5A] text-white hover:bg-[#0D2B42]"
            >
              {submittingAction === "approved" ? (
                <Loader2 className="mr-1.5 size-4 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-1.5 size-4" />
              )}
              Approve & Verify
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
