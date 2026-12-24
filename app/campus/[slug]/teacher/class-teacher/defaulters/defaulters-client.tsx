"use client"

import * as React from "react"
import Link from "next/link"
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Megaphone,
  RotateCcw,
  ShieldAlert,
  UserPlus,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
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
import { getClassTeacherDefaultersPageData } from "@/lib/services/teacher.service"
import {
  createAnnouncementAction,
  setStudentAttendanceDefaulterFlagAction,
} from "@/lib/services/teacher-actions"
import { unwrapTeacherAction } from "@/lib/services/teacher-action-client"
import type { StudentRosterItem } from "@/types/teacher"
import { useTeacherRole } from "../../teacher-role-context"

export type AttendanceDefaultersInitialData = Awaited<
  ReturnType<typeof getClassTeacherDefaultersPageData>
>

export function AttendanceDefaultersClient({
  initialData = null,
}: {
  initialData?: AttendanceDefaultersInitialData | null
}) {
  const { slug, user } = useTeacherRole()
  const homeroomName = user.homeroomClass || "Assigned Homeroom"
  const [students, setStudents] = React.useState<StudentRosterItem[]>(
    initialData?.students ?? []
  )
  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)

  // Notice dialog
  const [noticeTarget, setNoticeTarget] = React.useState<StudentRosterItem | null>(null)
  const [noticeSubject, setNoticeSubject] = React.useState("")
  const [noticeMessage, setNoticeMessage] = React.useState("")
  const [sendingNotice, setSendingNotice] = React.useState(false)

  // Manual Defaulter / Shortage dialog & row state
  const [manualOpen, setManualOpen] = React.useState(false)
  const [manualStudentId, setManualStudentId] = React.useState("")
  const [manualType, setManualType] = React.useState<"defaulter" | "shortage">("defaulter")
  const [manualReason, setManualReason] = React.useState("")
  const [savingManual, setSavingManual] = React.useState(false)
  const [rowFlagLoadingId, setRowFlagLoadingId] = React.useState<string | null>(null)

  const loadData = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const { students: roster } = await getClassTeacherDefaultersPageData(slug)
      setStudents(roster)
    } catch (err: any) {
      setError(err?.message || "Failed to load attendance records.")
    } finally {
      setLoading(false)
    }
  }, [slug])

  React.useEffect(() => {
    if (initialData) return
    loadData()
  }, [loadData, initialData])

  const openNoticeDialog = (student: StudentRosterItem) => {
    setNoticeTarget(student)
    setNoticeSubject(`Urgent Attendance Advisory — ${student.fullName} (${student.rollNo})`)
    setNoticeMessage(
      `Dear Parent/Guardian of ${student.fullName} (Roll ${student.rollNo}, ${homeroomName}),\n\nYour ward's attendance currently stands at ${student.attendancePercent}% which is below the mandatory 75% CBSE requirement. Kindly attend PTI hours with the Class Teacher to formulate an attendance recovery schedule.`
    )
  }

  const handleSendNotice = async () => {
    if (!noticeTarget || !noticeSubject.trim() || !noticeMessage.trim()) return
    setSendingNotice(true)
    try {
      unwrapTeacherAction(
        await createAnnouncementAction({
          title: noticeSubject,
          content: noticeMessage,
          audience: "Class & Parents",
          targetClasses: [homeroomName],
          targetStudentIds: [noticeTarget.studentId],
          priority: "urgent",
          isPinned: true,
        })
      )
      toast.success(`Defaulter notice sent for ${noticeTarget.fullName} via official parent portal.`)
      setNoticeTarget(null)
    } catch (err: any) {
      toast.error(err?.message || "Failed to send notice.")
    } finally {
      setSendingNotice(false)
    }
  }

  const handleSetManualFlag = async (
    studentId: string,
    status: "defaulter" | "shortage" | "clear",
    reason?: string,
    fromDialog = false
  ) => {
    if (!studentId) return
    if (fromDialog) setSavingManual(true)
    else setRowFlagLoadingId(studentId)
    try {
      const updated = unwrapTeacherAction(
        await setStudentAttendanceDefaulterFlagAction({
          studentId,
          status,
          reason,
          slug,
        })
      )
      setStudents((prev) =>
        prev.map((s) =>
          s.studentId === studentId
            ? {
                ...s,
                manualDefaulterStatus: updated.manualDefaulterStatus,
                manualDefaulterReason: updated.manualDefaulterReason,
                manualDefaulterUpdatedBy: updated.manualDefaulterUpdatedBy,
              }
            : s
        )
      )
      const targetName =
        students.find((s) => s.studentId === studentId)?.fullName || "Student"
      toast.success(
        status === "clear"
          ? `Cleared manual attendance flag for ${targetName}.`
          : `Marked ${targetName} as Attendance ${status === "defaulter" ? "Defaulter" : "Shortage"}.`
      )
      if (fromDialog) {
        setManualOpen(false)
        setManualReason("")
      }
    } catch (err: any) {
      toast.error(err?.message || "Could not update manual defaulter status.")
    } finally {
      setSavingManual(false)
      setRowFlagLoadingId(null)
    }
  }

  if (loading) {
    return (
      <LoadingState
        title="Loading Attendance Defaulters"
        description={`Scanning ${homeroomName} attendance thresholds (<75% critical, 75-82% borderline)...`}
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load defaulters"
        description={error}
        onRetry={loadData}
      />
    )
  }

  const criticalDefaulters = students.filter(
    (s) =>
      s.manualDefaulterStatus === "defaulter" ||
      (s.attendancePercent !== null && s.attendancePercent < 75)
  )
  const criticalIds = new Set(criticalDefaulters.map((s) => s.studentId))
  const borderlineStudents = students.filter(
    (s) =>
      !criticalIds.has(s.studentId) &&
      (s.manualDefaulterStatus === "shortage" ||
        (s.attendancePercent !== null && s.attendancePercent >= 75 && s.attendancePercent < 82))
  )
  const watchedRoster = [...criticalDefaulters, ...borderlineStudents]
  const watchedIds = new Set(watchedRoster.map((s) => s.studentId))
  const safeStudents = students.filter((s) => !watchedIds.has(s.studentId))
  const [standingFilter, setStandingFilter] = React.useState<
    "all" | "critical" | "shortage" | "safe"
  >("all")
  const displayedRoster =
    standingFilter === "critical"
      ? criticalDefaulters
      : standingFilter === "shortage"
        ? borderlineStudents
        : standingFilter === "safe"
          ? safeStudents
          : watchedRoster

  return (
    <div className="space-y-6">
      <PageHeader
        title="Attendance Defaulters & Shortage Watch"
        subtitle={`Mandatory attendance monitoring for ${homeroomName}: students below 75% or manually flagged as defaulter/shortage require parent intimation and eligibility counseling.`}
        action={
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 w-full sm:w-auto">
            <Button
              type="button"
              onClick={() => {
                setManualStudentId(students[0]?.studentId ?? "")
                setManualType("defaulter")
                setManualReason("")
                setManualOpen(true)
              }}
              className="w-full sm:w-auto rounded-xl bg-[#123B5A] text-white hover:bg-[#0D2B42]"
            >
              <UserPlus className="mr-1.5 size-4" />
              Mark Defaulter / Shortage
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Critical Defaulters (<75% / Flagged)"
          value={criticalDefaulters.length}
          icon={<AlertTriangle />}
          tone="error"
          description="Click to filter critical students"
          active={standingFilter === "critical"}
          onClick={() => setStandingFilter((f) => (f === "critical" ? "all" : "critical"))}
        />
        <StatCard
          label="Attendance Shortage / Borderline"
          value={borderlineStudents.length}
          icon={<ShieldAlert />}
          tone="warning"
          description="Click to filter shortage / borderline"
          active={standingFilter === "shortage"}
          onClick={() => setStandingFilter((f) => (f === "shortage" ? "all" : "shortage"))}
        />
        <StatCard
          label="Safe Standing (≥82%)"
          value={safeStudents.length}
          icon={<CheckCircle2 />}
          tone="success"
          description="Click to view safe standing students"
          active={standingFilter === "safe"}
          onClick={() => setStandingFilter((f) => (f === "safe" ? "all" : "safe"))}
        />
      </div>

      <Card className="rounded-2xl border-[#E5E9EF] bg-white shadow-xs">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#E5E9EF] pb-4">
          <div>
            <CardTitle className="text-lg font-bold text-[#202936]">
              {standingFilter === "safe"
                ? `Safe Standing Students (${displayedRoster.length} Students)`
                : `Defaulters & Shortage Roster (${displayedRoster.length} Students)`}
            </CardTitle>
            <CardDescription className="text-xs text-[#788391]">
              Includes automatic threshold alerts (&lt;75% / 75–82%) and students manually marked as Defaulter or Shortage by the Class Teacher.
            </CardDescription>
          </div>
          {standingFilter !== "all" && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-xl border-[#E5E9EF] text-xs font-semibold"
              onClick={() => setStandingFilter("all")}
            >
              Show All Watched ({watchedRoster.length})
            </Button>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {displayedRoster.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="Zero attendance defaulters"
                description={`All students in ${homeroomName} currently maintain attendance above 82% with no manual shortage flags.`}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table className="min-w-[820px]">
                <TableHeader className="bg-[#EEF1F5]/80">
                  <TableRow>
                    <TableHead className="w-24 font-bold text-[#788391] sticky left-0 bg-[#EEF1F5] z-10 shadow-xs">Roll No</TableHead>
                    <TableHead className="font-bold text-[#788391]">Student Name</TableHead>
                    <TableHead className="font-bold text-[#788391]">Attendance %</TableHead>
                    <TableHead className="font-bold text-[#788391]">IA Average</TableHead>
                    <TableHead className="font-bold text-[#788391]">Standing</TableHead>
                    <TableHead className="font-bold text-[#788391]">Parent / Guardian</TableHead>
                    <TableHead className="text-right font-bold text-[#788391]">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-[#E5E9EF]">
                  {displayedRoster.map((s) => {
                    const isCritical =
                      s.manualDefaulterStatus === "defaulter" ||
                      (s.attendancePercent !== null && s.attendancePercent < 75)
                    const isBusyRow = rowFlagLoadingId === s.studentId

                    return (
                      <TableRow key={s.studentId} className="hover:bg-[#EEF1F5]/50">
                        <TableCell className="font-mono text-xs font-bold text-[#123B5A] sticky left-0 bg-white z-10 shadow-xs">
                          {s.rollNo}
                        </TableCell>
                      <TableCell className="font-bold text-[#202936]">
                        <div>{s.fullName}</div>
                        {s.manualDefaulterReason && (
                          <div className="text-[11px] font-normal text-[#788391]">
                            Note: {s.manualDefaulterReason}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            "font-mono font-bold text-xs",
                            isCritical ? "text-rose-600" : "text-amber-600"
                          )}
                        >
                          {s.attendancePercent !== null ? `${s.attendancePercent.toFixed(1)}%` : "N/A"}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-xs font-semibold text-[#202936]">
                        {s.iaAverage}%
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={cn(
                            "rounded-full text-xs font-bold",
                            isCritical
                              ? "border-rose-300 bg-rose-50 text-rose-700"
                              : "border-amber-300 bg-amber-50 text-amber-700"
                          )}
                        >
                          {s.manualDefaulterStatus === "defaulter"
                            ? "Manual Defaulter"
                            : s.manualDefaulterStatus === "shortage"
                              ? "Manual Shortage"
                              : isCritical
                                ? "Defaulter (<75%)"
                                : "Borderline"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-[#788391]">
                        <span className="font-semibold text-[#202936]">
                          {s.guardianContact.guardianName}
                        </span>{" "}
                        ({s.guardianContact.relation})
                        <span className="block font-mono text-[11px] text-[#788391]">
                          {s.guardianContact.phone.slice(0, 7)}****
                        </span>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {s.manualDefaulterStatus !== "defaulter" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusyRow}
                              onClick={() => void handleSetManualFlag(s.studentId, "defaulter")}
                              className="h-8 rounded-lg border-rose-200 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                            >
                              {isBusyRow && <Loader2 className="mr-1 size-3 animate-spin" />}
                              Mark Defaulter
                            </Button>
                          )}
                          {s.manualDefaulterStatus !== "shortage" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusyRow}
                              onClick={() => void handleSetManualFlag(s.studentId, "shortage")}
                              className="h-8 rounded-lg border-amber-200 px-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-50"
                            >
                              Mark Shortage
                            </Button>
                          )}
                          {s.manualDefaulterStatus && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isBusyRow}
                              onClick={() => void handleSetManualFlag(s.studentId, "clear")}
                              className="h-8 rounded-lg border-[#E5E9EF] px-2.5 text-xs font-semibold text-[#202936] hover:bg-[#EEF1F5]"
                            >
                              <RotateCcw className="mr-1 size-3" />
                              Clear Flag
                            </Button>
                          )}
                          <Button
                            size="sm"
                            onClick={() => openNoticeDialog(s)}
                            className="h-8 rounded-lg bg-[#F5A000] px-2.5 text-xs font-bold text-[#123B5A] hover:bg-[#E09200]"
                          >
                            <Megaphone className="mr-1 size-3.5" />
                            Intimate Parent
                          </Button>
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

      {/* Manual Defaulter / Shortage Dialog */}
      <Dialog open={manualOpen} onOpenChange={(open) => !savingManual && setManualOpen(open)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto w-[calc(100vw-2rem)] rounded-2xl sm:max-w-md bg-white border-[#E5E9EF]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#123B5A]">
              Mark Attendance Defaulter / Shortage
            </DialogTitle>
            <DialogDescription className="text-xs text-[#788391]">
              Manually flag any student from {homeroomName} on the Attendance Defaulters &amp; Shortage list.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label className="text-xs font-bold text-[#202936]">Student</Label>
              <Select value={manualStudentId} onValueChange={setManualStudentId}>
                <SelectTrigger className="mt-1 rounded-xl border-[#E5E9EF] text-xs">
                  <SelectValue placeholder="Select student" />
                </SelectTrigger>
                <SelectContent>
                  {students.map((st) => (
                    <SelectItem key={st.studentId} value={st.studentId}>
                      {st.rollNo} · {st.fullName} (
                      {st.attendancePercent !== null
                        ? `${st.attendancePercent.toFixed(1)}%`
                        : "N/A"}
                      )
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs font-bold text-[#202936]">Flag Category</Label>
              <Select
                value={manualType}
                onValueChange={(v) => setManualType(v as "defaulter" | "shortage")}
              >
                <SelectTrigger className="mt-1 rounded-xl border-[#E5E9EF] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="defaulter">Attendance Defaulter</SelectItem>
                  <SelectItem value="shortage">Attendance Shortage</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs font-bold text-[#202936]">Reason / Note (Optional)</Label>
              <Textarea
                rows={3}
                value={manualReason}
                onChange={(e) => setManualReason(e.target.value)}
                placeholder="e.g., Frequent first-period absences despite parent reminder..."
                className="mt-1 rounded-xl border-[#E5E9EF] text-xs"
              />
            </div>
          </div>
          <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={savingManual}
              onClick={() => setManualOpen(false)}
              className="w-full sm:w-auto rounded-xl border-[#E5E9EF] text-[#202936]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={savingManual || !manualStudentId}
              onClick={() =>
                void handleSetManualFlag(manualStudentId, manualType, manualReason, true)
              }
              className="w-full sm:w-auto rounded-xl bg-[#123B5A] font-bold text-white hover:bg-[#0D2B42]"
            >
              {savingManual && <Loader2 className="mr-1.5 size-4 animate-spin" />}
              Save Flag
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Notice Dialog */}
      <Dialog open={!!noticeTarget} onOpenChange={(open) => !open && setNoticeTarget(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto w-[calc(100vw-2rem)] rounded-2xl sm:max-w-md bg-white border-[#E5E9EF]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#123B5A]">
              Send Shortage Advisory
            </DialogTitle>
            <DialogDescription className="text-xs text-[#788391]">
              Dispatches an attendance alert to the parent portal for {noticeTarget?.fullName}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label className="text-xs font-bold text-[#202936]">Subject</Label>
              <Input
                value={noticeSubject}
                onChange={(e) => setNoticeSubject(e.target.value)}
                className="mt-1 rounded-xl border-[#E5E9EF] text-xs"
              />
            </div>
            <div>
              <Label className="text-xs font-bold text-[#202936]">Advisory Content</Label>
              <Textarea
                rows={4}
                value={noticeMessage}
                onChange={(e) => setNoticeMessage(e.target.value)}
                className="mt-1 rounded-xl border-[#E5E9EF] text-xs"
              />
            </div>
          </div>
          <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <Button
              variant="outline"
              onClick={() => setNoticeTarget(null)}
              className="w-full sm:w-auto rounded-xl border-[#E5E9EF] text-[#202936]"
            >
              Cancel
            </Button>
            <Button
              disabled={sendingNotice}
              onClick={handleSendNotice}
              className="w-full sm:w-auto rounded-xl bg-[#F5A000] font-bold text-[#123B5A] hover:bg-[#E09200]"
            >
              {sendingNotice ? "Sending..." : "Send Advisory"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
