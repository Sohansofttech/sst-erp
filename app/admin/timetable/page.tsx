"use client";

import React, { useState, useMemo, useEffect, useCallback } from "react";
import { useInstitution } from "@/lib/store";
import { useDivision, ALL_DIVISIONS_ID } from "@/lib/division-store";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert } from "@/components/ui/alert";
import {
  Clock,
  Plus,
  Trash2,
  Calendar,
  Layers,
  Building,
  User,
  Users,
  Copy,
  AlertTriangle,
  Settings,
  Check,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  TimetableSlot,
  TimetableDayOfWeek,
  PeriodConfig,
  SubjectType,
} from "@/types/institution";
import {
  validatePeriodSchedule,
  type PeriodScheduleEntry,
} from "@/lib/timetable/period-schedule";

const DAYS_OF_WEEK: TimetableDayOfWeek[] = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function getWeekStart(date: Date): Date {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const daysSinceMonday = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - daysSinceMonday);
  return start;
}

function shiftWeek(date: Date, amount: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + amount * 7);
  return next;
}

function getWeekEnd(date: Date): Date {
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  end.setDate(end.getDate() + 5);
  return end;
}

function getBreakLabel(label: string): string {
  const normalized = label.toLowerCase();
  if (normalized.includes("tea")) return "Tea";
  if (normalized.includes("lunch")) return "Lunch";
  return label;
}

function formatWeekDate(date: Date): string {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(date);
}

function toPeriodConfig(period: PeriodScheduleEntry): PeriodConfig {
  return {
    id: period.id,
    periodNumber: period.periodNumber,
    label: period.label,
    startTime: period.startTime,
    endTime: period.endTime,
    type: period.type,
    durationMinutes: period.durationMinutes,
    isBreak: period.type === "Break",
  };
}

type TimetableFacultyOption = {
  id: string;
  userId: string;
  employeeId: string;
  fullName: string;
  departmentName: string;
  designation: string;
  status: "Active" | "On Leave";
  divisionLinked: boolean;
};

export default function TimetablePage() {
  const { activeDivisionId, activeDivision } = useDivision();
  const {
    academicYears,
    activeAcademicYear,
    courses,
    classes,
    sections,
    subjects,
    periodConfigs,
    updatePeriodConfigs,
    checkTimetableConflicts,
    getSubjectAllocationStats,
    getAvailableRooms,
  } = useInstitution();

  // Academic Year & Term Context
  const [selectedAYId, setSelectedAYId] = useState<string>(
    activeAcademicYear?.id || academicYears[0]?.id || "ay-2026-27"
  );
  const currentAY = useMemo(
    () => academicYears.find((ay) => ay.id === selectedAYId) || academicYears[0],
    [academicYears, selectedAYId]
  );
  const [selectedTermId, setSelectedTermId] = useState<string>(
    currentAY?.terms.find((t) => t.isCurrent)?.id || currentAY?.terms[0]?.id || "term-odd-2026"
  );
  const resolvedSelectedTermId = useMemo(() => {
    if (currentAY?.terms.some((term) => term.id === selectedTermId)) return selectedTermId;
    return currentAY?.terms.find((term) => term.isCurrent)?.id || currentAY?.terms[0]?.id || "";
  }, [currentAY, selectedTermId]);

  // View Mode: "class" | "teacher" | "day"
  const [viewMode, setViewMode] = useState<"class" | "teacher" | "day">("class");

  // Selection states for Class View
  const [selectedCourseId, setSelectedCourseId] = useState<string>(courses[0]?.id || "");
  const filteredClasses = useMemo(
    () => classes.filter((c) => !selectedCourseId || c.courseId === selectedCourseId),
    [classes, selectedCourseId]
  );

  const [selectedClassId, setSelectedClassId] = useState<string>(
    filteredClasses[0]?.id || classes[0]?.id || ""
  );

  const filteredSections = useMemo(
    () => sections.filter((s) => s.classId === selectedClassId),
    [sections, selectedClassId]
  );

  const [selectedSectionId, setSelectedSectionId] = useState<string>("");

  const effectiveSectionId = useMemo(() => {
    if (filteredSections.some((s) => s.id === selectedSectionId)) {
      return selectedSectionId;
    }
    return filteredSections[0]?.id || "";
  }, [filteredSections, selectedSectionId]);

  // Selected entities objects
  const activeClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId),
    [classes, selectedClassId]
  );
  const activeSection = useMemo(
    () => sections.find((s) => s.id === effectiveSectionId),
    [sections, effectiveSectionId]
  );

  // Selection state for Teacher View
  const [selectedTeacherId, setSelectedTeacherId] = useState("");

  // Selection state for Day Master View
  const [selectedDay, setSelectedDay] = useState<TimetableDayOfWeek>("Monday");
  const [weekStart, setWeekStart] = useState(() => getWeekStart(new Date()));

  // Slot Modal States
  const [isSlotModalOpen, setIsSlotModalOpen] = useState(false);
  const [editingSlot, setEditingSlot] = useState<TimetableSlot | null>(null);

  // Form State for Slot
  const [slotDay, setSlotDay] = useState<TimetableDayOfWeek>("Monday");
  const [slotPeriodConfigId, setSlotPeriodConfigId] = useState<string>(
    periodConfigs.find((p) => !p.isBreak)?.id || "p-1"
  );
  const [slotStartTime, setSlotStartTime] = useState<string>("09:00");
  const [slotEndTime, setSlotEndTime] = useState<string>("09:50");
  const [slotSubjectId, setSlotSubjectId] = useState<string>("");
  const [slotTeacherId, setSlotTeacherId] = useState<string>("");
  const [slotRoomNumber, setSlotRoomNumber] = useState<string>("");
  const [slotRemarks, setSlotRemarks] = useState<string>("");

  // Period Config Modal
  const [isPeriodModalOpen, setIsPeriodModalOpen] = useState(false);
  const [periodDraft, setPeriodDraft] = useState<PeriodConfig[]>(periodConfigs);
  const [isLoadingPeriodSchedule, setIsLoadingPeriodSchedule] = useState(false);
  const [isSavingPeriodSchedule, setIsSavingPeriodSchedule] = useState(false);
  const [isPeriodScheduleReady, setIsPeriodScheduleReady] = useState(false);
  const [periodScheduleError, setPeriodScheduleError] = useState<string | null>(null);

  // Clear Day confirmation/persistence state
  const [isClearingDay, setIsClearingDay] = useState(false);

  // Copy Schedule Modal
  const [isCopyModalOpen, setIsCopyModalOpen] = useState(false);
  const [isCopyingSchedule, setIsCopyingSchedule] = useState(false);
  const [copySourceDay, setCopySourceDay] = useState<TimetableDayOfWeek>("Monday");
  const [copyTargetDay, setCopyTargetDay] = useState<TimetableDayOfWeek>("Tuesday");

  // Notifications
  const [toastMessage, setToastMessage] = useState<{
    type: "success" | "error" | "info" | "warning";
    text: string;
  } | null>(null);

  const showToast = (type: "success" | "error" | "info" | "warning", text: string) => {
    setToastMessage({ type, text });
    setTimeout(() => setToastMessage(null), 5000);
  };

  // Live Backend Data Integration
  const [liveTimetableSlots, setLiveTimetableSlots] = useState<TimetableSlot[]>([]);
  const [liveStaffList, setLiveStaffList] = useState<TimetableFacultyOption[]>([]);
  const [liveSubjectsList, setLiveSubjectsList] = useState<any[]>([]);
  const [isLoadingFaculty, setIsLoadingFaculty] = useState(true);
  const [facultyError, setFacultyError] = useState<string | null>(null);
  const [loadingLive, setLoadingLive] = useState<boolean>(true);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [isSavingSlot, setIsSavingSlot] = useState<boolean>(false);

  // Fetch live timetable slots and subjects from the institution-scoped APIs.
  const fetchLiveTimetableData = useCallback(async () => {
    setLoadingLive(true);
    setLiveError(null);
    try {
      const timetableParams = new URLSearchParams();
      if (activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID) {
        timetableParams.set("divisionId", activeDivisionId);
      }
      if (viewMode === "teacher" && selectedTeacherId) {
        timetableParams.set("teacherId", selectedTeacherId);
      }
      if (selectedAYId) timetableParams.set("academicYearId", selectedAYId);
      if (resolvedSelectedTermId) timetableParams.set("academicTermId", resolvedSelectedTermId);
      if (viewMode !== "teacher") {
        if (selectedClassId) timetableParams.set("classId", selectedClassId);
        if (activeClass?.courseId) timetableParams.set("courseId", activeClass.courseId);
        if (effectiveSectionId) timetableParams.set("sectionId", effectiveSectionId);
      }
      const queryString = timetableParams.toString();
      const timetableUrl = `/api/admin/timetable${queryString ? `?${queryString}` : ""}`;
      const [slotsRes, subjectsRes] = await Promise.all([
        fetch(timetableUrl, { credentials: "include", cache: "no-store" }),
        fetch("/api/admin/academics/subjects"),
      ]);

      const [slotsJson, subjectsJson] = await Promise.all([
        slotsRes.json().catch(() => null),
        subjectsRes.ok ? subjectsRes.json().catch(() => null) : Promise.resolve(null),
      ]);
      if (!slotsRes.ok) {
        const apiError =
          slotsJson && typeof slotsJson === "object" && typeof slotsJson.error === "string"
            ? slotsJson.error
            : null;
        throw new Error(apiError || `Unable to load timetable (HTTP ${slotsRes.status}).`);
      }
      if (!slotsJson.success || !Array.isArray(slotsJson.data)) {
        throw new Error(`Timetable service returned an invalid response (HTTP ${slotsRes.status}).`);
      }

      const dayMap: Record<string, TimetableDayOfWeek> = {
        MONDAY: "Monday",
        TUESDAY: "Tuesday",
        WEDNESDAY: "Wednesday",
        THURSDAY: "Thursday",
        FRIDAY: "Friday",
        SATURDAY: "Saturday",
      };

      const mappedSlots: TimetableSlot[] = slotsJson.data
        .filter((slot: { dayOfWeek?: string }) => slot.dayOfWeek !== "SUNDAY")
        .map((s: any) => {
          const rawDay = (s.dayOfWeek || "MONDAY").toUpperCase();
          const mappedDay = dayMap[rawDay] || "Monday";
          const teacherUser = s.teacher?.user;
          const teacherName = teacherUser
            ? teacherUser.fullName || teacherUser.name
            : s.teacher?.employeeId || "Faculty Member";

          return {
            id: s.id,
            academicYearId: s.academicYearId || selectedAYId,
            academicYearName: currentAY?.name || "2026-2027",
            termId: s.academicTermId || resolvedSelectedTermId,
            termName: "Current Term",
            courseId: s.courseId || s.course?.id || selectedCourseId,
            courseName: s.course?.name || "Academic Program",
            classId: s.sectionRel?.classId || selectedClassId,
            className: s.sectionRel?.class?.name || s.course?.name || activeClass?.name || "Class",
            sectionId: s.sectionId || effectiveSectionId,
            sectionName: s.sectionRel?.name || (s.section ? `Section ${s.section}` : "Section A"),
            dayOfWeek: mappedDay,
            periodNumber: 1,
            periodConfigId: s.periodConfigId || "p-1",
            startTime: s.startTime || "09:00",
            endTime: s.endTime || "09:50",
            subjectId: s.subjectId,
            subjectCode: s.subject?.code || "SUB",
            subjectName: s.subject?.name || "Subject",
            subjectType: (s.subject?.type === "PRACTICAL_LAB" ? "Practical Lab" : "Core Theory") as SubjectType,
            teacherId: s.teacherId || "",
            teacherName,
            teacherEmployeeId: s.teacher?.employeeId,
            roomNumber: s.roomNumber || "Main Hall",
            remarks: s.remarks || undefined,
          };
        });
      setLiveTimetableSlots(mappedSlots);
      setLiveSubjectsList(subjectsJson.success && Array.isArray(subjectsJson.data) ? subjectsJson.data : []);
    } catch (err: any) {
      console.warn("[TimetablePage] Live timetable fetch notice:", err.message);
      setLiveError(err.message || "Failed to load live timetable data from backend.");
      setLiveTimetableSlots([]);
      setLiveSubjectsList([]);
    } finally {
      setLoadingLive(false);
    }
  }, [selectedAYId, currentAY?.name, resolvedSelectedTermId, selectedCourseId, selectedClassId, activeClass, effectiveSectionId, activeDivisionId, viewMode, selectedTeacherId]);

  useEffect(() => {
    fetchLiveTimetableData();
  }, [fetchLiveTimetableData]);

  const fetchLiveFaculty = useCallback(async () => {
    setIsLoadingFaculty(true);
    setFacultyError(null);
    setLiveStaffList([]);
    setSlotTeacherId("");
    try {
      const divisionQuery =
        activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID
          ? `?divisionId=${encodeURIComponent(activeDivisionId)}`
          : "";
      const response = await fetch(`/api/admin/timetable/faculty${divisionQuery}`, {
        credentials: "include",
        cache: "no-store",
      });
      const result: unknown = await response.json().catch(() => null);
      const responseBody = result && typeof result === "object"
        ? result as { success?: unknown; error?: unknown; data?: unknown }
        : null;
      if (!response.ok) {
        throw new Error(
          typeof responseBody?.error === "string"
            ? responseBody.error
            : `Faculty request failed with HTTP ${response.status}.`
        );
      }
      if (responseBody?.success !== true || !Array.isArray(responseBody.data)) {
        throw new Error(`Faculty service returned an invalid response (HTTP ${response.status}).`);
      }
      const faculty = responseBody.data.filter(
        (candidate): candidate is TimetableFacultyOption =>
          !!candidate &&
          typeof candidate === "object" &&
          typeof (candidate as TimetableFacultyOption).id === "string" &&
          typeof (candidate as TimetableFacultyOption).userId === "string" &&
          typeof (candidate as TimetableFacultyOption).employeeId === "string" &&
          typeof (candidate as TimetableFacultyOption).fullName === "string" &&
          typeof (candidate as TimetableFacultyOption).departmentName === "string" &&
          typeof (candidate as TimetableFacultyOption).divisionLinked === "boolean"
      );
      if (faculty.length !== responseBody.data.length) {
        throw new Error("Faculty service returned an invalid faculty record.");
      }
      setLiveStaffList(faculty);
      setSelectedTeacherId((current) =>
        faculty.some((teacher) => teacher.id === current) ? current : faculty[0]?.id || ""
      );
    } catch (error: unknown) {
      setLiveStaffList([]);
      setFacultyError(error instanceof Error ? error.message : "Unable to load faculty.");
    } finally {
      setIsLoadingFaculty(false);
    }
  }, [activeDivisionId]);

  useEffect(() => {
    void fetchLiveFaculty();
  }, [fetchLiveFaculty]);

  // Live Timetable Slots from database (strict, no mock fallbacks)
  const effectiveTimetableSlots = useMemo(() => {
    return liveTimetableSlots;
  }, [liveTimetableSlots]);

  const effectiveStaff = useMemo(() => {
    return liveStaffList;
  }, [liveStaffList]);
  const resolvedSelectedTeacherId = effectiveStaff.some((teacher) => teacher.id === selectedTeacherId)
    ? selectedTeacherId
    : effectiveStaff[0]?.id || "";
  const activeTeacher = effectiveStaff.find((teacher) => teacher.id === resolvedSelectedTeacherId);

  // Combined Curriculum Subjects prioritizing live institutional subjects
  const effectiveSubjects = useMemo(() => {
    if (liveSubjectsList.length > 0) {
      return liveSubjectsList.map((sub: any) => ({
        id: sub.id,
        code: sub.code,
        name: sub.name,
        type: sub.type === "PRACTICAL_LAB" ? "Practical Lab" : "Core Theory",
        credits: sub.credits || 3,
        courseId: sub.courseId,
        hoursPerWeek: sub.hoursPerWeek || 3,
        allocatedTeacherId: sub.allocatedTeacherId || undefined,
        allocatedTeacherName: sub.allocatedTeacherName || undefined,
      }));
    }
    return subjects;
  }, [liveSubjectsList, subjects]);

  // Filtered Slots for the current Class & Section
  const classSectionSlots = useMemo(() => {
    return effectiveTimetableSlots.filter((slot) => {
      const matchAY = !selectedAYId || slot.academicYearId === selectedAYId;
      const matchTerm = !resolvedSelectedTermId || slot.termId === resolvedSelectedTermId;
      const matchClass = slot.classId === selectedClassId;
      const matchSection = slot.sectionId === effectiveSectionId;
      return matchAY && matchTerm && matchClass && matchSection;
    });
  }, [effectiveTimetableSlots, selectedAYId, resolvedSelectedTermId, selectedClassId, effectiveSectionId]);

  // Filtered Slots for selected Teacher
  const teacherSlots = useMemo(() => {
    return effectiveTimetableSlots.filter((slot) => {
      const matchAY = !selectedAYId || slot.academicYearId === selectedAYId;
      const matchTerm = !resolvedSelectedTermId || slot.termId === resolvedSelectedTermId;
      const matchTeacher = slot.teacherId === resolvedSelectedTeacherId;
      return matchAY && matchTerm && matchTeacher;
    });
  }, [effectiveTimetableSlots, selectedAYId, resolvedSelectedTermId, resolvedSelectedTeacherId]);

  const sectionStats = useMemo(() => {
    const scheduledTeachers = new Set(
      classSectionSlots.map((slot) => slot.teacherId).filter(Boolean)
    ).size;
    const availablePeriods = DAYS_OF_WEEK.length * periodConfigs.filter((period) => !period.isBreak).length;
    const freePeriods = Math.max(0, availablePeriods - classSectionSlots.length);
    const totalMinutes = classSectionSlots.reduce((total, slot) => {
      const [startHour, startMinute] = slot.startTime.split(":").map(Number);
      const [endHour, endMinute] = slot.endTime.split(":").map(Number);
      return total + Math.max(0, endHour * 60 + endMinute - (startHour * 60 + startMinute));
    }, 0);

    return {
      sessions: classSectionSlots.length,
      freePeriods,
      scheduledTeachers,
      weeklyHours: (totalMinutes / 60).toFixed(1),
    };
  }, [classSectionSlots, periodConfigs]);

  // Subjects belonging to active class
  const classSubjects = useMemo(() => {
    const activeCourseId = activeClass?.courseId || selectedCourseId;
    return effectiveSubjects.filter((s: any) => !activeCourseId || s.courseId === activeCourseId || !s.courseId);
  }, [effectiveSubjects, activeClass, selectedCourseId]);

  // Available room suggestions
  const availableRoomsList = useMemo(() => getAvailableRooms(), [getAvailableRooms]);

  // Live Conflict Detection for current modal form values
  const currentFormConflicts = useMemo(() => {
    if (!isSlotModalOpen) return { hasConflicts: false, canProceed: true, conflicts: [] };

    return checkTimetableConflicts({
      id: editingSlot?.id,
      academicYearId: selectedAYId,
      termId: resolvedSelectedTermId,
      dayOfWeek: slotDay,
      startTime: slotStartTime,
      endTime: slotEndTime,
      teacherId: slotTeacherId,
      roomNumber: slotRoomNumber,
      classId: selectedClassId,
      sectionId: effectiveSectionId,
    });
  }, [
    isSlotModalOpen,
    editingSlot,
    selectedAYId,
    resolvedSelectedTermId,
    slotDay,
    slotStartTime,
    slotEndTime,
    slotTeacherId,
    slotRoomNumber,
    selectedClassId,
    effectiveSectionId,
    checkTimetableConflicts,
  ]);

  // Open Add Slot Modal
  const handleOpenAddSlot = (day?: TimetableDayOfWeek, periodConf?: PeriodConfig) => {
    setEditingSlot(null);
    setSlotDay(day || "Monday");

    const p = periodConf || periodConfigs.find((p) => !p.isBreak) || periodConfigs[0];
    setSlotPeriodConfigId(p.id);
    setSlotStartTime(p.startTime);
    setSlotEndTime(p.endTime);

    // Default subject to first available in class
    const defaultSubj = classSubjects[0];
    setSlotSubjectId(defaultSubj?.id || "");

    // Try to auto-select teacher allocated to subject, or fallback
    if (defaultSubj?.allocatedTeacherName) {
      const matchedTeacher = effectiveStaff.find(
        (st: any) =>
          st.fullName.toLowerCase().includes(defaultSubj.allocatedTeacherName!.toLowerCase()) ||
          (st.lastName && defaultSubj.allocatedTeacherName!.toLowerCase().includes(st.lastName.toLowerCase()))
      );
      setSlotTeacherId(matchedTeacher?.id || effectiveStaff[0]?.id || "");
    } else {
      setSlotTeacherId(effectiveStaff[0]?.id || "");
    }

    // Default room from active section
    setSlotRoomNumber(activeSection?.roomNumber || availableRoomsList[0] || "LH-301, Ramanujan Block");
    setSlotRemarks("");
    setIsSlotModalOpen(true);
  };

  // Open Edit Slot Modal
  const handleOpenEditSlot = (slot: TimetableSlot) => {
    setEditingSlot(slot);
    setSlotDay(slot.dayOfWeek);
    setSlotPeriodConfigId(slot.periodConfigId);
    setSlotStartTime(slot.startTime);
    setSlotEndTime(slot.endTime);
    setSlotSubjectId(slot.subjectId);
    setSlotTeacherId(slot.teacherId);
    setSlotRoomNumber(slot.roomNumber);
    setSlotRemarks(slot.remarks || "");
    setIsSlotModalOpen(true);
  };

  // When user selects a Period preset in modal, auto-update times
  const handlePeriodPresetChange = (periodId: string) => {
    setSlotPeriodConfigId(periodId);
    const p = periodConfigs.find((pc) => pc.id === periodId);
    if (p) {
      setSlotStartTime(p.startTime);
      setSlotEndTime(p.endTime);
    }
  };

  // When user selects a Subject in modal, try to match teacher
  const handleSubjectChange = (subjectId: string) => {
    setSlotSubjectId(subjectId);
    const subj = effectiveSubjects.find((s) => s.id === subjectId);
    if (subj?.allocatedTeacherName) {
      const matchedTeacher = effectiveStaff.find((st: any) =>
        st.fullName.toLowerCase().includes(subj.allocatedTeacherName!.toLowerCase())
      );
      if (matchedTeacher) {
        setSlotTeacherId(matchedTeacher.id);
      }
    }
  };

  // Handle Save Slot (Add or Update)
  const handleSaveSlot = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!slotSubjectId) {
      showToast("error", "Please select a curriculum subject.");
      return;
    }
    if (!slotTeacherId) {
      showToast("error", "Please assign a faculty instructor.");
      return;
    }
    if (!slotRoomNumber.trim()) {
      showToast("error", "Please assign a lecture room or lab venue.");
      return;
    }

    setIsSavingSlot(true);
    const normDay = slotDay.toUpperCase();

    try {
      const res = await fetch("/api/admin/timetable", {
        method: editingSlot ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingSlot ? { id: editingSlot.id } : {}),
          academicYearId: selectedAYId,
          academicTermId: resolvedSelectedTermId,
          sectionId: effectiveSectionId || undefined,
          section: activeSection?.name || "A",
          subjectId: slotSubjectId,
          teacherId: slotTeacherId,
          periodConfigId: slotPeriodConfigId,
          dayOfWeek: normDay,
          startTime: slotStartTime,
          endTime: slotEndTime,
          roomNumber: slotRoomNumber.trim(),
          remarks: slotRemarks.trim(),
          courseId: activeClass?.courseId || selectedCourseId,
          semester: activeClass?.semester,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to schedule slot.");
      }

      showToast(
        "success",
        editingSlot
          ? `Updated slot on ${slotDay} (${slotStartTime}-${slotEndTime}).`
          : `Scheduled slot on ${slotDay} (${slotStartTime}-${slotEndTime}).`
      );
      setIsSlotModalOpen(false);
      await fetchLiveTimetableData();
    } catch (err: any) {
      console.error("[handleSaveSlot] API error:", err);
      showToast("error", err.message || "Failed to schedule timetable slot.");
    } finally {
      setIsSavingSlot(false);
    }
  };

  // Delete slot
  const handleDeleteSlot = async (id: string, code: string, day: string) => {
    if (window.confirm(`Are you sure you want to delete the scheduled slot for ${code} on ${day}?`)) {
      try {
        const res = await fetch(`/api/admin/timetable?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        const data = await res.json();
        if (res.ok && data.success) {
          showToast("info", `Removed timetable slot for ${code}.`);
          await fetchLiveTimetableData();
          return;
        } else {
          showToast("error", data.error || `Could not remove timetable slot.`);
        }
      } catch (err: any) {
        console.error("[handleDeleteSlot] API error:", err);
        showToast("error", err.message || "Could not remove timetable slot.");
      }
    }
  };

  const handleOpenPeriodModal = async () => {
    setIsPeriodModalOpen(true);
    setIsPeriodScheduleReady(false);
    setPeriodScheduleError(null);
    setPeriodDraft(periodConfigs);

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(selectedAYId)) {
      setPeriodScheduleError("Select a saved academic year before loading or saving bell schedule changes.");
      return;
    }

    setIsLoadingPeriodSchedule(true);
    try {
      const response = await fetch(
        `/api/admin/timetable/periods?academicYearId=${encodeURIComponent(selectedAYId)}`,
        { credentials: "include", cache: "no-store" }
      );
      const result = await response.json();
      if (!response.ok || !result.success || !Array.isArray(result.data)) {
        throw new Error(result.error || "Unable to load the bell schedule.");
      }
      setPeriodDraft(result.data.map((period: PeriodScheduleEntry) => toPeriodConfig(period)));
      setIsPeriodScheduleReady(true);
    } catch (error: unknown) {
      setPeriodScheduleError(error instanceof Error ? error.message : "Unable to load the bell schedule.");
    } finally {
      setIsLoadingPeriodSchedule(false);
    }
  };

  const handleSavePeriodSchedule = async () => {
    const entries = periodDraft.map((period) => ({
      ...period,
      isBreak: period.type === "Break",
    }));
    const validation = validatePeriodSchedule(entries);
    if (!validation.valid) {
      setPeriodScheduleError(validation.error);
      return;
    }

    setIsSavingPeriodSchedule(true);
    setPeriodScheduleError(null);
    try {
      const response = await fetch("/api/admin/timetable/periods", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ academicYearId: selectedAYId, periods: entries }),
      });
      const result = await response.json();
      if (!response.ok || !result.success || !Array.isArray(result.data)) {
        throw new Error(result.error || "Unable to save the bell schedule.");
      }
      const savedPeriods = result.data.map((period: PeriodScheduleEntry) => toPeriodConfig(period));
      setPeriodDraft(savedPeriods);
      updatePeriodConfigs(savedPeriods);
      setIsPeriodScheduleReady(true);
      showToast("success", "Bell schedule saved. Existing timetable sessions were not changed.");
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Unable to save the bell schedule.";
      setPeriodScheduleError(message);
      showToast("error", message);
    } finally {
      setIsSavingPeriodSchedule(false);
    }
  };

  // Clear entire day for section
  const handleClearDay = async (day: TimetableDayOfWeek) => {
    const isUuid = (value: string) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
    if (
      !isUuid(selectedClassId) ||
      !isUuid(effectiveSectionId) ||
      !isUuid(selectedAYId) ||
      (resolvedSelectedTermId !== "" && !isUuid(resolvedSelectedTermId))
    ) {
      showToast("error", "Select a saved class, section, academic year and term before clearing a day.");
      return;
    }

    const dayDate = new Date(
      weekStart.getFullYear(),
      weekStart.getMonth(),
      weekStart.getDate() + DAYS_OF_WEEK.indexOf(day)
    );
    const dateLabel = dayDate.toLocaleDateString(undefined, {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    const scopeLabel = `${activeClass?.name || "Selected class"} / ${activeSection?.name || "Selected section"}`;
    const confirmation = [
      `Delete timetable sessions for ${scopeLabel}?`,
      `Day: ${day} (${dateLabel})`,
      `Academic year: ${currentAY?.name || selectedAYId}`,
      `Term: ${currentAY?.terms.find((term) => term.id === resolvedSelectedTermId)?.name || "Unspecified"}`,
      "Only records explicitly assigned to this class, section, day, year and term will be deleted.",
    ].join("\n");
    if (!window.confirm(confirmation)) return;

    const params = new URLSearchParams({
      classId: selectedClassId,
      sectionId: effectiveSectionId,
      dayOfWeek: day.toUpperCase(),
      academicYearId: selectedAYId,
    });
    if (resolvedSelectedTermId) params.set("academicTermId", resolvedSelectedTermId);
    if (activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID) {
      params.set("divisionId", activeDivisionId);
    }

    setIsClearingDay(true);
    try {
      const response = await fetch(`/api/admin/timetable/clear-day?${params.toString()}`, {
        method: "DELETE",
        credentials: "include",
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to clear the selected day.");
      }

      const { deletedCount, retainedUnscopedCount } = result.data;
      if (retainedUnscopedCount > 0) {
        showToast(
          "warning",
          `Deleted ${deletedCount} saved sessions. ${retainedUnscopedCount} legacy sessions without a complete year/term assignment were retained.`
        );
      } else {
        showToast("info", `Deleted ${deletedCount} session${deletedCount === 1 ? "" : "s"} for ${dateLabel}.`);
      }
      await fetchLiveTimetableData();
    } catch (error: unknown) {
      showToast("error", error instanceof Error ? error.message : "Unable to clear the selected day.");
    } finally {
      setIsClearingDay(false);
    }
  };

  // Execute Copy Day Schedule
  const handleExecuteCopy = async () => {
    if (copySourceDay === copyTargetDay) {
      showToast("warning", "Source day and target day must be different.");
      return;
    }

    setIsCopyingSchedule(true);
    try {
      const params = new URLSearchParams();
      if (activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID) {
        params.set("divisionId", activeDivisionId);
      }
      const query = params.toString();
      const response = await fetch(`/api/admin/timetable${query ? `?${query}` : ""}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          action: "duplicate-day",
          sourceDay: copySourceDay.toUpperCase(),
          targetDay: copyTargetDay.toUpperCase(),
          classId: selectedClassId,
          sectionId: effectiveSectionId,
          academicYearId: selectedAYId,
          academicTermId: resolvedSelectedTermId,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to duplicate the schedule.");
      }

      const { copiedCount, conflictCount } = result.data;
      if (copiedCount > 0) {
        showToast(
          "success",
          `Copied ${copiedCount} periods from ${copySourceDay} to ${copyTargetDay}.${
            conflictCount > 0 ? ` ${conflictCount} periods were skipped because of conflicts.` : ""
          }`
        );
      } else if (conflictCount > 0) {
        showToast("warning", `All ${conflictCount} periods were skipped because of scheduling conflicts.`);
      } else {
        showToast("warning", `No periods were scheduled on ${copySourceDay}.`);
      }
      setIsCopyModalOpen(false);
      await fetchLiveTimetableData();
    } catch (error: unknown) {
      showToast("error", error instanceof Error ? error.message : "Unable to duplicate the schedule.");
    } finally {
      setIsCopyingSchedule(false);
    }
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 max-w-md animate-in fade-in slide-in-from-top-4 duration-200">
          <Alert
            variant={
              toastMessage.type === "success"
                ? "success"
                : toastMessage.type === "error"
                ? "error"
                : toastMessage.type === "warning"
                ? "warning"
                : "info"
            }
          >
            {toastMessage.text}
          </Alert>
        </div>
      )}

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-1 flex items-center gap-2.5">
            <Clock className="h-6 w-6 text-[#123B5A]" />
            Timetable
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Construct weekly cohort timetables, allocate faculty teaching periods, and prevent scheduling conflicts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleOpenPeriodModal()}
            className="gap-1.5 text-slate-700 hover:text-slate-900 border-slate-300"
          >
            <Settings className="h-4 w-4 text-slate-500" />
            Bell Schedule / Periods
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsCopyModalOpen(true)}
            disabled={!effectiveSectionId}
            className="gap-1.5 text-slate-700 hover:text-slate-900 border-slate-300"
          >
            <Copy className="h-4 w-4 text-slate-500" />
            Duplicate Day Schedule
          </Button>

        </div>
      </div>

      {/* Top Academic Year, Term & View Mode Controls Bar */}
      <Card className="border-slate-200 shadow-sm bg-white">
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            {/* Academic Year Selector */}
            <div className="min-w-[170px]">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Academic Year</label>
              <select
                value={selectedAYId}
                onChange={(e) => setSelectedAYId(e.target.value)}
                className="w-full text-xs font-semibold bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#F5A000]/40"
              >
                {academicYears.map((ay) => (
                  <option key={ay.id} value={ay.id}>
                    AY {ay.name} {ay.isActive ? "(Active)" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-[140px]">
              <span className="block text-[11px] font-semibold text-slate-500 mb-1">Division</span>
              <div className="flex h-[34px] items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700">
                {activeDivisionId === ALL_DIVISIONS_ID
                  ? "All divisions"
                  : activeDivision?.name || "Division"}
              </div>
            </div>

            {/* Academic Term Selector */}
            <div className="min-w-[150px]">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Term</label>
              <select
                value={resolvedSelectedTermId}
                onChange={(e) => setSelectedTermId(e.target.value)}
                className="w-full text-xs font-semibold bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#F5A000]/40"
              >
                {currentAY?.terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} {t.isCurrent ? "• Current" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end gap-1">
              <div className="mr-1">
                <span className="block text-[11px] font-semibold text-slate-500 mb-1">Week</span>
                <div className="flex h-[34px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-2">
                  <button
                    type="button"
                    onClick={() => setWeekStart((current) => shiftWeek(current, -1))}
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    aria-label="Previous week"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="whitespace-nowrap text-xs font-semibold text-slate-700">
                    {formatWeekDate(weekStart)}
                    {" – "}
                    {formatWeekDate(getWeekEnd(weekStart))}
                  </span>
                  <button
                    type="button"
                    onClick={() => setWeekStart((current) => shiftWeek(current, 1))}
                    className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    aria-label="Next week"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setWeekStart(getWeekStart(new Date()))}
                className="h-[34px] text-xs"
              >
                This week
              </Button>
            </div>

            <Button
              onClick={() => handleOpenAddSlot()}
              disabled={!effectiveSectionId}
              className="ml-auto h-[34px] gap-2 bg-[#123B5A] hover:bg-[#0D2F49] text-white shadow-sm"
            >
              <Plus className="h-4 w-4" />
              Add Schedule
            </Button>
          </div>

          {/* View Mode Tabs */}
          <div className="flex flex-wrap items-center gap-1 border-t border-slate-100 pt-3">
            <button
              onClick={() => setViewMode("class")}
              className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                viewMode === "class"
                  ? "bg-[#123B5A] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Class / Section Grid
            </button>
            <button
              onClick={() => setViewMode("teacher")}
              className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                viewMode === "teacher"
                  ? "bg-[#123B5A] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <User className="h-3.5 w-3.5" />
              Faculty Workload View
            </button>
            <button
              onClick={() => setViewMode("day")}
              className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 ${
                viewMode === "day"
                  ? "bg-[#123B5A] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Calendar className="h-3.5 w-3.5" />
              Day-wise Master View
            </button>
          </div>
        </CardContent>
      </Card>

      {/* =========================================================================
          VIEW 1: CLASS & SECTION WEEKLY GRID
      ========================================================================= */}
      {viewMode === "class" && (
        <div className="space-y-6">
          {/* Class & Section Selection Toolbar */}
          <Card className="border-slate-200 shadow-sm bg-white">
            <CardContent className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Course Dropdown */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Degree Program / Course
                  </label>
                  <select
                    value={selectedCourseId}
                    onChange={(e) => setSelectedCourseId(e.target.value)}
                    className="w-full text-xs font-medium bg-slate-50 border border-slate-200 rounded-md p-2.5 text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
                  >
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Class Dropdown */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Class & Semester Cohort
                  </label>
                  <select
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    className="w-full text-xs font-medium bg-slate-50 border border-slate-200 rounded-md p-2.5 text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
                  >
                    {filteredClasses.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} ({cls.code})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Section Dropdown */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Section
                  </label>
                  <select
                    value={effectiveSectionId}
                    onChange={(e) => setSelectedSectionId(e.target.value)}
                    className="w-full text-xs font-medium bg-slate-50 border border-slate-200 rounded-md p-2.5 text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
                  >
                    {filteredSections.map((sec) => (
                      <option key={sec.id} value={sec.id}>
                        {sec.name} ({sec.batchName})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Active Section Summary & Subject Allocation Tracker */}
              {activeSection && activeClass && (
                <div className="mt-4 pt-4 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                  <div className="flex flex-wrap items-center gap-3 text-slate-600">
                    <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <Building className="h-3.5 w-3.5 text-slate-500" />
                      Home Room: <span className="text-[#123B5A]">{activeSection.roomNumber}</span>
                    </span>
                    <span className="text-slate-300">•</span>
                    <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5 text-slate-500" />
                      Class Teacher: <span className="text-[#123B5A]">{activeSection.classTeacherName}</span>
                    </span>
                    <span className="text-slate-300">•</span>
                    <span>Cap: {activeSection.maxCapacity} students</span>
                  </div>

                  {/* Subject Hours Coverage Indicators */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mr-1">
                      Curriculum Hours:
                    </span>
                    {classSubjects.map((sub) => {
                      const stats = getSubjectAllocationStats(
                        sub.id,
                        selectedClassId,
                        effectiveSectionId,
                        selectedAYId,
                        resolvedSelectedTermId
                      );

                      return (
                        <span
                          key={sub.id}
                          title={`${sub.name}: ${stats.scheduledHours} hrs scheduled out of ${stats.targetHoursPerWeek} hrs required (${stats.scheduledSlotsCount} periods)`}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border ${
                            stats.isFulfilled
                              ? "bg-teal-50 text-teal-700 border-teal-200"
                              : stats.isOverAllocated
                              ? "bg-amber-50 text-amber-700 border-amber-200"
                              : "bg-slate-50 text-slate-600 border-slate-200"
                          }`}
                        >
                          <span className="font-mono font-bold">{sub.code}:</span>
                          <span>{stats.scheduledHours} / {stats.targetHoursPerWeek}h</span>
                          {stats.isFulfilled && <Check className="h-2.5 w-2.5 text-teal-600" />}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              {
                label: "Total sessions",
                value: sectionStats.sessions,
                detail: `${sectionStats.weeklyHours} teaching hours this week`,
                icon: Clock,
                tone: "text-blue-700 bg-blue-50",
              },
              {
                label: "Free periods",
                value: sectionStats.freePeriods,
                detail: "Across Monday–Saturday",
                icon: Calendar,
                tone: "text-amber-700 bg-amber-50",
              },
              {
                label: "Scheduled teachers",
                value: sectionStats.scheduledTeachers,
                detail: "Assigned to this section",
                icon: Users,
                tone: "text-indigo-700 bg-indigo-50",
              },
            ].map((metric) => (
              <Card key={metric.label} className="border-slate-200 bg-white shadow-sm">
                <CardContent className="flex items-center justify-between p-4">
                  <div>
                    <p className="text-xs font-medium text-slate-500">{metric.label}</p>
                    {loadingLive ? (
                      <div className="mt-2 h-7 w-14 animate-pulse rounded bg-slate-100" />
                    ) : (
                      <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
                        {liveError ? "—" : metric.value}
                      </p>
                    )}
                    <p className="mt-1 text-[11px] text-slate-500">{metric.detail}</p>
                  </div>
                  <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${metric.tone}`}>
                    <metric.icon className="h-5 w-5" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Weekly Timetable Grid Table */}
          <Card className="border-slate-200 shadow-sm bg-white overflow-hidden">
            <CardHeader className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <span className="truncate">Weekly timetable: {activeClass?.name} — {activeSection?.name}</span>
                  <Badge variant="teal">
                    {classSectionSlots.length} sessions active
                  </Badge>
                </CardTitle>
                <p className="text-xs text-slate-500 mt-0.5">
                  Recurring weekly template · Select an open period to add a session or a card to edit.
                </p>
              </div>

              <div className="shrink-0 text-xs text-slate-500">
                {currentAY?.terms.find((t) => t.id === resolvedSelectedTermId)?.name || "Selected term"}
              </div>
            </CardHeader>

            {!loadingLive && !liveError && effectiveSectionId && classSectionSlots.length === 0 && (
              <div className="mx-4 mt-4 flex flex-col gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/80 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-800">No sessions scheduled for this section yet</p>
                  <p className="mt-1 text-xs text-slate-500">Start by adding a session, or choose an open period in the grid.</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleOpenAddSlot()}
                  className="gap-1.5 bg-[#123B5A] text-white hover:bg-[#0D2F49]"
                >
                  <Plus className="h-4 w-4" />
                  Add first session
                </Button>
              </div>
            )}

            {loadingLive ? (
              <div className="space-y-3 p-4" role="status" aria-label="Loading timetable">
                <div className="h-9 animate-pulse rounded-lg bg-slate-100" />
                {DAYS_OF_WEEK.map((day) => (
                  <div key={day} className="grid grid-cols-4 gap-2">
                    <div className="h-20 animate-pulse rounded-lg bg-slate-100" />
                    <div className="h-20 animate-pulse rounded-lg bg-slate-50" />
                    <div className="h-20 animate-pulse rounded-lg bg-slate-100" />
                    <div className="h-20 animate-pulse rounded-lg bg-slate-50" />
                  </div>
                ))}
              </div>
            ) : liveError ? (
              <div className="m-4 flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 sm:flex-row sm:items-center sm:justify-between" role="alert">
                <p className="text-sm text-rose-800">{liveError}</p>
                <Button type="button" size="sm" variant="outline" onClick={() => void fetchLiveTimetableData()}>
                  Retry
                </Button>
              </div>
            ) : !effectiveSectionId ? (
              <div className="p-10 text-center">
                <p className="text-sm font-semibold text-slate-700">Select a section to view its timetable</p>
                <p className="mt-1 text-xs text-slate-500">Choose a course, class and section above.</p>
              </div>
            ) : (
            <div className="max-w-full overflow-x-auto overscroll-x-contain">
              <table className="w-full min-w-[1120px] table-fixed border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th className="w-[88px] border-r border-slate-200 p-2 text-center text-[10px] font-bold uppercase tracking-wider text-slate-700">
                      Day / Period
                    </th>
                    {periodConfigs.map((p) => (
                      <th
                        key={p.id}
                        className={`border-r border-slate-200 px-2 py-2 text-center font-semibold ${
                          p.isBreak ? "w-9 bg-amber-50 text-amber-900" : "w-[132px] text-slate-800"
                        }`}
                      >
                        <div className="font-bold" title={p.label}>{p.isBreak ? getBreakLabel(p.label) : p.label}</div>
                        <div className="mt-0.5 font-mono text-[9px] text-slate-500">
                          {p.startTime} - {p.endTime}
                        </div>
                        {p.isBreak && (
                          <span className="mt-1 inline-block rounded bg-amber-100 px-1 text-[8px] font-bold uppercase tracking-wider text-amber-700">
                            Break
                          </span>
                        )}
                      </th>
                    ))}
                    <th className="w-12 p-2 text-center text-[10px] font-semibold text-slate-500">
                      Clear
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {DAYS_OF_WEEK.map((day, dayIndex) => {
                    const daySlots = classSectionSlots.filter((s) => s.dayOfWeek === day);
                    const dayDate = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + dayIndex);

                    return (
                      <tr key={day} className="transition-colors hover:bg-slate-50/40">
                        {/* Day Column */}
                        <td className="border-r border-slate-200 bg-slate-50/70 px-2 py-2 text-center">
                          <div className="text-xs font-bold text-[#123B5A]">{day.slice(0, 3)}</div>
                          <div className="mt-0.5 text-[10px] font-medium text-slate-500">
                            {formatWeekDate(dayDate)}
                          </div>
                          <span className="mt-1 inline-block rounded-full bg-white px-1.5 py-0.5 text-[9px] font-medium text-slate-500">
                            {daySlots.length}
                          </span>
                        </td>

                        {/* Period Columns */}
                        {periodConfigs.map((p) => {
                          if (p.isBreak) {
                            return (
                              <td
                                key={p.id}
                                className="w-9 border-r border-slate-200 bg-amber-50/60 p-0 text-center align-middle"
                              >
                                <div
                                  className="mx-auto select-none text-[9px] font-semibold uppercase tracking-wider text-amber-700/80 [writing-mode:vertical-rl]"
                                  style={{ writingMode: "vertical-rl" }}
                                >
                                  {getBreakLabel(p.label)}
                                </div>
                              </td>
                            );
                          }

                          // Find matching slot for this day and period
                          const slot = daySlots.find(
                            (s) =>
                              s.periodConfigId === p.id ||
                              (s.periodNumber === p.periodNumber &&
                                s.startTime === p.startTime &&
                                s.endTime === p.endTime)
                          );

                          return (
                            <td
                              key={p.id}
                              className="h-[116px] border-r border-slate-200 p-1 align-top"
                            >
                              {slot ? (
                                <div
                                  className="relative h-full"
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditSlot(slot)}
                                    className="group flex h-full w-full flex-col justify-between rounded-lg border border-slate-200 bg-white p-2 text-left shadow-sm transition hover:border-blue-300 hover:bg-blue-50/30 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                                    aria-label={`Edit ${slot.subjectName}, ${activeClass?.name} ${activeSection?.name}, ${slot.teacherName}, room ${slot.roomNumber}, ${slot.startTime} to ${slot.endTime}`}
                                  >
                                    <div className="min-w-0">
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="truncate text-[10px] font-bold text-[#123B5A]">{slot.subjectCode}</span>
                                        <span className={`shrink-0 rounded px-1 py-0.5 text-[8px] font-semibold ${
                                          slot.subjectType === "Practical / Lab"
                                            ? "bg-purple-100 text-purple-700"
                                            : slot.subjectType === "Department Elective"
                                              ? "bg-amber-100 text-amber-700"
                                              : "bg-blue-100 text-blue-700"
                                        }`}>
                                          {slot.subjectType === "Practical / Lab" ? "Lab" : slot.subjectType === "Department Elective" ? "Elective" : "Theory"}
                                        </span>
                                      </div>
                                      <p className="mt-1 line-clamp-1 text-[11px] font-semibold leading-tight text-slate-800" title={slot.subjectName}>
                                        {slot.subjectName}
                                      </p>
                                      <p className="mt-1 truncate text-[9px] font-medium text-slate-500">
                                        {activeClass?.name} · {activeSection?.name}
                                      </p>
                                    </div>

                                    <div className="min-w-0 space-y-0.5 border-t border-slate-100 pt-1 pr-5 text-[9px] text-slate-600">
                                      <div className="flex items-center gap-1 truncate" title={slot.teacherName}>
                                        <User className="h-2.5 w-2.5 shrink-0 text-slate-400" />
                                        <span className="truncate">{slot.teacherName}</span>
                                      </div>
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="flex min-w-0 items-center gap-1 truncate" title={slot.roomNumber}>
                                          <Building className="h-2.5 w-2.5 shrink-0 text-slate-400" />
                                          <span className="truncate font-mono">{slot.roomNumber}</span>
                                        </span>
                                        <span className="shrink-0 font-medium text-blue-700">Edit</span>
                                      </div>
                                    </div>
                                  </button>
                                  <button
                                    data-icon-only="true"
                                    type="button"
                                    onClick={() => handleDeleteSlot(slot.id, slot.subjectCode, day)}
                                    className="absolute bottom-1 right-1 rounded p-1 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                                    title="Delete Session"
                                    aria-label={`Delete ${slot.subjectName} on ${day}`}
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleOpenAddSlot(day, p)}
                                  className="group flex h-full min-h-[108px] w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-200 text-slate-400 transition hover:border-blue-300 hover:bg-blue-50/60 hover:text-[#123B5A]"
                                  title={`Schedule period for ${day} ${p.label}`}
                                >
                                  <Plus className="h-4 w-4 transition-transform group-hover:scale-110" />
                                  <span className="rounded-md bg-white px-2 py-1 text-[10px] font-semibold shadow-sm">+ Add</span>
                                </button>
                              )}
                            </td>
                          );
                        })}

                        {/* Day Action */}
                        <td className="p-2 text-center align-middle">
                          <button data-icon-only="true"
                            type="button"
                            onClick={() => handleClearDay(day)}
                            disabled={daySlots.length === 0 || isClearingDay}
                            className={`rounded p-1.5 text-xs transition-colors ${
                              daySlots.length > 0
                                ? "text-slate-400 hover:text-red-600 hover:bg-red-50"
                                : "text-slate-200 cursor-not-allowed"
                            }`}
                            title={`Clear all slots on ${day}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}
          </Card>
        </div>
      )}

      {/* =========================================================================
          VIEW 2: FACULTY / TEACHER WORKLOAD VIEW
      ========================================================================= */}
      {viewMode === "teacher" && (
        <div className="space-y-6">
          <Card className="border-slate-200 shadow-sm bg-white">
            <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex-1 max-w-md">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Select Faculty Member
                </label>
                <select
                  value={resolvedSelectedTeacherId}
                  onChange={(e) => setSelectedTeacherId(e.target.value)}
                  disabled={isLoadingFaculty || effectiveStaff.length === 0}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-800 shadow-sm transition focus:border-[#123B5A] focus:outline-none focus:ring-2 focus:ring-[#123B5A]/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
                >
                  {isLoadingFaculty && <option value="">Loading faculty…</option>}
                  {!isLoadingFaculty && effectiveStaff.length === 0 && (
                    <option value="">
                      {facultyError ? "Faculty could not be loaded" : "No active faculty available"}
                    </option>
                  )}
                  {effectiveStaff.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.fullName} · {st.employeeId} · {st.departmentName}
                      {!st.divisionLinked ? " · Division link needed" : ""}
                    </option>
                  ))}
                </select>
                {facultyError && (
                  <div className="mt-2 flex items-center justify-between gap-3 text-xs text-rose-700" role="alert">
                    <span>{facultyError}</span>
                    <button
                      type="button"
                      onClick={() => void fetchLiveFaculty()}
                      className="shrink-0 font-semibold underline underline-offset-2"
                    >
                      Retry
                    </button>
                  </div>
                )}
                {!isLoadingFaculty && !facultyError && effectiveStaff.length === 0 && (
                  <p className="mt-2 text-xs text-slate-500">
                    No active faculty profiles are assigned to this division.
                  </p>
                )}
                {activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID && (
                  <p className="mt-2 text-xs leading-relaxed text-slate-500">
                    Institution-wide admins may see unlinked faculty marked in the list. They are not assigned automatically; ask an authorized administrator to review the department/division mapping. Division-scoped users only see faculty linked to their authorized division.
                  </p>
                )}
              </div>

              {activeTeacher && (
                <div className="flex flex-wrap items-center gap-4 bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
                  <div>
                    <span className="text-slate-500 block text-[10px] uppercase">Department</span>
                    <span className="font-semibold text-slate-800">{activeTeacher.departmentName}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px] uppercase">Status</span>
                    <Badge variant={activeTeacher.status === "Active" ? "success" : "warning"}>
                      {activeTeacher.status}
                    </Badge>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px] uppercase">Weekly Load</span>
                    <span className="font-bold text-[#123B5A] text-sm">
                      {teacherSlots.length} periods ({teacherSlots.length * 0.83 > 0 ? (teacherSlots.length * 0.83).toFixed(1) : 0} hrs)
                    </span>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Teacher Schedule Table */}
          <Card className="border-slate-200 shadow-sm bg-white overflow-hidden">
            <CardHeader className="p-4 border-b border-slate-100 flex flex-row items-center justify-between">
              <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <span>Faculty Schedule: {activeTeacher?.fullName}</span>
                <span className="text-xs text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                  {teacherSlots.length} active sessions
                </span>
              </CardTitle>
              <span className="text-xs text-slate-500 font-mono">
                Emp ID: {activeTeacher?.employeeId}
              </span>
            </CardHeader>

            {isLoadingFaculty || loadingLive ? (
              <div className="space-y-3 p-5" role="status" aria-label="Loading faculty schedule">
                <div className="h-8 animate-pulse rounded bg-slate-100" />
                <div className="h-24 animate-pulse rounded bg-slate-100" />
                <div className="h-24 animate-pulse rounded bg-slate-100" />
              </div>
            ) : facultyError || liveError ? (
              <div className="p-8 text-center" role="alert">
                <p className="text-sm font-semibold text-slate-700">
                  {facultyError ? "Faculty list could not be loaded." : "Faculty schedule could not be loaded."}
                </p>
                <p className="mt-1 text-xs text-rose-700">{facultyError || liveError}</p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3"
                  onClick={() => {
                    if (facultyError) void fetchLiveFaculty();
                    if (liveError) void fetchLiveTimetableData();
                  }}
                >
                  Retry
                </Button>
              </div>
            ) : !activeTeacher ? (
              <div className="p-8 text-center" role="status">
                <p className="text-sm font-semibold text-slate-700">
                  {facultyError ? "Faculty schedule is unavailable." : "No faculty schedule to display."}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {facultyError || "Choose a division with active faculty profiles to view teaching periods."}
                </p>
              </div>
            ) : teacherSlots.length === 0 ? (
              <div className="p-8 text-center" role="status">
                <p className="text-sm font-semibold text-slate-700">
                  No timetable sessions are scheduled for {activeTeacher.fullName}.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  There are no sessions for the selected academic year and term.
                </p>
              </div>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th className="p-3 font-bold text-slate-700 w-28 text-center border-r border-slate-200">
                      Day
                    </th>
                    {periodConfigs
                      .filter((p) => !p.isBreak)
                      .map((p) => (
                        <th
                          key={p.id}
                          className="p-2.5 font-semibold text-center border-r border-slate-200 min-w-[140px]"
                        >
                          <div className="font-bold">{p.label}</div>
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                            {p.startTime} - {p.endTime}
                          </div>
                        </th>
                      ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {DAYS_OF_WEEK.map((day) => {
                    const daySlots = teacherSlots.filter((s) => s.dayOfWeek === day);

                    return (
                      <tr key={day} className="hover:bg-slate-50/40 transition-colors">
                        <td className="p-3 font-bold text-[#123B5A] text-center bg-slate-50/60 border-r border-slate-200">
                          {day}
                        </td>

                        {periodConfigs
                          .filter((p) => !p.isBreak)
                          .map((p) => {
                            const slot = daySlots.find(
                              (s) =>
                                s.periodConfigId === p.id ||
                                (s.startTime === p.startTime && s.endTime === p.endTime)
                            );

                            return (
                              <td
                                key={p.id}
                                className="p-2 border-r border-slate-200 align-top h-20"
                              >
                                {slot ? (
                                  <div className="h-full rounded-md border border-blue-200 p-2 bg-blue-50/50 flex flex-col justify-between">
                                    <div>
                                      <div className="flex items-center justify-between">
                                        <span className="font-mono font-bold text-[#123B5A]">
                                          {slot.subjectCode}
                                        </span>
                                        <span className="font-semibold text-slate-700 text-[10px]">
                                          {slot.sectionName}
                                        </span>
                                      </div>
                                      <p className="text-[11px] text-slate-800 font-medium line-clamp-1 mt-0.5">
                                        {slot.className}
                                      </p>
                                    </div>
                                    <div className="mt-1 flex items-center justify-between text-[10px] text-slate-600 font-mono">
                                      <span>Room: {slot.roomNumber}</span>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="h-full flex items-center justify-center text-slate-300 text-[10px] font-medium">
                                    Free
                                  </div>
                                )}
                              </td>
                            );
                          })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}
          </Card>
        </div>
      )}

      {/* =========================================================================
          VIEW 3: DAY-WISE MASTER VIEW
      ========================================================================= */}
      {viewMode === "day" && (
        <div className="space-y-6">
          <Card className="border-slate-200 shadow-sm bg-white">
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-700">Select Day:</span>
                <div className="flex items-center gap-1">
                  {DAYS_OF_WEEK.map((day) => (
                    <button
                      key={day}
                      onClick={() => setSelectedDay(day)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        selectedDay === day
                          ? "bg-[#123B5A] text-white shadow-xs"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {day}
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-xs text-slate-500">
                Institutional view across all classes for {selectedDay}
              </div>
            </CardContent>
          </Card>

          {/* Master Daily Schedule Across All Sections */}
          <Card className="border-slate-200 shadow-sm bg-white overflow-hidden">
            <CardHeader className="p-4 border-b border-slate-100">
              <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <span>Institution Master Schedule: {selectedDay}</span>
              </CardTitle>
            </CardHeader>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th className="p-3 font-bold text-slate-700 w-48 border-r border-slate-200">
                      Class & Section
                    </th>
                    {periodConfigs
                      .filter((p) => !p.isBreak)
                      .map((p) => (
                        <th
                          key={p.id}
                          className="p-2.5 font-semibold text-center border-r border-slate-200 min-w-[130px]"
                        >
                          <div className="font-bold">{p.label}</div>
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                            {p.startTime} - {p.endTime}
                          </div>
                        </th>
                      ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {sections.map((sec) => {
                    const secClass = classes.find((c) => c.id === sec.classId);
                    const secSlots = effectiveTimetableSlots.filter(
                      (s) =>
                        s.sectionId === sec.id &&
                        s.dayOfWeek === selectedDay &&
                        (!selectedAYId || s.academicYearId === selectedAYId) &&
                        (!resolvedSelectedTermId || s.termId === resolvedSelectedTermId)
                    );

                    return (
                      <tr key={sec.id} className="hover:bg-slate-50/40 transition-colors">
                        <td className="p-3 bg-slate-50/50 border-r border-slate-200">
                          <div className="font-bold text-slate-900">{secClass?.code} — {sec.name}</div>
                          <div className="text-[10px] text-slate-500">{sec.batchName}</div>
                          <div className="text-[10px] text-[#123B5A] font-mono mt-0.5">{sec.roomNumber}</div>
                        </td>

                        {periodConfigs
                          .filter((p) => !p.isBreak)
                          .map((p) => {
                            const slot = secSlots.find(
                              (s) =>
                                s.periodConfigId === p.id ||
                                (s.startTime === p.startTime && s.endTime === p.endTime)
                            );

                            return (
                              <td
                                key={p.id}
                                className="p-2 border-r border-slate-200 align-top h-16"
                              >
                                {slot ? (
                                  <div className="h-full rounded p-1.5 bg-slate-100 border border-slate-200 flex flex-col justify-between">
                                    <div className="font-mono font-bold text-[#123B5A] text-xs">
                                      {slot.subjectCode}
                                    </div>
                                    <div className="text-[10px] text-slate-600 truncate mt-0.5">
                                      {slot.teacherName.split(" ").slice(-1)[0]} • {slot.roomNumber.split(",")[0]}
                                    </div>
                                  </div>
                                ) : (
                                  <div className="h-full flex items-center justify-center text-slate-300 text-[10px]">
                                    —
                                  </div>
                                )}
                              </td>
                            );
                          })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* =========================================================================
          MODAL 1: ASSIGN / EDIT PERIOD SLOT
      ========================================================================= */}
      <Modal
        isOpen={isSlotModalOpen}
        onClose={() => setIsSlotModalOpen(false)}
        title={editingSlot ? `Edit Period Slot (${editingSlot.subjectCode})` : "Schedule Period Slot"}
        maxWidth="lg"
      >
        <form onSubmit={handleSaveSlot} className="space-y-4">
          {/* Target Placement Badge */}
          <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-lg text-xs flex items-center justify-between">
            <div className="space-y-0.5">
              <span className="font-semibold text-blue-900 block">
                Target: {activeClass?.name} — {activeSection?.name}
              </span>
              <span className="text-blue-700 text-[11px]">
                Term: {currentAY?.terms.find((t) => t.id === resolvedSelectedTermId)?.name}
              </span>
            </div>
            <Badge variant="teal">{slotDay}</Badge>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Day of Week */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Day of Week <span className="text-red-500">*</span>
              </label>
              <select
                value={slotDay}
                onChange={(e) => setSlotDay(e.target.value as TimetableDayOfWeek)}
                className="w-full text-xs font-medium bg-white border border-slate-300 rounded-md p-2.5 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
              >
                {DAYS_OF_WEEK.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            {/* Period Preset Bell Schedule */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Standard Period Preset <span className="text-red-500">*</span>
              </label>
              <select
                value={slotPeriodConfigId}
                onChange={(e) => handlePeriodPresetChange(e.target.value)}
                className="w-full text-xs font-medium bg-white border border-slate-300 rounded-md p-2.5 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
              >
                {periodConfigs
                  .filter((p) => !p.isBreak)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} ({p.startTime} - {p.endTime})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {/* Start Time & End Time (Exact Overlap Support) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Start Time (24h) <span className="text-red-500">*</span>
              </label>
              <Input
                type="time"
                value={slotStartTime}
                onChange={(e) => setSlotStartTime(e.target.value)}
                className="font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                End Time (24h) <span className="text-red-500">*</span>
              </label>
              <Input
                type="time"
                value={slotEndTime}
                onChange={(e) => setSlotEndTime(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
          </div>

          {/* Subject Dropdown */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Curriculum Subject <span className="text-red-500">*</span>
            </label>
            <select
              value={slotSubjectId}
              onChange={(e) => handleSubjectChange(e.target.value)}
              className="w-full text-xs font-medium bg-white border border-slate-300 rounded-md p-2.5 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
            >
              <option value="">-- Choose Subject from Class Syllabus --</option>
              {classSubjects.map((sub) => {
                const stats = getSubjectAllocationStats(
                  sub.id,
                  selectedClassId,
                  effectiveSectionId,
                  selectedAYId,
                  resolvedSelectedTermId
                );
                return (
                  <option key={sub.id} value={sub.id}>
                    {sub.code} — {sub.name} ({sub.type}, {stats.scheduledHours}h/{sub.hoursPerWeek}h allocated)
                  </option>
                );
              })}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Faculty Instructor */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Assigned Faculty Member <span className="text-red-500">*</span>
              </label>
              <select
                value={slotTeacherId}
                onChange={(e) => setSlotTeacherId(e.target.value)}
                disabled={isLoadingFaculty || effectiveStaff.length === 0}
                className="w-full text-xs font-medium bg-white border border-slate-300 rounded-md p-2.5 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
              >
                <option value="">
                  {isLoadingFaculty
                    ? "Loading faculty..."
                    : effectiveStaff.length === 0
                    ? "No active faculty available"
                    : "-- Select Instructor --"}
                </option>
                {effectiveStaff.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName} ({st.employeeId}) {st.status === "On Leave" ? "• On Leave" : ""}
                    {!st.divisionLinked ? " · Division link needed" : ""}
                  </option>
                ))}
              </select>
              {facultyError && (
                <p className="mt-1 text-xs text-rose-700" role="alert">
                  {facultyError}{" "}
                  <button
                    type="button"
                    onClick={() => void fetchLiveFaculty()}
                    className="font-semibold underline underline-offset-2"
                  >
                    Retry
                  </button>
                </p>
              )}
              {activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID && (
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                  Unlinked faculty may appear as &quot;Division link needed&quot; for institution-wide admins; assigning a session does not create a division link. Ask an authorized administrator to review the mapping.
                </p>
              )}
            </div>

            {/* Room / Venue Selector */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Lecture Room / Venue <span className="text-red-500">*</span>
              </label>
              <Input
                placeholder="e.g. LH-301, Ramanujan Block"
                value={slotRoomNumber}
                onChange={(e) => setSlotRoomNumber(e.target.value)}
                list="room-suggestions"
              />
              <datalist id="room-suggestions">
                {availableRoomsList.map((rm) => (
                  <option key={rm} value={rm} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Remarks */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Session Notes / Remarks (Optional)
            </label>
            <Input
              placeholder="e.g. Bring Lab manuals, Unit 2 test"
              value={slotRemarks}
              onChange={(e) => setSlotRemarks(e.target.value)}
            />
          </div>

          {/* Real-time Conflict Diagnostics Banner */}
          {currentFormConflicts.hasConflicts && (
            <div className="space-y-2 pt-2">
              {currentFormConflicts.conflicts.map((conf, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                    conf.severity === "error"
                      ? "bg-red-50 border-red-200 text-red-800"
                      : "bg-amber-50 border-amber-200 text-amber-800"
                  }`}
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <div>
                    <span className="font-bold block">
                      {conf.severity === "error" ? "Scheduling Overlap Detected" : "Faculty Advisory"}
                    </span>
                    <span className="leading-relaxed">{conf.message}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsSlotModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!currentFormConflicts.canProceed || isSavingSlot}
              className="bg-[#F5A000] hover:bg-[#F5A000]/90 text-white"
            >
              {isSavingSlot ? "Saving..." : editingSlot ? "Update Session" : "Confirm & Schedule"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* =========================================================================
          MODAL 2: PERIOD / BELL SCHEDULE DRAWER
      ========================================================================= */}
      <Modal
        isOpen={isPeriodModalOpen}
        onClose={() => setIsPeriodModalOpen(false)}
        title="Institution Bell Schedule & Period Configuration"
        maxWidth="lg"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Edit the periods and break windows for academic year {currentAY?.name || selectedAYId}. Saving changes the bell schedule only; existing timetable sessions are not rewritten.
          </p>

          {periodScheduleError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800" role="alert">
              <div className="flex items-center justify-between gap-3">
                <span>{periodScheduleError}</span>
                {!isPeriodScheduleReady && (
                  <button
                    type="button"
                    onClick={() => void handleOpenPeriodModal()}
                    className="shrink-0 font-semibold underline underline-offset-2"
                  >
                    Retry
                  </button>
                )}
              </div>
            </div>
          )}

          {isLoadingPeriodSchedule ? (
            <div className="space-y-2" role="status" aria-label="Loading bell schedule">
              {[1, 2, 3, 4].map((row) => (
                <div key={row} className="h-11 animate-pulse rounded bg-slate-100" />
              ))}
            </div>
          ) : periodDraft.length === 0 ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 p-5 text-center text-sm text-slate-600">
              No periods are configured for this academic year.
            </p>
          ) : (
            <div className="max-h-[55vh] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead className="sticky top-0 border-b border-slate-200 bg-slate-50">
                  <tr>
                    <th className="p-2.5 font-bold text-slate-700">Period</th>
                    <th className="p-2.5 font-bold text-slate-700">Label</th>
                    <th className="p-2.5 font-bold text-slate-700">Start</th>
                    <th className="p-2.5 font-bold text-slate-700">End</th>
                    <th className="p-2.5 font-bold text-slate-700">Type</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {periodDraft.map((period) => (
                    <tr key={period.id} className={period.type === "Break" ? "bg-amber-50/40" : ""}>
                      <td className="p-2.5 font-mono font-bold text-[#123B5A]">
                        {period.type === "Break" ? "Break" : `P-${period.periodNumber}`}
                      </td>
                      <td className="p-2">
                        <Input
                          aria-label={`${period.label} label`}
                          value={period.label}
                          onChange={(event) =>
                            setPeriodDraft((current) =>
                              current.map((item) =>
                                item.id === period.id ? { ...item, label: event.target.value } : item
                              )
                            )
                          }
                        />
                      </td>
                      <td className="p-2">
                        <Input
                          aria-label={`${period.label} start time`}
                          type="time"
                          value={period.startTime}
                          onChange={(event) =>
                            setPeriodDraft((current) =>
                              current.map((item) =>
                                item.id === period.id ? { ...item, startTime: event.target.value } : item
                              )
                            )
                          }
                        />
                      </td>
                      <td className="p-2">
                        <Input
                          aria-label={`${period.label} end time`}
                          type="time"
                          value={period.endTime}
                          onChange={(event) =>
                            setPeriodDraft((current) =>
                              current.map((item) =>
                                item.id === period.id ? { ...item, endTime: event.target.value } : item
                              )
                            )
                          }
                        />
                      </td>
                      <td className="p-2">
                        <select
                          aria-label={`${period.label} period type`}
                          value={period.type}
                          onChange={(event) =>
                            setPeriodDraft((current) =>
                              current.map((item) =>
                                item.id === period.id
                                  ? {
                                      ...item,
                                      type: event.target.value as PeriodConfig["type"],
                                      isBreak: event.target.value === "Break",
                                    }
                                  : item
                              )
                            )
                          }
                          className="w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-xs"
                        >
                          <option value="Teaching">Teaching</option>
                          <option value="Break">Break</option>
                          <option value="Assembly">Assembly</option>
                          <option value="Lab">Lab</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-3">
            <Button type="button" variant="outline" onClick={() => setIsPeriodModalOpen(false)}>
              Close
            </Button>
            <Button
              type="button"
              onClick={() => void handleSavePeriodSchedule()}
              disabled={!isPeriodScheduleReady || isLoadingPeriodSchedule || isSavingPeriodSchedule || periodDraft.length === 0}
              className="bg-[#F5A000] text-white hover:bg-[#F5A000]/90"
            >
              {isSavingPeriodSchedule ? "Saving..." : "Save Bell Schedule"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* =========================================================================
          MODAL 3: DUPLICATE / REPLICATE DAY SCHEDULE
      ========================================================================= */}
      <Modal
        isOpen={isCopyModalOpen}
        onClose={() => setIsCopyModalOpen(false)}
        title="Duplicate Day Schedule"
        maxWidth="md"
      >
        <div className="space-y-4">
          <div className="p-3 bg-blue-50 text-blue-800 border border-blue-200 rounded-lg text-xs leading-relaxed">
            Quickly duplicate Monday&apos;s schedule to another weekday. The conflict engine automatically verifies that faculty and classrooms are free on the destination day.
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Source Day (Copy From)
              </label>
              <select
                value={copySourceDay}
                onChange={(e) => setCopySourceDay(e.target.value as TimetableDayOfWeek)}
                className="w-full text-xs font-medium bg-white border border-slate-300 rounded-md p-2.5 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
              >
                {DAYS_OF_WEEK.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Target Day (Paste Into)
              </label>
              <select
                value={copyTargetDay}
                onChange={(e) => setCopyTargetDay(e.target.value as TimetableDayOfWeek)}
                className="w-full text-xs font-medium bg-white border border-slate-300 rounded-md p-2.5 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
              >
                {DAYS_OF_WEEK.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
            <Button
              variant="outline"
              onClick={() => setIsCopyModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleExecuteCopy}
              disabled={isCopyingSchedule || !selectedClassId || !effectiveSectionId}
              className="bg-[#F5A000] hover:bg-[#F5A000]/90 text-white"
            >
              {isCopyingSchedule ? "Copying..." : "Replicate Schedule"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
