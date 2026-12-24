"use client"

import * as React from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm, useWatch } from "react-hook-form"
import { z } from "zod"
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileText,
  Loader2,
  Pencil,
  Plus,
  Save,
  Send,
  Upload,
  X,
} from "lucide-react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"
import { TeacherActivityLog } from "@/components/teacher/TeacherActivityLog"
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import {
  getAssignmentsPageData,
  getAssignmentSubmissions,
} from "@/lib/services/teacher.service"
import {
  createAssignmentAction,
  gradeAssignmentSubmissionAction,
  publishAssignmentAction,
  updateAssignmentAction,
} from "@/lib/services/teacher-actions"
import { unwrapTeacherAction } from "@/lib/services/teacher-action-client"
import type {
  Assignment,
  AssignmentSubmission,
  SubjectAllocation,
} from "@/types/teacher"
import { useTeacherRole } from "../teacher-role-context"

const getDefaultDueDate = () => {
  const d = new Date()
  d.setDate(d.getDate() + 7)
  return d.toISOString().split("T")[0]
}

const createAssignmentSchema = z.object({
  subjectAllocationId: z.string().min(1, "Select class & subject"),
  title: z.string().min(3, "Title must be at least 3 characters"),
  unit: z.string().optional(),
  description: z.string().min(10, "Provide clear instructions (min 10 chars)"),
  dueDate: z
    .string()
    .min(1, "Due date is required")
    .refine(
      (val) => {
        const today = new Date().toISOString().split("T")[0]
        return val >= today
      },
      { message: "Due date cannot be in the past for new assignments" }
    ),
  maxMarks: z
    .number({ error: "Enter valid maximum marks" })
    .min(1, "Minimum 1 mark")
    .max(200, "Maximum 200 marks"),
  allowLateSubmission: z.boolean(),
  allowResubmission: z.boolean(),
})

type CreateAssignmentValues = z.infer<typeof createAssignmentSchema>

export type AssignmentsInitialData = Awaited<
  ReturnType<typeof getAssignmentsPageData>
>

export function TeacherAssignmentsClient({
  initialData = null,
}: {
  initialData?: AssignmentsInitialData | null
}) {
  const { academicYear, slug, isSchoolMode } = useTeacherRole()

  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)
  const [assignments, setAssignments] = React.useState<Assignment[]>(
    initialData?.assignments ?? []
  )
  const [activity, setActivity] = React.useState(initialData?.activity ?? [])
  const [subjectAllocs, setSubjectAllocs] = React.useState<SubjectAllocation[]>(
    initialData?.subjectAllocs ?? []
  )
  const [sectionFilter, setSectionFilter] = React.useState("all")

  // Create Assignment Dialog state
  const [createOpen, setCreateOpen] = React.useState(false)
  const [editingAssignment, setEditingAssignment] = React.useState<Assignment | null>(null)
  const [attachmentFile, setAttachmentFile] = React.useState<File | null>(null)
  const [attachmentName, setAttachmentName] = React.useState("")
  const [clearAttachment, setClearAttachment] = React.useState(false)
  const [attachmentError, setAttachmentError] = React.useState<string | null>(
    null
  )

  // Review Submissions state
  const [reviewingAssignment, setReviewingAssignment] =
    React.useState<Assignment | null>(null)
  const [submissions, setSubmissions] = React.useState<AssignmentSubmission[]>(
    []
  )
  const [submissionFilter, setSubmissionFilter] = React.useState<
    "all" | "needs_grading" | "graded" | "pending"
  >("all")
  const [loadingSubmissions, setLoadingSubmissions] = React.useState(false)
  const [gradeInputs, setGradeInputs] = React.useState<
    Record<string, { marks: string; feedback: string }>
  >({})
  const [gradeErrors, setGradeErrors] = React.useState<Record<string, string>>(
    {}
  )
  const [savingSubmissionId, setSavingSubmissionId] = React.useState<
    string | null
  >(null)
  const [submitMode, setSubmitMode] = React.useState<
    null | "draft" | "published" | "edit"
  >(null)
  const isBusySubmit = submitMode !== null

  const {
    register,
    control,
    handleSubmit,
    setValue,
    reset,
    formState: { errors: formErrors, isSubmitting },
  } = useForm<CreateAssignmentValues>({
    resolver: zodResolver(createAssignmentSchema),
    defaultValues: {
      subjectAllocationId: initialData?.subjectAllocs?.[0]?.id ?? "",
      title: "",
      unit: "",
      description: "",
      dueDate: getDefaultDueDate(),
      maxMarks: 20,
      allowLateSubmission: true,
      allowResubmission: false,
    },
  })

  const selectedAllocId = useWatch({ control, name: "subjectAllocationId" })
  const allowLate = useWatch({ control, name: "allowLateSubmission" })
  const allowResubmission = useWatch({ control, name: "allowResubmission" })

  const fetchInitial = React.useCallback(async () => {
    const { assignments: asgList, subjectAllocs: allocs, activity: events } = await getAssignmentsPageData(slug)
    return { asgList, allocs, events }
  }, [slug])

  const retryLoad = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const { asgList, allocs, events } = await fetchInitial()
      setAssignments(asgList)
      setSubjectAllocs(allocs)
      setActivity(events)
      if (allocs[0]) setValue("subjectAllocationId", allocs[0].id)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load assignments."
      )
    } finally {
      setLoading(false)
    }
  }, [fetchInitial, setValue])

  React.useEffect(() => {
    if (initialData) return
    let active = true
    fetchInitial()
      .then(({ asgList, allocs, events }) => {
        if (!active) return
        setAssignments(asgList)
        setSubjectAllocs(allocs)
        setActivity(events)
        if (allocs[0]) setValue("subjectAllocationId", allocs[0].id)
        setError(null)
      })
      .catch((err) => {
        if (!active) return
        setError(
          err instanceof Error ? err.message : "Failed to load assignments."
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [fetchInitial, setValue, initialData])

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) {
      setAttachmentFile(null)
      setAttachmentName("")
      setAttachmentError(null)
      return
    }
    const maxBytes = 10 * 1024 * 1024
    if (file.size > maxBytes) {
      setAttachmentError("File exceeds 10 MB limit.")
      setAttachmentFile(null)
      setAttachmentName("")
      return
    }
    setAttachmentError(null)
    setClearAttachment(false)
    setAttachmentFile(file)
    setAttachmentName(file.name)
  }

  const onCreateAssignment = async (
    values: CreateAssignmentValues,
    targetStatus: "draft" | "published" = "published"
  ) => {
    const alloc = subjectAllocs.find((s) => s.id === values.subjectAllocationId)
    if (!alloc || isBusySubmit) return
    setSubmitMode(editingAssignment ? "edit" : targetStatus)
    try {
      let resolvedAttachmentUrl: string | undefined = undefined
      if (attachmentFile) {
        const fd = new FormData()
        fd.append("file", attachmentFile)
        fd.append("folder", "assignments")
        const uploadRes = await fetch("/api/shared/files", {
          method: "POST",
          body: fd,
        })
        const uploadJson = await uploadRes.json()
        if (!uploadRes.ok || !uploadJson.success) {
          throw new Error(uploadJson.error || "Failed to upload attachment.")
        }
        resolvedAttachmentUrl = uploadJson.data.fileUrl
      }

      if (editingAssignment) {
        const updated = unwrapTeacherAction(
          await updateAssignmentAction(editingAssignment.id, {
            title: values.title,
            unit: values.unit?.trim() || undefined,
            description: values.description,
            dueDate: values.dueDate,
            maxMarks: values.maxMarks,
            allowLateSubmission: values.allowLateSubmission,
            ...(isSchoolMode ? { allowResubmission: values.allowResubmission } : {}),
            attachmentName: attachmentName || undefined,
            attachmentUrl: resolvedAttachmentUrl,
            clearAttachment: clearAttachment && !attachmentFile,
          })
        )
        setAssignments((prev) => prev.map((item) => item.id === updated.id ? updated : item))
        const refreshed = await getAssignmentsPageData(slug)
        setActivity(refreshed.activity)
        setCreateOpen(false)
        setEditingAssignment(null)
        setAttachmentFile(null)
        setClearAttachment(false)
        toast.success(`Assignment "${updated.title}" updated`)
        return
      }

      const created = unwrapTeacherAction(
        await createAssignmentAction({
          classId: alloc.classId,
          className: alloc.className,
          sectionId: alloc.sectionId,
          section: alloc.section,
          subjectId: alloc.subjectId,
          subjectName: alloc.subjectName,
          title: values.title,
          unit: values.unit?.trim() || undefined,
          description: values.description,
          dueDate: values.dueDate,
          maxMarks: values.maxMarks,
          allowLateSubmission: values.allowLateSubmission,
          ...(isSchoolMode ? { allowResubmission: values.allowResubmission } : {}),
          attachmentName: attachmentName || undefined,
          attachmentUrl: resolvedAttachmentUrl,
          status: targetStatus,
        })
      )
      setAssignments((prev) => [created, ...prev])
      const refreshed = await getAssignmentsPageData(slug)
      setActivity(refreshed.activity)
      setCreateOpen(false)
      setAttachmentFile(null)
      setAttachmentName("")
      setClearAttachment(false)
      reset({
        subjectAllocationId: alloc.id,
        title: "",
        unit: "",
        description: "",
        dueDate: getDefaultDueDate(),
        maxMarks: 20,
        allowLateSubmission: true,
        allowResubmission: false,
      })
      toast.success(
        targetStatus === "draft"
          ? `Assignment "${created.title}" saved as draft`
          : `Assignment "${created.title}" published`
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create assignment.")
    } finally {
      setSubmitMode(null)
    }
  }

  const startEditAssignment = (assignment: Assignment) => {
    const allocation = subjectAllocs.find((item) => item.sectionId === assignment.sectionId && item.subjectId === assignment.subjectId)
    if (!allocation) {
      toast.error("This assignment's class and subject are no longer in your allocations.")
      return
    }
    setEditingAssignment(assignment)
    setAttachmentFile(null)
    setClearAttachment(false)
    setAttachmentName(assignment.attachmentName || "")
    setValue("subjectAllocationId", allocation.id)
    setValue("title", assignment.title)
    setValue("unit", assignment.unit || "")
    setValue("description", assignment.description)
    setValue("dueDate", assignment.dueDate)
    setValue("maxMarks", assignment.maxMarks)
      setValue("allowLateSubmission", assignment.allowLateSubmission !== false)
      setValue("allowResubmission", assignment.allowResubmission === true)
      setCreateOpen(true)
    }

    const openCreateAssignment = () => {
      setEditingAssignment(null)
      setAttachmentFile(null)
      setClearAttachment(false)
      setAttachmentName("")
      reset({ subjectAllocationId: subjectAllocs[0]?.id ?? "", title: "", unit: "", description: "", dueDate: getDefaultDueDate(), maxMarks: 20, allowLateSubmission: true, allowResubmission: false })
    setCreateOpen(true)
  }

  const handlePublishAssignment = async (assignment: Assignment) => {
    try {
      const updated = unwrapTeacherAction(
        await publishAssignmentAction(assignment.id)
      )
      setAssignments((prev) => prev.map((item) => item.id === updated.id ? updated : item))
      const refreshed = await getAssignmentsPageData(slug)
      setActivity(refreshed.activity)
      toast.success(`Assignment "${updated.title}" published`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not publish assignment.")
    }
  }

  const openReviewSubmissions = async (assignment: Assignment) => {
    setReviewingAssignment(assignment)
    setSubmissionFilter("all")
    setLoadingSubmissions(true)
    setGradeErrors({})
    try {
      const subs = await getAssignmentSubmissions(assignment.id)
      setSubmissions(subs)
      const initialInputs: Record<string, { marks: string; feedback: string }> =
        {}
      for (const s of subs) {
        initialInputs[s.id] = {
          marks:
            s.obtainedMarks !== null && s.obtainedMarks !== undefined
              ? String(s.obtainedMarks)
              : "",
          feedback: s.feedback ?? "",
        }
      }
      setGradeInputs(initialInputs)
    } catch {
      toast.error("Unable to load student submissions.")
    } finally {
      setLoadingSubmissions(false)
    }
  }

  const handleGradeSubmission = async (sub: AssignmentSubmission) => {
    if (!reviewingAssignment) return
    const input = gradeInputs[sub.id]
    const raw = input?.marks?.trim() ?? ""
    const parsed = Number(raw)
    if (
      raw === "" ||
      Number.isNaN(parsed) ||
      parsed < 0 ||
      parsed > reviewingAssignment.maxMarks
    ) {
      setGradeErrors((prev) => ({
        ...prev,
        [sub.id]: `Enter 0 – ${reviewingAssignment.maxMarks}`,
      }))
      return
    }

    setSavingSubmissionId(sub.id)
    try {
      const updated = unwrapTeacherAction(
        await gradeAssignmentSubmissionAction(
          sub.id,
          parsed,
          input?.feedback?.trim() || undefined
        )
      )
      setSubmissions((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      )
      const refreshed = await getAssignmentsPageData(slug)
      setActivity(refreshed.activity)
      const wasAlreadyGraded =
        sub.status === "graded" ||
        (sub.obtainedMarks !== null && sub.obtainedMarks !== undefined);
      if (!wasAlreadyGraded) {
        setAssignments((prev) =>
          prev.map((a) =>
            a.id === reviewingAssignment.id
              ? { ...a, gradedCount: Math.min(a.submittedCount, a.gradedCount + 1) }
              : a
          )
        )
        setReviewingAssignment((prev) =>
          prev
            ? { ...prev, gradedCount: Math.min(prev.submittedCount, prev.gradedCount + 1) }
            : prev
        )
      }
      setGradeErrors((prev) => {
        const next = { ...prev }
        delete next[sub.id]
        return next
      })
      toast.success(`Graded ${updated.studentName} (${parsed}/${reviewingAssignment.maxMarks})`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save grade.")
    } finally {
      setSavingSubmissionId(null)
    }
  }

  if (loading) {
    return (
      <LoadingState
        title="Loading Assignments"
        description="Fetching class assignments and student submission progress..."
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Unable to load assignments"
        description={error}
        onRetry={() => void retryLoad()}
      />
    )
  }

  // Review Submissions Screen
  if (reviewingAssignment) {
    const needsGradingCount = submissions.filter(
      (s) => s.status === "submitted" || s.status === "late" || s.status === "returned"
    ).length
    const gradedSubsCount = submissions.filter((s) => s.status === "graded").length
    const pendingSubsCount = submissions.filter((s) => s.status === "pending").length
    const visibleSubmissions = submissions.filter((s) => {
      if (submissionFilter === "needs_grading") {
        return s.status === "submitted" || s.status === "late" || s.status === "returned"
      }
      if (submissionFilter === "graded") return s.status === "graded"
      if (submissionFilter === "pending") return s.status === "pending"
      return true
    })

    return (
      <div className="space-y-6">
        <PageHeader
          title={`Review Submissions — ${reviewingAssignment.title}`}
          subtitle={`${reviewingAssignment.className}-${reviewingAssignment.section} · ${reviewingAssignment.subjectName} · Max Marks: ${reviewingAssignment.maxMarks} · Due ${reviewingAssignment.dueDate}`}
          badge={
            <StatusBadge
              status={
                reviewingAssignment.status === "published"
                  ? "Published"
                  : reviewingAssignment.status === "closed"
                    ? "Locked"
                    : "Draft"
              }
            />
          }
          action={
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => setReviewingAssignment(null)}
            >
              <ArrowLeft className="size-4" />
              Back to Assignments
            </Button>
          }
        />

        <Card>
          <CardHeader className="flex flex-col gap-3 border-b border-[#E5E9EF] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Student Submissions</CardTitle>
              <CardDescription>
                {reviewingAssignment.submittedCount}/
                {reviewingAssignment.totalStudents} submitted ·{" "}
                {reviewingAssignment.gradedCount} graded · {pendingSubsCount} not submitted
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: `All (${submissions.length})` },
                  { id: "needs_grading", label: `Needs Grading (${needsGradingCount})` },
                  { id: "graded", label: `Graded (${gradedSubsCount})` },
                  { id: "pending", label: `Pending (${pendingSubsCount})` },
                ] as const
              ).map((tab) => (
                <Button
                  key={tab.id}
                  type="button"
                  size="xs"
                  variant={submissionFilter === tab.id ? "default" : "outline"}
                  onClick={() => setSubmissionFilter(tab.id)}
                >
                  {tab.label}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {loadingSubmissions ? (
              <LoadingState compact title="Loading submissions..." />
            ) : visibleSubmissions.length === 0 ? (
              <EmptyState
                compact
                title="No submissions in this filter"
                description="Switch filters above to view submitted or pending student rows."
              />
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <Table className="min-w-[820px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-32 min-w-[120px] font-bold">Roll No</TableHead>
                      <TableHead className="min-w-[180px] font-bold">Student</TableHead>
                      <TableHead className="w-28 font-bold">Status</TableHead>
                      <TableHead className="min-w-[190px] font-bold">Submission / File</TableHead>
                      <TableHead className="w-32 font-bold">
                        Marks (/{reviewingAssignment.maxMarks})
                      </TableHead>
                      <TableHead className="min-w-[190px] font-bold">Teacher Feedback</TableHead>
                      <TableHead className="text-right w-28 font-bold">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleSubmissions.map((sub) => {
                      const entry = gradeInputs[sub.id] ?? {
                        marks: "",
                        feedback: "",
                      }
                      const err = gradeErrors[sub.id]
                      const isPending = sub.status === "pending"
                      const hasText = Boolean(sub.submissionText?.trim())
                      return (
                        <TableRow key={sub.id}>
                          <TableCell className="font-mono text-[12.5px] font-semibold text-[#123B5A] max-w-[150px] truncate" title={sub.rollNo}>
                            {sub.rollNo}
                          </TableCell>
                          <TableCell className="font-medium text-[#202936] whitespace-nowrap">
                            {sub.studentName}
                          </TableCell>
                          <TableCell>
                            {sub.status === "graded" ? (
                              <StatusBadge status="Approved" />
                            ) : sub.status === "late" ? (
                              <StatusBadge status="Late" />
                            ) : sub.status === "submitted" ? (
                              <StatusBadge status="Published" />
                            ) : (
                              <StatusBadge status="Pending" />
                            )}
                          </TableCell>
                          <TableCell>
                            <div className="space-y-1 max-w-[230px]">
                              {sub.fileName && (
                                <button
                                  type="button"
                                  data-button-style="preserve"
                                  onClick={() => {
                                    if (sub.fileUrl) {
                                      window.open(sub.fileUrl, "_blank", "noopener,noreferrer")
                                    } else {
                                      toast.info(`No downloadable file URL for ${sub.fileName}`)
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-primary hover:underline"
                                >
                                  <FileText className="size-3.5 shrink-0" />
                                  <span className="max-w-36 truncate">
                                    {sub.fileName}
                                  </span>
                                  <ExternalLink className="size-3 shrink-0" />
                                </button>
                              )}
                              {hasText && (
                                <p className="text-xs text-[#202936] line-clamp-2" title={sub.submissionText}>
                                  {sub.submissionText}
                                </p>
                              )}
                              {!sub.fileName && !hasText && (
                                <span className="text-xs text-muted-foreground">
                                  {isPending ? "Not submitted" : "Submitted (no attachment)"}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="space-y-1">
                              <Input
                                type="number"
                                disabled={isPending}
                                value={entry.marks}
                                onChange={(e) => {
                                  const val = e.target.value
                                  setGradeInputs((prev) => ({
                                    ...prev,
                                    [sub.id]: { ...entry, marks: val },
                                  }))
                                  setGradeErrors((prev) => {
                                    const next = { ...prev }
                                    delete next[sub.id]
                                    return next
                                  })
                                }}
                                placeholder={isPending ? "—" : "Marks"}
                                className={cn(
                                  "h-8 w-24 font-mono",
                                  err && "border-[#DC2626]"
                                )}
                              />
                              {err && (
                                <p className="text-[11px] font-semibold text-[#DC2626]">
                                  {err}
                                </p>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Input
                              disabled={isPending}
                              value={entry.feedback}
                              onChange={(e) => {
                                const val = e.target.value
                                setGradeInputs((prev) => ({
                                  ...prev,
                                  [sub.id]: { ...entry, feedback: val },
                                }))
                              }}
                              placeholder={
                                isPending
                                  ? "Awaiting submission"
                                  : "Add feedback..."
                              }
                              className="h-8 min-w-44"
                            />
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              size="xs"
                              disabled={
                                isPending || savingSubmissionId === sub.id
                              }
                              onClick={() => void handleGradeSubmission(sub)}
                            >
                              {savingSubmissionId === sub.id
                                ? "Saving..."
                                : sub.status === "graded"
                                  ? "Update"
                                  : "Save Grade"}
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

        <TeacherActivityLog events={activity} title="Assignment Activity" />
      </div>
    )
  }

  const selectedFilterAlloc =
    sectionFilter === "all"
      ? undefined
      : subjectAllocs.find((s) => s.id === sectionFilter)
  const filteredAssignments =
    sectionFilter === "all"
      ? assignments
      : selectedFilterAlloc
        ? assignments.filter(
            (a) =>
              a.sectionId === selectedFilterAlloc.sectionId &&
              a.subjectId === selectedFilterAlloc.subjectId
          )
        : assignments.filter((a) => a.sectionId === sectionFilter)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Assignment Management"
        subtitle={`Create class assignments, track submission progress, and grade student work · AY ${academicYear}`}
        action={
          <Button type="button" className="w-full sm:w-auto" onClick={openCreateAssignment}>
            <Plus className="size-4" />
            Create Assignment
          </Button>
        }
      />

      {/* Filter Bar */}
      <Card className="py-4 rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
        <CardContent className="flex flex-col sm:flex-row flex-wrap items-start sm:items-center justify-between gap-3 px-5">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 w-full sm:w-auto">
            <Label htmlFor="asg-filter" className="whitespace-nowrap">Class & Subject:</Label>
            <Select value={sectionFilter} onValueChange={setSectionFilter}>
              <SelectTrigger id="asg-filter" className="w-full sm:w-64">
                <SelectValue placeholder="All Classes" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Assigned Sections</SelectItem>
                {subjectAllocs.map((alloc) => (
                  <SelectItem key={alloc.id} value={alloc.id}>
                    {alloc.className} - {alloc.section} ({alloc.subjectName})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Badge variant="secondary">
            {filteredAssignments.length} Assignments
          </Badge>
        </CardContent>
      </Card>

      {/* Assignment Cards */}
      {filteredAssignments.length === 0 ? (
        <EmptyState
          title="No assignments found"
          description="Create your first assignment for this class and section."
          action={
            <Button type="button" onClick={openCreateAssignment}>
              <Plus className="size-4" />
              Create Assignment
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredAssignments.map((asg) => {
            const pct =
              asg.totalStudents > 0
                ? Math.round((asg.submittedCount / asg.totalStudents) * 100)
                : 0
            return (
              <Card key={asg.id} className="flex min-w-0 flex-col justify-between rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
                <CardHeader className="flex-col items-stretch gap-2">
                  <div className="flex w-full items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="brand" className="rounded-full bg-[#123B5A]/10 text-[#123B5A] border-[#123B5A]/20 font-bold">
                          {asg.className}-{asg.section}
                        </Badge>
                        <Badge variant="secondary" className="rounded-full bg-[#EEF1F5] text-[#202936] font-semibold">{asg.subjectName}</Badge>
                        {asg.allowLateSubmission !== false && (
                          <Badge variant="outline" className="rounded-full border-[#E5E9EF] text-[#788391]">Late Allowed</Badge>
                        )}
                      </div>
                      <CardTitle className="pt-1 text-[#202936] break-words">{asg.title}</CardTitle>
                    </div>
                    <StatusBadge
                      status={
                        asg.status === "published"
                          ? "Published"
                          : asg.status === "closed"
                            ? "Locked"
                            : "Draft"
                      }
                    />
                  </div>
                  <CardDescription className="text-[#788391] break-words">{asg.description}</CardDescription>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#788391]">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="size-3.5" />
                      Due: <strong className="text-[#202936]">{asg.dueDate}</strong>
                    </span>
                    <span>
                      Max Marks:{" "}
                      <strong className="text-[#202936]">{asg.maxMarks}</strong>
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[13px]">
                      <span className="font-bold text-[#202936]">
                        Submission Progress
                      </span>
                      <span className="font-bold text-[#F5A000]">
                        {asg.submittedCount}/{asg.totalStudents} submitted ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#EEF1F5]">
                      <div
                        className="h-full rounded-full bg-[#F5A000] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="text-[12px] text-[#788391]">
                      {asg.gradedCount} of {asg.submittedCount} submissions graded
                    </p>
                  </div>

                  {asg.attachmentUrl && (
                    <a
                      href={asg.attachmentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#123B5A] hover:underline"
                    >
                      <FileText className="size-3.5" />
                      <span className="truncate max-w-56">
                        {asg.attachmentName || "View Attachment"}
                      </span>
                      <ExternalLink className="size-3 shrink-0" />
                    </a>
                  )}
                </CardContent>

                <CardFooter className="flex flex-wrap gap-2 border-t pt-4">
                  {asg.canEdit && asg.status !== "closed" && (
                    <Button type="button" variant="outline" onClick={() => startEditAssignment(asg)}>
                      <Pencil className="size-4" /> Edit
                    </Button>
                  )}
                  {asg.canEdit && asg.status === "draft" && (
                    <Button type="button" variant="secondary" onClick={() => void handlePublishAssignment(asg)}>
                      <Send className="size-4" /> Publish
                    </Button>
                  )}
                  <Button type="button" className="flex-1" onClick={() => void openReviewSubmissions(asg)}>
                    <ClipboardList className="size-4" /> Review Submissions
                  </Button>
                </CardFooter>
              </Card>
            )
          })}
        </div>
      )}

      <TeacherActivityLog events={activity} title="Assignment Activity" />

      {/* Create Assignment Dialog */}
      <Dialog open={createOpen} onOpenChange={(open) => { setCreateOpen(open); if (!open) setEditingAssignment(null) }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto w-[calc(100vw-2rem)] sm:max-w-lg">
          <form onSubmit={handleSubmit((vals) => onCreateAssignment(vals, "published"))}>
            <DialogHeader>
              <DialogTitle>{editingAssignment ? "Edit Assignment" : "Create Assignment"}</DialogTitle>
              <DialogDescription>
                {editingAssignment ? "Update this assignment's details. Class and subject stay fixed." : "Create a coursework task with due date, marks, and optional attachment."}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="asg-alloc">Class & Subject</Label>
                <Select
                  disabled={Boolean(editingAssignment)}
                  value={selectedAllocId}
                  onValueChange={(val) =>
                    setValue("subjectAllocationId", val, {
                      shouldValidate: true,
                    })
                  }
                >
                  <SelectTrigger id="asg-alloc" className="w-full">
                    <SelectValue placeholder="Select class & subject" />
                  </SelectTrigger>
                  <SelectContent>
                    {subjectAllocs.map((alloc) => (
                      <SelectItem key={alloc.id} value={alloc.id}>
                        {alloc.className}-{alloc.section} · {alloc.subjectName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {formErrors.subjectAllocationId && (
                  <p className="text-xs font-medium text-error">
                    {formErrors.subjectAllocationId.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="asg-title">Assignment Title</Label>
                <Input
                  id="asg-title"
                  placeholder="e.g., Coordinate Geometry Problem Set"
                  {...register("title")}
                />
                {formErrors.title && (
                  <p className="text-xs font-medium text-error">
                    {formErrors.title.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="asg-unit">Unit / Chapter (Optional)</Label>
                <Input
                  id="asg-unit"
                  placeholder="e.g., Unit 7: Coordinate Geometry"
                  {...register("unit")}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="asg-desc">Instructions</Label>
                <Textarea
                  id="asg-desc"
                  rows={3}
                  placeholder="Describe submission format, problem numbers, and rubric..."
                  {...register("description")}
                />
                {formErrors.description && (
                  <p className="text-xs font-medium text-error">
                    {formErrors.description.message}
                  </p>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="asg-due">Due Date</Label>
                  <Input id="asg-due" type="date" {...register("dueDate")} />
                  {formErrors.dueDate && (
                    <p className="text-xs font-medium text-error">
                      {formErrors.dueDate.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="asg-max">Max Marks</Label>
                  <Input
                    id="asg-max"
                    type="number"
                    {...register("maxMarks", { valueAsNumber: true })}
                  />
                  {formErrors.maxMarks && (
                    <p className="text-xs font-medium text-error">
                      {formErrors.maxMarks.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="flex items-center gap-2.5 rounded-lg border p-3">
                  <Checkbox
                    id="asg-late"
                    checked={allowLate}
                    onCheckedChange={(checked) =>
                      setValue("allowLateSubmission", checked === true)
                    }
                  />
                  <Label htmlFor="asg-late" className="cursor-pointer">
                    Allow late submissions after due date
                  </Label>
                </div>
                {isSchoolMode && (
                  <div className="flex items-center gap-2.5 rounded-lg border p-3">
                    <Checkbox
                      id="asg-resubmit"
                      checked={allowResubmission}
                      onCheckedChange={(checked) =>
                        setValue("allowResubmission", checked === true)
                      }
                    />
                    <Label htmlFor="asg-resubmit" className="cursor-pointer">
                      Allow student resubmissions
                    </Label>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="asg-file">Attachment (Optional, max 10 MB)</Label>
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="asg-file"
                    className="flex flex-1 cursor-pointer items-center justify-between rounded-lg border border-dashed px-3.5 py-2.5 text-[13px] transition-colors hover:bg-muted/40"
                  >
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <Upload className="size-4 text-primary" />
                      {attachmentName || "Click to attach worksheet PDF/DOCX"}
                    </span>
                    {attachmentName && (
                      <CheckCircle2 className="size-4 text-success" />
                    )}
                    <input
                      id="asg-file"
                      type="file"
                      accept=".pdf,.doc,.docx,.png,.jpg"
                      className="sr-only"
                      onChange={handleFileChange}
                    />
                  </label>
                  {attachmentName && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Remove attachment"
                      onClick={() => {
                        setAttachmentFile(null)
                        setAttachmentName("")
                        setClearAttachment(true)
                      }}
                    >
                      <X className="size-4" />
                    </Button>
                  )}
                </div>
                {attachmentError && (
                  <p className="text-xs font-medium text-error">
                    {attachmentError}
                  </p>
                )}
              </div>
            </div>

            <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isBusySubmit}
                className="w-full sm:w-auto"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              {editingAssignment ? (
                <Button type="submit" disabled={isBusySubmit} className="w-full sm:w-auto">
                  {submitMode === "edit" ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save className="size-4" />
                      Save Changes
                    </>
                  )}
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isBusySubmit}
                    className="w-full sm:w-auto"
                    onClick={() => void handleSubmit((vals) => onCreateAssignment(vals, "draft"))()}
                  >
                    {submitMode === "draft" ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Saving Draft...
                      </>
                    ) : (
                      <>
                        <Save className="size-4" />
                        Save Draft
                      </>
                    )}
                  </Button>
                  <Button
                    type="submit"
                    disabled={isBusySubmit}
                    className="w-full sm:w-auto"
                  >
                    {submitMode === "published" ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Publishing...
                      </>
                    ) : (
                      <>
                        <Send className="size-4" />
                        Publish Assignment
                      </>
                    )}
                  </Button>
                </>
              )}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

