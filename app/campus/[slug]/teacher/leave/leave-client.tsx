"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { zodResolver } from "@hookform/resolvers/zod"
import { useForm, useWatch } from "react-hook-form"
import { z } from "zod"
import {
  CalendarCheck,
  CalendarPlus,
  Clock,
  Loader2,
  RotateCcw,
  Send,
} from "lucide-react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"
import {
  EmptyState,
  ErrorState,
  FormField,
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
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { getLeavePageData } from "@/lib/services/teacher.service"
import { createTeacherLeaveRequestAction } from "@/lib/services/teacher-actions"
import { unwrapTeacherAction } from "@/lib/services/teacher-action-client"
import type { ApprovalStatus } from "@/types/common"
import type { TeacherLeaveRequest } from "@/types/teacher"
import { useTeacherRole } from "../teacher-role-context"

const teacherLeaveSchema = z
  .object({
    leaveType: z.enum([
      "Casual Leave",
      "Sick Leave",
      "Earned Leave",
      "On-Duty",
      "Academic Leave",
    ]),
    fromDate: z.string().min(1, "Select start date."),
    toDate: z.string().min(1, "Select end date."),
    reason: z
      .string()
      .trim()
      .min(8, "Provide a clear reason (at least 8 characters)."),
    substituteTeacherName: z.string().optional(),
    handoverNotes: z.string().optional(),
  })
  .refine((v) => v.toDate >= v.fromDate, {
    message: "End date cannot be earlier than start date.",
    path: ["toDate"],
  })

type TeacherLeaveFormValues = z.infer<typeof teacherLeaveSchema>

function computeInclusiveDays(from: string, to: string): number {
  if (!from || !to) return 1
  const d1 = new Date(from)
  const d2 = new Date(to)
  if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return 1
  const diff = Math.round((d2.getTime() - d1.getTime()) / 86_400_000) + 1
  return Math.max(1, diff)
}

function mapStatusBadge(status: ApprovalStatus) {
  if (status === "approved") return "Approved" as const
  if (status === "rejected" || status === "returned") return "Rejected" as const
  if (status === "locked") return "Locked" as const
  if (status === "submitted" || status === "in_review")
    return "Pending" as const
  return "Draft" as const
}

const getTodayDate = () => new Date().toISOString().split("T")[0]

export type LeaveInitialData = Awaited<ReturnType<typeof getLeavePageData>>

export function TeacherLeaveClient({
  initialData = null,
}: {
  initialData?: LeaveInitialData | null
}) {
  const router = useRouter()
  const { slug, academicYear } = useTeacherRole()
  const [teacherLeaves, setTeacherLeaves] = React.useState<
    TeacherLeaveRequest[]
  >(initialData?.teacherLeaves ?? [])
  const [substitutes, setSubstitutes] = React.useState<
    Array<{ id: string; userId: string; fullName: string; designation: string }>
  >(initialData?.substitutes ?? [])
  const [submitting, setSubmitting] = React.useState(false)
  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)

  const form = useForm<TeacherLeaveFormValues>({
    resolver: zodResolver(teacherLeaveSchema),
    defaultValues: {
      leaveType: "Casual Leave",
      fromDate: getTodayDate(),
      toDate: getTodayDate(),
      reason: "",
      substituteTeacherName: "none",
      handoverNotes: "",
    },
  })

  const fromDateVal = useWatch({ control: form.control, name: "fromDate" })
  const toDateVal = useWatch({ control: form.control, name: "toDate" })
  const leaveTypeVal = useWatch({ control: form.control, name: "leaveType" })
  const subTeacherVal = useWatch({
    control: form.control,
    name: "substituteTeacherName",
  })

  const calculatedDays = computeInclusiveDays(fromDateVal, toDateVal)

  const loadData = React.useCallback(() => {
    setLoading(true)
    setError(null)
    getLeavePageData(slug)
      .then((res) => {
        setTeacherLeaves(res.teacherLeaves)
        setSubstitutes(res.substitutes)
      })
      .catch((err) => {
        setError(
          err instanceof Error ? err.message : "Failed to load leave module."
        )
      })
      .finally(() => {
        setLoading(false)
      })
  }, [slug])

  React.useEffect(() => {
    if (initialData) return
    let active = true
    getLeavePageData(slug)
      .then((res) => {
        if (!active) return
        setTeacherLeaves(res.teacherLeaves)
        setSubstitutes(res.substitutes)
      })
      .catch((err) => {
        if (!active) return
        setError(
          err instanceof Error ? err.message : "Failed to load leave module."
        )
      })
      .finally(() => {
        if (!active) return
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [slug, initialData])

  const handleApplyLeave = form.handleSubmit(async (values) => {
    setSubmitting(true)
    try {
      const days = computeInclusiveDays(values.fromDate, values.toDate)
      const matchedSub = substitutes.find((s) => s.fullName === values.substituteTeacherName)
      const created = unwrapTeacherAction(
        await createTeacherLeaveRequestAction({
          leaveType: values.leaveType,
          fromDate: values.fromDate,
          toDate: values.toDate,
          daysCount: days,
          reason: values.reason,
          substituteTeacherId: matchedSub?.id,
          substituteTeacherName:
            values.substituteTeacherName === "none"
              ? undefined
              : values.substituteTeacherName,
          handoverNotes: values.handoverNotes?.trim() || undefined,
        })
      )
      setTeacherLeaves((prev) => [created, ...prev])
      form.reset({
        leaveType: "Casual Leave",
        fromDate: getTodayDate(),
        toDate: getTodayDate(),
        reason: "",
        substituteTeacherName: "none",
        handoverNotes: "",
      })
      toast.success("Leave request submitted and routed for HoD approval.")
      window.dispatchEvent(new Event("notificationsUpdated"))
      router.refresh()
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to submit leave request."
      )
    } finally {
      setSubmitting(false)
    }
  })

  if (loading) {
    return (
      <LoadingState
        title="Loading faculty leave & substitution records"
        description="Fetching your leave applications and available substitute teachers..."
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load leave workspace"
        description={error}
        onRetry={loadData}
      />
    )
  }

  const pendingTeacher = teacherLeaves.filter(
    (l) => l.status === "submitted" || l.status === "in_review"
  ).length
  const approvedDays = teacherLeaves
    .filter((l) => l.status === "approved")
    .reduce((sum, l) => sum + l.daysCount, 0)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leave & Substitution Management"
        subtitle="Apply for faculty leave, suggest a substitute teacher for your classes, and track HoD approval status."
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Casual Leave Balance"
          value={`${Math.max(0, 12 - approvedDays)} / 12`}
          icon={<CalendarPlus />}
          tone="neutral"
          description={`Academic Year ${academicYear}`}
        />
        <StatCard
          label="My Pending Requests"
          value={pendingTeacher}
          icon={<Clock />}
          tone={pendingTeacher > 0 ? "warning" : "neutral"}
          description="Awaiting HoD approval"
        />
        <StatCard
          label="Approved Leave Days"
          value={approvedDays}
          icon={<CalendarCheck />}
          tone="success"
          description={`${teacherLeaves.length} total applications`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Application Form */}
        <Card className="lg:col-span-6 py-0 gap-0">
          <CardHeader>
            <div>
              <CardTitle>Apply for Faculty Leave</CardTitle>
              <CardDescription>
                Nominate a substitute colleague and leave lesson handover notes to keep classes uninterrupted.
              </CardDescription>
            </div>
          </CardHeader>
          <form onSubmit={handleApplyLeave} noValidate>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormField
                  label="Leave Category"
                  htmlFor="leaveType"
                  required
                >
                  <Select
                    value={leaveTypeVal}
                    onValueChange={(val) =>
                      form.setValue(
                        "leaveType",
                        val as TeacherLeaveFormValues["leaveType"]
                      )
                    }
                  >
                    <SelectTrigger id="leaveType">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Casual Leave">
                        Casual Leave
                      </SelectItem>
                      <SelectItem value="Sick Leave">
                        Sick / Medical Leave
                      </SelectItem>
                      <SelectItem value="Earned Leave">
                        Earned Leave
                      </SelectItem>
                      <SelectItem value="On-Duty">
                        Official On-Duty (OD)
                      </SelectItem>
                      <SelectItem value="Academic Leave">
                        Academic / Workshop Leave
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>

                <FormField
                  label="Suggested Substitute Teacher"
                  htmlFor="substituteTeacherName"
                >
                  <Select
                    value={subTeacherVal ?? "none"}
                    onValueChange={(val) =>
                      form.setValue("substituteTeacherName", val)
                    }
                  >
                    <SelectTrigger id="substituteTeacherName">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">
                        No substitution needed
                      </SelectItem>
                      {substitutes.map((sub) => (
                        <SelectItem key={sub.id} value={sub.fullName}>
                          {sub.fullName} ({sub.designation})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>

                <FormField
                  label="From Date"
                  htmlFor="fromDate"
                  required
                  error={form.formState.errors.fromDate?.message}
                >
                  <Input
                    id="fromDate"
                    type="date"
                    aria-invalid={Boolean(form.formState.errors.fromDate)}
                    {...form.register("fromDate")}
                  />
                </FormField>

                <FormField
                  label="To Date"
                  htmlFor="toDate"
                  required
                  error={form.formState.errors.toDate?.message}
                >
                  <Input
                    id="toDate"
                    type="date"
                    aria-invalid={Boolean(form.formState.errors.toDate)}
                    {...form.register("toDate")}
                  />
                </FormField>

                <div className="md:col-span-2 flex items-center justify-between rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs">
                  <span className="text-muted-foreground">
                    Calculated Duration
                  </span>
                  <span className="font-bold text-foreground">
                    {calculatedDays} day(s)
                  </span>
                </div>

                <FormField
                  label="Reason for Leave"
                  htmlFor="reason"
                  required
                  error={form.formState.errors.reason?.message}
                  className="md:col-span-2"
                >
                  <Textarea
                    id="reason"
                    rows={3}
                    placeholder="Specify purpose of leave or official academic duty..."
                    aria-invalid={Boolean(form.formState.errors.reason)}
                    {...form.register("reason")}
                  />
                </FormField>

                <FormField
                  label="Lesson / Worksheet Handover Notes"
                  htmlFor="handoverNotes"
                  helperText="Optional instructions for the nominated substitute teacher."
                  className="md:col-span-2"
                >
                  <Textarea
                    id="handoverNotes"
                    rows={2}
                    placeholder="e.g. Share Trigonometry practice sheet stored in Staff Room drawer 2..."
                    {...form.register("handoverNotes")}
                  />
                </FormField>
              </div>
            </CardContent>

            <CardFooter className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-between">
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={submitting}
                onClick={() =>
                  form.reset({
                    leaveType: "Casual Leave",
                    fromDate: getTodayDate(),
                    toDate: getTodayDate(),
                    reason: "",
                    substituteTeacherName: "none",
                    handoverNotes: "",
                  })
                }
              >
                <RotateCcw className="size-4" />
                Reset
              </Button>
              <Button
                type="submit"
                className="w-full sm:w-auto"
                disabled={submitting}
              >
                {submitting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Send className="size-4" />
                )}
                {submitting
                  ? "Submitting Application..."
                  : "Submit Leave Request"}
              </Button>
            </CardFooter>
          </form>
        </Card>

        {/* Leave Status Timeline */}
        <Card className="lg:col-span-6 py-0 gap-0">
          <CardHeader>
            <div>
              <CardTitle>
                My Leave History &amp; Approval Timeline
              </CardTitle>
              <CardDescription>
                Track progression from submission through HoD review and substitute confirmation.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {teacherLeaves.length === 0 ? (
              <EmptyState
                compact
                icon={<CalendarPlus />}
                title="No leave applications"
                description="Submitted faculty leave applications will appear here."
              />
            ) : (
              teacherLeaves.map((leave) => {
                const isRejected = leave.status === "rejected"
                const stage =
                  leave.status === "approved" || leave.status === "rejected"
                    ? 2
                    : leave.status === "in_review"
                      ? 1
                      : 0

                return (
                  <div
                    key={leave.id}
                    className="rounded-xl border border-border bg-card p-4 transition-all hover:border-primary/40"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-foreground">
                            {leave.leaveType}
                          </span>
                          <Badge variant="neutral">
                            {leave.daysCount} day(s)
                          </Badge>
                          <StatusBadge
                            status={mapStatusBadge(leave.status)}
                          />
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {leave.fromDate} to {leave.toDate} • Applied on{" "}
                          {leave.appliedAt.slice(0, 10)}
                        </div>
                      </div>
                      {leave.substituteTeacherName && (
                        <Badge variant="brand">
                          Sub: {leave.substituteTeacherName}
                        </Badge>
                      )}
                    </div>

                    <p className="mt-2.5 text-sm text-foreground">
                      {leave.reason}
                    </p>

                    {leave.handoverNotes && (
                      <div className="mt-2 rounded-xl border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
                        <span className="font-bold text-foreground">
                          Handover:{" "}
                        </span>
                        {leave.handoverNotes}
                      </div>
                    )}

                    {/* Approval Timeline */}
                    <div className="mt-4 flex flex-wrap sm:grid sm:grid-cols-3 gap-2">
                      {[
                        "Submitted",
                        "In Review",
                        isRejected ? "Rejected" : "Approved",
                      ].map((label, idx) => {
                        const reached = idx <= stage
                        const finalError = idx === 2 && isRejected
                        return (
                          <div
                            key={`${leave.id}-${label}`}
                            className={cn(
                              "flex-1 min-w-[90px] flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold",
                              finalError
                                ? "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
                                : reached
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : "border-border bg-muted/50 text-muted-foreground"
                            )}
                          >
                            <span
                              className={cn(
                                "size-2 rounded-full",
                                finalError
                                  ? "bg-rose-500"
                                  : reached
                                    ? "bg-emerald-500"
                                    : "bg-muted-foreground/40"
                              )}
                            />
                            {label}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
