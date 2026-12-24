"use client"

import * as React from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { useFieldArray, useForm, useWatch } from "react-hook-form"
import { z } from "zod"
import {
  CheckCircle2,
  Clock,
  FileCheck2,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Send,
  Trash2,
} from "lucide-react"
import { toast } from "sonner"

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
  getQuizzesPageData,
  getQuizSubmissions,
} from "@/lib/services/teacher.service"
import {
  createQuizAction,
  evaluateQuizSubmissionAction,
  updateQuizAction,
  updateQuizStatusAction,
} from "@/lib/services/teacher-actions"
import { unwrapTeacherAction } from "@/lib/services/teacher-action-client"
import type {
  Quiz,
  QuizSubmission,
  SubjectAllocation,
} from "@/types/teacher"
import { useTeacherRole } from "../teacher-role-context"

const getDefaultQuizSchedule = () => {
  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  const yyyy = tomorrow.getFullYear()
  const mm = String(tomorrow.getMonth() + 1).padStart(2, "0")
  const dd = String(tomorrow.getDate()).padStart(2, "0")
  return {
    scheduledAt: `${yyyy}-${mm}-${dd}T09:00`,
    closesAt: `${yyyy}-${mm}-${dd}T18:00`,
  }
}

const quizQuestionSchema = z
  .object({
    prompt: z.string().min(4, "Question prompt must be at least 4 characters"),
    questionType: z.enum(["mcq", "short_answer"]),
    optionA: z.string().optional(),
    optionB: z.string().optional(),
    optionC: z.string().optional(),
    optionD: z.string().optional(),
    correctAnswer: z.string().min(1, "Correct answer / key is required"),
    marks: z
      .number({ error: "Marks required" })
      .min(1, "Min 1 mark")
      .max(50, "Max 50 marks"),
  })
  .superRefine((q, ctx) => {
    if (q.questionType === "mcq") {
      if (
        !q.optionA?.trim() ||
        !q.optionB?.trim() ||
        !q.optionC?.trim() ||
        !q.optionD?.trim()
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["optionA"],
          message: "All 4 MCQ options (A–D) are required",
        })
      }
    }
  })

const createQuizSchema = z
  .object({
    subjectAllocationId: z.string().min(1, "Select class & subject"),
    title: z.string().min(3, "Quiz title must be at least 3 characters"),
    description: z.string().optional(),
    scheduledAt: z
      .string()
      .min(1, "Start date-time is required"),
    closesAt: z.string().min(1, "End date-time is required"),
    durationMinutes: z
      .number({ error: "Enter duration" })
      .min(5, "Min 5 minutes")
      .max(180, "Max 180 minutes"),
    questions: z
      .array(quizQuestionSchema)
      .min(1, "Add at least one question to the quiz"),
  })
  .refine((data) => data.closesAt > data.scheduledAt, {
    message: "End date-time must be after start date-time",
    path: ["closesAt"],
  })

type CreateQuizValues = z.infer<typeof createQuizSchema>

export type QuizzesInitialData = Awaited<ReturnType<typeof getQuizzesPageData>>

export function TeacherQuizzesClient({
  initialData = null,
}: {
  initialData?: QuizzesInitialData | null
}) {
  const { academicYear, slug } = useTeacherRole()

  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)
  const [quizzes, setQuizzes] = React.useState<Quiz[]>(
    initialData?.quizzes ?? []
  )
  const [subjectAllocs, setSubjectAllocs] = React.useState<SubjectAllocation[]>(
    initialData?.subjectAllocs ?? []
  )
  const [activity, setActivity] = React.useState(initialData?.activity ?? [])
  const [activeTab, setActiveTab] = React.useState("list")
  const [editingQuiz, setEditingQuiz] = React.useState<Quiz | null>(null)

  // Quiz Results tab state
  const [selectedQuizId, setSelectedQuizId] = React.useState(
    initialData?.firstQuizId ?? ""
  )
  const [submissions, setSubmissions] = React.useState<QuizSubmission[]>(
    initialData?.firstSubmissions ?? []
  )
  const [loadingResults, setLoadingResults] = React.useState(false)

  // Manual Evaluation dialog state
  const [evaluatingSub, setEvaluatingSub] =
    React.useState<QuizSubmission | null>(null)
  const [evalScore, setEvalScore] = React.useState("")
  const [evalFeedback, setEvalFeedback] = React.useState("")
  const [savingEval, setSavingEval] = React.useState(false)
  const [togglingQuizId, setTogglingQuizId] = React.useState<string | null>(null)
  const [submitMode, setSubmitMode] = React.useState<null | "draft" | "published">(
    null
  )
  const isBusySubmit = submitMode !== null

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError: setFormError,
    reset,
    formState: { errors: formErrors, isSubmitting },
  } = useForm<CreateQuizValues>({
    resolver: zodResolver(createQuizSchema),
    defaultValues: {
      subjectAllocationId: initialData?.subjectAllocs?.[0]?.id ?? "",
      title: "",
      description: "",
      ...getDefaultQuizSchedule(),
      durationMinutes: 20,
      questions: [
        {
          prompt: "",
          questionType: "mcq",
          optionA: "",
          optionB: "",
          optionC: "",
          optionD: "",
          correctAnswer: "Option A",
          marks: 2,
        },
      ],
    },
  })

  const { fields, append, remove } = useFieldArray({
    control,
    name: "questions",
  })

  const watchedQuestions = useWatch({ control, name: "questions" }) ?? []
  const selectedAllocId = useWatch({ control, name: "subjectAllocationId" })
  const computedTotalMarks = watchedQuestions.reduce(
    (sum, q) => sum + (Number.isFinite(q.marks) ? Number(q.marks) : 0),
    0
  )

  const fetchInitial = React.useCallback(async () => {
    const {
      quizzes: quizList,
      subjectAllocs: allocs,
      firstQuizId,
      firstSubmissions: firstSubs,
      activity: events,
    } = await getQuizzesPageData(slug)
    return { quizList, allocs, firstQuizId, firstSubs, events }
  }, [slug])

  const retryLoad = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const { quizList, allocs, firstQuizId, firstSubs, events } = await fetchInitial()
      setQuizzes(quizList)
      setSubjectAllocs(allocs)
      setActivity(events)
      if (allocs[0]) setValue("subjectAllocationId", allocs[0].id)
      setSelectedQuizId(firstQuizId)
      setSubmissions(firstSubs)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load quizzes.")
    } finally {
      setLoading(false)
    }
  }, [fetchInitial, setValue])

  React.useEffect(() => {
    if (initialData) return
    let active = true
    fetchInitial()
      .then(({ quizList, allocs, firstQuizId, firstSubs, events }) => {
        if (!active) return
        setQuizzes(quizList)
        setSubjectAllocs(allocs)
        setActivity(events)
        if (allocs[0]) setValue("subjectAllocationId", allocs[0].id)
        setSelectedQuizId(firstQuizId)
        setSubmissions(firstSubs)
        setError(null)
      })
      .catch((err) => {
        if (!active) return
        setError(
          err instanceof Error ? err.message : "Failed to load quizzes."
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [fetchInitial, setValue, initialData])

  const handleSelectResultQuiz = async (quizId: string) => {
    setSelectedQuizId(quizId)
    setActiveTab("results")
    setLoadingResults(true)
    try {
      const subs = await getQuizSubmissions(quizId)
      setSubmissions(subs)
    } catch {
      toast.error("Failed to fetch quiz attempts.")
    } finally {
      setLoadingResults(false)
    }
  }

  const handleToggleStatus = async (quiz: Quiz) => {
    if (togglingQuizId === quiz.id) return
    const nextStatus = quiz.status === "published" ? "closed" : "published"
    setTogglingQuizId(quiz.id)
    // Optimistically update UI immediately so click feels instant
    setQuizzes((prev) =>
      prev.map((q) => (q.id === quiz.id ? { ...q, status: nextStatus } : q))
    )
    try {
      const updated = unwrapTeacherAction(
        await updateQuizStatusAction(quiz.id, nextStatus)
      )
      setQuizzes((prev) =>
        prev.map((q) => (q.id === updated.id ? updated : q))
      )
      void fetchInitial().then(({ events }) => setActivity(events)).catch(() => {})
      toast.success(
        nextStatus === "published"
          ? `Quiz "${updated.title}" published to students`
          : `Quiz "${updated.title}" closed`
      )
    } catch (err) {
      // Revert on failure
      setQuizzes((prev) =>
        prev.map((q) => (q.id === quiz.id ? { ...q, status: quiz.status } : q))
      )
      toast.error(
        err instanceof Error ? err.message : "Could not update quiz status."
      )
    } finally {
      setTogglingQuizId(null)
    }
  }

  const resetQuizForm = (allocId?: string) => {
    setEditingQuiz(null)
    reset({
      subjectAllocationId: allocId ?? subjectAllocs[0]?.id ?? "",
      title: "",
      description: "",
      ...getDefaultQuizSchedule(),
      durationMinutes: 20,
      questions: [
        {
          prompt: "",
          questionType: "mcq",
          optionA: "",
          optionB: "",
          optionC: "",
          optionD: "",
          correctAnswer: "Option A",
          marks: 2,
        },
      ],
    })
  }

  const startNewQuiz = () => {
    resetQuizForm()
    setActiveTab("create")
  }

  const startEditQuiz = (quiz: Quiz) => {
    const matchedAlloc =
      subjectAllocs.find(
        (s) => s.sectionId === quiz.sectionId && s.subjectId === quiz.subjectId
      ) ?? subjectAllocs[0]
    setEditingQuiz(quiz)
    reset({
      subjectAllocationId: matchedAlloc?.id ?? "",
      title: quiz.title,
      description: quiz.description ?? "",
      scheduledAt: quiz.scheduledAt.slice(0, 16),
      closesAt: quiz.closesAt.slice(0, 16),
      durationMinutes: quiz.durationMinutes,
      questions:
        quiz.questions.length > 0
          ? quiz.questions.map((q) => {
              const ca = q.correctAnswer
              const normalizedMcq =
                ca === "A" || ca === "Option A"
                  ? "Option A"
                  : ca === "B" || ca === "Option B"
                    ? "Option B"
                    : ca === "C" || ca === "Option C"
                      ? "Option C"
                      : "Option D"
              const mappedType: "mcq" | "short_answer" =
                q.questionType === "mcq" ? "mcq" : "short_answer"
              return {
                prompt: q.prompt,
                questionType: mappedType,
                optionA: q.options?.[0] ?? "",
                optionB: q.options?.[1] ?? "",
                optionC: q.options?.[2] ?? "",
                optionD: q.options?.[3] ?? "",
                correctAnswer:
                  mappedType === "mcq" ? normalizedMcq : q.correctAnswer,
                marks: q.marks,
              }
            })
          : [
              {
                prompt: "",
                questionType: "mcq",
                optionA: "",
                optionB: "",
                optionC: "",
                optionD: "",
                correctAnswer: "Option A",
                marks: 2,
              },
            ],
    })
    setActiveTab("create")
  }

  const onCreateQuiz = async (
    values: CreateQuizValues,
    targetStatus: "draft" | "published" = "published"
  ) => {
    const alloc = subjectAllocs.find((s) => s.id === values.subjectAllocationId)
    if (!alloc || isBusySubmit) return

    if (!editingQuiz) {
      const today = new Date().toISOString().slice(0, 10)
      if (values.scheduledAt.slice(0, 10) < today) {
        setFormError("scheduledAt", {
          type: "manual",
          message: "Scheduled start date cannot be in the past",
        })
        return
      }
    }

    const mappedQuestions = values.questions.map((q, idx) => {
      if (q.questionType === "mcq") {
        const options = [
          q.optionA?.trim() ?? "",
          q.optionB?.trim() ?? "",
          q.optionC?.trim() ?? "",
          q.optionD?.trim() ?? "",
        ]
        const resolvedCorrect =
          q.correctAnswer === "Option A"
            ? "A"
            : q.correctAnswer === "Option B"
              ? "B"
              : q.correctAnswer === "Option C"
                ? "C"
                : q.correctAnswer === "Option D"
                  ? "D"
                  : q.correctAnswer
        return {
          questionNumber: idx + 1,
          prompt: q.prompt.trim(),
          questionType: "mcq" as const,
          options,
          correctAnswer: resolvedCorrect,
          marks: q.marks,
        }
      }
      return {
        questionNumber: idx + 1,
        prompt: q.prompt.trim(),
        questionType: "short_answer" as const,
        correctAnswer: q.correctAnswer.trim(),
        marks: q.marks,
      }
    })

    setSubmitMode(targetStatus)
    try {
      if (editingQuiz) {
        const updated = unwrapTeacherAction(
          await updateQuizAction(editingQuiz.id, {
            title: values.title.trim(),
            description: values.description?.trim() || undefined,
            durationMinutes: values.durationMinutes,
            scheduledAt: values.scheduledAt,
            closesAt: values.closesAt,
            status: targetStatus,
            questions: mappedQuestions,
          })
        )
        setQuizzes((prev) =>
          prev.map((q) => (q.id === updated.id ? updated : q))
        )
        void fetchInitial().then(({ events }) => setActivity(events)).catch(() => {})
        resetQuizForm(alloc.id)
        toast.success(
          targetStatus === "draft"
            ? `Quiz "${updated.title}" saved as draft (${updated.totalMarks} marks)`
            : `Quiz "${updated.title}" updated & published (${updated.totalMarks} marks)`
        )
        setActiveTab("list")
        return
      }

      const created = unwrapTeacherAction(
        await createQuizAction({
          classId: alloc.classId,
          className: alloc.className,
          sectionId: alloc.sectionId,
          section: alloc.section,
          subjectId: alloc.subjectId,
          subjectName: alloc.subjectName,
          title: values.title.trim(),
          description: values.description?.trim() || undefined,
          durationMinutes: values.durationMinutes,
          scheduledAt: values.scheduledAt,
          closesAt: values.closesAt,
          status: targetStatus,
          questions: mappedQuestions,
        })
      )

      setQuizzes((prev) => [created, ...prev])
      void fetchInitial().then(({ events }) => setActivity(events)).catch(() => {})
      resetQuizForm(alloc.id)
      toast.success(
        targetStatus === "draft"
          ? `Quiz "${created.title}" saved as draft (${created.totalMarks} marks)`
          : `Quiz "${created.title}" published (${created.totalMarks} marks)`
      )
      setActiveTab("list")
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : editingQuiz
            ? "Failed to update quiz."
            : "Failed to create quiz."
      )
    } finally {
      setSubmitMode(null)
    }
  }

  const handleSaveEvaluation = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!evaluatingSub) return
    const parsed = Number(evalScore)
    if (
      evalScore.trim() === "" ||
      Number.isNaN(parsed) ||
      parsed < 0 ||
      parsed > evaluatingSub.totalMarks
    ) {
      toast.error(`Score must be between 0 and ${evaluatingSub.totalMarks}`)
      return
    }

    setSavingEval(true)
    try {
      const updated = unwrapTeacherAction(
        await evaluateQuizSubmissionAction(
          evaluatingSub.id,
          parsed,
          evalFeedback.trim() || undefined
        )
      )
      setSubmissions((prev) =>
        prev.map((s) => (s.id === updated.id ? updated : s))
      )
      void fetchInitial().then(({ events }) => setActivity(events)).catch(() => {})
      setEvaluatingSub(null)
      toast.success(`Updated score for ${updated.studentName}`)
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not save evaluation."
      )
    } finally {
      setSavingEval(false)
    }
  }

  if (loading) {
    return (
      <LoadingState
        title="Loading Quiz Management"
        description="Fetching quizzes, question banks, and student attempts..."
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Unable to load quizzes"
        description={error}
        onRetry={() => void retryLoad()}
      />
    )
  }

  const activeResultQuiz = quizzes.find((q) => q.id === selectedQuizId)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quiz Management"
        subtitle={`Build formative MCQ & short-answer quizzes, schedule timed windows, and review scores · AY ${academicYear}`}
        action={
          <Button type="button" className="w-full sm:w-auto" onClick={startNewQuiz}>
            <Plus className="size-4" />
            Create Quiz
          </Button>
        }
      />

      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <TabsList>
          <TabsTrigger value="list" icon={<ListChecks />} count={quizzes.length}>
            All Quizzes
          </TabsTrigger>
          <TabsTrigger value="create" icon={editingQuiz ? <Pencil /> : <Plus />}>
            {editingQuiz ? "Edit Quiz" : "Create Quiz Wizard"}
          </TabsTrigger>
          <TabsTrigger value="results" icon={<FileCheck2 />}>
            Quiz Results
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Quizzes List */}
        <TabsContent value="list" className="mt-4">
          {quizzes.length === 0 ? (
            <EmptyState
              icon={<ListChecks />}
              title="No quizzes created yet"
              description="Use the Create Quiz Wizard to build your first quiz."
              actionLabel="Create Quiz"
              onAction={() => setActiveTab("create")}
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {quizzes.map((quiz) => (
                <Card key={quiz.id} className="flex min-w-0 flex-col justify-between py-0 gap-0">
                  <CardHeader className="flex-col items-stretch gap-2">
                    <div className="flex w-full items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="brand">
                            {quiz.className}-{quiz.section}
                          </Badge>
                          <Badge variant="neutral">{quiz.subjectName}</Badge>
                        </div>
                        <CardTitle className="pt-1 break-words">{quiz.title}</CardTitle>
                      </div>
                      <StatusBadge
                        status={
                          quiz.status === "published"
                            ? "Published"
                            : quiz.status === "closed"
                              ? "Locked"
                              : "Draft"
                        }
                      />
                    </div>
                    {quiz.description && (
                      <CardDescription className="break-words">{quiz.description}</CardDescription>
                    )}
                  </CardHeader>

                  <CardContent className="space-y-3 text-[13px] text-muted-foreground">
                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-muted/60 p-3 text-center">
                      <div>
                        <p className="text-[11.5px] font-medium text-muted-foreground">Duration</p>
                        <p className="font-bold text-foreground">
                          {quiz.durationMinutes} min
                        </p>
                      </div>
                      <div>
                        <p className="text-[11.5px] font-medium text-muted-foreground">Total Marks</p>
                        <p className="font-bold text-foreground">
                          {quiz.totalMarks}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11.5px] font-medium text-muted-foreground">Attempts</p>
                        <p className="font-bold text-primary">
                          {quiz.attemptCount}/{quiz.totalStudents}
                        </p>
                      </div>
                    </div>

                    <p className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                      <Clock className="size-3.5 text-primary" />
                      Window: {quiz.scheduledAt.slice(0, 16).replace("T", " ")}{" "}
                      → {quiz.closesAt.slice(0, 16).replace("T", " ")}
                    </p>
                  </CardContent>

                  <CardFooter className="flex flex-wrap gap-2">
                    {quiz.status !== "closed" && quiz.attemptCount === 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => startEditQuiz(quiz)}
                      >
                        <Pencil className="size-4" />
                        Edit
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      className="flex-1"
                      disabled={togglingQuizId === quiz.id}
                      onClick={() => void handleToggleStatus(quiz)}
                    >
                      {togglingQuizId === quiz.id ? (
                        <>
                          <Loader2 className="size-4 animate-spin" />
                          Updating...
                        </>
                      ) : quiz.status === "published" ? (
                        "Close Quiz"
                      ) : (
                        "Publish"
                      )}
                    </Button>
                    <Button
                      type="button"
                      className="flex-1"
                      onClick={() => void handleSelectResultQuiz(quiz.id)}
                    >
                      <ListChecks className="size-4" />
                      View Results
                    </Button>
                  </CardFooter>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Tab 2: Create Quiz Wizard */}
        <TabsContent value="create" className="mt-4">
          <form onSubmit={handleSubmit((vals) => onCreateQuiz(vals, "published"))} className="space-y-6" noValidate>
            <Card className="py-0 gap-0">
              <CardHeader>
                <div>
                  <CardTitle>Step 1: Quiz Metadata &amp; Schedule</CardTitle>
                  <CardDescription>
                    Configure target class, timing window, and duration.
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label="Class & Subject"
                  htmlFor="qz-alloc"
                  required
                  error={formErrors.subjectAllocationId?.message}
                >
                  <Select
                    disabled={Boolean(editingQuiz)}
                    value={selectedAllocId}
                    onValueChange={(val) =>
                      setValue("subjectAllocationId", val, {
                        shouldValidate: true,
                      })
                    }
                  >
                    <SelectTrigger id="qz-alloc">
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
                  label="Quiz Title"
                  htmlFor="qz-title"
                  required
                  error={formErrors.title?.message}
                >
                  <Input
                    id="qz-title"
                    placeholder="e.g., Arithmetic Progressions Quick Check"
                    aria-invalid={Boolean(formErrors.title)}
                    {...register("title")}
                  />
                </FormField>

                <FormField
                  label="Instructions (Optional)"
                  htmlFor="qz-desc"
                  className="sm:col-span-2"
                >
                  <Input
                    id="qz-desc"
                    placeholder="Single attempt only; calculators not permitted."
                    {...register("description")}
                  />
                </FormField>

                <FormField
                  label="Start Date & Time"
                  htmlFor="qz-start"
                  required
                  error={formErrors.scheduledAt?.message}
                >
                  <Input
                    id="qz-start"
                    type="datetime-local"
                    aria-invalid={Boolean(formErrors.scheduledAt)}
                    {...register("scheduledAt")}
                  />
                </FormField>

                <FormField
                  label="End Date & Time"
                  htmlFor="qz-end"
                  required
                  error={formErrors.closesAt?.message}
                >
                  <Input
                    id="qz-end"
                    type="datetime-local"
                    aria-invalid={Boolean(formErrors.closesAt)}
                    {...register("closesAt")}
                  />
                </FormField>

                <FormField
                  label="Duration (Minutes)"
                  htmlFor="qz-dur"
                  required
                  error={formErrors.durationMinutes?.message}
                >
                  <Input
                    id="qz-dur"
                    type="number"
                    aria-invalid={Boolean(formErrors.durationMinutes)}
                    {...register("durationMinutes", { valueAsNumber: true })}
                  />
                </FormField>

                <div className="space-y-1.5">
                  <Label>Total Marks (Auto-calculated)</Label>
                  <div className="flex h-10 items-center justify-between rounded-xl border border-border bg-muted/50 px-3.5 text-sm font-semibold text-foreground">
                    <span>{fields.length} Question(s)</span>
                    <span className="text-primary">
                      {computedTotalMarks} Marks
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Step 2: Question Builder */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle>Step 2: Question Builder</CardTitle>
                  <CardDescription>
                    Add MCQ or Short Answer questions with correct answer keys and marks.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    append({
                      prompt: "",
                      questionType: "mcq",
                      optionA: "",
                      optionB: "",
                      optionC: "",
                      optionD: "",
                      correctAnswer: "Option A",
                      marks: 2,
                    })
                  }
                >
                  <Plus className="size-4" />
                  Add Question
                </Button>
              </CardHeader>

              <CardContent className="space-y-4">
                {fields.map((field, index) => {
                  const qType = watchedQuestions[index]?.questionType ?? "mcq"
                  const qErrors = formErrors.questions?.[index]
                  return (
                    <div
                      key={field.id}
                      className="space-y-4 rounded-xl border bg-background/50 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Badge variant="brand">Question {index + 1}</Badge>
                        <div className="flex items-center gap-2">
                          <Select
                            value={qType}
                            onValueChange={(val) => {
                              const nextType = val as "mcq" | "short_answer"
                              setValue(
                                `questions.${index}.questionType`,
                                nextType
                              )
                              setValue(
                                `questions.${index}.correctAnswer`,
                                nextType === "mcq" ? "Option A" : ""
                              )
                            }}
                          >
                            <SelectTrigger size="sm" className="w-40 bg-card">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="mcq">Multiple Choice</SelectItem>
                              <SelectItem value="short_answer">
                                Short Answer
                              </SelectItem>
                            </SelectContent>
                          </Select>

                          {fields.length > 1 && (
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              onClick={() => remove(index)}
                              aria-label={`Remove question ${index + 1}`}
                            >
                              <Trash2 className="size-4 text-error" />
                            </Button>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label>Question Prompt</Label>
                        <Textarea
                          rows={2}
                          placeholder="Enter the question statement..."
                          {...register(`questions.${index}.prompt`)}
                        />
                        {qErrors?.prompt && (
                          <p className="text-xs font-medium text-error">
                            {qErrors.prompt.message}
                          </p>
                        )}
                      </div>

                      {qType === "mcq" ? (
                        <div className="space-y-3">
                          <div className="grid gap-3 sm:grid-cols-2">
                            <Input
                              placeholder="Option A"
                              {...register(`questions.${index}.optionA`)}
                            />
                            <Input
                              placeholder="Option B"
                              {...register(`questions.${index}.optionB`)}
                            />
                            <Input
                              placeholder="Option C"
                              {...register(`questions.${index}.optionC`)}
                            />
                            <Input
                              placeholder="Option D"
                              {...register(`questions.${index}.optionD`)}
                            />
                          </div>
                          {qErrors?.optionA && (
                            <p className="text-xs font-medium text-error">
                              {qErrors.optionA.message}
                            </p>
                          )}
                        </div>
                      ) : null}

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label>Correct Answer</Label>
                          {qType === "mcq" ? (
                            <Select
                              value={
                                watchedQuestions[index]?.correctAnswer ??
                                "Option A"
                              }
                              onValueChange={(val) =>
                                setValue(
                                  `questions.${index}.correctAnswer`,
                                  val,
                                  { shouldValidate: true }
                                )
                              }
                            >
                              <SelectTrigger className="w-full bg-card">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Option A">Option A</SelectItem>
                                <SelectItem value="Option B">Option B</SelectItem>
                                <SelectItem value="Option C">Option C</SelectItem>
                                <SelectItem value="Option D">Option D</SelectItem>
                              </SelectContent>
                            </Select>
                          ) : (
                            <Input
                              placeholder="Expected short answer / key"
                              {...register(`questions.${index}.correctAnswer`)}
                            />
                          )}
                          {qErrors?.correctAnswer && (
                            <p className="text-xs font-medium text-error">
                              {qErrors.correctAnswer.message}
                            </p>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <Label>Marks</Label>
                          <Input
                            type="number"
                            {...register(`questions.${index}.marks`, {
                              valueAsNumber: true,
                            })}
                          />
                          {qErrors?.marks && (
                            <p className="text-xs font-medium text-error">
                              {qErrors.marks.message}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </CardContent>

              <CardFooter className="flex-col-reverse sm:flex-row sm:justify-end gap-2 border-t pt-4">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full sm:w-auto"
                  onClick={() => {
                    resetQuizForm()
                    setActiveTab("list")
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full sm:w-auto"
                  disabled={isBusySubmit}
                  onClick={() => resetQuizForm()}
                >
                  <RotateCcw className="size-4" />
                  Reset
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isBusySubmit}
                  className="w-full sm:w-auto"
                  onClick={() => void handleSubmit((vals) => onCreateQuiz(vals, "draft"))()}
                >
                  {submitMode === "draft" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Save className="size-4" />
                  )}
                  {submitMode === "draft" ? "Saving Draft..." : "Save Draft"}
                </Button>
                <Button
                  type="submit"
                  disabled={isBusySubmit}
                  className="w-full sm:w-auto"
                >
                  {submitMode === "published" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Send className="size-4" />
                  )}
                  {submitMode === "published"
                    ? "Publishing..."
                    : editingQuiz
                      ? "Save & Publish Quiz"
                      : "Publish Quiz"}
                </Button>
              </CardFooter>
            </Card>
          </form>
        </TabsContent>

        {/* Tab 3: Quiz Results */}
        <TabsContent value="results" className="mt-4 space-y-4">
          <Card className="py-4">
            <CardContent className="flex flex-col sm:flex-row flex-wrap items-start sm:items-center justify-between gap-3 px-5">
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 w-full sm:w-auto">
                <Label htmlFor="res-quiz" className="whitespace-nowrap">Select Quiz:</Label>
                <Select
                  value={selectedQuizId}
                  onValueChange={(val) => void handleSelectResultQuiz(val)}
                >
                  <SelectTrigger id="res-quiz" className="w-full sm:w-80">
                    <SelectValue placeholder="Choose quiz" />
                  </SelectTrigger>
                  <SelectContent>
                    {quizzes.map((q) => (
                      <SelectItem key={q.id} value={q.id}>
                        {q.title} ({q.className}-{q.section})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {activeResultQuiz && (
                <Badge variant="secondary" className="w-fit">
                  {submissions.length} of {activeResultQuiz.totalStudents}{" "}
                  Attempts · Total {activeResultQuiz.totalMarks} Marks
                </Badge>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-col items-stretch gap-1">
              <CardTitle className="flex items-center gap-2">
                <FileCheck2 className="size-4 text-primary" />
                Student Quiz Attempts & Scores
              </CardTitle>
              <CardDescription>
                Auto-graded MCQ scores with manual evaluation overrides for short-answer or partial credit.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {loadingResults ? (
                <LoadingState compact title="Loading quiz results..." />
              ) : submissions.length === 0 ? (
                <EmptyState
                  compact
                  title="No student attempts yet"
                  description="Student scores will appear here once attempts are submitted."
                />
              ) : (
                <div className="overflow-x-auto rounded-lg border">
                  <Table className="min-w-[650px]">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-24 sticky left-0 bg-white z-10 shadow-xs">Roll No</TableHead>
                        <TableHead>Student</TableHead>
                        <TableHead>Submitted At</TableHead>
                        <TableHead>Score</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {submissions.map((sub) => (
                        <TableRow key={sub.id}>
                          <TableCell className="font-mono text-[13px] font-semibold sticky left-0 bg-white z-10 shadow-xs">
                            {sub.rollNo}
                          </TableCell>
                          <TableCell>
                            <div>
                              <p className="font-medium text-foreground">
                                {sub.studentName}
                              </p>
                              {sub.feedback && (
                                <p className="text-xs text-muted-foreground">
                                  Note: {sub.feedback}
                                </p>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {sub.submittedAt
                              ? sub.submittedAt.slice(0, 16).replace("T", " ")
                              : "In Progress"}
                          </TableCell>
                          <TableCell className="font-mono font-semibold text-foreground">
                            {sub.score !== null ? sub.score : "—"} /{" "}
                            {sub.totalMarks}
                          </TableCell>
                          <TableCell>
                            <StatusBadge
                              status={
                                sub.status === "graded" ? "Approved" : "Pending"
                              }
                            />
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              onClick={() => {
                                setEvaluatingSub(sub)
                                setEvalScore(
                                  sub.score !== null ? String(sub.score) : ""
                                )
                                setEvalFeedback(sub.feedback ?? "")
                              }}
                            >
                              Manual Evaluate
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
        </TabsContent>
      </Tabs>

      {/* Manual Evaluation Modal */}
      <Dialog
        open={Boolean(evaluatingSub)}
        onOpenChange={(open) => {
          if (!open) setEvaluatingSub(null)
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto w-[calc(100vw-2rem)] sm:max-w-md">
          <form onSubmit={(e) => void handleSaveEvaluation(e)}>
            <DialogHeader>
              <DialogTitle>Manual Quiz Evaluation</DialogTitle>
              <DialogDescription>
                {evaluatingSub?.studentName} ({evaluatingSub?.rollNo}) · Max{" "}
                {evaluatingSub?.totalMarks} marks
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="eval-score">
                  Final Score (0 – {evaluatingSub?.totalMarks})
                </Label>
                <Input
                  id="eval-score"
                  type="number"
                  step="0.5"
                  value={evalScore}
                  onChange={(e) => setEvalScore(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="eval-fb">Evaluator Feedback (Optional)</Label>
                <Textarea
                  id="eval-fb"
                  rows={2}
                  value={evalFeedback}
                  onChange={(e) => setEvalFeedback(e.target.value)}
                  placeholder="Partial credit or remark..."
                />
              </div>
            </div>
            <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                onClick={() => setEvaluatingSub(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingEval} className="w-full sm:w-auto">
                <CheckCircle2 className="size-4" />
                {savingEval ? "Saving..." : "Save Score"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <TeacherActivityLog events={activity} title="Quiz Activity" />
    </div>
  )
}

