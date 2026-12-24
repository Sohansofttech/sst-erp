"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import {
  CheckCircle2,
  ClipboardList,
  Globe,
  Loader2,
  Lock,
  Save,
  Search,
  Send,
  ShieldCheck,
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
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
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
import { getResultsPageData } from "@/lib/services/teacher.service"
import {
  publishResultEntryAction,
  saveResultMarksAction,
} from "@/lib/services/teacher-actions"
import { unwrapTeacherAction } from "@/lib/services/teacher-action-client"
import type { ApprovalStatus } from "@/types/common"
import type { ResultEntry } from "@/types/teacher"
import { useTeacherRole } from "../teacher-role-context"

interface EditableMarkRow {
  studentId: string
  rollNo: string
  studentName: string
  theoryMarks: string
  practicalMarks: string
  isAbsent: boolean
  remarks: string
}

function computeGrade(
  theory: number,
  practical: number,
  maxTotal: number,
  isAbsent: boolean
): string {
  if (isAbsent) return "AB"
  if (maxTotal <= 0) return "-"
  const pct = ((theory + practical) / maxTotal) * 100
  if (pct >= 91) return "A1"
  if (pct >= 81) return "A2"
  if (pct >= 71) return "B1"
  if (pct >= 61) return "B2"
  if (pct >= 51) return "C1"
  if (pct >= 41) return "C2"
  if (pct >= 33) return "D"
  return "E"
}

function mapModerationBadge(status: ApprovalStatus) {
  switch (status) {
    case "approved":
      return "Approved" as const
    case "locked":
      return "Locked" as const
    case "rejected":
    case "returned":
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

function buildRowsFromEntry(entry: ResultEntry): EditableMarkRow[] {
  return entry.rows.map((r) => ({
    studentId: r.studentId,
    rollNo: r.rollNo,
    studentName: r.studentName,
    theoryMarks: r.theoryMarks !== null ? String(r.theoryMarks) : "",
    practicalMarks: r.practicalMarks !== null ? String(r.practicalMarks) : "",
    isAbsent: Boolean(r.isAbsent),
    remarks: r.remarks ?? "",
  }))
}

export type ResultsInitialData = Awaited<ReturnType<typeof getResultsPageData>>

export function TeacherResultsClient({
  initialData = null,
  initialEntryId,
}: {
  initialData?: ResultsInitialData | null
  initialEntryId?: string
}) {
  const { slug, role } = useTeacherRole()
  const searchParams = useSearchParams()
  const targetEntryId = searchParams.get("entryId") ?? initialEntryId
  const initialFirstEntry =
    (targetEntryId
      ? initialData?.entries?.find((e) => e.id === targetEntryId)
      : null) ?? initialData?.entries?.[0]
  const [entries, setEntries] = React.useState<ResultEntry[]>(
    initialData?.entries ?? []
  )
  const [selectedId, setSelectedId] = React.useState<string>(
    initialFirstEntry?.id ?? ""
  )
  const [draftRows, setDraftRows] = React.useState<EditableMarkRow[]>(() =>
    initialFirstEntry ? buildRowsFromEntry(initialFirstEntry) : []
  )
  const [searchQuery, setSearchQuery] = React.useState("")
  const [loading, setLoading] = React.useState(!initialData)
  const [savingAction, setSavingAction] = React.useState<
    null | "draft" | "submitted" | "publish" | "lock"
  >(null)
  const saving = savingAction !== null
  const [error, setError] = React.useState<string | null>(null)

  const syncSelection = React.useCallback(
    (list: ResultEntry[], preferredId?: string) => {
      const target =
        (preferredId ? list.find((e) => e.id === preferredId) : undefined) ??
        list[0] ??
        undefined
      if (target) {
        setSelectedId(target.id)
        setDraftRows(buildRowsFromEntry(target))
      }
    },
    []
  )

  React.useEffect(() => {
    if (!targetEntryId || entries.length === 0) return
    const matched = entries.find((e) => e.id === targetEntryId)
    if (matched && matched.id !== selectedId) {
      setSelectedId(matched.id)
      setDraftRows(buildRowsFromEntry(matched))
    }
  }, [targetEntryId, entries, selectedId])

  const loadData = React.useCallback(() => {
    setLoading(true)
    setError(null)
    getResultsPageData(slug)
      .then((res) => {
        setEntries(res.entries)
        syncSelection(res.entries, targetEntryId)
      })
      .catch((err) => {
        setError(
          err instanceof Error ? err.message : "Failed to load result sheets."
        )
      })
      .finally(() => {
        setLoading(false)
      })
  }, [slug, syncSelection, targetEntryId])

  React.useEffect(() => {
    if (initialData) return
    let active = true
    getResultsPageData(slug)
      .then((res) => {
        if (!active) return
        setEntries(res.entries)
        syncSelection(res.entries, targetEntryId)
      })
      .catch((err) => {
        if (!active) return
        setError(
          err instanceof Error ? err.message : "Failed to load result sheets."
        )
      })
      .finally(() => {
        if (!active) return
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [slug, syncSelection, initialData, targetEntryId])

  const activeEntry = entries.find((e) => e.id === selectedId) ?? null

  const resultsDirty = React.useMemo(() => {
    if (
      !activeEntry ||
      activeEntry.entryStatus === "locked" ||
      activeEntry.publicationStatus === "locked"
    ) {
      return false
    }
    const baseline = buildRowsFromEntry(activeEntry)
    if (draftRows.length !== baseline.length) return true
    return draftRows.some((row, idx) => {
      const base = baseline[idx]
      return (
        !base ||
        row.theoryMarks !== base.theoryMarks ||
        row.practicalMarks !== base.practicalMarks ||
        row.isAbsent !== base.isAbsent ||
        row.remarks !== base.remarks
      )
    })
  }, [activeEntry, draftRows])

  React.useEffect(() => {
    if (!resultsDirty) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [resultsDirty])

  const handleEntryChange = (newId: string) => {
    if (
      newId !== selectedId &&
      resultsDirty &&
      !window.confirm("Discard unsaved result marks changes?")
    ) {
      return
    }
    const next = entries.find((e) => e.id === newId)
    if (!next) return
    setSelectedId(newId)
    setDraftRows(buildRowsFromEntry(next))
  }

  const updateRow = (
    studentId: string,
    patch: Partial<EditableMarkRow>
  ) => {
    setDraftRows((prev) =>
      prev.map((row) => (row.studentId === studentId ? { ...row, ...patch } : row))
    )
  }

  const getRowValidation = (row: EditableMarkRow, entry: ResultEntry) => {
    if (row.isAbsent) {
      return { theoryErr: null, practicalErr: null }
    }
    let theoryErr: string | null = null
    let practicalErr: string | null = null

    if (row.theoryMarks.trim() !== "") {
      const num = Number(row.theoryMarks)
      if (Number.isNaN(num) || num < 0 || num > entry.maxTheoryMarks) {
        theoryErr = `0 – ${entry.maxTheoryMarks}`
      }
    }
    if (entry.maxPracticalMarks > 0 && row.practicalMarks.trim() !== "") {
      const num = Number(row.practicalMarks)
      if (Number.isNaN(num) || num < 0 || num > entry.maxPracticalMarks) {
        practicalErr = `0 – ${entry.maxPracticalMarks}`
      }
    }
    return { theoryErr, practicalErr }
  }

  const handleSave = async (targetStatus: ApprovalStatus) => {
    if (!activeEntry) return

    const invalid = draftRows.some((row) => {
      const { theoryErr, practicalErr } = getRowValidation(row, activeEntry)
      return Boolean(theoryErr || practicalErr)
    })

    if (invalid) {
      toast.error("Fix highlighted mark validation errors before saving.")
      return
    }

    if (targetStatus === "submitted") {
      const missingMarks = draftRows.some(
        (r) => !r.isAbsent && r.theoryMarks.trim() === ""
      )
      if (missingMarks) {
        toast.error(
          "Enter theory marks or mark Absent for every student before sending for approval."
        )
        return
      }
    }

    setSavingAction(targetStatus === "submitted" ? "submitted" : "draft")
    try {
      const updated = unwrapTeacherAction(
        await saveResultMarksAction({
          resultEntryId: activeEntry.id,
          entryStatus: targetStatus,
          rows: draftRows.map((row) => ({
            studentId: row.studentId,
            theoryMarks:
              row.isAbsent || row.theoryMarks.trim() === ""
                ? null
                : Number(row.theoryMarks),
            practicalMarks:
              activeEntry.maxPracticalMarks === 0 || row.isAbsent
                ? activeEntry.maxPracticalMarks === 0
                  ? 0
                  : null
                : row.practicalMarks.trim() === ""
                  ? null
                  : Number(row.practicalMarks),
            isAbsent: row.isAbsent,
            remarks: row.remarks.trim() || undefined,
          })),
        })
      )

      setEntries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)))
      setDraftRows(buildRowsFromEntry(updated))
      toast.success(
        targetStatus === "submitted"
          ? "Marks sent to HoD for approval."
          : "Result draft saved."
      )
      window.dispatchEvent(new Event("notificationsUpdated"))
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save result marks."
      )
    } finally {
      setSavingAction(null)
    }
  }

  const handlePublish = async () => {
    if (!activeEntry || saving) return
    setSavingAction("publish")
    try {
      const updated = unwrapTeacherAction(
        await publishResultEntryAction(activeEntry.id, "published", "approved")
      )
      setEntries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)))
      toast.success(
        `Results published for ${updated.className} - ${updated.section} (${updated.subjectName}).`
      )
      window.dispatchEvent(new Event("notificationsUpdated"))
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not publish results."
      )
    } finally {
      setSavingAction(null)
    }
  }

  const handleLock = async () => {
    if (!activeEntry || saving) return
    setSavingAction("lock")
    try {
      const updated = unwrapTeacherAction(
        await publishResultEntryAction(activeEntry.id, "locked", "locked")
      )
      setEntries((prev) => prev.map((e) => (e.id === updated.id ? updated : e)))
      toast.success("Result register locked permanently for transcript issue.")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not lock results.")
    } finally {
      setSavingAction(null)
    }
  }

  if (loading) {
    return (
      <LoadingState
        title="Loading final result registers"
        description="Fetching assigned subject mark sheets and approval status..."
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Failed to load results workspace"
        description={error}
        onRetry={loadData}
      />
    )
  }

  if (!activeEntry) {
    return (
      <EmptyState
        title="No assigned subject mark sheets"
        description="No examination mark entry sheets are currently assigned to you."
      />
    )
  }

  const isLocked =
    activeEntry.entryStatus === "locked" ||
    activeEntry.publicationStatus === "locked"
  const isPublished = activeEntry.publicationStatus === "published"
  const isMarksReadOnly = isLocked || isPublished

  const filteredRows = draftRows.filter(
    (r) =>
      r.studentName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.rollNo.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const enteredCount = draftRows.filter(
    (r) => r.isAbsent || r.theoryMarks.trim() !== ""
  ).length

  const computedTotals = draftRows
    .filter((r) => !r.isAbsent && r.theoryMarks.trim() !== "")
    .map((r) => Number(r.theoryMarks) + (Number(r.practicalMarks) || 0))
  const classAverage =
    computedTotals.length > 0
      ? Math.round(
          (computedTotals.reduce((a, b) => a + b, 0) / computedTotals.length) *
            10
        ) / 10
      : 0

  const stepStage =
    activeEntry.publicationStatus === "locked"
      ? 4
      : activeEntry.publicationStatus === "published"
        ? 3
        : activeEntry.entryStatus === "approved"
          ? 2
          : activeEntry.entryStatus === "submitted" ||
              activeEntry.entryStatus === "in_review"
            ? 1
            : 0

  const pipelineSteps = [
    "Draft Marks Entry",
    "Sent to HoD",
    "Approved by HoD",
    "Published to Students",
    "Finalized & Locked",
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Subject Marks Entry & Approval Status"
        subtitle="Enter subject-wise theory & practical marks, send sheets to your HoD for approval, and feed into class report cards."
        action={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            {role === "class_teacher" && (
              <Button asChild className="w-full sm:w-auto rounded-xl bg-[#F5A000] font-bold text-[#123B5A] hover:bg-[#E09200]">
                <Link href={`/campus/${slug}/teacher/class-teacher/results`} prefetch={false}>
                  <ShieldCheck className="size-4 mr-1.5" />
                  Section Results & Report Cards
                </Link>
              </Button>
            )}
            {role === "hod" && (
              <Button asChild className="w-full sm:w-auto rounded-xl bg-[#F5A000] font-bold text-[#123B5A] hover:bg-[#E09200]">
                <Link href={`/campus/${slug}/teacher/hod/results`} prefetch={false}>
                  <ShieldCheck className="size-4 mr-1.5" />
                  Subject Results Approval
                </Link>
              </Button>
            )}
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Assigned Subject Sheets"
          value={entries.length}
          icon={<ClipboardList />}
          tone="neutral"
          description="Available for marks entry"
        />
        <StatCard
          label="Students Entered"
          value={`${enteredCount}/${draftRows.length}`}
          icon={<CheckCircle2 />}
          tone="success"
          description={`${activeEntry.className} - ${activeEntry.section}`}
        />
        <StatCard
          label="Current Section Avg"
          value={`${classAverage}/${activeEntry.maxTotalMarks}`}
          icon={<ShieldCheck />}
          tone="primary"
          description={activeEntry.subjectName}
        />
        <StatCard
          label="Submission Deadline"
          value={activeEntry.submissionDeadline}
          icon={<Globe />}
          tone="warning"
          description={activeEntry.examName}
        />
      </div>

      {/* Selector & Pipeline Status Card */}
      <Card id="results-register-selector" className="bg-white rounded-2xl border-[#E5E9EF] shadow-xs">
        <CardHeader className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between border-b border-[#E5E9EF] pb-4">
          <div className="space-y-1">
            <CardTitle className="text-lg font-bold text-[#202936]">
              Active Subject Result Sheet
            </CardTitle>
            <CardDescription className="text-[#788391]">
              Max Theory: {activeEntry.maxTheoryMarks} • Max Practical:{" "}
              {activeEntry.maxPracticalMarks} • Total Max:{" "}
              {activeEntry.maxTotalMarks}
            </CardDescription>
          </div>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center sm:flex-wrap">
            <div className="w-full sm:w-72">
              <Select value={activeEntry.id} onValueChange={handleEntryChange}>
                <SelectTrigger aria-label="Select result register" className="w-full rounded-xl border-[#E5E9EF] bg-white text-xs font-semibold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-xl border-[#E5E9EF]">
                  {entries.map((entry) => (
                    <SelectItem key={entry.id} value={entry.id} className="text-xs">
                      {entry.className}-{entry.section} • {entry.subjectName} (
                      {entry.examName})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-[#788391]">
                  HoD Review:
                </span>
                <StatusBadge
                  status={mapModerationBadge(activeEntry.entryStatus)}
                />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-[#788391]">
                  Student Visibility:
                </span>
                <StatusBadge
                  status={mapPublicationBadge(activeEntry.publicationStatus)}
                />
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="flex gap-2 overflow-x-auto pb-1 sm:grid sm:grid-cols-3 lg:grid-cols-5">
            {pipelineSteps.map((step, idx) => {
              const reached = idx <= stepStage
              return (
                <div
                  key={step}
                  className={cn(
                    "flex shrink-0 min-w-[150px] sm:min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold",
                    reached
                      ? "border-[#123B5A]/30 bg-[#123B5A]/8 text-[#123B5A]"
                      : "border-[#E5E9EF] bg-[#EEF1F5] text-[#788391]"
                  )}
                >
                  <span
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold",
                      reached
                        ? "bg-[#123B5A] text-white"
                        : "bg-white text-[#788391]"
                    )}
                  >
                    {idx + 1}
                  </span>
                  <span className="truncate">{step}</span>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {activeEntry.entryStatus === "returned" && activeEntry.reviewerRemarks && (
        <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-rose-600" />
          <div>
            <p className="font-bold">
              Returned by {activeEntry.reviewedByName || "HoD"} for correction
            </p>
            <p className="text-xs mt-0.5">{activeEntry.reviewerRemarks}</p>
          </div>
        </div>
      )}

      {isLocked && (
        <div className="flex items-center gap-3 rounded-xl border border-brand/25 bg-brand/8 px-4 py-3 text-sm text-brand">
          <Lock className="size-4 shrink-0" />
          <span>
            This result register is <strong>Finalized</strong> for official
            report cards and transcripts. Contact the Examination Controller to reopen.
          </span>
        </div>
      )}

      {/* Final Marks Table */}
      <Card id="results-marksheet-table" className="bg-white rounded-2xl border-[#E5E9EF] shadow-xs">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#E5E9EF] pb-4">
          <div>
            <CardTitle className="text-lg font-bold text-[#202936]">
              {activeEntry.className} - {activeEntry.section} •{" "}
              {activeEntry.subjectName}
            </CardTitle>
            <CardDescription className="text-xs text-[#788391]">
              Last updated: {activeEntry.lastUpdatedAt.slice(0, 10)}
            </CardDescription>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-[#788391]" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student or roll no..."
              className="pl-9 rounded-xl border-[#E5E9EF] text-xs"
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table className="min-w-[800px]">
              <TableHeader className="bg-[#EEF1F5]/80">
                <TableRow className="border-b border-[#E5E9EF]">
                  <TableHead className="w-24 font-bold text-[#788391] sticky left-0 bg-[#EEF1F5] z-10 shadow-xs">Roll No</TableHead>
                  <TableHead className="font-bold text-[#788391] sticky left-24 bg-[#EEF1F5] z-10 shadow-xs">Student Name</TableHead>
                  <TableHead className="w-36 font-bold text-[#788391]">
                    Theory (/ {activeEntry.maxTheoryMarks})
                  </TableHead>
                  {activeEntry.maxPracticalMarks > 0 && (
                    <TableHead className="w-36 font-bold text-[#788391]">
                      Practical (/ {activeEntry.maxPracticalMarks})
                    </TableHead>
                  )}
                  <TableHead className="w-24 font-bold text-[#788391]">Total</TableHead>
                  <TableHead className="w-20 font-bold text-[#788391]">Grade</TableHead>
                  <TableHead className="w-24 text-center font-bold text-[#788391]">Absent</TableHead>
                  <TableHead className="font-bold text-[#788391]">Reviewer / Teacher Remarks</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="divide-y divide-[#E5E9EF]">
                {filteredRows.map((row) => {
                  const { theoryErr, practicalErr } = getRowValidation(
                    row,
                    activeEntry
                  )
                  const theoryNum =
                    row.theoryMarks.trim() !== "" ? Number(row.theoryMarks) : 0
                  const practicalNum =
                    activeEntry.maxPracticalMarks > 0 &&
                    row.practicalMarks.trim() !== ""
                      ? Number(row.practicalMarks)
                      : 0
                  const hasAnyMark =
                    !row.isAbsent && row.theoryMarks.trim() !== ""
                  const total = row.isAbsent ? null : hasAnyMark ? theoryNum + practicalNum : null
                  const grade =
                    hasAnyMark || row.isAbsent
                      ? computeGrade(
                          theoryNum,
                          practicalNum,
                          activeEntry.maxTotalMarks,
                          row.isAbsent
                        )
                      : "-"

                  return (
                    <TableRow key={row.studentId} className="hover:bg-[#EEF1F5]/40 transition-colors">
                      <TableCell className="font-bold font-mono text-xs text-[#123B5A] sticky left-0 bg-white z-10 shadow-xs">
                        {row.rollNo}
                      </TableCell>
                      <TableCell className="font-bold text-[#202936] sticky left-24 bg-white z-10 shadow-xs whitespace-nowrap">
                        {row.studentName}
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <Input
                            type="number"
                            min={0}
                            max={activeEntry.maxTheoryMarks}
                            disabled={isMarksReadOnly || row.isAbsent}
                            value={row.isAbsent ? "" : row.theoryMarks}
                            placeholder={row.isAbsent ? "AB" : "0"}
                            className={cn(
                              "h-8 w-24 rounded-lg text-xs",
                              theoryErr && "border-rose-500 focus-visible:ring-rose-500"
                            )}
                            onChange={(e) =>
                              updateRow(row.studentId, {
                                theoryMarks: e.target.value,
                              })
                            }
                          />
                          {theoryErr && (
                            <p className="text-[11px] font-medium text-rose-600">
                              {theoryErr}
                            </p>
                          )}
                        </div>
                      </TableCell>
                      {activeEntry.maxPracticalMarks > 0 && (
                        <TableCell>
                          <div className="space-y-1">
                            <Input
                              type="number"
                              min={0}
                              max={activeEntry.maxPracticalMarks}
                              disabled={isMarksReadOnly || row.isAbsent}
                              value={row.isAbsent ? "" : row.practicalMarks}
                              placeholder={row.isAbsent ? "AB" : "0"}
                              className={cn(
                                "h-8 w-24 rounded-lg text-xs",
                                practicalErr &&
                                  "border-rose-500 focus-visible:ring-rose-500"
                              )}
                              onChange={(e) =>
                                updateRow(row.studentId, {
                                  practicalMarks: e.target.value,
                                })
                              }
                            />
                            {practicalErr && (
                              <p className="text-[11px] font-medium text-rose-600">
                                {practicalErr}
                              </p>
                            )}
                          </div>
                        </TableCell>
                      )}
                      <TableCell className="font-semibold text-xs text-[#202936]">
                        {row.isAbsent
                          ? "AB"
                          : total !== null
                            ? `${total}/${activeEntry.maxTotalMarks}`
                            : "—"}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={cn(
                            "rounded-full text-xs font-bold",
                            grade === "AB" || grade === "E"
                              ? "border-rose-200 bg-rose-50 text-rose-700"
                              : "border-[#E5E9EF] bg-[#EEF1F5] text-[#202936]"
                          )}
                        >
                          {grade}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="inline-flex items-center justify-center">
                          <Checkbox
                            aria-label={`Mark ${row.studentName} absent`}
                            disabled={isMarksReadOnly}
                            checked={row.isAbsent}
                            onCheckedChange={(checked) =>
                              updateRow(row.studentId, {
                                isAbsent: Boolean(checked),
                                theoryMarks: checked ? "" : row.theoryMarks,
                                practicalMarks: checked ? "" : row.practicalMarks,
                              })
                            }
                          />
                        </div>
                      </TableCell>
                      <TableCell>
                        <Label
                          htmlFor={`remarks-${row.studentId}`}
                          className="sr-only"
                        >
                          Remarks for {row.studentName}
                        </Label>
                        <Input
                          id={`remarks-${row.studentId}`}
                          disabled={isMarksReadOnly}
                          value={row.remarks}
                          placeholder="Optional remark..."
                          className="h-8 min-w-36 rounded-lg text-xs"
                          onChange={(e) =>
                            updateRow(row.studentId, { remarks: e.target.value })
                          }
                        />
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
        <CardFooter className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-[#E5E9EF] bg-[#EEF1F5]/40 px-4 sm:px-6 py-4">
          <div className="text-xs text-[#788391]">
            {isLocked
              ? "Register is locked. Contact Examination Cell / Principal for post-lock corrections."
              : isMarksReadOnly
                ? "Marks are already published for this register. Only Subject Results Approval by HoD can reopen or modify published results."
                : "Grade calculation follows institutional CBSE / Term standard slabs."}
          </div>
          <div className="flex w-full sm:w-auto flex-wrap items-center gap-2">
            <Button
              variant="outline"
              disabled={isMarksReadOnly || saving}
              onClick={() => handleSave("draft")}
              className="flex-1 sm:flex-initial rounded-xl border-[#E5E9EF] text-[#202936] hover:bg-white"
            >
              {savingAction === "draft" ? (
                <Loader2 className="size-4 mr-1.5 animate-spin" />
              ) : (
                <Save className="size-4 mr-1.5" />
              )}
              {savingAction === "draft" ? "Saving..." : "Save Draft"}
            </Button>
            <Button
              variant="secondary"
              disabled={isMarksReadOnly || saving}
              onClick={() => handleSave("submitted")}
              className="flex-1 sm:flex-initial rounded-xl"
            >
              {savingAction === "submitted" ? (
                <Loader2 className="size-4 mr-1.5 animate-spin" />
              ) : (
                <Send className="size-4 mr-1.5" />
              )}
              {savingAction === "submitted" ? "Sending..." : "Send to HoD for Approval"}
            </Button>
            {role === "hod" &&
              activeEntry.publicationStatus !== "published" &&
              activeEntry.publicationStatus !== "locked" && (
                <Button
                  disabled={isMarksReadOnly || saving}
                  onClick={handlePublish}
                  className="w-full sm:w-auto rounded-xl bg-[#F5A000] text-[#123B5A] font-bold hover:bg-[#E09200]"
                >
                  {savingAction === "publish" ? (
                    <Loader2 className="size-4 mr-1.5 animate-spin" />
                  ) : (
                    <Globe className="size-4 mr-1.5" />
                  )}
                  {savingAction === "publish" ? "Publishing..." : "Publish to Students"}
                </Button>
              )}
            {role === "hod" && activeEntry.publicationStatus === "published" && (
              <Button
                variant="default"
                className="w-full sm:w-auto rounded-xl bg-[#123B5A] text-white hover:bg-[#1B4D70]"
                disabled={saving}
                onClick={handleLock}
              >
                {savingAction === "lock" ? (
                  <Loader2 className="size-4 mr-1.5 animate-spin" />
                ) : (
                  <Lock className="size-4 mr-1.5" />
                )}
                {savingAction === "lock" ? "Finalizing..." : "Finalize & Lock Sheet"}
              </Button>
            )}
          </div>
        </CardFooter>
      </Card>
    </div>
  )
}
