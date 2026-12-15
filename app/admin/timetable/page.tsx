"use client";

import React, { useState, useMemo, useEffect, useCallback, useRef, useSyncExternalStore } from "react";
import { useInstitution } from "@/lib/store";
import { useDivision, ALL_DIVISIONS_ID } from "@/lib/division-store";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert } from "@/components/ui/alert";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import {
  Clock,
  Plus,
  Edit2,
  Trash2,
  Calendar,
  Layers,
  Building,
  User,
  Users,
  Copy,
  AlertTriangle,
  BookOpen,
  Settings,
  Check,
  RefreshCw,
} from "lucide-react";
import {
  TimetableSlot,
  TimetableDayOfWeek,
  PeriodConfig,
  SubjectType,
} from "@/types/institution";

const DAYS_OF_WEEK: TimetableDayOfWeek[] = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const emptySubscribe = () => () => {};

export default function TimetablePage() {
  const { activeDivisionId } = useDivision();
  const {
    academicYears,
    activeAcademicYear,
    isAcademicYearsLoading,
    academicYearsError,
    refreshAcademicYears,
    courses,
    isCoursesLoading,
    coursesError,
    refreshCourses,
    classes,
    isClassesLoading,
    classesError,
    refreshClasses,
    sections,
    subjects,
    staff,
    periodConfigs,
    clearSectionTimetable,
    copyDaySchedule,
    getAvailableRooms,
  } = useInstitution();

  const hasHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  // SSR & initial hydration pass use empty client-store snapshots so server and
  // first client markup match deterministically before async hierarchy resolves.
  const hydratedAcademicYears = useMemo(
    () => (hasHydrated ? academicYears : []),
    [hasHydrated, academicYears]
  );
  const hydratedCourses = useMemo(
    () => (hasHydrated ? courses : []),
    [hasHydrated, courses]
  );
  const hydratedClasses = useMemo(
    () => (hasHydrated ? classes : []),
    [hasHydrated, classes]
  );
  const hydratedSections = useMemo(
    () => (hasHydrated ? sections : []),
    [hasHydrated, sections]
  );
  const hydratedDivisionId = hasHydrated ? activeDivisionId : undefined;

  // Academic Year & Term Context
  const [selectedAYId, setSelectedAYId] = useState<string>("");
  const effectiveAYId = useMemo(() => {
    if (!hasHydrated) return "";
    if (hydratedAcademicYears.some((ay) => ay.id === selectedAYId)) return selectedAYId;
    return activeAcademicYear?.id || hydratedAcademicYears[0]?.id || "";
  }, [hasHydrated, hydratedAcademicYears, selectedAYId, activeAcademicYear]);

  const currentAY = useMemo(
    () => hydratedAcademicYears.find((ay) => ay.id === effectiveAYId) || hydratedAcademicYears[0],
    [hydratedAcademicYears, effectiveAYId]
  );

  const availableTerms = useMemo(() => currentAY?.terms || [], [currentAY]);
  const [selectedTermId, setSelectedTermId] = useState<string>("");
  const effectiveTermId = useMemo(() => {
    if (!hasHydrated || availableTerms.length === 0) return "";
    if (availableTerms.some((t) => t.id === selectedTermId)) return selectedTermId;
    return availableTerms.find((t) => t.isCurrent)?.id || availableTerms[0]?.id || "";
  }, [hasHydrated, availableTerms, selectedTermId]);

  // View Mode: "class" | "teacher" | "day"
  const [viewMode, setViewMode] = useState<"class" | "teacher" | "day">("class");
  const [selectedKpiCard, setSelectedKpiCard] = useState<"periods" | "hours" | "faculty" | "venues" | null>(null);

  // Division-scoped Courses
  const filteredCourses = useMemo(() => {
    if (!hydratedDivisionId || hydratedDivisionId === ALL_DIVISIONS_ID) return hydratedCourses;
    const matched = hydratedCourses.filter((c) => !c.divisionId || c.divisionId === hydratedDivisionId);
    return matched.length > 0 ? matched : hydratedCourses;
  }, [hydratedCourses, hydratedDivisionId]);

  // Selection states for Class View (cascading AY/Division -> Course -> Class -> Section)
  const [selectedCourseId, setSelectedCourseId] = useState<string>("");
  const effectiveCourseId = useMemo(() => {
    if (!hasHydrated) return "";
    if (filteredCourses.some((c) => c.id === selectedCourseId)) return selectedCourseId;
    return filteredCourses[0]?.id || "";
  }, [hasHydrated, filteredCourses, selectedCourseId]);

  const filteredClasses = useMemo(() => {
    const base = hydratedClasses.filter((c) => {
      const matchDiv =
        !hydratedDivisionId ||
        hydratedDivisionId === ALL_DIVISIONS_ID ||
        !c.divisionId ||
        c.divisionId === hydratedDivisionId;
      const matchAY = !effectiveAYId || !c.academicYearId || c.academicYearId === effectiveAYId;
      const matchCourse = !effectiveCourseId || c.courseId === effectiveCourseId;
      return matchDiv && matchAY && matchCourse;
    });

    if (!effectiveTermId || base.length <= 1) return base;
    const activeTerm = availableTerms.find((t) => t.id === effectiveTermId);
    if (!activeTerm) return base;
    const termName = activeTerm.name.toLowerCase();
    const wantsOdd = /\b(odd|term\s*1|sem(ester)?\s*1|first)\b/i.test(termName);
    const wantsEven = /\b(even|term\s*2|sem(ester)?\s*2|second)\b/i.test(termName);
    if (!wantsOdd && !wantsEven) return base;

    const hasOdd = base.some((c) => typeof c.semester === "number" && c.semester % 2 === 1);
    const hasEven = base.some((c) => typeof c.semester === "number" && c.semester % 2 === 0);
    if (!(hasOdd && hasEven)) return base;

    return base.filter((c) =>
      typeof c.semester === "number" ? (wantsOdd ? c.semester % 2 === 1 : c.semester % 2 === 0) : true
    );
  }, [hydratedClasses, hydratedDivisionId, effectiveAYId, effectiveCourseId, effectiveTermId, availableTerms]);

  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const effectiveClassId = useMemo(() => {
    if (!hasHydrated) return "";
    if (filteredClasses.some((c) => c.id === selectedClassId)) return selectedClassId;
    return filteredClasses[0]?.id || "";
  }, [hasHydrated, filteredClasses, selectedClassId]);

  const filteredSections = useMemo(
    () => hydratedSections.filter((s) => s.classId === effectiveClassId),
    [hydratedSections, effectiveClassId]
  );

  const [selectedSectionId, setSelectedSectionId] = useState<string>("");

  const effectiveSectionId = useMemo(() => {
    if (!hasHydrated) return "";
    if (filteredSections.some((s) => s.id === selectedSectionId)) {
      return selectedSectionId;
    }
    return filteredSections[0]?.id || "";
  }, [hasHydrated, filteredSections, selectedSectionId]);

  // Selected entities objects
  const activeClass = useMemo(
    () => hydratedClasses.find((c) => c.id === effectiveClassId),
    [hydratedClasses, effectiveClassId]
  );
  const activeSection = useMemo(
    () => hydratedSections.find((s) => s.id === effectiveSectionId),
    [hydratedSections, effectiveSectionId]
  );

  // Selection state for Teacher View (populated after effectiveStaff is computed below)
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>("");

  // Selection state for Day Master View
  const [selectedDay, setSelectedDay] = useState<TimetableDayOfWeek>("Monday");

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

  // Copy Schedule Modal
  const [isCopyModalOpen, setIsCopyModalOpen] = useState(false);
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
  const [rawLiveSlots, setRawLiveSlots] = useState<any[]>([]);
  const [liveStaffList, setLiveStaffList] = useState<any[]>([]);
  const [liveSubjectsList, setLiveSubjectsList] = useState<any[]>([]);
  const [loadingLive, setLoadingLive] = useState<boolean>(true);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [isSavingSlot, setIsSavingSlot] = useState<boolean>(false);
  const requestSeqRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const prevDivisionRef = useRef<string | null>(null);

  // Fetch live timetable slots, staff, and subjects with abort & request sequencing
  const fetchLiveTimetableData = useCallback(async (includeHierarchy = false) => {
    const seq = ++requestSeqRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoadingLive(true);
    setLiveError(null);
    try {
      const divQuery =
        activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID
          ? `?divisionId=${encodeURIComponent(activeDivisionId)}`
          : "";
      const hierarchyPromises: Promise<unknown>[] = includeHierarchy
        ? [refreshAcademicYears(), refreshCourses(), refreshClasses()]
        : [];
      const [slotsRes, staffRes, subjectsRes] = await Promise.all([
        fetch(`/api/admin/timetable${divQuery}`, { cache: "no-store", signal: controller.signal }),
        fetch("/api/admin/staff", { cache: "no-store", signal: controller.signal }),
        fetch("/api/admin/academics/subjects", { cache: "no-store", signal: controller.signal }),
        ...hierarchyPromises,
      ]);

      if (seq !== requestSeqRef.current) return;

      const slotsJson = await slotsRes.json().catch(() => null);
      if (!slotsRes.ok || !slotsJson?.success) {
        throw new Error(slotsJson?.error || "Failed to load timetable schedule from server.");
      }
      if (seq !== requestSeqRef.current) return;
      setRawLiveSlots(Array.isArray(slotsJson.data) ? slotsJson.data : []);

      if (staffRes.ok) {
        const staffJson = await staffRes.json().catch(() => null);
        if (seq === requestSeqRef.current && staffJson?.success && Array.isArray(staffJson.data)) {
          setLiveStaffList(staffJson.data);
        }
      } else {
        const staffJson = await staffRes.json().catch(() => null);
        console.warn("[TimetablePage] Faculty fetch returned non-OK:", staffJson?.error || staffRes.status);
      }

      if (subjectsRes.ok) {
        const subjectsJson = await subjectsRes.json().catch(() => null);
        if (seq === requestSeqRef.current && subjectsJson?.success && Array.isArray(subjectsJson.data)) {
          setLiveSubjectsList(subjectsJson.data);
        }
      } else {
        const subjectsJson = await subjectsRes.json().catch(() => null);
        console.warn("[TimetablePage] Subjects fetch returned non-OK:", subjectsJson?.error || subjectsRes.status);
      }
    } catch (err: any) {
      if (err?.name === "AbortError" || seq !== requestSeqRef.current) return;
      console.warn("[TimetablePage] Live timetable fetch notice:", err.message);
      setLiveError(err.message || "Failed to load live timetable data from backend.");
    } finally {
      if (seq === requestSeqRef.current) {
        setLoadingLive(false);
      }
    }
  }, [activeDivisionId, refreshAcademicYears, refreshCourses, refreshClasses]);

  useEffect(() => {
    const divisionChanged =
      prevDivisionRef.current !== null && prevDivisionRef.current !== activeDivisionId;
    prevDivisionRef.current = activeDivisionId || null;
    void fetchLiveTimetableData(divisionChanged);
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [fetchLiveTimetableData, activeDivisionId]);

  // Derive normalized timetable slots cleanly without triggering refetch loops
  const effectiveTimetableSlots = useMemo(() => {
    const dayMap: Record<string, TimetableDayOfWeek> = {
      MONDAY: "Monday",
      TUESDAY: "Tuesday",
      WEDNESDAY: "Wednesday",
      THURSDAY: "Thursday",
      FRIDAY: "Friday",
      SATURDAY: "Saturday",
      SUNDAY: "Sunday" as any,
    };

    return rawLiveSlots.map((s: any): TimetableSlot => {
      const rawDay = String(s.dayOfWeek || "MONDAY").toUpperCase();
      const mappedDay = dayMap[rawDay] || "Monday";
      const teacherUser = s.teacher?.user;
      const teacherName = teacherUser
        ? teacherUser.fullName || teacherUser.name
        : s.teacher?.employeeId || "Faculty Member";

      const matchedSection = hydratedSections.find(
        (sec) =>
          (s.sectionId && sec.id === s.sectionId) ||
          (s.section && (sec.name === s.section || sec.name === `Section ${s.section}`)),
      );
      const rawCourseId = s.courseId || s.course?.id || matchedSection?.classId || "";
      const matchedClass = hydratedClasses.find(
        (c) => c.id === rawCourseId || c.id === matchedSection?.classId || c.courseId === rawCourseId,
      );

      return {
        id: s.id,
        academicYearId: s.academicYearId || effectiveAYId,
        academicYearName: currentAY?.name || "2026-2027",
        termId: s.termId || effectiveTermId,
        termName: availableTerms.find((t) => t.id === (s.termId || effectiveTermId))?.name || "Current Term",
        courseId: rawCourseId,
        courseName: s.course?.name || "Academic Program",
        classId: matchedClass?.id || rawCourseId,
        className: matchedClass?.name || s.course?.name || "Class",
        sectionId: matchedSection?.id || s.sectionId || "",
        sectionName: matchedSection?.name || (s.section ? `Section ${s.section}` : "Section A"),
        dayOfWeek: mappedDay,
        periodNumber: s.periodNumber || 1,
        periodConfigId: s.periodConfigId || "p-1",
        startTime: s.startTime || "09:00",
        endTime: s.endTime || "09:50",
        subjectId: s.subjectId,
        subjectCode: s.subject?.code || "SUB",
        subjectName: s.subject?.name || "Subject",
        subjectType: (s.subject?.type === "PRACTICAL_LAB" ? "Practical Lab" : "Core Theory") as SubjectType,
        teacherId: s.teacherId || s.staffId || "",
        teacherName,
        teacherEmployeeId: s.teacher?.employeeId,
        roomNumber: s.roomNumber || "Main Hall",
        remarks: s.remarks || undefined,
        createdAt: s.createdAt || "",
      };
    });
  }, [rawLiveSlots, hydratedSections, hydratedClasses, effectiveAYId, currentAY, effectiveTermId, availableTerms]);

  // Combined Faculty Roster prioritizing live institutional staff
  const effectiveStaff = useMemo(() => {
    if (liveStaffList.length > 0) {
      return liveStaffList.map((s) => ({
        id: s.teacherProfile?.id || s.id,
        fullName: s.fullName || s.name || "Faculty Member",
        employeeId: s.teacherProfile?.employeeId || s.staffEmployeeId || `FAC-${s.id.slice(0, 4)}`,
        department: s.teacherProfile?.department || s.department || "General",
        departmentName: s.teacherProfile?.department || s.department || "General",
        designation: s.teacherProfile?.designation || s.designation || "Faculty",
        status: s.isActive === false ? "Inactive" : "Active",
      }));
    }
    return staff;
  }, [liveStaffList, staff]);

  const effectiveTeacherId = useMemo(() => {
    if (effectiveStaff.some((st: any) => st.id === selectedTeacherId)) return selectedTeacherId;
    return effectiveStaff.find((st: any) => st.status === "Active")?.id || effectiveStaff[0]?.id || "";
  }, [effectiveStaff, selectedTeacherId]);

  const activeTeacher = useMemo(
    () => effectiveStaff.find((st: any) => st.id === effectiveTeacherId),
    [effectiveStaff, effectiveTeacherId]
  );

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

  // Filtered Slots for the active Academic Year & Term
  const termSlots = useMemo(() => {
    return effectiveTimetableSlots.filter((s) => {
      const matchAY = !effectiveAYId || !s.academicYearId || s.academicYearId === effectiveAYId;
      const matchTerm = !effectiveTermId || !s.termId || s.termId === effectiveTermId;
      return matchAY && matchTerm;
    });
  }, [effectiveTimetableSlots, effectiveAYId, effectiveTermId]);

  // Detect any real double-booking conflicts across term slots
  const conflictingSlotIds = useMemo(() => {
    const conflicts = new Set<string>();
    const toMins = (t: string) => {
      const [h, m] = t.split(":").map(Number);
      return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : -1;
    };
    for (let i = 0; i < termSlots.length; i++) {
      for (let j = i + 1; j < termSlots.length; j++) {
        const a = termSlots[i];
        const b = termSlots[j];
        if (a.dayOfWeek !== b.dayOfWeek) continue;
        const aStart = toMins(a.startTime);
        const aEnd = toMins(a.endTime);
        const bStart = toMins(b.startTime);
        const bEnd = toMins(b.endTime);
        if (aStart < 0 || bStart < 0 || aStart >= bEnd || bStart >= aEnd) continue;
        const sameTeacher = Boolean(a.teacherId && b.teacherId && a.teacherId === b.teacherId);
        const sameRoom = Boolean(
          a.roomNumber &&
            b.roomNumber &&
            a.roomNumber.trim().toLowerCase() === b.roomNumber.trim().toLowerCase(),
        );
        if (sameTeacher || sameRoom) {
          conflicts.add(a.id);
          conflicts.add(b.id);
        }
      }
    }
    return conflicts;
  }, [termSlots]);

  // Filtered Slots for the current Class & Section
  const classSectionSlots = useMemo(() => {
    return termSlots.filter((slot) => {
      const matchClass =
        !effectiveClassId ||
        slot.classId === effectiveClassId ||
        (activeClass?.courseId && slot.courseId === activeClass.courseId);
      const matchSection = !effectiveSectionId || !slot.sectionId || slot.sectionId === effectiveSectionId;
      return matchClass && matchSection;
    });
  }, [termSlots, effectiveClassId, activeClass, effectiveSectionId]);

  // Filtered Slots for selected Teacher
  const teacherSlots = useMemo(() => {
    return termSlots.filter((slot) => slot.teacherId === effectiveTeacherId);
  }, [termSlots, effectiveTeacherId]);

  const computeSubjectAllocationStats = useCallback(
    (subjectId: string, targetHoursPerWeek = 3) => {
      const matching = classSectionSlots.filter((s) => s.subjectId === subjectId);
      const totalMinutes = matching.reduce((acc, slot) => {
        const [sh, sm] = slot.startTime.split(":").map(Number);
        const [eh, em] = slot.endTime.split(":").map(Number);
        return acc + Math.max(0, eh * 60 + em - (sh * 60 + sm));
      }, 0);
      const scheduledHours = Number((totalMinutes / 60).toFixed(1));
      return {
        targetHoursPerWeek,
        scheduledSlotsCount: matching.length,
        scheduledHours,
        isUnderAllocated: scheduledHours < targetHoursPerWeek,
        isOverAllocated: scheduledHours > targetHoursPerWeek,
        isFulfilled: scheduledHours >= targetHoursPerWeek && scheduledHours <= targetHoursPerWeek + 1,
      };
    },
    [classSectionSlots]
  );

  // Overall KPI statistics
  const kpiStats = useMemo(() => {
    const totalSlots = termSlots.length;
    const uniqueTeachers = new Set(termSlots.map((s) => s.teacherId).filter(Boolean)).size;
    const uniqueRooms = new Set(
      termSlots.map((s) => s.roomNumber.trim().toLowerCase()).filter(Boolean),
    ).size;

    const totalMinutes = termSlots.reduce((acc, slot) => {
      const [sh, sm] = slot.startTime.split(":").map(Number);
      const [eh, em] = slot.endTime.split(":").map(Number);
      return acc + Math.max(0, eh * 60 + em - (sh * 60 + sm));
    }, 0);
    const totalHours = (totalMinutes / 60).toFixed(1);

    const byDay = DAYS_OF_WEEK.map((day) => ({
      day,
      count: termSlots.filter((s) => s.dayOfWeek === day).length,
    }));

    const hoursByTeacherMap = new Map<string, { teacherName: string; periods: number; minutes: number }>();
    const venueUsageMap = new Map<string, { room: string; periods: number; classes: Set<string>; subjects: Set<string> }>();
    for (const slot of termSlots) {
      const [sh, sm] = slot.startTime.split(":").map(Number);
      const [eh, em] = slot.endTime.split(":").map(Number);
      const mins = Math.max(0, eh * 60 + em - (sh * 60 + sm));
      const tKey = slot.teacherId || slot.teacherName || "unassigned";
      const tEntry = hoursByTeacherMap.get(tKey) || {
        teacherName: slot.teacherName || "Faculty Member",
        periods: 0,
        minutes: 0,
      };
      tEntry.periods += 1;
      tEntry.minutes += mins;
      hoursByTeacherMap.set(tKey, tEntry);

      const rName = slot.roomNumber?.trim();
      if (rName) {
        const rKey = rName.toLowerCase();
        const rEntry = venueUsageMap.get(rKey) || {
          room: rName,
          periods: 0,
          classes: new Set<string>(),
          subjects: new Set<string>(),
        };
        rEntry.periods += 1;
        rEntry.classes.add(slot.className || "Class");
        rEntry.subjects.add(slot.subjectCode);
        venueUsageMap.set(rKey, rEntry);
      }
    }

    return {
      totalSlots,
      uniqueTeachers,
      uniqueRooms,
      totalHours,
      byDay,
      hoursByTeacher: Array.from(hoursByTeacherMap.values()).sort((a, b) => b.minutes - a.minutes),
      venueUsage: Array.from(venueUsageMap.values())
        .map((v) => ({
          room: v.room,
          periods: v.periods,
          classes: Array.from(v.classes).join(", "),
          subjects: Array.from(v.subjects).join(", "),
        }))
        .sort((a, b) => b.periods - a.periods),
    };
  }, [termSlots]);

  // Subjects belonging to active class
  const classSubjects = useMemo(() => {
    return effectiveSubjects.filter(
      (s: any) =>
        !effectiveClassId ||
        s.courseId === effectiveClassId ||
        (activeClass?.courseId && s.courseId === activeClass.courseId) ||
        !s.courseId,
    );
  }, [effectiveSubjects, effectiveClassId, activeClass]);

  // Available room suggestions
  const availableRoomsList = useMemo(() => getAvailableRooms(), [getAvailableRooms]);

  // Live Conflict Detection against loaded database slots for current modal form values
  const currentFormConflicts = useMemo(() => {
    if (!isSlotModalOpen) return { hasConflicts: false, canProceed: true, conflicts: [] as { severity: "error" | "warning"; message: string }[] };

    const conflicts: { severity: "error" | "warning"; message: string }[] = [];
    const toMins = (t: string) => {
      const [h, m] = t.split(":").map(Number);
      return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : -1;
    };
    const pStart = toMins(slotStartTime);
    const pEnd = toMins(slotEndTime);
    if (pStart < 0 || pEnd < 0 || pStart >= pEnd) {
      conflicts.push({
        severity: "error",
        message: "End time must be later than start time.",
      });
      return { hasConflicts: true, canProceed: false, conflicts };
    }

    const daySlots = termSlots.filter(
      (s) => s.dayOfWeek === slotDay && (!editingSlot?.id || s.id !== editingSlot.id)
    );
    for (const s of daySlots) {
      const sStart = toMins(s.startTime);
      const sEnd = toMins(s.endTime);
      if (sStart < 0 || sEnd < 0 || pStart >= sEnd || sStart >= pEnd) continue;

      if (slotTeacherId && s.teacherId === slotTeacherId) {
        conflicts.push({
          severity: "error",
          message: `Faculty clash: ${s.teacherName} is already scheduled for ${s.subjectCode} (${s.className} ${s.sectionName}) from ${s.startTime} to ${s.endTime}.`,
        });
      }
      if (
        slotRoomNumber.trim() &&
        slotRoomNumber.trim().toLowerCase() !== "main hall" &&
        s.roomNumber.trim().toLowerCase() === slotRoomNumber.trim().toLowerCase()
      ) {
        conflicts.push({
          severity: "error",
          message: `Room conflict: ${s.roomNumber} is already booked for ${s.subjectCode} (${s.className} ${s.sectionName}) from ${s.startTime} to ${s.endTime}.`,
        });
      }
      if (effectiveSectionId && s.sectionId === effectiveSectionId) {
        conflicts.push({
          severity: "error",
          message: `Class conflict: ${activeClass?.name || "Class"} ${activeSection?.name || ""} already has ${s.subjectCode} scheduled from ${s.startTime} to ${s.endTime}.`,
        });
      }
    }

    return {
      hasConflicts: conflicts.length > 0,
      canProceed: !conflicts.some((c) => c.severity === "error"),
      conflicts,
    };
  }, [
    isSlotModalOpen,
    editingSlot,
    termSlots,
    slotDay,
    slotStartTime,
    slotEndTime,
    slotTeacherId,
    slotRoomNumber,
    effectiveSectionId,
    activeClass,
    activeSection,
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
    setSlotRoomNumber(
      activeSection?.roomNumber && activeSection.roomNumber !== "TBA"
        ? activeSection.roomNumber
        : availableRoomsList[0] || "Main Hall"
    );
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
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sectionId: effectiveSectionId || undefined,
          section: activeSection?.name?.replace(/^Section\s+/i, "").trim() || activeSection?.name || "A",
          subjectId: slotSubjectId,
          teacherId: slotTeacherId,
          dayOfWeek: normDay,
          startTime: slotStartTime,
          endTime: slotEndTime,
          roomNumber: slotRoomNumber.trim(),
          courseId: activeClass?.courseId || effectiveCourseId,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to schedule slot.");
      }

      showToast("success", `Scheduled slot on ${slotDay} (${slotStartTime}-${slotEndTime}).`);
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

  // Clear entire day for section
  const handleClearDay = (day: TimetableDayOfWeek) => {
    if (
      window.confirm(
        `Are you sure you want to clear all scheduled slots for ${day} in ${activeClass?.name} (${activeSection?.name})?`
      )
    ) {
      clearSectionTimetable(effectiveClassId, effectiveSectionId, day, effectiveAYId, effectiveTermId);
      showToast("info", `Cleared all slots for ${day}.`);
    }
  };

  // Execute Copy Day Schedule
  const handleExecuteCopy = () => {
    if (copySourceDay === copyTargetDay) {
      showToast("warning", "Source day and target day must be different.");
      return;
    }

    const res = copyDaySchedule(
      copySourceDay,
      copyTargetDay,
      effectiveClassId,
      effectiveSectionId,
      effectiveAYId,
      effectiveTermId
    );

    if (res.copiedCount > 0) {
      showToast(
        "success",
        `Successfully replicated ${res.copiedCount} period slots from ${copySourceDay} to ${copyTargetDay}.${
          res.conflictCount > 0 ? ` (${res.conflictCount} slots skipped due to venue or faculty conflicts)` : ""
        }`
      );
    } else if (res.conflictCount > 0) {
      showToast("error", `Could not copy schedule: All ${res.conflictCount} slots encountered teacher/venue conflicts.`);
    } else {
      showToast("warning", `No slots found on ${copySourceDay} to copy.`);
    }

    setIsCopyModalOpen(false);
  };

  const hierarchyError = hasHydrated ? (academicYearsError || coursesError || classesError || null) : null;
  const activeLiveError = hasHydrated ? liveError : null;
  const isHierarchyLoading =
    !hasHydrated || isAcademicYearsLoading || isCoursesLoading || isClassesLoading;
  const missingRequirements = useMemo(() => {
    if (isHierarchyLoading) return [];
    const missing: string[] = [];
    if (!effectiveAYId) missing.push("Academic Year");
    if (filteredCourses.length > 0 && !effectiveCourseId) missing.push("Degree Program / Course");
    if (!effectiveClassId) {
      missing.push(
        filteredCourses.length === 0
          ? "Course & Class (no classes configured yet)"
          : "Class & Semester Cohort"
      );
    } else if (filteredSections.length === 0) {
      missing.push(`Section (no sections configured for ${activeClass?.name || "selected class"})`);
    } else if (!effectiveSectionId) {
      missing.push("Section");
    }
    return missing;
  }, [
    isHierarchyLoading,
    effectiveAYId,
    filteredCourses.length,
    effectiveCourseId,
    effectiveClassId,
    filteredSections.length,
    activeClass,
    effectiveSectionId,
  ]);
  const canScheduleSlot =
    hasHydrated &&
    !isHierarchyLoading &&
    !hierarchyError &&
    Boolean(effectiveAYId && effectiveClassId && effectiveSectionId);
  const unavailable = Boolean(activeLiveError && effectiveTimetableSlots.length === 0);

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
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight flex items-center gap-2.5">
            <Clock className="h-6 w-6 text-[#123B5A] shrink-0" />
            <span>Timetable</span>
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Construct weekly cohort timetables, allocate faculty teaching periods, and prevent scheduling conflicts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchLiveTimetableData(true)}
            disabled={loadingLive || isHierarchyLoading}
            className="h-9 px-3 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingLive || isHierarchyLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsPeriodModalOpen(true)}
            className="h-9 px-3 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
          >
            <Settings className="h-3.5 w-3.5 text-[#64748B]" />
            <span>Bell Schedule / Periods</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsCopyModalOpen(true)}
            disabled={!canScheduleSlot}
            title={!canScheduleSlot && missingRequirements.length > 0 ? `Select required fields first: ${missingRequirements.join(", ")}` : undefined}
            className="h-9 px-3 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
          >
            <Copy className="h-3.5 w-3.5 text-[#64748B]" />
            <span>Duplicate Day Schedule</span>
          </Button>

          <Button
            size="sm"
            onClick={() => handleOpenAddSlot()}
            disabled={!canScheduleSlot}
            title={!canScheduleSlot && missingRequirements.length > 0 ? `Select required fields first: ${missingRequirements.join(", ")}` : undefined}
            className="h-9 px-3.5 rounded-lg bg-[#F5A000] hover:bg-[#D98E00] text-white text-xs font-semibold gap-1.5 shadow-xs disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Schedule Period Slot</span>
          </Button>
        </div>
      </div>

      {(activeLiveError || hierarchyError) && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="flex-1">{hierarchyError || activeLiveError}</span>
          <button
            type="button"
            onClick={() => void fetchLiveTimetableData(true)}
            disabled={loadingLive || isHierarchyLoading}
            className="text-xs font-semibold underline underline-offset-2 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {!isHierarchyLoading && !hierarchyError && !canScheduleSlot && missingRequirements.length > 0 && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
          <span>
            <strong>Schedule Period Slot requires:</strong> {missingRequirements.join(" • ")}.{" "}
            {filteredSections.length === 0 && effectiveClassId
              ? "Add a section under Academics → Classes & Sections or select another class."
              : "Choose all required hierarchy filters below to enable period scheduling."}
          </span>
        </div>
      )}

      {/* Top Academic Year, Term & View Mode Single-Row Controls Bar */}
      <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
        <CardContent className="p-4">
          <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:items-end gap-3 min-w-0">
              {/* Academic Year Selector */}
              <div className="min-w-0 lg:w-[168px] xl:w-[188px]">
                <label htmlFor="tt-academic-year" className="block text-[11px] font-semibold text-[#475569] mb-1 leading-none">
                  Academic Year
                </label>
                <select
                  id="tt-academic-year"
                  value={effectiveAYId}
                  onChange={(e) => {
                    const nextAyId = e.target.value;
                    setSelectedAYId(nextAyId);
                    const nextAy = hydratedAcademicYears.find((a) => a.id === nextAyId);
                    const nextTerm = nextAy?.terms?.find((t) => t.isCurrent) || nextAy?.terms?.[0];
                    setSelectedTermId(nextTerm?.id || "");
                  }}
                  disabled={isHierarchyLoading || hydratedAcademicYears.length === 0}
                  className="h-9 w-full text-xs font-semibold bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A] disabled:opacity-60"
                >
                  {hydratedAcademicYears.length === 0 ? (
                    <option value="">{isHierarchyLoading ? "Loading academic years..." : "No academic years configured"}</option>
                  ) : (
                    hydratedAcademicYears.map((ay) => (
                      <option key={ay.id} value={ay.id}>
                        AY {ay.name} {ay.isActive ? "(Active)" : ""}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Academic Term Selector */}
              <div className="min-w-0 lg:w-[185px] xl:w-[210px]">
                <label htmlFor="tt-term-select" className="block text-[11px] font-semibold text-[#475569] mb-1 leading-none">
                  Term / Semester
                </label>
                <select
                  id="tt-term-select"
                  value={effectiveTermId}
                  onChange={(e) => setSelectedTermId(e.target.value)}
                  disabled={availableTerms.length === 0}
                  title={availableTerms.length === 0 && !isHierarchyLoading ? "Full Academic Year (No terms configured)" : undefined}
                  className="h-9 w-full text-xs font-semibold bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A] disabled:opacity-70"
                >
                  {availableTerms.length === 0 ? (
                    <option value="">
                      {isHierarchyLoading ? "Loading terms..." : "Full Academic Year"}
                    </option>
                  ) : (
                    availableTerms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} {t.isCurrent ? "• Current" : ""}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {/* View Mode Switcher */}
            <div className="shrink-0 min-w-0">
              <span className="block text-[11px] font-semibold text-[#475569] mb-1 leading-none">
                Workspace View
              </span>
              <nav
                aria-label="Timetable view switcher"
                className="flex flex-wrap sm:flex-nowrap items-center gap-1 bg-[#F1F5F9] p-1 rounded-lg border border-[#E2E8F0] min-h-9 lg:h-9"
              >
                <button
                  type="button"
                  onClick={() => setViewMode("class")}
                  aria-current={viewMode === "class" ? "page" : undefined}
                  className={`h-7 shrink-0 whitespace-nowrap px-2.5 xl:px-3 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                    viewMode === "class"
                      ? "bg-[#123B5A] text-white shadow-xs"
                      : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
                  }`}
                >
                  <Layers className="h-3.5 w-3.5 shrink-0" />
                  <span>Class / Section Grid</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("teacher")}
                  aria-current={viewMode === "teacher" ? "page" : undefined}
                  className={`h-7 shrink-0 whitespace-nowrap px-2.5 xl:px-3 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                    viewMode === "teacher"
                      ? "bg-[#123B5A] text-white shadow-xs"
                      : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
                  }`}
                >
                  <User className="h-3.5 w-3.5 shrink-0" />
                  <span>Faculty Workload View</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("day")}
                  aria-current={viewMode === "day" ? "page" : undefined}
                  className={`h-7 shrink-0 whitespace-nowrap px-2.5 xl:px-3 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                    viewMode === "day"
                      ? "bg-[#123B5A] text-white shadow-xs"
                      : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
                  }`}
                >
                  <Calendar className="h-3.5 w-3.5 shrink-0" />
                  <span>Day-wise Master View</span>
                </button>
              </nav>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 4 Interactive KPI Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <InteractiveSummaryCard
          label="Scheduled Periods"
          value={unavailable ? "—" : loadingLive && effectiveTimetableSlots.length === 0 ? "—" : kpiStats.totalSlots}
          description={unavailable ? "Data unavailable" : loadingLive && effectiveTimetableSlots.length === 0 ? "Loading..." : "Active term sessions"}
          icon={<Clock className="h-5 w-5" />}
          accent="navy"
          selected={selectedKpiCard === "periods"}
          ariaLabel="Scheduled Periods. View active term period breakdown"
          onClick={() => setSelectedKpiCard((prev) => (prev === "periods" ? null : "periods"))}
          preventTextSelection
        />

        <InteractiveSummaryCard
          label="Weekly Teaching Hours"
          value={unavailable ? "—" : loadingLive && effectiveTimetableSlots.length === 0 ? "—" : `${kpiStats.totalHours} hrs`}
          description={unavailable ? "Data unavailable" : loadingLive && effectiveTimetableSlots.length === 0 ? "Loading..." : "Contact hours scheduled"}
          icon={<BookOpen className="h-5 w-5" />}
          accent="teal"
          selected={selectedKpiCard === "hours"}
          ariaLabel="Weekly Teaching Hours. View faculty and subject hour breakdown"
          onClick={() => setSelectedKpiCard((prev) => (prev === "hours" ? null : "hours"))}
          preventTextSelection
        />

        <InteractiveSummaryCard
          label="Teaching Faculty"
          value={unavailable ? "—" : loadingLive && effectiveTimetableSlots.length === 0 ? "—" : kpiStats.uniqueTeachers}
          description={unavailable ? "Data unavailable" : loadingLive && effectiveTimetableSlots.length === 0 ? "Loading..." : "Open Faculty Workload View"}
          icon={<Users className="h-5 w-5" />}
          accent="indigo"
          selected={selectedKpiCard === "faculty"}
          ariaLabel="Teaching Faculty. Open Faculty Workload View"
          onClick={() => {
            setSelectedKpiCard((prev) => (prev === "faculty" ? null : "faculty"));
            setViewMode("teacher");
          }}
          preventTextSelection
        />

        <InteractiveSummaryCard
          label="Venues & Labs Utilized"
          value={unavailable ? "—" : loadingLive && effectiveTimetableSlots.length === 0 ? "—" : kpiStats.uniqueRooms}
          description={unavailable ? "Data unavailable" : loadingLive && effectiveTimetableSlots.length === 0 ? "Loading..." : "Assigned classrooms & labs"}
          icon={<Building className="h-5 w-5" />}
          accent="amber"
          selected={selectedKpiCard === "venues"}
          ariaLabel="Venues & Labs Utilized. View venue utilization breakdown"
          onClick={() => setSelectedKpiCard((prev) => (prev === "venues" ? null : "venues"))}
          preventTextSelection
        />
      </div>

      {/* Contextual Summary Card Inspection Panels */}
      {selectedKpiCard === "periods" && (
        <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
          <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                Active Term Scheduled Periods by Day
              </CardTitle>
              <p className="text-xs text-[#64748B] mt-0.5">
                {kpiStats.totalSlots} total sessions across {availableTerms.find((t) => t.id === effectiveTermId)?.name || "current term"}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setSelectedKpiCard(null)} className="h-7 px-2 text-xs">
              Close
            </Button>
          </CardHeader>
          <CardContent className="p-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {kpiStats.byDay.map((d) => (
                <button
                  key={d.day}
                  type="button"
                  onClick={() => {
                    setSelectedDay(d.day);
                    setViewMode("day");
                  }}
                  className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#123B5A] p-3 text-left transition-colors cursor-pointer"
                >
                  <span className="block text-[11px] font-semibold text-[#64748B] uppercase">{d.day}</span>
                  <span className="mt-1 block text-lg font-bold text-[#123B5A]">{d.count}</span>
                  <span className="text-[11px] text-[#64748B]">periods</span>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {selectedKpiCard === "hours" && (
        <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
          <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                Weekly Teaching Hours Breakdown ({kpiStats.totalHours} hrs total)
              </CardTitle>
              <p className="text-xs text-[#64748B] mt-0.5">Calculated from actual scheduled faculty sessions</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setSelectedKpiCard(null)} className="h-7 px-2 text-xs">
              Close
            </Button>
          </CardHeader>
          <CardContent className="p-4">
            {kpiStats.hoursByTeacher.length === 0 ? (
              <p className="text-xs text-[#64748B] text-center py-4">No scheduled teaching sessions found for this term.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {kpiStats.hoursByTeacher.map((item) => (
                  <div
                    key={item.teacherName}
                    className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-[#1E293B] truncate pr-2">{item.teacherName}</span>
                    <span className="font-mono font-bold text-[#0F766E] shrink-0">
                      {(item.minutes / 60).toFixed(1)} hrs ({item.periods}p)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {selectedKpiCard === "venues" && (
        <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
          <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                Utilized Classrooms &amp; Labs ({kpiStats.uniqueRooms})
              </CardTitle>
              <p className="text-xs text-[#64748B] mt-0.5">Rooms assigned to active weekly sessions</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setSelectedKpiCard(null)} className="h-7 px-2 text-xs">
              Close
            </Button>
          </CardHeader>
          <CardContent className="p-4">
            {kpiStats.venueUsage.length === 0 ? (
              <p className="text-xs text-[#64748B] text-center py-4">No venues currently assigned to scheduled periods.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {kpiStats.venueUsage.map((v) => (
                  <div
                    key={v.room}
                    className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#123B5A] truncate">{v.room}</span>
                      <Badge variant="neutral" className="text-[10px] shrink-0">{v.periods} periods</Badge>
                    </div>
                    <p className="text-[11px] text-[#64748B] truncate">{v.subjects || v.classes}</p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* =========================================================================
          VIEW 1: CLASS & SECTION WEEKLY GRID
      ========================================================================= */}
      {viewMode === "class" && (
        <div className="space-y-5">
          {/* Class & Section Selection Toolbar */}
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
            <CardContent className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Course Dropdown */}
                <div>
                  <label htmlFor="tt-course-select" className="block text-xs font-semibold text-[#475569] mb-1">
                    Degree Program / Course
                  </label>
                  <select
                    id="tt-course-select"
                    value={effectiveCourseId}
                    onChange={(e) => {
                      const nextCourseId = e.target.value;
                      setSelectedCourseId(nextCourseId);
                      const nextClasses = hydratedClasses.filter(
                        (c) =>
                          (!nextCourseId || c.courseId === nextCourseId) &&
                          (!effectiveAYId || !c.academicYearId || c.academicYearId === effectiveAYId)
                      );
                      const nextClassId = nextClasses[0]?.id || "";
                      setSelectedClassId(nextClassId);
                      const nextSecs = hydratedSections.filter((s) => s.classId === nextClassId);
                      setSelectedSectionId(nextSecs[0]?.id || "");
                    }}
                    disabled={isHierarchyLoading || filteredCourses.length === 0}
                    className="w-full h-9 text-xs font-medium bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A] disabled:opacity-60"
                  >
                    {filteredCourses.length === 0 ? (
                      <option value="">{isHierarchyLoading ? "Loading courses..." : "No courses configured"}</option>
                    ) : (
                      filteredCourses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} — {c.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {/* Class Dropdown */}
                <div>
                  <label htmlFor="tt-class-select" className="block text-xs font-semibold text-[#475569] mb-1">
                    Class &amp; Semester Cohort
                  </label>
                  <select
                    id="tt-class-select"
                    value={effectiveClassId}
                    onChange={(e) => {
                      const nextClassId = e.target.value;
                      setSelectedClassId(nextClassId);
                      const nextSecs = hydratedSections.filter((s) => s.classId === nextClassId);
                      setSelectedSectionId(nextSecs[0]?.id || "");
                    }}
                    disabled={isHierarchyLoading || filteredClasses.length === 0}
                    className="w-full h-9 text-xs font-medium bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A] disabled:opacity-60"
                  >
                    {filteredClasses.length === 0 ? (
                      <option value="">{isHierarchyLoading ? "Loading classes..." : "No classes for selected course"}</option>
                    ) : (
                      filteredClasses.map((cls) => (
                        <option key={cls.id} value={cls.id}>
                          {cls.name} ({cls.code})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                {/* Section Dropdown */}
                <div>
                  <label htmlFor="tt-section-select" className="block text-xs font-semibold text-[#475569] mb-1">
                    Section
                  </label>
                  <select
                    id="tt-section-select"
                    value={effectiveSectionId}
                    onChange={(e) => setSelectedSectionId(e.target.value)}
                    disabled={isHierarchyLoading || filteredSections.length === 0}
                    className="w-full h-9 text-xs font-medium bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A] disabled:opacity-60"
                  >
                    {filteredSections.length === 0 ? (
                      <option value="">{isHierarchyLoading ? "Loading sections..." : "No sections for selected class"}</option>
                    ) : (
                      filteredSections.map((sec) => (
                        <option key={sec.id} value={sec.id}>
                          {sec.name}{sec.batchName ? ` (${sec.batchName})` : ""}
                        </option>
                      ))
                    )}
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
                      const stats = computeSubjectAllocationStats(sub.id, sub.hoursPerWeek || 3);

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

          {/* Weekly Timetable Grid Table */}
          <Card className="border-slate-200 shadow-sm bg-white overflow-hidden">
            <CardHeader className="p-4 border-b border-slate-100 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <span>Weekly Schedule Matrix: {activeClass?.name} — {activeSection?.name}</span>
                  <Badge variant="teal">
                    {classSectionSlots.length} sessions active
                  </Badge>
                </CardTitle>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click on any empty cell to schedule a period; click on existing session to modify.
                </p>
              </div>

              <div className="text-xs text-slate-400">
                Term: {availableTerms.find((t) => t.id === effectiveTermId)?.name || "Full Academic Year"}
              </div>
            </CardHeader>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200">
                    <th className="p-3 font-bold text-slate-700 w-28 text-center border-r border-slate-200 uppercase tracking-wider text-[11px]">
                      Day / Period
                    </th>
                    {periodConfigs.map((p) => (
                      <th
                        key={p.id}
                        className={`p-2.5 font-semibold text-center border-r border-slate-200 ${
                          p.isBreak ? "bg-amber-50/70 text-amber-900 w-24" : "text-slate-800 min-w-[150px]"
                        }`}
                      >
                        <div className="font-bold">{p.label}</div>
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                          {p.startTime} - {p.endTime}
                        </div>
                        {p.isBreak && (
                          <span className="inline-block mt-0.5 text-[9px] uppercase tracking-wider font-bold text-amber-700 bg-amber-100/60 px-1.5 rounded">
                            Break
                          </span>
                        )}
                      </th>
                    ))}
                    <th className="p-3 text-center text-slate-600 font-semibold w-20">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {DAYS_OF_WEEK.map((day) => {
                    const daySlots = classSectionSlots.filter((s) => s.dayOfWeek === day);

                    return (
                      <tr key={day} className="hover:bg-slate-50/40 transition-colors">
                        {/* Day Column */}
                        <td className="p-3 font-bold text-slate-900 text-center bg-slate-50/60 border-r border-slate-200">
                          <div className="text-sm font-bold text-[#123B5A]">{day.slice(0, 3)}</div>
                          <div className="text-[10px] font-normal text-slate-500">{day}</div>
                          <span className="inline-block mt-1 text-[10px] text-slate-500 font-mono">
                            {daySlots.length} slots
                          </span>
                        </td>

                        {/* Period Columns */}
                        {periodConfigs.map((p) => {
                          if (p.isBreak) {
                            return (
                              <td
                                key={p.id}
                                className="p-2 text-center bg-amber-50/30 border-r border-slate-200 align-middle"
                              >
                                <div
                                  className="text-[10px] font-semibold text-amber-700/80 inline-block uppercase tracking-wider select-none [writing-mode:vertical-rl]"
                                  style={{ writingMode: "vertical-rl" }}
                                >
                                  {p.label}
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
                              className="p-1.5 border-r border-slate-200 align-top h-24"
                            >
                              {slot ? (
                                <div
                                  className={`h-full rounded-lg border p-2 shadow-2xs hover:shadow-sm transition-all flex flex-col justify-between group ${
                                    conflictingSlotIds.has(slot.id)
                                      ? "border-red-300 bg-red-50/40 hover:border-red-500"
                                      : "border-slate-200 bg-white hover:border-[#123B5A]"
                                  }`}
                                >
                                  <div>
                                    <div className="flex items-center justify-between gap-1 mb-1">
                                      <span className="font-mono font-bold text-[#123B5A] text-xs">
                                        {slot.subjectCode}
                                      </span>
                                      <div className="flex items-center gap-1 shrink-0">
                                        {conflictingSlotIds.has(slot.id) && (
                                          <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-red-100 text-red-700">
                                            Conflict
                                          </span>
                                        )}
                                        <span
                                          className={`px-1.5 py-0.5 rounded text-[9px] font-semibold ${
                                            slot.subjectType?.includes("Lab")
                                              ? "bg-purple-100 text-purple-700"
                                              : slot.subjectType === "Department Elective"
                                              ? "bg-amber-100 text-amber-700"
                                              : "bg-blue-100 text-blue-700"
                                          }`}
                                        >
                                          {slot.subjectType?.includes("Lab")
                                            ? "Lab"
                                            : slot.subjectType === "Department Elective"
                                            ? "Elective"
                                            : "Theory"}
                                        </span>
                                      </div>
                                    </div>
                                    <h5
                                      className="font-medium text-slate-800 text-[11px] line-clamp-1"
                                      title={slot.subjectName}
                                    >
                                      {slot.subjectName}
                                    </h5>
                                  </div>

                                  <div className="mt-1.5 pt-1.5 border-t border-slate-100 space-y-0.5 text-[10px] text-slate-500">
                                    <div className="flex items-center gap-1 text-slate-700 truncate" title={slot.teacherName}>
                                      <User className="h-2.5 w-2.5 text-slate-400 shrink-0" />
                                      <span className="truncate">{slot.teacherName}</span>
                                    </div>
                                    <div className="flex items-center gap-1 text-slate-600 truncate" title={slot.roomNumber}>
                                      <Building className="h-2.5 w-2.5 text-slate-400 shrink-0" />
                                      <span className="truncate font-mono">{slot.roomNumber}</span>
                                    </div>
                                  </div>

                                  {/* Hover Actions */}
                                  <div className="mt-1.5 flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <button data-icon-only="true"
                                      type="button"
                                      onClick={() => handleOpenEditSlot(slot)}
                                      className="p-1 text-slate-500 hover:text-blue-600 rounded hover:bg-slate-100"
                                      title="Edit Session"
                                    >
                                      <Edit2 className="h-3 w-3" />
                                    </button>
                                    <button data-icon-only="true"
                                      type="button"
                                      onClick={() => handleDeleteSlot(slot.id, slot.subjectCode, day)}
                                      className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50"
                                      title="Delete Session"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleOpenAddSlot(day, p)}
                                  className="w-full h-full min-h-[70px] rounded-lg border border-dashed border-slate-200 hover:border-[#123B5A] hover:bg-blue-50/40 text-slate-400 hover:text-[#123B5A] flex flex-col items-center justify-center gap-1 transition-all group"
                                  title={`Schedule period for ${day} ${p.label}`}
                                >
                                  <Plus className="h-3.5 w-3.5 group-hover:scale-110 transition-transform" />
                                  <span className="text-[10px] font-medium">Assign</span>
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
                            disabled={daySlots.length === 0}
                            className={`p-1.5 rounded transition-colors text-xs ${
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
          </Card>
        </div>
      )}

      {/* =========================================================================
          VIEW 2: FACULTY / TEACHER WORKLOAD VIEW
      ========================================================================= */}
      {viewMode === "teacher" && (
        <div className="space-y-5">
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
            <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex-1 max-w-md">
                <label htmlFor="tt-teacher-select" className="block text-xs font-semibold text-[#475569] mb-1">
                  Select Faculty Member
                </label>
                <select
                  id="tt-teacher-select"
                  value={effectiveTeacherId}
                  onChange={(e) => setSelectedTeacherId(e.target.value)}
                  disabled={effectiveStaff.length === 0}
                  className="w-full h-9 text-xs font-medium bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A] disabled:opacity-60"
                >
                  {effectiveStaff.length === 0 ? (
                    <option value="">No faculty records found</option>
                  ) : (
                    effectiveStaff.map((st: any) => (
                      <option key={st.id} value={st.id}>
                        {st.fullName} ({st.employeeId}) — {st.designation} ({st.status || "Active"})
                      </option>
                    ))
                  )}
                </select>
              </div>

              {activeTeacher && (
                <div className="flex flex-wrap items-center gap-4 bg-[#F8FAFC] p-3 rounded-lg border border-[#E2E8F0] text-xs">
                  <div>
                    <span className="text-slate-500 block text-[10px] uppercase">Department</span>
                    <span className="font-semibold text-slate-800">
                      {(activeTeacher as any).departmentName || (activeTeacher as any).department || "General"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px] uppercase">Status</span>
                    <Badge variant={(activeTeacher as any).status === "Active" ? "success" : "warning"}>
                      {(activeTeacher as any).status || "Active"}
                    </Badge>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[10px] uppercase">Weekly Load</span>
                    <span className="font-bold text-[#123B5A] text-sm">
                      {teacherSlots.length} periods ({(
                        teacherSlots.reduce((acc, s) => {
                          const [sh, sm] = s.startTime.split(":").map(Number);
                          const [eh, em] = s.endTime.split(":").map(Number);
                          return acc + Math.max(0, eh * 60 + em - (sh * 60 + sm));
                        }, 0) / 60
                      ).toFixed(1)} hrs)
                    </span>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Teacher Schedule Table */}
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
            <CardHeader className="p-4 border-b border-slate-100 flex flex-row items-center justify-between">
              <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <span>Faculty Schedule: {activeTeacher?.fullName || "No faculty selected"}</span>
                <span className="text-xs text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                  {teacherSlots.length} active sessions
                </span>
              </CardTitle>
              <span className="text-xs text-slate-500 font-mono">
                Emp ID: {activeTeacher?.employeeId || "—"}
              </span>
            </CardHeader>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[840px] border-collapse text-left text-xs">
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
          </Card>
        </div>
      )}

      {/* =========================================================================
          VIEW 3: DAY-WISE MASTER VIEW
      ========================================================================= */}
      {viewMode === "day" && (
        <div className="space-y-5">
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#475569]">Select Day:</span>
                <div className="flex flex-wrap items-center gap-1">
                  {DAYS_OF_WEEK.map((day) => (
                    <button
                      key={day}
                      type="button"
                      onClick={() => setSelectedDay(day)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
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
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
            <CardHeader className="p-4 border-b border-slate-100">
              <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <span>Institution Master Schedule: {selectedDay}</span>
              </CardTitle>
            </CardHeader>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[840px] border-collapse text-left text-xs">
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
                  {(() => {
                    const dayViewSections = hydratedSections.filter((sec) => {
                      const secClass = hydratedClasses.find((c) => c.id === sec.classId);
                      if (!secClass) return true;
                      const matchAY = !effectiveAYId || !secClass.academicYearId || secClass.academicYearId === effectiveAYId;
                      const matchDiv =
                        !hydratedDivisionId ||
                        hydratedDivisionId === ALL_DIVISIONS_ID ||
                        !secClass.divisionId ||
                        secClass.divisionId === hydratedDivisionId;
                      return matchAY && matchDiv;
                    });

                    if (dayViewSections.length === 0) {
                      return (
                        <tr>
                          <td
                            colSpan={periodConfigs.filter((p) => !p.isBreak).length + 1}
                            className="p-8 text-center text-xs text-slate-500"
                          >
                            {isHierarchyLoading ? "Loading sections..." : "No sections configured for this Academic Year yet."}
                          </td>
                        </tr>
                      );
                    }

                    return dayViewSections.map((sec) => {
                      const secClass = hydratedClasses.find((c) => c.id === sec.classId);
                      const secSlots = termSlots.filter(
                        (s) =>
                          s.dayOfWeek === selectedDay &&
                          (s.sectionId === sec.id ||
                            (!s.sectionId && (s.classId === secClass?.id || s.courseId === secClass?.courseId))),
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
                    });
                  })()}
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
                Term: {availableTerms.find((t) => t.id === effectiveTermId)?.name || "Full Academic Year"}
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
                const stats = computeSubjectAllocationStats(sub.id, sub.hoursPerWeek || 3);
                return (
                  <option key={sub.id} value={sub.id}>
                    {sub.code} — {sub.name} ({sub.type}, {stats.scheduledHours}h/{sub.hoursPerWeek}h allocated)
                  </option>
                );
              })}
            </select>
            {classSubjects.length === 0 && (
              <p className="mt-1 text-[11px] text-amber-700">
                No subjects found for this course yet. Add subjects under Academics → Subjects to schedule periods.
              </p>
            )}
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
                className="w-full text-xs font-medium bg-white border border-slate-300 rounded-md p-2.5 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
              >
                <option value="">-- Select Instructor --</option>
                {effectiveStaff.map((st: any) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName} ({st.employeeId || st.staffEmployeeId || "FAC"}) {st.status === "On Leave" ? "• On Leave" : ""}
                  </option>
                ))}
              </select>
              {effectiveStaff.length === 0 && (
                <p className="mt-1 text-[11px] text-amber-700">
                  No faculty instructors available. Add teaching staff under Faculty / Staff Directory first.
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
            Standard institutional period timings applied across degrees and cohort sections. Timetables dynamically check start and end time boundaries.
          </p>

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="p-2.5 font-bold text-slate-700">Period</th>
                  <th className="p-2.5 font-bold text-slate-700">Label</th>
                  <th className="p-2.5 font-bold text-slate-700">Start Time</th>
                  <th className="p-2.5 font-bold text-slate-700">End Time</th>
                  <th className="p-2.5 font-bold text-slate-700 text-center">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {periodConfigs.map((p) => (
                  <tr key={p.id} className={p.isBreak ? "bg-amber-50/40" : ""}>
                    <td className="p-2.5 font-mono font-bold text-[#123B5A]">
                      {p.isBreak ? "Break" : `P-${p.periodNumber}`}
                    </td>
                    <td className="p-2.5 font-medium text-slate-800">{p.label}</td>
                    <td className="p-2.5 font-mono text-slate-600">{p.startTime}</td>
                    <td className="p-2.5 font-mono text-slate-600">{p.endTime}</td>
                    <td className="p-2.5 text-center">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          p.isBreak
                            ? "bg-amber-100 text-amber-800"
                            : "bg-blue-50 text-blue-800"
                        }`}
                      >
                        {p.type}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-end pt-3 border-t border-slate-200">
            <Button
              variant="outline"
              onClick={() => setIsPeriodModalOpen(false)}
            >
              Close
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
              className="bg-[#F5A000] hover:bg-[#F5A000]/90 text-white"
            >
              Replicate Schedule
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
