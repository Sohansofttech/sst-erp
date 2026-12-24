"use client"

import * as React from "react"
import Link from "next/link"
import {
  AlertCircle,
  CalendarCheck,
  CheckCheck,
  Clock,
  LayoutGrid,
  Loader2,
  Lock,
  Save,
  Search,
  Send,
  ShieldAlert,
} from "lucide-react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  StatusBadge,
} from "@/components/shared"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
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
  getAttendancePageData,
  getSectionStudents,
} from "@/lib/services/teacher.service"
import { submitAttendanceAction } from "@/lib/services/teacher-actions"
import { unwrapTeacherAction } from "@/lib/services/teacher-action-client"
import type {
  AttendanceSession,
  AttendanceStatus,
  ClassAllocation,
  StudentRosterItem,
  SubjectAllocation,
  TimetableSlot,
} from "@/types/teacher"
import { useTeacherRole } from "../teacher-role-context"

const STATUS_PILLS: Array<{
  value: AttendanceStatus
  label: string
  activeClass: string
  hoverClass: string
}> = [
  {
    value: "present",
    label: "Present",
    activeClass: "border-emerald-600 bg-emerald-600 text-white shadow-xs",
    hoverClass: "hover:border-emerald-500 hover:text-emerald-700",
  },
  {
    value: "absent",
    label: "Absent",
    activeClass: "border-rose-600 bg-rose-600 text-white shadow-xs",
    hoverClass: "hover:border-rose-500 hover:text-rose-700",
  },
  {
    value: "late",
    label: "Late",
    activeClass: "border-amber-500 bg-[#F5A000] text-[#123B5A] font-bold shadow-xs",
    hoverClass: "hover:border-[#F5A000] hover:text-amber-800",
  },
]

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const

function getDayNameFromIso(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return ""
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return WEEKDAYS[d.getUTCDay()] ?? ""
}

function resolveAutoSlots(
  timetable: TimetableSlot[],
  activeClass: ClassAllocation | undefined,
  activeSubject: SubjectAllocation | undefined,
  dateIso: string
): TimetableSlot[] {
  if (!timetable.length) return []
  const sectionMatches = timetable.filter((slot) => {
    if (slot.isBreak || slot.periodType === "break" || slot.periodType === "assembly") {
      return false
    }
    if (!activeClass) return true
    if (slot.sectionId === activeClass.sectionId) return true
    return (
      slot.className.toLowerCase() === activeClass.className.toLowerCase() &&
      slot.section.toLowerCase() === activeClass.section.toLowerCase()
    )
  })

  const subjectMatches = activeSubject
    ? sectionMatches.filter((slot) => {
        if (slot.subjectId && slot.subjectId === activeSubject.subjectId) return true
        if (
          slot.subjectCode &&
          activeSubject.subjectCode &&
          slot.subjectCode.toLowerCase() === activeSubject.subjectCode.toLowerCase()
        ) {
          return true
        }
        return (
          slot.subject.trim().toLowerCase() ===
          activeSubject.subjectName.trim().toLowerCase()
        )
      })
    : sectionMatches

  const dayName = getDayNameFromIso(dateIso)
  const dayMatches = subjectMatches.filter((s) => s.day === dayName)
  const chosen = dayMatches.length > 0 ? dayMatches : subjectMatches
  return [...chosen].sort((a, b) => (a.period ?? 1) - (b.period ?? 1))
}

function getTodayIsoDate(): string {
  const d = new Date()
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function getInitials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("")
}

function buildDefaultStatuses(
  students: StudentRosterItem[],
  matchingSession?: AttendanceSession
): Record<string, AttendanceStatus> {
  const next: Record<string, AttendanceStatus> = {}
  if (matchingSession?.records && matchingSession.records.length > 0) {
    const recordMap = new Map(
      matchingSession.records.map((r) => [r.studentId, r.status])
    )
    for (const s of students) {
      const saved = recordMap.get(s.studentId)
      if (saved) {
        next[s.studentId] = saved
      }
    }
  }
  // New sessions start as unmarked (explicit teacher review required)
  return next
}

function findMatchingAttendanceSession(
  sessions: AttendanceSession[],
  sectionId: string,
  date: string,
  periodNum: number,
  subjectId: string
): AttendanceSession | undefined {
  const exact = sessions.find(
    (s) =>
      s.sectionId === sectionId &&
      s.date === date &&
      (s.period ?? 1) === periodNum &&
      (!s.subjectId || s.subjectId === subjectId)
  )
  if (exact) return exact
  return sessions.find(
    (s) =>
      s.sectionId === sectionId &&
      s.date === date &&
      (s.period ?? 1) === periodNum
  )
}

export type AttendanceInitialData = Awaited<ReturnType<typeof getAttendancePageData>>

export function TeacherAttendanceClient({
  initialData = null,
}: {
  initialData?: AttendanceInitialData | null
}) {
  const { academicYear, academicYears, role, slug } = useTeacherRole()

  const initSectionId = initialData?.initialSectionId || initialData?.classes[0]?.sectionId || ""
  const initClass = initialData?.classes.find((c) => c.sectionId === initSectionId)
  const initSubject =
    initialData?.subjects.find((s) => s.sectionId === initSectionId) ||
    initialData?.subjects[0]
  const initSubjectId = initSubject?.subjectId || ""
  const initTodayDate = getTodayIsoDate()
  const initResolvedSlots = resolveAutoSlots(
    initialData?.tt ?? [],
    initClass,
    initSubject,
    initTodayDate
  )
  const initPeriod = String(initResolvedSlots[0]?.period ?? 1)
  const initMatchingSession = initialData?.allSessions.find(
    (s) =>
      s.sectionId === initSectionId &&
      s.date === initTodayDate &&
      (s.period ?? 1) === Number(initPeriod) &&
      (!s.subjectId || s.subjectId === initSubjectId)
  )

  const [loading, setLoading] = React.useState(!initialData)
  const [error, setError] = React.useState<string | null>(null)
  const [classAllocs, setClassAllocs] = React.useState<ClassAllocation[]>(
    initialData?.classes ?? []
  )
  const [subjectAllocs, setSubjectAllocs] = React.useState<SubjectAllocation[]>(
    initialData?.subjects ?? []
  )
  const [timetable, setTimetable] = React.useState<TimetableSlot[]>(
    initialData?.tt ?? []
  )
  const [sessions, setSessions] = React.useState<AttendanceSession[]>(
    initialData?.allSessions ?? []
  )

  // Dynamic filter bar state
  const [selectedSectionId, setSelectedSectionId] = React.useState(initSectionId)
  const [selectedSubjectId, setSelectedSubjectId] = React.useState(initSubjectId)
  const [selectedDate, setSelectedDate] = React.useState(initTodayDate)
  const [selectedPeriod, setSelectedPeriod] = React.useState(initPeriod)

  // Student roster & marking state
  const [students, setStudents] = React.useState<StudentRosterItem[]>(
    initialData?.initialRoster ?? []
  )
  const [loadingStudents, setLoadingStudents] = React.useState(false)
  const [statuses, setStatuses] = React.useState<
    Record<string, AttendanceStatus>
  >(() =>
    initialData
      ? buildDefaultStatuses(initialData.initialRoster, initMatchingSession)
      : {}
  )
  const [searchQuery, setSearchQuery] = React.useState("")

  // Submission & confirmation modal state
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const [correctionReason, setCorrectionReason] = React.useState("")
  const [savingAction, setSavingAction] = React.useState<
    null | "draft" | "submitted"
  >(null)
  const submitting = savingAction !== null

  const fetchInitialData = React.useCallback(async () => {
    return getAttendancePageData(slug)
  }, [slug])

  const retryInitial = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const { classes, subjects, tt, allSessions, initialRoster, initialSectionId } =
        await fetchInitialData()
      setClassAllocs(classes)
      setSubjectAllocs(subjects)
      setTimetable(tt)
      setSessions(allSessions)
      setStudents(initialRoster)

      const defaultSec = initialSectionId || classes[0]?.sectionId || ""
      const defaultCls = classes.find((c) => c.sectionId === defaultSec)
      const defaultSubObj =
        subjects.find((s) => s.sectionId === defaultSec) || subjects[0]
      const defaultSub = defaultSubObj?.subjectId || ""
      setSelectedSectionId(defaultSec)
      setSelectedSubjectId(defaultSub)

      const todayDate = getTodayIsoDate()
      setSelectedDate(todayDate)
      const autoSlots = resolveAutoSlots(tt, defaultCls, defaultSubObj, todayDate)
      const autoPeriod = autoSlots[0]?.period ?? 1
      setSelectedPeriod(String(autoPeriod))

      const matching = findMatchingAttendanceSession(
        allSessions,
        defaultSec,
        todayDate,
        autoPeriod,
        defaultSub
      )
      setStatuses(buildDefaultStatuses(initialRoster, matching))
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load attendance workspace."
      )
    } finally {
      setLoading(false)
    }
  }, [fetchInitialData])

  React.useEffect(() => {
    if (initialData) return
    let active = true
    fetchInitialData()
      .then(({ classes, subjects, tt, allSessions, initialRoster, initialSectionId }) => {
        if (!active) return
        setClassAllocs(classes)
        setSubjectAllocs(subjects)
        setTimetable(tt)
        setSessions(allSessions)
        setStudents(initialRoster)

        const defaultSec = initialSectionId || classes[0]?.sectionId || ""
        const defaultCls = classes.find((c) => c.sectionId === defaultSec)
        const defaultSubObj =
          subjects.find(
            (s) =>
              s.sectionId === defaultSec ||
              (defaultCls &&
                s.className.toLowerCase() === defaultCls.className.toLowerCase() &&
                s.section.toLowerCase() === defaultCls.section.toLowerCase())
          ) || subjects[0]
        const defaultSub = defaultSubObj?.subjectId || ""
        setSelectedSectionId(defaultSec)
        setSelectedSubjectId(defaultSub)

        const todayDate = getTodayIsoDate()
        setSelectedDate(todayDate)
        const autoSlots = resolveAutoSlots(tt, defaultCls, defaultSubObj, todayDate)
        const autoPeriod = autoSlots[0]?.period ?? 1
        setSelectedPeriod(String(autoPeriod))

        const matching = findMatchingAttendanceSession(
          allSessions,
          defaultSec,
          todayDate,
          autoPeriod,
          defaultSub
        )
        setStatuses(buildDefaultStatuses(initialRoster, matching))
        setError(null)
      })
      .catch((err) => {
        if (!active) return
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load attendance workspace."
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [fetchInitialData, initialData])

  const matchingSession = React.useMemo(() => {
    const periodNum = Number(selectedPeriod)
    const exactMatch = sessions.find(
      (s) =>
        s.sectionId === selectedSectionId &&
        s.date === selectedDate &&
        (s.period ?? 1) === periodNum &&
        (!s.subjectId || s.subjectId === selectedSubjectId)
    )
    if (exactMatch) return exactMatch
    return sessions.find(
      (s) =>
        s.sectionId === selectedSectionId &&
        s.date === selectedDate &&
        (s.period ?? 1) === periodNum
    )
  }, [sessions, selectedSectionId, selectedDate, selectedPeriod, selectedSubjectId])

  const handleSectionChange = async (nextSectionId: string) => {
    setSelectedSectionId(nextSectionId)
    const nextClass = classAllocs.find((c) => c.sectionId === nextSectionId)
    const sectionSub =
      subjectAllocs.find(
        (s) =>
          s.sectionId === nextSectionId ||
          (nextClass &&
            s.className.toLowerCase() === nextClass.className.toLowerCase() &&
            s.section.toLowerCase() === nextClass.section.toLowerCase())
      ) || subjectAllocs[0]
    const nextSubjectId = sectionSub?.subjectId ?? selectedSubjectId
    if (sectionSub) {
      setSelectedSubjectId(sectionSub.subjectId)
    }
    const autoSlots = resolveAutoSlots(timetable, nextClass, sectionSub, selectedDate)
    const autoPeriod = autoSlots[0]?.period ?? 1
    setSelectedPeriod(String(autoPeriod))
    setLoadingStudents(true)
    try {
      const roster = await getSectionStudents(nextSectionId)
      const match = findMatchingAttendanceSession(
        sessions,
        nextSectionId,
        selectedDate,
        autoPeriod,
        nextSubjectId
      )
      setStudents(roster)
      setStatuses(buildDefaultStatuses(roster, match))
    } catch {
      toast.error("Could not load students for selected section.")
    } finally {
      setLoadingStudents(false)
    }
  }

  const handleSubjectChange = (nextSubjectId: string) => {
    setSelectedSubjectId(nextSubjectId)
    const nextClass = classAllocs.find((c) => c.sectionId === selectedSectionId)
    const nextSub = subjectAllocs.find(
      (s) => s.sectionId === selectedSectionId && s.subjectId === nextSubjectId
    )
    const autoSlots = resolveAutoSlots(timetable, nextClass, nextSub, selectedDate)
    const autoPeriod = autoSlots[0]?.period ?? 1
    setSelectedPeriod(String(autoPeriod))
    const match = findMatchingAttendanceSession(
      sessions,
      selectedSectionId,
      selectedDate,
      autoPeriod,
      nextSubjectId
    )
    setStatuses(buildDefaultStatuses(students, match))
  }

  // Re-sync default statuses whenever date or resolved period changes
  const handleSlotOrDateChange = (nextDate: string, nextPeriodOverride?: string) => {
    const nextClass = classAllocs.find((c) => c.sectionId === selectedSectionId)
    const nextSub = subjectAllocs.find(
      (s) => s.sectionId === selectedSectionId && s.subjectId === selectedSubjectId
    )
    const autoSlots = resolveAutoSlots(timetable, nextClass, nextSub, nextDate)
    const resolvedPeriod = nextPeriodOverride ?? String(autoSlots[0]?.period ?? 1)
    setSelectedDate(nextDate)
    setSelectedPeriod(resolvedPeriod)
    const periodNum = Number(resolvedPeriod)
    const match = findMatchingAttendanceSession(
      sessions,
      selectedSectionId,
      nextDate,
      periodNum,
      selectedSubjectId
    )
    setStatuses(buildDefaultStatuses(students, match))
  }

  const activeAcademicYear = academicYears?.[0] || "2026-27"
  const isAcademicYearClosed = academicYear !== activeAcademicYear
  const isSessionLocked = Boolean(
    matchingSession &&
      (matchingSession.status === "locked" || !matchingSession.editWindowOpen)
  )
  const isAlreadySubmittedEditable = Boolean(
    matchingSession &&
      matchingSession.status === "submitted" &&
      matchingSession.editWindowOpen &&
      !isAcademicYearClosed
  )
  const isReadOnly = isAcademicYearClosed || isSessionLocked

  const attendanceDirty = React.useMemo(() => {
    if (isReadOnly || students.length === 0) return false
    const baseline = buildDefaultStatuses(students, matchingSession)
    return students.some((s) => statuses[s.studentId] !== baseline[s.studentId])
  }, [isReadOnly, matchingSession, statuses, students])

  React.useEffect(() => {
    if (!attendanceDirty) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [attendanceDirty])

  const handleMarkAllPresent = () => {
    if (isReadOnly) return
    const next: Record<string, AttendanceStatus> = {}
    for (const s of students) {
      next[s.studentId] = statuses[s.studentId] === "excused" ? "excused" : "present"
    }
    setStatuses(next)
    toast.success(`Marked ${students.length} students Present`)
  }

  const unmarkedStudents = students.filter((s) => !statuses[s.studentId])
  const unmarkedCount = unmarkedStudents.length
  const totalCount = students.length
  const presentCount = students.filter(
    (s) => statuses[s.studentId] === "present"
  ).length
  const absentStudents = students.filter(
    (s) => statuses[s.studentId] === "absent"
  )
  const lateCount = students.filter(
    (s) => statuses[s.studentId] === "late"
  ).length

  const performSave = async (targetStatus: "draft" | "submitted") => {
    const activeClass = classAllocs.find(
      (c) => c.sectionId === selectedSectionId
    )
    const activeSubject = subjectAllocs.find(
      (s) =>
        s.sectionId === selectedSectionId && s.subjectId === selectedSubjectId
    )
    if (!activeClass) return

    if (targetStatus === "submitted" && unmarkedCount > 0) {
      toast.error(`Please mark attendance for all students before submission (${unmarkedCount} unmarked).`)
      return
    }

    if (
      targetStatus === "submitted" &&
      isAlreadySubmittedEditable &&
      !correctionReason.trim()
    ) {
      toast.error("Please enter a reason for modifying this submitted slot.")
      return
    }

    setSavingAction(targetStatus)
    try {
      const saved = unwrapTeacherAction(
        await submitAttendanceAction({
          sessionId: matchingSession?.id,
          institutionId: activeClass.institutionId,
          academicYearId: academicYear,
          classId: activeClass.classId,
          className: activeClass.className,
          sectionId: activeClass.sectionId,
          section: activeClass.section,
          subjectId: activeSubject?.subjectId,
          subjectName: activeSubject?.subjectName ?? "General Subject",
          date: selectedDate,
          period: Number(selectedPeriod),
          status: targetStatus,
          correctionReason: isAlreadySubmittedEditable
            ? correctionReason.trim()
            : undefined,
          records: students.map((student) => ({
            studentId: student.studentId,
            rollNo: student.rollNo,
            studentName: student.fullName,
            status: statuses[student.studentId] ?? "present",
          })),
        })
      )

      setSessions((prev) => {
        const idx = prev.findIndex((s) => s.id === saved.id)
        if (idx >= 0) {
          const copy = [...prev]
          copy[idx] = saved
          return copy
        }
        return [saved, ...prev]
      })

      setConfirmOpen(false)
      setCorrectionReason("")
      toast.success(
        targetStatus === "submitted"
          ? `Attendance submitted for ${saved.className}-${saved.section} (Period ${saved.period})`
          : `Draft saved for ${saved.className}-${saved.section} (Period ${saved.period})`
      )
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to save attendance."
      )
    } finally {
      setSavingAction(null)
    }
  }

  if (loading) {
    return (
      <LoadingState
        title="Loading Attendance Register"
        description="Fetching assigned sections, timetable slots, and student rosters..."
      />
    )
  }

  if (error) {
    return (
      <ErrorState
        title="Unable to load attendance register"
        description={error}
        onRetry={() => void retryInitial()}
      />
    )
  }

  const activeClass = classAllocs.find((c) => c.sectionId === selectedSectionId)
  const sectionSubjects = React.useMemo(() => {
    const matched = subjectAllocs.filter(
      (s) =>
        s.sectionId === selectedSectionId ||
        (activeClass &&
          s.className.toLowerCase() === activeClass.className.toLowerCase() &&
          s.section.toLowerCase() === activeClass.section.toLowerCase())
    )
    return matched.length > 0 ? matched : subjectAllocs
  }, [subjectAllocs, selectedSectionId, activeClass])
  const filteredStudents = students.filter((student) => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return true
    return (
      student.fullName.toLowerCase().includes(q) ||
      student.rollNo.toLowerCase().includes(q)
    )
  })

  const activeSubject = sectionSubjects.find(
    (s) => s.subjectId === selectedSubjectId
  ) || subjectAllocs.find(
    (s) =>
      s.sectionId === selectedSectionId && s.subjectId === selectedSubjectId
  )
  const resolvedDaySlots = resolveAutoSlots(
    timetable,
    activeClass,
    activeSubject,
    selectedDate
  )
  const activeSlotObj =
    resolvedDaySlots.find((s) => String(s.period ?? 1) === selectedPeriod) ??
    resolvedDaySlots[0]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Mark Daily Attendance"
        subtitle="Select class, subject, and date to record student attendance."
        badge={
          matchingSession ? (
            <StatusBadge
              status={
                matchingSession.status === "locked"
                  ? "Locked"
                  : matchingSession.status === "submitted"
                    ? "Published"
                    : "Draft"
              }
            />
          ) : (
            <Badge variant="outline">New Session</Badge>
          )
        }
        action={
          role === "class_teacher" ? (
            <Button
              asChild
              variant="outline"
              className="w-full sm:w-auto rounded-xl border-[#E5E9EF] text-[#123B5A] hover:bg-[#EEF1F5] hover:text-[#123B5A]"
            >
              <Link href={`/campus/${slug}/teacher/class-teacher/attendance`} prefetch={false}>
                <LayoutGrid className="mr-1.5 size-4" />
                Section Full-Day Attendance
              </Link>
            </Button>
          ) : undefined
        }
      />

      {/* Top Filter Bar */}
      <Card className="py-4">
        <CardContent className="grid gap-4 px-5 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="att-section">Class & Section</Label>
            <Select
              value={selectedSectionId}
              onValueChange={(val) => void handleSectionChange(val)}
            >
              <SelectTrigger id="att-section" className="w-full">
                <SelectValue placeholder="Select class & section" />
              </SelectTrigger>
              <SelectContent>
                {Array.from(
                  new Map(classAllocs.map((c) => [c.sectionId, c])).values()
                ).map((alloc) => (
                  <SelectItem key={alloc.sectionId} value={alloc.sectionId}>
                    {alloc.className} - Section {alloc.section} (
                    {alloc.studentCount})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="att-subject">Subject</Label>
            <Select
              value={selectedSubjectId}
              onValueChange={handleSubjectChange}
            >
              <SelectTrigger id="att-subject" className="w-full">
                <SelectValue placeholder="Select subject" />
              </SelectTrigger>
              <SelectContent>
                {Array.from(
                  new Map(sectionSubjects.map((s) => [s.subjectId, s])).values()
                ).map((sub) => (
                  <SelectItem key={sub.subjectId} value={sub.subjectId}>
                    {sub.subjectName} ({sub.subjectCode})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="att-date">Date</Label>
            <Input
              id="att-date"
              type="date"
              value={selectedDate}
              onChange={(e) =>
                handleSlotOrDateChange(e.target.value)
              }
            />
          </div>
        </CardContent>
      </Card>

      {/* Lock / Duplicate Submission Rule Banners */}
      {isAcademicYearClosed && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-error/30 bg-error/10 p-4 text-[13.5px] text-red-900"
        >
          <Lock className="mt-0.5 size-5 shrink-0 text-error" />
          <div>
            <p className="font-semibold">
              Academic Year {academicYear} is Closed (Read-Only)
            </p>
            <p className="mt-0.5 text-red-800/90">
              Attendance registers for past academic years are permanently locked. Switch back to active AY {activeAcademicYear} in the header to mark or edit attendance.
            </p>
          </div>
        </div>
      )}

      {!isAcademicYearClosed && isSessionLocked && matchingSession && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-brand/25 bg-brand/8 p-4 text-[13.5px] text-brand"
        >
          <Lock className="mt-0.5 size-5 shrink-0 text-brand" />
          <div>
            <p className="font-semibold">
              Slot Locked — Duplicate Submission Blocked
            </p>
            <p className="mt-0.5 text-slate-700">
              Attendance for {matchingSession.className}-
              {matchingSession.section} on {matchingSession.date} (Period{" "}
              {matchingSession.period}) is{" "}
              {matchingSession.status === "locked"
                ? "locked by administration"
                : "past its edit window"}
              . Modifications require Campus Admin unlock.
            </p>
          </div>
        </div>
      )}

      {!isAcademicYearClosed && isAlreadySubmittedEditable && matchingSession && (
        <div
          role="status"
          className="flex flex-col justify-between gap-3 rounded-xl border border-warning/35 bg-warning/10 p-4 text-[13.5px] text-amber-950 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning" />
            <div>
              <p className="font-semibold">
                Already Submitted — Edit Window Open
              </p>
              <p className="mt-0.5 text-amber-900">
                Duplicate submissions are prevented. You may submit a correction while the edit window is open (mandatory correction reason required).
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Live Summary Cards */}
      <div
        aria-label="Live Attendance Summary"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
      >
        <Card className="rounded-xl border-[#E5E9EF] bg-white px-4 py-3 shadow-xs">
          <p className="text-xs font-semibold text-[#788391]">Total</p>
          <p className="mt-1 text-2xl font-bold text-[#202936]">{totalCount}</p>
        </Card>
        <Card
          className={cn(
            "rounded-xl px-4 py-3 shadow-xs",
            unmarkedCount > 0
              ? "border-amber-300 bg-amber-50/70"
              : "border-[#E5E9EF] bg-white"
          )}
        >
          <p className="text-xs font-semibold text-[#788391]">Unmarked</p>
          <p
            className={cn(
              "mt-1 text-2xl font-bold",
              unmarkedCount > 0 ? "text-amber-800" : "text-[#202936]"
            )}
          >
            {unmarkedCount}
          </p>
        </Card>
        <Card className="rounded-xl border-emerald-200 bg-emerald-50/50 px-4 py-3 shadow-xs">
          <p className="text-xs font-semibold text-emerald-700">Present</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{presentCount}</p>
        </Card>
        <Card className="rounded-xl border-rose-200 bg-rose-50/50 px-4 py-3 shadow-xs">
          <p className="text-xs font-semibold text-rose-700">Absent</p>
          <p className="mt-1 text-2xl font-bold text-rose-700">{absentStudents.length}</p>
        </Card>
        <Card className="col-span-2 sm:col-span-1 rounded-xl border-amber-200 bg-amber-50/50 px-4 py-3 shadow-xs">
          <p className="text-xs font-semibold text-amber-700">Late</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">{lateCount}</p>
        </Card>
      </div>

      {/* Fast Student Grid / Table */}
      <Card>
        <CardHeader className="space-y-4 border-b border-[#E5E9EF] pb-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <CalendarCheck className="size-4 text-primary" />
                {activeClass
                  ? `${activeClass.className} - Section ${activeClass.section}`
                  : "Section Register"}{" "}
                · {activeSubject?.subjectName ?? "Subject"}
              </CardTitle>
              <CardDescription className="mt-1">
                {selectedDate} · Period {selectedPeriod}
                {activeSlotObj?.startTime && activeSlotObj?.endTime
                  ? ` (${activeSlotObj.startTime} – ${activeSlotObj.endTime})`
                  : ""}
                {" "}· Each student must be explicitly marked. Use &apos;Mark All Present&apos; to expedite, then adjust exceptions.
              </CardDescription>
            </div>
            {resolvedDaySlots.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {resolvedDaySlots.map((sl) => {
                  const pStr = String(sl.period ?? 1)
                  const isActiveP = selectedPeriod === pStr
                  return (
                    <Button
                      key={sl.id}
                      type="button"
                      size="sm"
                      variant={isActiveP ? "default" : "outline"}
                      className={cn(
                        "h-8 rounded-lg text-xs",
                        isActiveP && "bg-[#123B5A] text-white"
                      )}
                      onClick={() => handleSlotOrDateChange(selectedDate, pStr)}
                    >
                      Period {pStr}
                      {sl.startTime ? ` (${sl.startTime})` : ""}
                    </Button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              disabled={isReadOnly || loadingStudents || students.length === 0}
              onClick={handleMarkAllPresent}
            >
              <CheckCheck className="size-4 text-success" />
              Mark All Present
            </Button>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student or roll no..."
                className="pl-9 w-full"
              />
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {loadingStudents ? (
            <LoadingState compact title="Loading section roster..." />
          ) : filteredStudents.length === 0 ? (
            <EmptyState
              compact
              title="No matching students"
              description="No students matched your search filter in this section."
            />
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table className="min-w-[620px]">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-24 sticky left-0 bg-white z-10 shadow-xs">Roll No</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead className="hidden md:table-cell">
                      Term Attendance
                    </TableHead>
                    <TableHead className="text-right">Status Toggle</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredStudents.map((student) => {
                    const current = statuses[student.studentId]
                    return (
                      <TableRow
                        key={student.studentId}
                        className={cn(!current && "bg-amber-50/20")}
                      >
                        <TableCell className="font-mono text-[13px] font-semibold sticky left-0 bg-white z-10 shadow-xs">
                          {student.rollNo}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar size="sm">
                              <AvatarFallback className="bg-brand/12 text-[11px] font-semibold text-brand">
                                {getInitials(student.fullName)}
                              </AvatarFallback>
                            </Avatar>
                            <div>
                              <div className="flex items-center gap-2">
                                <p className="text-[13.5px] font-semibold text-foreground">
                                  {student.fullName}
                                </p>
                                {!current && (
                                  <Badge
                                    variant="outline"
                                    className="border-amber-400 bg-amber-50 text-[10px] font-bold text-amber-900"
                                  >
                                    Not Marked
                                  </Badge>
                                )}
                              </div>
                              <p className="font-mono text-[11.5px] text-muted-foreground">
                                {student.admissionNo}
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="hidden md:table-cell">
                          <span
                            className={cn(
                              "text-[13px] font-semibold",
                              student.attendancePercent === null ||
                                student.attendancePercent === undefined
                                ? "text-muted-foreground font-normal"
                                : student.attendancePercent < 75
                                  ? "text-error"
                                  : "text-muted-foreground"
                            )}
                          >
                            {student.attendancePercent !== null &&
                            student.attendancePercent !== undefined
                              ? `${student.attendancePercent}%`
                              : "N/A"}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <div
                            role="group"
                            aria-label={`Attendance status for ${student.fullName}`}
                            className="inline-flex flex-wrap items-center justify-end gap-1.5"
                          >
                            {current === "excused" && (
                              <Badge
                                variant="outline"
                                className="rounded-full border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#123B5A]"
                              >
                                Approved Leave (Excused)
                              </Badge>
                            )}
                            {STATUS_PILLS.map((pill) => {
                              const active = current === pill.value
                              return (
                                <button
                                  key={pill.value}
                                  type="button"
                                  data-button-style="preserve"
                                  disabled={isReadOnly}
                                  aria-pressed={active}
                                  onClick={() =>
                                    setStatuses((prev) => ({
                                      ...prev,
                                      [student.studentId]: pill.value,
                                    }))
                                  }
                                  className={cn(
                                    "rounded-full border px-3 py-1 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-60",
                                    active
                                      ? pill.activeClass
                                      : cn(
                                          "border-border bg-card text-muted-foreground",
                                          pill.hoverClass
                                        )
                                  )}
                                >
                                  {pill.label}
                                </button>
                              )
                            })}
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
        {!isReadOnly && (
          <CardFooter className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 border-t pt-4">
            {!isAlreadySubmittedEditable && (
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={submitting || loadingStudents}
                onClick={() => void performSave("draft")}
              >
                {savingAction === "draft" ? (
                  <Loader2 className="size-4 animate-spin text-muted-foreground" />
                ) : (
                  <Save className="size-4" />
                )}
                {savingAction === "draft" ? "Saving..." : "Save Draft"}
              </Button>
            )}
            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={submitting || loadingStudents || students.length === 0 || unmarkedCount > 0}
              onClick={() => {
                if (unmarkedCount > 0) {
                  toast.error(`Please review and mark all students before submission (${unmarkedCount} unmarked).`)
                  return
                }
                setConfirmOpen(true)
              }}
            >
              <Send className="size-4" />
              {isAlreadySubmittedEditable
                ? "Submit Correction"
                : "Submit Attendance"}
            </Button>
          </CardFooter>
        )}
      </Card>

      {/* Confirmation Modal */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto w-[calc(100vw-2rem)] sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {isAlreadySubmittedEditable
                ? "Confirm Attendance Correction"
                : "Confirm Attendance Submission"}
            </DialogTitle>
            <DialogDescription>
              {activeClass?.className} - Section {activeClass?.section} ·{" "}
              {activeSubject?.subjectName ?? "General Subject"} · {selectedDate} (Period{" "}
              {selectedPeriod})
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-xl border bg-muted/30 p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Academic Year:</span>
                <span className="font-semibold text-foreground">AY {academicYear}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Record Context:</span>
                <span className="font-semibold text-foreground">
                  {matchingSession
                    ? matchingSession.status === "submitted"
                      ? "Updating Submitted Session"
                      : "Updating Saved Draft"
                    : "New Unsaved Session"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Reviewed Students:</span>
                <span className="font-semibold text-emerald-700">
                  {totalCount - unmarkedCount} of {totalCount} Marked (100%)
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-xl border bg-muted/40 p-3 text-center text-xs">
              <div>
                <p className="text-muted-foreground">Present</p>
                <p className="mt-0.5 text-lg font-bold text-success">
                  {presentCount}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Absent</p>
                <p className="mt-0.5 text-lg font-bold text-error">
                  {absentStudents.length}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Late</p>
                <p className="mt-0.5 text-lg font-bold text-amber-600">
                  {lateCount}
                </p>
              </div>
            </div>

            <div className="rounded-xl border p-3.5">
              <div className="flex items-center justify-between">
                <p className="text-[13px] font-semibold text-foreground">
                  Total Absent Students: {absentStudents.length}
                </p>
                {absentStudents.length === 0 && (
                  <Badge
                    variant="outline"
                    className="border-success/30 bg-success/10 text-success"
                  >
                    100% Present
                  </Badge>
                )}
              </div>
              {absentStudents.length > 0 && (
                <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto text-[13px] text-muted-foreground">
                  {absentStudents.map((s) => (
                    <li key={s.studentId} className="flex items-center gap-2">
                      <AlertCircle className="size-3.5 shrink-0 text-error" />
                      <span className="font-mono text-xs">{s.rollNo}</span>
                      <span className="font-medium text-foreground">
                        {s.fullName}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {isAlreadySubmittedEditable && (
              <div className="space-y-1.5">
                <Label htmlFor="correction-reason">
                  Reason for correction <span className="text-error">*</span>
                </Label>
                <Textarea
                  id="correction-reason"
                  rows={2}
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  placeholder="e.g., Student arrived late / Approved leave record updated"
                />
              </div>
            )}

            <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
              <Clock className="size-3.5" />
              Once submitted, edits remain open until the end-of-day edit window closes.
            </p>
          </div>

          <DialogFooter className="flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => setConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="w-full sm:w-auto"
              disabled={submitting}
              onClick={() => void performSave("submitted")}
            >
              {savingAction === "submitted" ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Submitting...
                </>
              ) : (
                "Confirm & Submit"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

