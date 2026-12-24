"use client"

import * as React from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm, useWatch } from "react-hook-form"
import { z } from "zod"
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Globe,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Send,
} from "lucide-react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"
import { TeacherActivityLog } from "@/components/teacher/TeacherActivityLog"
import {
  EmptyState,
  ErrorState,
  FormField,
  LoadingState,
  PageHeader,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  type StatusType,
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
  createInternalAssessmentAction,
  requestIACorrectionAction,
  saveIAMarksAction,
  updateInternalAssessmentAction,
} from "@/lib/services/teacher-actions"
import { unwrapTeacherAction } from "@/lib/services/teacher-action-client"
import { getAssessmentsPageData } from "@/lib/services/teacher.service"
import type { ApprovalStatus } from "@/types/common"
import type { InternalAssessment, SubjectAllocation } from "@/types/teacher"
import { useTeacherRole } from "../teacher-role-context"

const getTodayDate = () => new Date().toISOString().split("T")[0]

const defineIASchema = z
  .object({
    subjectAllocationId: z.string().min(1, "Please select a class & subject"),
    title: z
      .string()
      .trim()
      .min(
        10,
        "Assessment title must be at least 10 characters (e.g., Periodic Test 1 — Optics)"
      ),
    componentName: z
      .string()
      .trim()
      .min(
        2,
        "Enter a short component code of at least 2 characters (e.g., IA-2, PT-1)"
      ),
    maxMarks: z
      .number({ error: "Enter valid maximum marks (5 to 200)" })
      .min(5, "Maximum marks must be at least 5")
      .max(200, "Maximum marks cannot exceed 200"),
    passingMarks: z
      .number({ error: "Enter valid passing marks (at least 1)" })
      .min(1, "Passing marks must be at least 1"),
    weightagePercent: z
      .number({ error: "Enter weightage percentage between 1 and 100" })
      .min(1, "Weightage must be at least 1%")
      .max(100, "Weightage cannot exceed 100%"),
    conductedDate: z.string().min(1, "Please select the assessment date"),
    mode: z.enum(["ONLINE", "OFFLINE"]),
    venue: z.string().optional(),
    syllabus: z.string().optional(),
    scheduledTime: z.string().optional(),
  })
  .refine((data) => data.passingMarks <= data.maxMarks, {
    message: "Passing marks cannot exceed maximum marks",
    path: ["passingMarks"],
  })

type DefineIAFormValues = z.infer<typeof defineIASchema>

interface LocalMarkRow {
  studentId: string
  rollNo: string
  studentName: string
  obtainedMarks: string
  isAbsent: boolean
  remarks: string
  recheckFlagged: boolean
  recheckReason: string
}

function mapApprovalToStatusBadge(status: ApprovalStatus): StatusType {
  switch (status) {
    case "draft":
      return "Draft"
    case "submitted":
    case "in_review":
      return "Pending"
    case "returned":
    case "rejected":
      return "Rejected"
    case "approved":
      return "Approved"
    case "locked":
      return "Locked"
    default:
      return "Draft"
  }
}

export type AssessmentsInitialData = Awaited<
  ReturnType<typeof getAssessmentsPageData>
>

export function TeacherAssessmentsClient({
  initialData = null,
}: {
  initialData?: AssessmentsInitialData | null
}) {
  const { academicYear, slug } = useTeacherRole()

  const initialDefaultIA = React.useMemo(() => {
    if (!initialData?.assessments?.length) return undefined
    return (
      initialData.assessments.find((a) => a.status === "draft") ??
      initialData.assessments[0]
    )
  }, [initialData])

  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)
  const [assessments, setAssessments] = React.useState<InternalAssessment[]>(
    initialData?.assessments ?? []
  )
  const [subjectAllocs, setSubjectAllocs] = React.useState<SubjectAllocation[]>(
    initialData?.subjectAllocs ?? []
  )
  const [activity, setActivity] = React.useState(initialData?.activity ?? [])
  const [activeTab, setActiveTab] = React.useState("enter")

  // Marks entry selection & editable state
  const [selectedSectionFilter, setSelectedSectionFilter] =
    React.useState("all")
  const [selectedAssessmentId, setSelectedAssessmentId] = React.useState(
    initialDefaultIA?.id ?? ""
  )
  const [markRows, setMarkRows] = React.useState<LocalMarkRow[]>(() =>
    initialDefaultIA
      ? initialDefaultIA.marks.map((m) => ({
          studentId: m.studentId,
          rollNo: m.rollNo,
          studentName: m.studentName,
          obtainedMarks:
            m.obtainedMarks !== null && m.obtainedMarks !== undefined
              ? String(m.obtainedMarks)
              : "",
          isAbsent: Boolean(m.isAbsent),
          remarks: m.remarks ?? "",
          recheckFlagged: Boolean(m.recheckFlagged),
          recheckReason: m.recheckReason ?? "",
        }))
      : []
  )
  const [markErrors, setMarkErrors] = React.useState<Record<string, string>>(
    {}
  )
  const [savingAction, setSavingAction] = React.useState<
    null | "draft" | "publish"
  >(null)
  const isBusyMarks = savingAction !== null

  // Correction request dialog
  const [correctionTarget, setCorrectionTarget] =
    React.useState<InternalAssessment | null>(null)
  const [correctionNote, setCorrectionNote] = React.useState("")
  const [requestingCorrection, setRequestingCorrection] = React.useState(false)
  const [editingAssessment, setEditingAssessment] =
    React.useState<InternalAssessment | null>(null)

  const {
    register,
    control,
    handleSubmit,
    setValue,
    reset,
    formState: { errors: formErrors, isSubmitting: creatingIA },
  } = useForm<DefineIAFormValues>({
    resolver: zodResolver(defineIASchema),
    defaultValues: {
      subjectAllocationId: initialData?.subjectAllocs?.[0]?.id ?? "",
      title: "",
      componentName: "",
      maxMarks: 40,
      passingMarks: 14,
      weightagePercent: 20,
      conductedDate: getTodayDate(),
      mode: "OFFLINE",
      venue: "",
      syllabus: "",
      scheduledTime: "",
    },
  })

  const selectedAllocId = useWatch({ control, name: "subjectAllocationId" })

  const syncLocalRows = React.useCallback((ia?: InternalAssessment) => {
    if (!ia) {
      setMarkRows([])
      setMarkErrors({})
      return
    }
    setMarkRows(
      ia.marks.map((m) => ({
        studentId: m.studentId,
        rollNo: m.rollNo,
        studentName: m.studentName,
        obtainedMarks:
          m.obtainedMarks !== null && m.obtainedMarks !== undefined
            ? String(m.obtainedMarks)
            : "",
        isAbsent: Boolean(m.isAbsent),
        remarks: m.remarks ?? "",
        recheckFlagged: Boolean(m.recheckFlagged),
        recheckReason: m.recheckReason ?? "",
      }))
    )
    setMarkErrors({})
  }, [])

  const fetchAssessments = React.useCallback(async () => {
    const { assessments: iaList, subjectAllocs: subs, activity: events } = await getAssessmentsPageData(slug)
    return { iaList, subs, events }
  }, [slug])

  const refreshActivity = React.useCallback(async () => {
    const latest = await getAssessmentsPageData(slug)
    setActivity(latest.activity)
  }, [slug])

  const retryLoad = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const { iaList, subs, events } = await fetchAssessments()
      setAssessments(iaList)
      setSubjectAllocs(subs)
      setActivity(events)
      if (subs[0]) {
        setValue("subjectAllocationId", subs[0].id)
      }
      const defaultIA = iaList.find((a) => a.status === "draft") ?? iaList[0]
      if (defaultIA) {
        setSelectedAssessmentId(defaultIA.id)
        syncLocalRows(defaultIA)
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load internal assessments."
      )
    } finally {
      setLoading(false)
    }
  }, [fetchAssessments, setValue, syncLocalRows])

  React.useEffect(() => {
    if (initialData) return
    let active = true
    fetchAssessments()
      .then(({ iaList, subs, events }) => {
        if (!active) return
        setAssessments(iaList)
        setSubjectAllocs(subs)
        setActivity(events)
        if (subs[0]) {
          setValue("subjectAllocationId", subs[0].id)
        }
        const defaultIA = iaList.find((a) => a.status === "draft") ?? iaList[0]
        if (defaultIA) {
          setSelectedAssessmentId(defaultIA.id)
          syncLocalRows(defaultIA)
        }
        setError(null)
      })
      .catch((err) => {
        if (!active) return
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load internal assessments."
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [fetchAssessments, setValue, syncLocalRows, initialData])

  const filteredAssessments = React.useMemo(() => {
    if (selectedSectionFilter === "all") return assessments
    const selectedAlloc = subjectAllocs.find(
      (alloc) => alloc.id === selectedSectionFilter
    )
    if (!selectedAlloc) {
      return assessments.filter((a) => a.sectionId === selectedSectionFilter)
    }
    return assessments.filter(
      (a) =>
        a.sectionId === selectedAlloc.sectionId &&
        a.subjectId === selectedAlloc.subjectId
    )
  }, [assessments, selectedSectionFilter, subjectAllocs])

  const activeAssessment = React.useMemo(
    () => assessments.find((a) => a.id === selectedAssessmentId) ?? null,
    [assessments, selectedAssessmentId]
  )

  const marksDirty = React.useMemo(() => {
    if (!activeAssessment || activeAssessment.status === "locked") return false
    if (markRows.length !== activeAssessment.marks.length) return true
    return markRows.some((row, idx) => {
      const base = activeAssessment.marks[idx]
      if (!base || base.studentId !== row.studentId) return true
      const baseMark =
        base.obtainedMarks !== null && base.obtainedMarks !== undefined
          ? String(base.obtainedMarks)
          : ""
      return (
        row.obtainedMarks !== baseMark ||
        row.isAbsent !== Boolean(base.isAbsent) ||
        row.remarks !== (base.remarks ?? "") ||
        row.recheckFlagged !== Boolean(base.recheckFlagged) ||
        row.recheckReason !== (base.recheckReason ?? "")
      )
    })
  }, [activeAssessment, markRows])

  React.useEffect(() => {
    if (!marksDirty) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [marksDirty])

  const handleSelectAssessment = (iaId: string) => {
    if (
      iaId !== selectedAssessmentId &&
      marksDirty &&
      !window.confirm("Discard unsaved IA marks changes?")
    ) {
      return
    }
    setSelectedAssessmentId(iaId)
    const found = assessments.find((a) => a.id === iaId)
    syncLocalRows(found)
  }

  const validateSingleMark = (
    raw: string,
    absent: boolean,
    maxMarks: number
  ): string | null => {
    if (absent) return null
    if (raw.trim() === "") return null
    const parsed = Number(raw)
    if (Number.isNaN(parsed)) return "Enter a valid number"
    if (parsed < 0) return "Marks cannot be < 0"
    if (parsed > maxMarks) return `Cannot exceed ${maxMarks}`
    return null
  }

  const handleMarkChange = (studentId: string, raw: string) => {
    if (!activeAssessment) return
    setMarkRows((prev) =>
      prev.map((row) =>
        row.studentId === studentId ? { ...row, obtainedMarks: raw } : row
      )
    )
    const err = validateSingleMark(raw, false, activeAssessment.maxMarks)
    setMarkErrors((prev) => {
      const next = { ...prev }
      if (err) {
        next[studentId] = err
      } else {
        delete next[studentId]
      }
      return next
    })
  }

  const handleAbsentToggle = (studentId: string, checked: boolean) => {
    setMarkRows((prev) =>
      prev.map((row) =>
        row.studentId === studentId
          ? {
              ...row,
              isAbsent: checked,
              obtainedMarks: checked ? "" : row.obtainedMarks,
            }
          : row
      )
    )
    if (checked) {
      setMarkErrors((prev) => {
        const next = { ...prev }
        delete next[studentId]
        return next
      })
    }
  }

  const handleSaveMarks = async (
    targetStatus: "draft" | "published",
    requireAllFilled: boolean
  ) => {
    if (!activeAssessment || isBusyMarks) return

    const errorsFound: Record<string, string> = {}
    for (const row of markRows) {
      const err = validateSingleMark(
        row.obtainedMarks,
        row.isAbsent,
        activeAssessment.maxMarks
      )
      if (err) {
        errorsFound[row.studentId] = err
      } else if (
        requireAllFilled &&
        !row.isAbsent &&
        row.obtainedMarks.trim() === ""
      ) {
        errorsFound[row.studentId] = "Required before publishing"
      }
    }

    if (Object.keys(errorsFound).length > 0) {
      setMarkErrors(errorsFound)
      toast.error("Please fix invalid or missing marks highlighted in red.")
      return
    }

    setSavingAction(targetStatus === "published" ? "publish" : "draft")
    try {
      const wasAlreadyPublished =
        activeAssessment.status === "approved" ||
        Boolean(activeAssessment.publishedToStudents)
      const updated = unwrapTeacherAction(
        await saveIAMarksAction({
          assessmentId: activeAssessment.id,
          nextStatus: targetStatus,
          marks: markRows.map((row) => ({
            studentId: row.studentId,
            obtainedMarks:
              row.isAbsent || row.obtainedMarks.trim() === ""
                ? null
                : Number(row.obtainedMarks),
            isAbsent: row.isAbsent,
            remarks: row.remarks.trim() || undefined,
            recheckFlagged: row.recheckFlagged,
            recheckReason: row.recheckFlagged
              ? row.recheckReason.trim() || undefined
              : undefined,
          })),
        })
      )

      setAssessments((prev) =>
        prev.map((ia) => (ia.id === updated.id ? updated : ia))
      )
      void refreshActivity().catch(() => {})
      syncLocalRows(updated)
      if (targetStatus === "published") {
        window.dispatchEvent(new Event("notificationsUpdated"))
      }
      toast.success(
        targetStatus === "published"
          ? wasAlreadyPublished
            ? `${updated.componentName} published marks updated`
            : `${updated.componentName} marks published to students`
          : `${updated.componentName} marks saved as draft`
      )
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not save IA marks."
      )
    } finally {
      setSavingAction(null)
    }
  }

  const handlePublishToStudents = async () => {
    await handleSaveMarks("published", true)
  }

  const resetDefineForm = (allocId?: string) => {
    setEditingAssessment(null)
    reset({
      subjectAllocationId: allocId ?? subjectAllocs[0]?.id ?? "",
      title: "",
      componentName: "",
      maxMarks: 40,
      passingMarks: 14,
      weightagePercent: 20,
      conductedDate: getTodayDate(),
      mode: "OFFLINE",
      venue: "",
      syllabus: "",
      scheduledTime: "",
    })
  }

  const startEditComponent = (ia: InternalAssessment) => {
    const matchedAlloc =
      subjectAllocs.find(
        (s) => s.sectionId === ia.sectionId && s.subjectId === ia.subjectId
      ) ?? subjectAllocs[0]
    setEditingAssessment(ia)
    reset({
      subjectAllocationId: matchedAlloc?.id ?? "",
      title: ia.title,
      componentName: ia.componentName,
      maxMarks: ia.maxMarks,
      passingMarks: ia.passingMarks,
      weightagePercent: ia.weightagePercent,
      conductedDate: ia.conductedDate || getTodayDate(),
      mode: ia.mode ?? "OFFLINE",
      venue: ia.venue ?? "",
      syllabus: ia.syllabus ?? "",
      scheduledTime: ia.scheduledTime ?? "",
    })
    setActiveTab("define")
  }

  const onCreateComponent = async (values: DefineIAFormValues) => {
    const alloc = subjectAllocs.find((s) => s.id === values.subjectAllocationId)
    if (!alloc) return
    try {
      if (editingAssessment) {
        const updated = unwrapTeacherAction(
          await updateInternalAssessmentAction(editingAssessment.id, {
            title: values.title,
            componentName: values.componentName,
            maxMarks: values.maxMarks,
            passingMarks: values.passingMarks,
            weightagePercent: values.weightagePercent,
            conductedDate: values.conductedDate,
            mode: values.mode,
            venue: values.venue?.trim() || undefined,
            syllabus: values.syllabus?.trim() || undefined,
            scheduledTime: values.scheduledTime?.trim() || undefined,
          })
        )
        setAssessments((prev) =>
          prev.map((ia) => (ia.id === updated.id ? updated : ia))
        )
        void refreshActivity().catch(() => {})
        if (selectedAssessmentId === updated.id) {
          syncLocalRows(updated)
        }
        resetDefineForm(alloc.id)
        toast.success(`Updated IA component "${updated.componentName}"`)
        return
      }
      const created = unwrapTeacherAction(
        await createInternalAssessmentAction({
          classId: alloc.classId,
          className: alloc.className,
          sectionId: alloc.sectionId,
          section: alloc.section,
          subjectId: alloc.subjectId,
          subjectName: alloc.subjectName,
          title: values.title,
          componentName: values.componentName,
          maxMarks: values.maxMarks,
          passingMarks: values.passingMarks,
          weightagePercent: values.weightagePercent,
          conductedDate: values.conductedDate,
          mode: values.mode,
          venue: values.venue?.trim() || undefined,
          syllabus: values.syllabus?.trim() || undefined,
          scheduledTime: values.scheduledTime?.trim() || undefined,
        })
      )
      setAssessments((prev) => [created, ...prev])
      void refreshActivity().catch(() => {})
      setSelectedAssessmentId(created.id)
      syncLocalRows(created)
      resetDefineForm(alloc.id)
      toast.success(`Defined IA component "${created.componentName}"`, {
        description:
          values.mode === "OFFLINE"
            ? `Scheduled Offline IA & notified ${created.className}-${created.section} students.`
            : `Ready for marks entry in ${created.className}-${created.section}.`,
      })
      setActiveTab("enter")
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : editingAssessment
            ? "Could not update IA component."
            : "Could not create IA component."
      )
    }
  }

  const handleRequestCorrection = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!correctionTarget || !correctionNote.trim() || requestingCorrection) {
      if (!correctionNote.trim()) toast.error("Please enter a correction reason.")
      return
    }
    setRequestingCorrection(true)
    try {
      const updated = unwrapTeacherAction(
        await requestIACorrectionAction(
          correctionTarget.id,
          correctionNote.trim()
        )
      )
      setAssessments((prev) =>
        prev.map((ia) => (ia.id === updated.id ? updated : ia))
      )
      void refreshActivity().catch(() => {})
      if (selectedAssessmentId === updated.id) {
        syncLocalRows(updated)
      }
      setCorrectionTarget(null)
      setCorrectionNote("")
      toast.success("Correction request submitted to HoD for review.")
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "Could not submit correction request."
      )
    } finally {
      setRequestingCorrection(false)
    }
  }

  if (loading) {
    return (
      <LoadingState
        title="Loading Internal Assessments"
        description="Fetching IA components, student marksheets, and approval statuses..."
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Unable to load assessments"
        description={error}
        onRetry={() => void retryLoad()}
      />
    )
  }

  const isLocked = activeAssessment?.status === "locked"

  const flaggedStudentItems = React.useMemo(
    () =>
      assessments.flatMap((ia) =>
        ia.marks
          .filter((m) => m.recheckFlagged)
          .map((m) => ({ ia, mark: m }))
      ),
    [assessments]
  )

  const editablePublishedAssessments = assessments.filter(
    (a) =>
      a.publishedToStudents ||
      a.status === "approved" ||
      a.status === "locked"
  )

  const jumpToStudentMark = (iaId: string, studentId?: string) => {
    setSelectedAssessmentId(iaId)
    const found = assessments.find((a) => a.id === iaId)
    syncLocalRows(found)
    setActiveTab("enter")
    if (studentId) {
      window.setTimeout(() => {
        document
          .getElementById(`ia-mark-row-${studentId}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" })
      }, 120)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Internal Assessments (IA)"
        subtitle={`Define IA components, enter marks with live range validation, and publish directly to students · AY ${academicYear}`}
        badge={
          activeAssessment ? (
            <StatusBadge
              status={mapApprovalToStatusBadge(activeAssessment.status)}
            />
          ) : undefined
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList>
          <TabsTrigger value="define" icon={<Plus />}>
            Define IA Components
          </TabsTrigger>
          <TabsTrigger value="enter" icon={<ClipboardCheck />} count={assessments.length}>
            Enter Marks
          </TabsTrigger>
          <TabsTrigger
            value="corrections"
            icon={<RotateCcw />}
            count={flaggedStudentItems.length}
          >
            Recheck &amp; Corrections
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Define IA Components */}
        <TabsContent value="define" className="mt-4 grid gap-6 lg:grid-cols-12 items-start">
          <Card className="lg:col-span-6 py-0 gap-0">
            <form onSubmit={handleSubmit(onCreateComponent)} noValidate>
              <CardHeader>
                <div>
                  <CardTitle>
                    {editingAssessment
                      ? `Edit IA Component (${editingAssessment.componentName})`
                      : "Define New IA Component"}
                  </CardTitle>
                  <CardDescription>
                    {editingAssessment
                      ? "Update details for this draft or returned internal assessment."
                      : "Create an internal test, quiz weightage, or lab evaluation component."}
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <FormField
                    label="Class & Subject"
                    htmlFor="ia-alloc"
                    required
                    error={formErrors.subjectAllocationId?.message}
                    className="md:col-span-2"
                  >
                    <Select
                      value={selectedAllocId}
                      disabled={Boolean(editingAssessment)}
                      onValueChange={(val) =>
                        setValue("subjectAllocationId", val, {
                          shouldValidate: true,
                        })
                      }
                    >
                      <SelectTrigger id="ia-alloc">
                        <SelectValue placeholder="Select class & subject" />
                      </SelectTrigger>
                      <SelectContent>
                        {subjectAllocs.map((alloc) => (
                          <SelectItem key={alloc.id} value={alloc.id}>
                            {alloc.className}-{alloc.section} ·{" "}
                            {alloc.subjectName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>

                  <FormField
                    label="Assessment Title"
                    htmlFor="ia-title"
                    required
                    error={formErrors.title?.message}
                    className="md:col-span-2"
                  >
                    <Input
                      id="ia-title"
                      placeholder="e.g., Periodic Test 3 — Triangles & Circles"
                      aria-invalid={Boolean(formErrors.title)}
                      {...register("title")}
                    />
                  </FormField>

                  <FormField
                    label="Component Code"
                    htmlFor="ia-comp"
                    required
                    error={formErrors.componentName?.message}
                  >
                    <Input
                      id="ia-comp"
                      placeholder="IA-2 / Lab Test"
                      aria-invalid={Boolean(formErrors.componentName)}
                      {...register("componentName")}
                    />
                  </FormField>

                  <FormField
                    label="Conducted Date"
                    htmlFor="ia-date"
                    required
                    error={formErrors.conductedDate?.message}
                  >
                    <Input
                      id="ia-date"
                      type="date"
                      aria-invalid={Boolean(formErrors.conductedDate)}
                      {...register("conductedDate")}
                    />
                  </FormField>

                  <FormField
                    label="Max Marks"
                    htmlFor="ia-max"
                    required
                    error={formErrors.maxMarks?.message}
                  >
                    <Input
                      id="ia-max"
                      type="number"
                      aria-invalid={Boolean(formErrors.maxMarks)}
                      {...register("maxMarks", { valueAsNumber: true })}
                    />
                  </FormField>

                  <FormField
                    label="Passing Marks"
                    htmlFor="ia-pass"
                    required
                    error={formErrors.passingMarks?.message}
                  >
                    <Input
                      id="ia-pass"
                      type="number"
                      aria-invalid={Boolean(formErrors.passingMarks)}
                      {...register("passingMarks", { valueAsNumber: true })}
                    />
                  </FormField>

                  <FormField
                    label="Weightage (%)"
                    htmlFor="ia-weight"
                    required
                    error={formErrors.weightagePercent?.message}
                    helperText="Contribution toward final term internal grade."
                  >
                    <Input
                      id="ia-weight"
                      type="number"
                      aria-invalid={Boolean(formErrors.weightagePercent)}
                      {...register("weightagePercent", { valueAsNumber: true })}
                    />
                  </FormField>

                  <FormField label="Mode" htmlFor="ia-mode">
                    <select
                      id="ia-mode"
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs"
                      {...register("mode")}
                    >
                      <option value="OFFLINE">Offline (Classroom / Hall)</option>
                      <option value="ONLINE">Online</option>
                    </select>
                  </FormField>

                  <FormField label="Scheduled Time" htmlFor="ia-time">
                    <Input
                      id="ia-time"
                      placeholder="e.g. 10:00 AM – 11:00 AM"
                      {...register("scheduledTime")}
                    />
                  </FormField>

                  <FormField label="Venue / Hall" htmlFor="ia-venue">
                    <Input
                      id="ia-venue"
                      placeholder="e.g. Room 204 / Exam Hall B"
                      {...register("venue")}
                    />
                  </FormField>

                  <FormField
                    label="Syllabus / Portions"
                    htmlFor="ia-syllabus"
                    className="md:col-span-2"
                  >
                    <Textarea
                      id="ia-syllabus"
                      rows={2}
                      placeholder="Chapters or topics covered in this assessment..."
                      {...register("syllabus")}
                    />
                  </FormField>
                </div>
              </CardContent>
              <CardFooter className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end border-t border-[#E5E9EF] pt-4">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full sm:w-auto"
                  disabled={creatingIA}
                  onClick={() => resetDefineForm()}
                >
                  <RotateCcw className="size-4" />
                  {editingAssessment ? "Cancel Edit" : "Reset"}
                </Button>
                <Button type="submit" disabled={creatingIA} className="w-full sm:w-auto">
                  {creatingIA ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : editingAssessment ? (
                    <Save className="size-4" />
                  ) : (
                    <Plus className="size-4" />
                  )}
                  {creatingIA
                    ? editingAssessment
                      ? "Saving..."
                      : "Creating..."
                    : editingAssessment
                      ? "Save Changes"
                      : "Create IA Component"}
                </Button>
              </CardFooter>
            </form>
          </Card>

          <Card className="lg:col-span-6 py-0 gap-0">
            <CardHeader>
              <div>
                <CardTitle>Configured IA Components</CardTitle>
                <CardDescription>
                  Click any component to jump directly to marks entry.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {assessments.length === 0 ? (
                <EmptyState
                  compact
                  icon={<ClipboardCheck />}
                  title="No IA components configured"
                  description="Use the form to define your first internal assessment component."
                />
              ) : (
                assessments.map((ia) => (
                <div
                  key={ia.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-[#E5E9EF] bg-[#EEF1F5]/30 p-4 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary" className="font-mono text-xs">
                        {ia.componentName}
                      </Badge>
                      <span className="text-[14.5px] font-semibold text-foreground">
                        {ia.title}
                      </span>
                      <StatusBadge
                        status={mapApprovalToStatusBadge(ia.status)}
                      />
                    </div>
                    <p className="text-[13px] text-muted-foreground">
                      {ia.className}-{ia.section} · {ia.subjectName} · Max{" "}
                      {ia.maxMarks} marks (Pass {ia.passingMarks}) · Weightage{" "}
                      {ia.weightagePercent}%
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(ia.status === "draft" || ia.status === "returned") && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => startEditComponent(ia)}
                      >
                        <Pencil className="size-3.5" />
                        Edit
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        handleSelectAssessment(ia.id)
                        setActiveTab("enter")
                      }}
                    >
                      Open Marks
                    </Button>
                  </div>
                </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: Enter Marks */}
        <TabsContent value="enter" className="mt-4 space-y-4">
          <Card className="py-4 rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
            <CardContent className="grid gap-4 px-5 md:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="filter-sec">Filter by Class & Section</Label>
                <Select
                  value={selectedSectionFilter}
                  onValueChange={(val) => {
                    setSelectedSectionFilter(val)
                    const selectedAlloc = subjectAllocs.find(
                      (alloc) => alloc.id === val
                    )
                    const matching =
                      val === "all"
                        ? assessments[0]
                        : selectedAlloc
                          ? assessments.find(
                              (a) =>
                                a.sectionId === selectedAlloc.sectionId &&
                                a.subjectId === selectedAlloc.subjectId
                            )
                          : assessments.find((a) => a.sectionId === val)
                    if (matching) {
                      handleSelectAssessment(matching.id)
                    }
                  }}
                >
                  <SelectTrigger id="filter-sec" className="w-full">
                    <SelectValue placeholder="All classes" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Classes & Subjects</SelectItem>
                    {subjectAllocs.map((alloc) => (
                      <SelectItem
                        key={alloc.id}
                        value={alloc.id}
                      >
                        {alloc.className} - {alloc.section} ({alloc.subjectName}
                        )
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="select-ia">Select Assessment</Label>
                <Select
                  value={selectedAssessmentId}
                  onValueChange={handleSelectAssessment}
                >
                  <SelectTrigger id="select-ia" className="w-full">
                    <SelectValue placeholder="Select IA component" />
                  </SelectTrigger>
                  <SelectContent>
                    {filteredAssessments.map((ia) => (
                      <SelectItem key={ia.id} value={ia.id}>
                        [{ia.componentName}] {ia.title} ({ia.className}-
                        {ia.section})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          {activeAssessment ? (
            <>
              {isLocked && (
                <div
                  role="alert"
                  className="flex items-start gap-3 rounded-xl border border-brand/25 bg-brand/8 p-4 text-[13.5px] text-brand"
                >
                  <Lock className="mt-0.5 size-5 shrink-0" />
                  <div>
                    <p className="font-semibold">
                      Assessment Locked — Read-Only Mode
                    </p>
                    <p className="mt-0.5 text-slate-700">
                      This assessment has been published and locked. Request a correction in the &quot;Correction Requests&quot; tab if marks need revision.
                    </p>
                  </div>
                </div>
              )}

              {activeAssessment.status === "returned" &&
                activeAssessment.correctionNote && (
                  <div
                    role="status"
                    className="flex items-start gap-3 rounded-xl border border-error/30 bg-error/10 p-4 text-[13.5px] text-red-900"
                  >
                    <AlertCircle className="mt-0.5 size-5 shrink-0 text-error" />
                    <div>
                      <p className="font-semibold">
                        Returned for Correction
                      </p>
                      <p className="mt-0.5">{activeAssessment.correctionNote}</p>
                    </div>
                  </div>
                )}

              <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#E5E9EF] pb-4">
                  <div>
                    <CardTitle className="flex flex-wrap items-center gap-2 text-[#202936]">
                      <ClipboardCheck className="size-4 text-[#F5A000]" />
                      {activeAssessment.title}
                      <StatusBadge
                        status={mapApprovalToStatusBadge(
                          activeAssessment.status
                        )}
                      />
                      {activeAssessment.publishedToStudents && (
                        <Badge className="rounded-full bg-emerald-50 text-emerald-700 border-emerald-200 font-bold">Published to Students</Badge>
                      )}
                    </CardTitle>
                    <CardDescription className="text-[#788391]">
                      {activeAssessment.className}-{activeAssessment.section} ·{" "}
                      {activeAssessment.subjectName} · Max Marks:{" "}
                      {activeAssessment.maxMarks} · Passing:{" "}
                      {activeAssessment.passingMarks}
                    </CardDescription>
                  </div>
                </CardHeader>

                <CardContent className="pt-5">
                  <div className="overflow-x-auto rounded-xl border border-[#E5E9EF]">
                    <Table className="min-w-[680px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-24 sticky left-0 bg-white z-10 shadow-xs">Roll No</TableHead>
                          <TableHead>Student Name</TableHead>
                          <TableHead className="w-24">Max Marks</TableHead>
                          <TableHead className="w-48">Marks Obtained</TableHead>
                          <TableHead className="w-24 text-center">
                            Absent
                          </TableHead>
                          <TableHead>Remarks</TableHead>
                          <TableHead className="w-40">Recheck Flag</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {markRows.map((row) => {
                          const rowErr = markErrors[row.studentId]
                          return (
                            <TableRow
                              key={row.studentId}
                              id={`ia-mark-row-${row.studentId}`}
                              className={cn(
                                row.recheckFlagged && "bg-amber-50/40"
                              )}
                            >
                              <TableCell className="font-mono text-[13px] font-semibold sticky left-0 bg-white z-10 shadow-xs">
                                {row.rollNo}
                              </TableCell>
                              <TableCell className="font-medium">
                                {row.studentName}
                              </TableCell>
                              <TableCell className="font-mono text-muted-foreground">
                                {activeAssessment.maxMarks}
                              </TableCell>
                              <TableCell>
                                <div className="space-y-1">
                                  <Input
                                    type="number"
                                    step="0.5"
                                    disabled={isLocked || row.isAbsent}
                                    value={row.isAbsent ? "" : row.obtainedMarks}
                                    placeholder={
                                      row.isAbsent
                                        ? "AB"
                                        : `0 – ${activeAssessment.maxMarks}`
                                    }
                                    aria-invalid={Boolean(rowErr)}
                                    onChange={(e) =>
                                      handleMarkChange(
                                        row.studentId,
                                        e.target.value
                                      )
                                    }
                                    className={cn(
                                      "h-8 w-32 font-mono",
                                      rowErr &&
                                        "border-[#DC2626] focus-visible:border-[#DC2626] focus-visible:ring-[#DC2626]/25"
                                    )}
                                  />
                                  {rowErr && (
                                    <p className="text-[11.5px] font-semibold text-[#DC2626]">
                                      {rowErr}
                                    </p>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="text-center">
                                <Checkbox
                                  disabled={isLocked}
                                  checked={row.isAbsent}
                                  onCheckedChange={(checked) =>
                                    handleAbsentToggle(
                                      row.studentId,
                                      checked === true
                                    )
                                  }
                                  aria-label={`Mark ${row.studentName} absent`}
                                />
                              </TableCell>
                              <TableCell>
                                <Input
                                  disabled={isLocked}
                                  value={row.remarks}
                                  onChange={(e) =>
                                    setMarkRows((prev) =>
                                      prev.map((r) =>
                                        r.studentId === row.studentId
                                          ? { ...r, remarks: e.target.value }
                                          : r
                                      )
                                    )
                                  }
                                  placeholder="Optional remark..."
                                  className="h-8"
                                />
                              </TableCell>
                              <TableCell>
                                <div className="space-y-1">
                                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#202936]">
                                    <Checkbox
                                      disabled={isLocked}
                                      checked={row.recheckFlagged}
                                      onCheckedChange={(checked) =>
                                        setMarkRows((prev) =>
                                          prev.map((r) =>
                                            r.studentId === row.studentId
                                              ? {
                                                  ...r,
                                                  recheckFlagged: checked === true,
                                                  recheckReason:
                                                    checked === true ? r.recheckReason : "",
                                                }
                                              : r
                                          )
                                        )
                                      }
                                      aria-label={`Flag ${row.studentName} for recheck`}
                                    />
                                    <span
                                      className={cn(
                                        row.recheckFlagged
                                          ? "font-semibold text-amber-700"
                                          : "text-[#788391]"
                                      )}
                                    >
                                      {row.recheckFlagged ? "Flagged" : "Flag"}
                                    </span>
                                  </label>
                                  {row.recheckFlagged && (
                                    <Input
                                      disabled={isLocked}
                                      value={row.recheckReason}
                                      onChange={(e) =>
                                        setMarkRows((prev) =>
                                          prev.map((r) =>
                                            r.studentId === row.studentId
                                              ? { ...r, recheckReason: e.target.value }
                                              : r
                                          )
                                        )
                                      }
                                      placeholder="Recheck note..."
                                      className="h-7 text-xs"
                                    />
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
                {!isLocked && (
                  <CardFooter className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 border-t border-[#E5E9EF] pt-4">
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full sm:w-auto rounded-xl border-[#E5E9EF] text-[#202936] hover:bg-[#EEF1F5]"
                      disabled={isBusyMarks}
                      onClick={() => void handleSaveMarks("draft", false)}
                    >
                      {savingAction === "draft" ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Save className="size-4" />
                      )}
                      {savingAction === "draft" ? "Saving Draft..." : "Save Draft"}
                    </Button>
                    <Button
                      type="button"
                      className="w-full sm:w-auto rounded-xl bg-[#F5A000] text-[#123B5A] font-bold hover:bg-[#E09200]"
                      disabled={isBusyMarks}
                      onClick={() => void handlePublishToStudents()}
                    >
                      {savingAction === "publish" ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Globe className="size-4" />
                      )}
                      {savingAction === "publish"
                        ? "Publishing..."
                        : activeAssessment.status === "approved" ||
                            activeAssessment.publishedToStudents
                          ? "Update Published Marks"
                          : "Publish to Students"}
                    </Button>
                  </CardFooter>
                )}
              </Card>
            </>
          ) : (
            <EmptyState
              compact
              icon={<ClipboardCheck />}
              title="No assessment selected"
              description="Select or create an IA component to begin entering marks."
              actionLabel="Define IA Component"
              onAction={() => setActiveTab("define")}
            />
          )}
        </TabsContent>

        {/* Tab 3: Recheck & Corrections */}
        <TabsContent value="corrections" className="mt-4 space-y-4">
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
              <CardHeader className="flex-col items-stretch gap-1 border-b border-[#E5E9EF] pb-4">
                <CardTitle className="text-[#202936]">
                  Student Marks Flagged for Recheck ({flaggedStudentItems.length})
                </CardTitle>
                <CardDescription className="text-[#788391]">
                  Students you flagged in Enter Marks for verification. Click a student to edit their mark directly.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 pt-5">
                {flaggedStudentItems.length === 0 ? (
                  <EmptyState
                    compact
                    title="No student marks flagged for recheck"
                    description="Tick 'Recheck Flag' on any student row in Enter Marks to track rechecks here."
                  />
                ) : (
                  flaggedStudentItems.map(({ ia, mark }) => (
                    <div
                      key={`${ia.id}-${mark.studentId}`}
                      className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/40 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[14px] font-bold text-[#202936]">
                            {mark.studentName}
                          </span>
                          <Badge variant="outline" className="font-mono text-[11px]">
                            {mark.rollNo}
                          </Badge>
                          <Badge className="rounded-full bg-amber-100 text-amber-800 border-amber-200 font-bold">
                            {mark.isAbsent
                              ? "Absent"
                              : `${mark.obtainedMarks ?? "—"}/${ia.maxMarks}`}
                          </Badge>
                        </div>
                        <p className="text-[12.5px] font-medium text-[#123B5A]">
                          [{ia.componentName}] {ia.title} · {ia.className}-{ia.section} ({ia.subjectName})
                        </p>
                        <p className="text-xs text-[#64748B]">
                          Recheck note: {mark.recheckReason?.trim() || "Flagged for teacher mark verification"}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        className="shrink-0 rounded-xl bg-[#F5A000] text-[#123B5A] font-bold hover:bg-[#E09200]"
                        onClick={() => jumpToStudentMark(ia.id, mark.studentId)}
                      >
                        Edit &amp; Recheck Mark
                      </Button>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
              <CardHeader className="flex-col items-stretch gap-1 border-b border-[#E5E9EF] pb-4">
                <CardTitle className="text-[#202936]">
                  Published Assessments — Direct Recheck &amp; Edit
                </CardTitle>
                <CardDescription className="text-[#788391]">
                  Open any published IA marksheet directly to revise marks or flag specific students without HoD approval.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 pt-5">
                {editablePublishedAssessments.length === 0 ? (
                  <EmptyState
                    compact
                    title="No published IA marksheets yet"
                    description="Published IA components will appear here for quick direct edits and recheck tracking."
                  />
                ) : (
                  editablePublishedAssessments.map((ia) => {
                    const flaggedForIA = ia.marks.filter((m) => m.recheckFlagged)
                    const isHardLocked = ia.status === "locked"
                    return (
                      <div
                        key={ia.id}
                        className="flex flex-col gap-3 rounded-xl border border-[#E5E9EF] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-[14px] font-semibold text-foreground">
                              {ia.title}
                            </p>
                            {flaggedForIA.length > 0 && (
                              <Badge className="rounded-full bg-amber-100 text-amber-800 border-amber-200 text-[11px] font-bold">
                                {flaggedForIA.length} Recheck
                              </Badge>
                            )}
                          </div>
                          <p className="text-[12.5px] text-muted-foreground">
                            {ia.className}-{ia.section} · {ia.componentName} · {ia.subjectName}
                          </p>
                          {flaggedForIA.length > 0 && (
                            <p className="text-[11.5px] font-medium text-amber-800">
                              Students: {flaggedForIA.map((m) => `${m.studentName} (${m.rollNo})`).join(", ")}
                            </p>
                          )}
                        </div>
                        {isHardLocked ? (
                          <Badge variant="outline" className="rounded-full text-[11px] font-semibold text-[#788391]">
                            <Lock className="mr-1 size-3" />
                            Locked
                          </Badge>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="w-full sm:w-auto rounded-xl border-[#E5E9EF] text-[#123B5A] hover:bg-[#EEF1F5]"
                            onClick={() => jumpToStudentMark(ia.id, flaggedForIA[0]?.studentId)}
                          >
                            <Pencil className="size-3.5" />
                            Edit / Flag Marks
                          </Button>
                        )}
                      </div>
                    )
                  })
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>

      {/* Request Correction Modal */}
      <Dialog
        open={Boolean(correctionTarget)}
        onOpenChange={(open) => {
          if (!open) setCorrectionTarget(null)
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto w-[calc(100vw-2rem)] sm:max-w-md">
          <form onSubmit={(e) => void handleRequestCorrection(e)}>
            <DialogHeader>
              <DialogTitle>Request Marks Correction</DialogTitle>
              <DialogDescription>
                {correctionTarget?.title} ({correctionTarget?.className}-
                {correctionTarget?.section})
              </DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <Label htmlFor="corr-note">Reason for correction</Label>
              <Textarea
                id="corr-note"
                rows={3}
                className="mt-1.5"
                value={correctionNote}
                onChange={(e) => setCorrectionNote(e.target.value)}
                placeholder="Specify student roll no(s) and verification reason..."
              />
            </div>
            <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={requestingCorrection}
                onClick={() => setCorrectionTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={requestingCorrection} className="w-full sm:w-auto">
                {requestingCorrection ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Submitting...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="size-4" />
                    Submit Correction Request
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <TeacherActivityLog events={activity} title="IA Workflow Activity" />
    </div>
  )
}

