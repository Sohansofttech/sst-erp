"use client";
import { formatTimeRange12h } from "@/lib/time-utils";
import React, { useState, useMemo, useEffect, useCallback, useRef, useSyncExternalStore } from "react";
import { useInstitution } from "@/lib/store";
import { useDivision, ALL_DIVISIONS_ID } from "@/lib/division-store";
import { initialPeriodConfigs as defaultPeriodConfigs } from "@/lib/mock-data";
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
  ChevronLeft,
  ChevronRight,
  Printer,
  Download,
  History,
  UserCheck,
} from "lucide-react";
import {
  TimetableSubstitutionsPanel,
  TimetableRevisionsPanel,
} from "@/components/admin/TimetableOperationsPanels";
import { AdminWeeklyTimetableView } from "@/components/admin/AdminWeeklyTimetableView";
import {
  buildAdminTeachingPeriodRows,
  getDefaultDay,
  getWeekStartMonday,
  isoDateString,
  resolveAdminSlotPeriodNumber,
  shiftDaySelection,
  shiftWeekDate,
  type TimetableCalendarConfig,
} from "@/lib/teacher/timetable-view";
import { openWeeklyTimetablePrintWindow, downloadWeeklyTimetablePdf } from "@/lib/timetable/pdf-export";
import type { TimetableDay } from "@/types/teacher";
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
  "Sunday",
];

const emptySubscribe = () => () => {};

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
  end.setDate(end.getDate() + 6);
  return end;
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
    profile,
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
    periodConfigs,
    updatePeriodConfigs,
    getAvailableRooms,
    institutionKind,
  } = useInstitution();
  const updatePeriodConfigsRef = useRef(updatePeriodConfigs);
  updatePeriodConfigsRef.current = updatePeriodConfigs;
  const isSchool = institutionKind === "SCHOOL";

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
  const hydratedDivisionName = hasHydrated ? activeDivision?.name : undefined;

  // Academic Year & Term Context
  const [selectedAYId, setSelectedAYId] = useState<string>("");
  const effectiveAYId = useMemo(() => {
    if (!hasHydrated) return "";
    if (hydratedAcademicYears.some((ay) => ay.id === selectedAYId)) return selectedAYId;
    return activeAcademicYear?.id || hydratedAcademicYears[0]?.id || "";
  }, [hasHydrated, hydratedAcademicYears, selectedAYId, activeAcademicYear]);

  const periodScheduleScopeKey = `${profile.id || ""}::${effectiveAYId}`;
  const activePeriodScheduleScopeRef = useRef(periodScheduleScopeKey);
  activePeriodScheduleScopeRef.current = periodScheduleScopeKey;
  const periodScheduleRequestRef = useRef(0);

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

  // View Mode: "class" | "teacher" | "day" | "substitutions" | "revisions"
  const [viewMode, setViewMode] = useState<
    "class" | "teacher" | "day" | "substitutions" | "revisions"
  >("class");

  useEffect(() => {
    if (!isSchool && (viewMode === "substitutions" || viewMode === "revisions")) {
      setViewMode("class");
    }
  }, [isSchool, viewMode]);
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

  // Selection state for Day Master View, Daily Sub-view & Week Navigation (hydration-safe)
  const [classSubView, setClassSubView] = useState<"weekly" | "day">("weekly");
  const [selectedDay, setSelectedDay] = useState<TimetableDayOfWeek>("Monday");
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [customWeekStart, setCustomWeekStart] = useState<Date | null>(null);
  const [calendarConfig, setCalendarConfig] = useState<TimetableCalendarConfig | null>(null);
  const weekStart = useMemo(() => {
    if (!hasHydrated) return null;
    if (customWeekStart) return shiftWeekDate(customWeekStart, weekOffset);
    return shiftWeek(getWeekStart(new Date()), weekOffset);
  }, [hasHydrated, customWeekStart, weekOffset]);
  const todayIso = useMemo(
    () => (hasHydrated ? isoDateString(new Date()) : null),
    [hasHydrated]
  );

  const handleSelectWeekStart = useCallback((nextMonday: Date) => {
    setCustomWeekStart(getWeekStartMonday(nextMonday));
    setWeekOffset(0);
  }, []);

  const handleGoToToday = useCallback(() => {
    const now = new Date();
    setCustomWeekStart(null);
    setWeekOffset(0);
    setSelectedDay(getDefaultDay(now) as TimetableDayOfWeek);
  }, []);

  const handleShiftDay = useCallback(
    (deltaDays: number) => {
      const baseWeek = weekStart ?? getWeekStartMonday(new Date());
      const next = shiftDaySelection(baseWeek, selectedDay as TimetableDay, deltaDays);
      setCustomWeekStart(next.weekStart);
      setWeekOffset(0);
      setSelectedDay(next.selectedDay as TimetableDayOfWeek);
    },
    [weekStart, selectedDay]
  );

  // Slot Modal States
  const [isSlotModalOpen, setIsSlotModalOpen] = useState(false);
  const [editingSlot, setEditingSlot] = useState<TimetableSlot | null>(null);

  // Form State for Slot
  const [slotDay, setSlotDay] = useState<TimetableDayOfWeek>("Monday");
  const [slotPeriodConfigId, setSlotPeriodConfigId] = useState<string>("");
  const [slotStartTime, setSlotStartTime] = useState<string>("");
  const [slotEndTime, setSlotEndTime] = useState<string>("");
  const [slotFormScopeKey, setSlotFormScopeKey] = useState("");
  const [slotSubjectId, setSlotSubjectId] = useState<string>("");
  const [slotTeacherId, setSlotTeacherId] = useState<string>("");
  const [slotRoomNumber, setSlotRoomNumber] = useState<string>("");
  const [slotRemarks, setSlotRemarks] = useState<string>("");

  // Period Config Modal
  const [isPeriodModalOpen, setIsPeriodModalOpen] = useState(false);
  const [periodDraft, setPeriodDraft] = useState<PeriodConfig[]>(periodConfigs);
  const [periodDraftScopeKey, setPeriodDraftScopeKey] = useState("");
  const [isPeriodScheduleUsingDefaults, setIsPeriodScheduleUsingDefaults] = useState(false);
  const [isLoadingPeriodSchedule, setIsLoadingPeriodSchedule] = useState(false);
  const [isSavingPeriodSchedule, setIsSavingPeriodSchedule] = useState(false);
  const [isPeriodScheduleReady, setIsPeriodScheduleReady] = useState(false);
  const [periodScheduleError, setPeriodScheduleError] = useState<string | null>(null);
  const [hasDbPeriodConfig, setHasDbPeriodConfig] = useState(false);
  const [periodConfigLoadState, setPeriodConfigLoadState] = useState<{
    scopeKey: string;
    status: "loading" | "loaded" | "unavailable";
  }>({ scopeKey: "", status: "unavailable" });

  useEffect(() => {
    periodScheduleRequestRef.current += 1;
    setIsPeriodModalOpen(false);
    setPeriodDraft([]);
    setPeriodDraftScopeKey("");
    setIsPeriodScheduleUsingDefaults(false);
    setIsPeriodScheduleReady(false);
    setIsLoadingPeriodSchedule(false);
    setIsSavingPeriodSchedule(false);
    setPeriodScheduleError(null);
  }, [periodScheduleScopeKey]);

  // Clear Day / Copy Schedule Modals
  const [isClearingDay, setIsClearingDay] = useState(false);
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
  const [rawLiveSlots, setRawLiveSlots] = useState<any[]>([]);
  const [liveStaffList, setLiveStaffList] = useState<TimetableFacultyOption[]>([]);
  const [liveSubjectsList, setLiveSubjectsList] = useState<any[]>([]);
  const [isLoadingFaculty, setIsLoadingFaculty] = useState(true);
  const [facultyError, setFacultyError] = useState<string | null>(null);
  const [loadingLive, setLoadingLive] = useState<boolean>(true);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [isSavingSlot, setIsSavingSlot] = useState<boolean>(false);
  const requestSeqRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const prevDivisionRef = useRef<string | null>(null);

  // Fetch live timetable slots and subjects with abort & request sequencing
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
      const [slotsRes, subjectsRes] = await Promise.all([
        fetch(`/api/admin/timetable${divQuery}`, {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        }),
        fetch("/api/admin/academics/subjects", {
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        }),
        ...hierarchyPromises,
      ]);

      if (seq !== requestSeqRef.current) return;

      const slotsJson = await slotsRes.json().catch(() => null);
      if (!slotsRes.ok) {
        const apiError =
          slotsJson && typeof slotsJson === "object" && typeof slotsJson.error === "string"
            ? slotsJson.error
            : null;
        throw new Error(apiError || `Unable to load timetable (HTTP ${slotsRes.status}).`);
      }
      if (!slotsJson?.success || !Array.isArray(slotsJson.data)) {
        throw new Error(`Timetable service returned an invalid response (HTTP ${slotsRes.status}).`);
      }
      if (seq !== requestSeqRef.current) return;
      setRawLiveSlots(slotsJson.data);
      if (slotsJson.calendarConfig && typeof slotsJson.calendarConfig === "object") {
        setCalendarConfig(slotsJson.calendarConfig as TimetableCalendarConfig);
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
      setRawLiveSlots([]);
    } finally {
      if (seq === requestSeqRef.current) {
        setLoadingLive(false);
      }
    }
  }, [activeDivisionId, refreshAcademicYears, refreshCourses, refreshClasses]);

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
      const responseBody =
        result && typeof result === "object"
          ? (result as { success?: unknown; error?: unknown; data?: unknown })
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
    const divisionChanged =
      prevDivisionRef.current !== null && prevDivisionRef.current !== activeDivisionId;
    prevDivisionRef.current = activeDivisionId || null;
    void fetchLiveTimetableData(divisionChanged);
    void fetchLiveFaculty();
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [fetchLiveTimetableData, fetchLiveFaculty, activeDivisionId]);

  // Sync institution bell-schedule PeriodConfigs & academic-year holidays when AY changes (School only)
  useEffect(() => {
    if (!isSchool || !hasHydrated) {
      return;
    }
    let active = true;

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(effectiveAYId)) {
      return () => {
        active = false;
      };
    }

    setPeriodConfigLoadState({ scopeKey: periodScheduleScopeKey, status: "loading" });
    fetch(`/api/admin/timetable/periods?academicYearId=${encodeURIComponent(effectiveAYId)}`, {
      credentials: "include",
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active) return;
        if (!json?.success || !Array.isArray(json.data)) {
          setPeriodConfigLoadState({ scopeKey: periodScheduleScopeKey, status: "unavailable" });
          return;
        }
        const scopedPeriods = json.data.map((period: PeriodScheduleEntry) => toPeriodConfig(period));
        updatePeriodConfigsRef.current(scopedPeriods);
        setHasDbPeriodConfig(scopedPeriods.length > 0);
        setPeriodConfigLoadState({ scopeKey: periodScheduleScopeKey, status: "loaded" });
      })
      .catch(() => {
        if (active) setPeriodConfigLoadState({ scopeKey: periodScheduleScopeKey, status: "unavailable" });
      });
    return () => {
      active = false;
    };
  }, [isSchool, hasHydrated, effectiveAYId, profile.id]);

  // Derive normalized timetable slots cleanly without triggering refetch loops
  const effectiveTimetableSlots = useMemo(() => {
    const dayMap: Record<string, TimetableDayOfWeek> = {
      MONDAY: "Monday",
      TUESDAY: "Tuesday",
      WEDNESDAY: "Wednesday",
      THURSDAY: "Thursday",
      FRIDAY: "Friday",
      SATURDAY: "Saturday",
      SUNDAY: "Sunday",
    };

    return rawLiveSlots
      .map((s: any): TimetableSlot => {
        const rawDay = String(s.dayOfWeek || "MONDAY").toUpperCase();
        const mappedDay = dayMap[rawDay] || "Monday";
        const teacherUser = s.teacher?.user;
        const teacherName = teacherUser
          ? teacherUser.fullName || teacherUser.name
          : s.teacher?.employeeId || "Faculty Member";

        const rawClassIdFromRel = s.sectionRel?.classId || "";
        const matchedSection = hydratedSections.find(
          (sec) =>
            (s.sectionId && sec.id === s.sectionId) ||
            (!s.sectionId &&
              s.section &&
              (!rawClassIdFromRel || sec.classId === rawClassIdFromRel) &&
              (sec.name === s.section || sec.name === `Section ${s.section}`)),
        );
        const rawCourseId = s.courseId || s.course?.id || "";
        const rawClassId = rawClassIdFromRel || matchedSection?.classId || "";
        const matchedClass = hydratedClasses.find(
          (c) =>
            c.id === rawClassId ||
            (!rawClassId && (c.id === rawCourseId || c.courseId === rawCourseId)),
        );
        const slotTermId = s.academicTermId || s.termId || effectiveTermId;

        return {
          id: s.id,
          academicYearId: s.academicYearId || effectiveAYId,
          academicYearName: currentAY?.name || "2026-2027",
          termId: slotTermId,
          termName: availableTerms.find((t) => t.id === slotTermId)?.name || "Current Term",
          courseId: rawCourseId,
          courseName: s.course?.name || "Academic Program",
          classId: matchedClass?.id || rawClassId || rawCourseId,
          className: s.sectionRel?.class?.name || matchedClass?.name || s.course?.name || "Class",
          sectionId: matchedSection?.id || s.sectionId || "",
          sectionName: s.sectionRel?.name || matchedSection?.name || (s.section ? `Section ${s.section}` : "Section A"),
          dayOfWeek: mappedDay,
          periodNumber: typeof s.periodNumber === "number" && s.periodNumber > 0 ? s.periodNumber : 0,
          periodConfigId: s.periodConfigId || "",
          startTime: s.startTime || "09:00",
          endTime: s.endTime || "09:50",
          subjectId: s.subjectId,
          subjectCode: (s.subject?.code || liveSubjectsList.find((ls: any) => ls.id === s.subjectId)?.code || "").trim(),
          subjectName: s.subject?.name || liveSubjectsList.find((ls: any) => ls.id === s.subjectId)?.name || "Subject",
          subjectType: (s.subject?.type === "PRACTICAL_LAB" ? "Practical Lab" : (liveSubjectsList.find((ls: any) => ls.id === s.subjectId)?.type === "PRACTICAL_LAB" ? "Practical Lab" : "Core Theory")) as SubjectType,
          teacherId: s.teacherId || s.staffId || "",
          teacherName,
          teacherEmployeeId: s.teacher?.employeeId,
          roomNumber: (s.roomNumber || "").trim(),
          remarks: s.remarks || undefined,
          createdAt: s.createdAt || "",
        };
      });
  }, [rawLiveSlots, hydratedSections, hydratedClasses, effectiveAYId, currentAY, effectiveTermId, availableTerms, liveSubjectsList]);

  const effectiveStaff = useMemo(() => liveStaffList, [liveStaffList]);

  const effectiveTeacherId = useMemo(() => {
    if (effectiveStaff.some((st) => st.id === selectedTeacherId)) return selectedTeacherId;
    return effectiveStaff[0]?.id || "";
  }, [effectiveStaff, selectedTeacherId]);

  const activeTeacher = useMemo(
    () => effectiveStaff.find((st) => st.id === effectiveTeacherId),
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

  // Filtered Slots strictly isolated to the selected Class & Section
  const classSectionSlots = useMemo(() => {
    return termSlots.filter((slot) => {
      const matchClass = !effectiveClassId || slot.classId === effectiveClassId;
      const matchSection =
        !effectiveSectionId ||
        slot.sectionId === effectiveSectionId ||
        (!slot.sectionId &&
          Boolean(activeSection?.name) &&
          (slot.sectionName || "").toLowerCase() === activeSection?.name.toLowerCase());
      return matchClass && matchSection;
    });
  }, [termSlots, effectiveClassId, effectiveSectionId, activeSection]);

  // Filtered Slots for selected Teacher
  const teacherSlots = useMemo(() => {
    return termSlots.filter((slot) => slot.teacherId === effectiveTeacherId);
  }, [termSlots, effectiveTeacherId]);

  const exportPeriodRows = useMemo(
    () =>
      buildAdminTeachingPeriodRows(periodConfigs, teacherSlots, {
        hasDbPeriodConfig,
        institutionSlots: termSlots,
      }),
    [periodConfigs, teacherSlots, hasDbPeriodConfig, termSlots]
  );

  const slotFormPeriodRows = useMemo(() => {
    const scopedPeriodConfigs =
      isSchool &&
      (periodConfigLoadState.scopeKey !== periodScheduleScopeKey || periodConfigLoadState.status !== "loaded")
        ? []
        : periodConfigs;
    return buildAdminTeachingPeriodRows(scopedPeriodConfigs, []);
  }, [isSchool, periodConfigLoadState, periodScheduleScopeKey, periodConfigs]);
  const isSlotFormPeriodScheduleLoading =
    isSchool &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(effectiveAYId) &&
    (periodConfigLoadState.scopeKey !== periodScheduleScopeKey || periodConfigLoadState.status === "loading");
  const selectedSlotPreset = slotFormPeriodRows.find((row) => row.sourceConfig?.id === slotPeriodConfigId);
  const selectedPresetTimesDiffer = Boolean(
    selectedSlotPreset &&
    (slotStartTime !== selectedSlotPreset.startTime || slotEndTime !== selectedSlotPreset.endTime)
  );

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
    const activeCourseId = activeClass?.courseId || effectiveCourseId;
    return effectiveSubjects.filter(
      (s: any) =>
        !effectiveClassId ||
        s.courseId === effectiveClassId ||
        (activeCourseId && s.courseId === activeCourseId) ||
        !s.courseId,
    );
  }, [effectiveSubjects, effectiveClassId, activeClass, effectiveCourseId]);

  // Available room suggestions
  const availableRoomsList = useMemo(() => getAvailableRooms(), [getAvailableRooms]);

  // Live Conflict Detection against loaded database slots for current modal form values
  const currentFormConflicts = useMemo(() => {
    if (!isSlotModalOpen) {
      return {
        hasConflicts: false,
        canProceed: true,
        conflicts: [] as { severity: "error" | "warning"; message: string }[],
      };
    }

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
          message: `Faculty clash: ${s.teacherName} is already scheduled for ${s.subjectCode} (${s.className} ${s.sectionName}) from ${formatTimeRange12h(s.startTime, s.endTime)}.`,
        });
      }
      if (
        slotRoomNumber.trim() &&
        slotRoomNumber.trim().toLowerCase() !== "main hall" &&
        s.roomNumber.trim().toLowerCase() === slotRoomNumber.trim().toLowerCase()
      ) {
        conflicts.push({
          severity: "error",
          message: `Room conflict: ${s.roomNumber} is already booked for ${s.subjectCode} (${s.className} ${s.sectionName}) from ${formatTimeRange12h(s.startTime, s.endTime)}.`,
        });
      }
      if (effectiveSectionId && s.sectionId === effectiveSectionId) {
        conflicts.push({
          severity: "error",
          message: `Class conflict: ${activeClass?.name || "Class"} ${activeSection?.name || ""} already has ${s.subjectCode} scheduled from ${formatTimeRange12h(s.startTime, s.endTime)}.`,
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
    if (isSlotFormPeriodScheduleLoading) {
      showToast("warning", "The saved Bell Schedule is still loading. Try opening the session form again in a moment.");
      return;
    }
    setSlotFormScopeKey(periodScheduleScopeKey);
    setEditingSlot(null);
    setSlotDay(day || "Monday");

    const requestedPeriod = periodConf
      ? slotFormPeriodRows.find(
          (row) => row.sourceConfig?.id === periodConf.id || row.periodNumber === periodConf.periodNumber
        )
      : undefined;
    const p = requestedPeriod?.sourceConfig || slotFormPeriodRows[0]?.sourceConfig;
    setSlotPeriodConfigId(p?.id || "");
    setSlotStartTime(p?.startTime || "");
    setSlotEndTime(p?.endTime || "");

    const defaultSubj = classSubjects[0];
    setSlotSubjectId(defaultSubj?.id || "");

    if (defaultSubj?.allocatedTeacherName) {
      const matchedTeacher = effectiveStaff.find((st) =>
        st.fullName.toLowerCase().includes(defaultSubj.allocatedTeacherName!.toLowerCase())
      );
      setSlotTeacherId(matchedTeacher?.id || effectiveStaff[0]?.id || "");
    } else {
      setSlotTeacherId(effectiveStaff[0]?.id || "");
    }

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
    if (isSlotFormPeriodScheduleLoading) {
      showToast("warning", "The saved Bell Schedule is still loading. Try opening the session form again in a moment.");
      return;
    }
    const matchingPeriod =
      slotFormPeriodRows.find((row) => row.sourceConfig?.id === slot.periodConfigId) ||
      slotFormPeriodRows.find((row) => row.startTime === slot.startTime && row.endTime === slot.endTime) ||
      slotFormPeriodRows.find(
        (row) => row.periodNumber === resolveAdminSlotPeriodNumber(slot, slotFormPeriodRows)
      );
    setSlotFormScopeKey(periodScheduleScopeKey);
    setEditingSlot(slot);
    setSlotDay(slot.dayOfWeek);
    setSlotPeriodConfigId(matchingPeriod?.sourceConfig?.id || "");
    // Keep legacy/custom times intact until the administrator explicitly chooses a preset.
    setSlotStartTime(slot.startTime);
    setSlotEndTime(slot.endTime);
    setSlotSubjectId(slot.subjectId);
    setSlotTeacherId(slot.teacherId);
    setSlotRoomNumber(slot.roomNumber);
    setSlotRemarks(slot.remarks || "");
    setIsSlotModalOpen(true);
  };

  const handlePeriodPresetChange = (periodId: string) => {
    setSlotPeriodConfigId(periodId);
    const row = slotFormPeriodRows.find(
      (r) => (r.sourceConfig?.id || `row-${r.periodNumber}`) === periodId
    );
    if (row) {
      setSlotStartTime(row.startTime);
      setSlotEndTime(row.endTime);
    }
  };

  const handleSubjectChange = (subjectId: string) => {
    setSlotSubjectId(subjectId);
    const subj = effectiveSubjects.find((s) => s.id === subjectId);
    if (subj?.allocatedTeacherName) {
      const matchedTeacher = effectiveStaff.find((st) =>
        st.fullName.toLowerCase().includes(subj.allocatedTeacherName!.toLowerCase())
      );
      if (matchedTeacher) {
        setSlotTeacherId(matchedTeacher.id);
      }
    }
  };

  // Handle Save Slot (Add or Update via backend API)
  const handleSaveSlot = async (e: React.FormEvent) => {
    e.preventDefault();

    if (slotFormScopeKey !== periodScheduleScopeKey) {
      showToast("error", "The selected institution or academic year changed. Close and reopen the session form before saving.");
      return;
    }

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
        credentials: "include",
        body: JSON.stringify({
          ...(editingSlot ? { id: editingSlot.id } : {}),
          academicYearId: effectiveAYId,
          academicTermId: effectiveTermId || undefined,
          sectionId: effectiveSectionId || undefined,
          section: activeSection?.name?.replace(/^Section\s+/i, "").trim() || activeSection?.name || "A",
          subjectId: slotSubjectId,
          teacherId: slotTeacherId,
          periodConfigId: slotPeriodConfigId,
          dayOfWeek: normDay,
          startTime: slotStartTime,
          endTime: slotEndTime,
          roomNumber: slotRoomNumber.trim(),
          remarks: slotRemarks.trim(),
          courseId: activeClass?.courseId || effectiveCourseId,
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
          credentials: "include",
        });
        const data = await res.json();
        if (res.ok && data.success) {
          showToast("info", `Removed timetable slot for ${code}.`);
          await fetchLiveTimetableData();
          return;
        } else {
          showToast("error", data.error || "Could not remove timetable slot.");
        }
      } catch (err: any) {
        console.error("[handleDeleteSlot] API error:", err);
        showToast("error", err.message || "Could not remove timetable slot.");
      }
    }
  };

  // Bell Schedule Modal Load & Save
  const handleOpenPeriodModal = async () => {
    if (isSavingPeriodSchedule) return;
    const scopeKey = periodScheduleScopeKey;
    const requestId = ++periodScheduleRequestRef.current;
    setIsPeriodModalOpen(true);
    setIsPeriodScheduleReady(false);
    setPeriodScheduleError(null);
    setPeriodDraft([]);
    setPeriodDraftScopeKey(scopeKey);
    setIsPeriodScheduleUsingDefaults(false);

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(effectiveAYId)) {
      setPeriodScheduleError("Select a saved academic year before loading or saving bell schedule changes.");
      return;
    }

    setIsLoadingPeriodSchedule(true);
    try {
      const response = await fetch(
        `/api/admin/timetable/periods?academicYearId=${encodeURIComponent(effectiveAYId)}`,
        { credentials: "include", cache: "no-store" }
      );
      const result = await response.json();
      if (requestId !== periodScheduleRequestRef.current || activePeriodScheduleScopeRef.current !== scopeKey) return;
      if (!response.ok || !result.success || !Array.isArray(result.data)) {
        throw new Error(result.error || "Unable to load the bell schedule.");
      }
      const scopedPeriods: PeriodConfig[] = result.data.map((period: PeriodScheduleEntry) => toPeriodConfig(period));
      if (result.data.length > 0) {
        setPeriodDraft(scopedPeriods);
      } else {
        setPeriodDraft(defaultPeriodConfigs.map((period) => ({ ...period })));
        setIsPeriodScheduleUsingDefaults(true);
      }
      setIsPeriodScheduleReady(true);
    } catch (error: unknown) {
      if (requestId === periodScheduleRequestRef.current && activePeriodScheduleScopeRef.current === scopeKey) {
        setPeriodDraft([]);
        setPeriodScheduleError(error instanceof Error ? error.message : "Unable to load the bell schedule.");
      }
    } finally {
      if (requestId === periodScheduleRequestRef.current && activePeriodScheduleScopeRef.current === scopeKey) {
        setIsLoadingPeriodSchedule(false);
      }
    }
  };

  const handleSavePeriodSchedule = async () => {
    const academicYearId = effectiveAYId;
    const scopeKey = periodScheduleScopeKey;
    if (periodDraftScopeKey !== scopeKey) {
      setPeriodScheduleError("The selected institution or academic year changed. Reload the bell schedule before saving.");
      return;
    }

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
    const requestId = ++periodScheduleRequestRef.current;
    let persistedPeriods: PeriodConfig[] | null = null;
    try {
      const response = await fetch("/api/admin/timetable/periods", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ academicYearId, periods: entries }),
      });
      const result = await response.json();
      if (requestId !== periodScheduleRequestRef.current || activePeriodScheduleScopeRef.current !== scopeKey) return;
      if (!response.ok || !result.success || !Array.isArray(result.data)) {
        throw new Error(result.error || "Unable to save the bell schedule.");
      }
      const putPeriods: PeriodConfig[] = result.data.map((period: PeriodScheduleEntry) => toPeriodConfig(period));
      if (putPeriods.length === 0 || putPeriods.some((period) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(period.id))) {
        throw new Error("The schedule was saved, but the server did not return persisted period IDs.");
      }
      persistedPeriods = putPeriods;

      const reloadResponse = await fetch(
        `/api/admin/timetable/periods?academicYearId=${encodeURIComponent(academicYearId)}`,
        { credentials: "include", cache: "no-store" }
      );
      const reloadResult = await reloadResponse.json();
      if (requestId !== periodScheduleRequestRef.current || activePeriodScheduleScopeRef.current !== scopeKey) return;
      if (!reloadResponse.ok || !reloadResult.success || !Array.isArray(reloadResult.data) || reloadResult.data.length === 0) {
        throw new Error(reloadResult.error || "The schedule was saved, but the persisted configuration could not be reloaded.");
      }

      const savedPeriods: PeriodConfig[] = reloadResult.data.map((period: PeriodScheduleEntry) => toPeriodConfig(period));
      if (savedPeriods.some((period) => !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(period.id))) {
        throw new Error("The schedule was saved, but the reloaded configuration did not contain valid database IDs.");
      }
      setPeriodDraftScopeKey(scopeKey);
      setPeriodDraft(savedPeriods);
      setIsPeriodScheduleUsingDefaults(false);
      updatePeriodConfigs(savedPeriods);
      setHasDbPeriodConfig(true);
      setIsPeriodScheduleReady(true);
      showToast("success", "Bell schedule saved. Existing timetable sessions were not changed.");
    } catch (error: unknown) {
      if (requestId === periodScheduleRequestRef.current && activePeriodScheduleScopeRef.current === scopeKey) {
        const message = error instanceof Error ? error.message : "Unable to save the bell schedule.";
        if (persistedPeriods) {
          setPeriodDraftScopeKey(scopeKey);
          setPeriodDraft(persistedPeriods);
          setIsPeriodScheduleUsingDefaults(false);
          updatePeriodConfigs(persistedPeriods);
          setHasDbPeriodConfig(true);
          setIsPeriodScheduleReady(true);
          setPeriodScheduleError(`${message} The saved records returned by the save request are loaded; retry loading to verify the schedule.`);
          showToast("warning", "Bell schedule saved, but the follow-up reload failed.");
        } else {
          setPeriodScheduleError(message);
          showToast("error", message);
        }
      }
    } finally {
      if (requestId === periodScheduleRequestRef.current && activePeriodScheduleScopeRef.current === scopeKey) {
        setIsSavingPeriodSchedule(false);
      }
    }
  };

  // Clear entire day for section (persisted via backend API)
  const handleClearDay = async (day: TimetableDayOfWeek) => {
    const isUuid = (value: string) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
    if (
      !isUuid(effectiveClassId) ||
      !isUuid(effectiveSectionId) ||
      !isUuid(effectiveAYId) ||
      (effectiveTermId !== "" && !isUuid(effectiveTermId))
    ) {
      showToast("error", "Select a saved class, section, academic year and term before clearing a day.");
      return;
    }

    const baseWeekStart = weekStart || getWeekStart(new Date());
    const dayDate = new Date(
      baseWeekStart.getFullYear(),
      baseWeekStart.getMonth(),
      baseWeekStart.getDate() + DAYS_OF_WEEK.indexOf(day)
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
      `Academic year: ${currentAY?.name || effectiveAYId}`,
      `Term: ${availableTerms.find((term) => term.id === effectiveTermId)?.name || "Full Academic Year"}`,
      "Only records explicitly assigned to this class, section, day, year and term will be deleted.",
    ].join("\n");
    if (!window.confirm(confirmation)) return;

    const params = new URLSearchParams({
      classId: effectiveClassId,
      sectionId: effectiveSectionId,
      dayOfWeek: day.toUpperCase(),
      academicYearId: effectiveAYId,
    });
    if (effectiveTermId) params.set("academicTermId", effectiveTermId);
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

  // Execute Copy Day Schedule (persisted via backend API)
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
          classId: effectiveClassId,
          sectionId: effectiveSectionId,
          academicYearId: effectiveAYId,
          academicTermId: effectiveTermId || undefined,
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
  const weeklyView = viewMode === "teacher";
  const dailyView = viewMode === "day";

  const buildFacultyExportEntries = useCallback(
    (dayFilter?: string) =>
      teacherSlots
        .filter((s) => !dayFilter || s.dayOfWeek === dayFilter)
        .map((s) => ({
          id: s.id,
          day: s.dayOfWeek as TimetableDay,
          periodNumber: resolveAdminSlotPeriodNumber(s, exportPeriodRows),
          subjectName: s.subjectName,
          subjectCode: s.subjectCode,
          secondaryLine: s.sectionName,
          room: s.roomNumber,
          isLab: Boolean(s.subjectType?.includes("Lab")),
        })),
    [teacherSlots, exportPeriodRows]
  );

  const handleFacultyPrint = useCallback(() => {
    if (!activeTeacher) return;
    const ws = weekStart ?? getWeekStartMonday(new Date());
    const entries = buildFacultyExportEntries(dailyView ? selectedDay : undefined);
    if (weeklyView) {
      openWeeklyTimetablePrintWindow({
        heading: "Weekly Faculty Timetable",
        subtitle: `Faculty: ${activeTeacher.fullName} (${activeTeacher.employeeId || "—"}) · Department: ${activeTeacher.departmentName || "General"}`,
        weekStart: ws,
        periodRows: exportPeriodRows,
        entries,
        calendarConfig,
      });
    } else if (dailyView) {
      openWeeklyTimetablePrintWindow({
        heading: "Daily Faculty Timetable",
        subtitle: `Faculty: ${activeTeacher.fullName} (${activeTeacher.employeeId || "—"}) · ${selectedDay}`,
        weekStart: ws,
        periodRows: exportPeriodRows,
        entries,
        calendarConfig,
        subView: "day",
        selectedDay,
      });
    }
  }, [activeTeacher, weeklyView, dailyView, selectedDay, weekStart, exportPeriodRows, calendarConfig, buildFacultyExportEntries]);

  const handleFacultyDownloadPdf = useCallback(() => {
    if (!activeTeacher) return;
    const ws = weekStart ?? getWeekStartMonday(new Date());
    const entries = buildFacultyExportEntries(dailyView ? selectedDay : undefined);
    if (weeklyView) {
      downloadWeeklyTimetablePdf({
        heading: "Weekly Faculty Timetable",
        subtitle: `Faculty: ${activeTeacher.fullName} (${activeTeacher.employeeId || "—"}) · Department: ${activeTeacher.departmentName || "General"}`,
        weekStart: ws,
        periodRows: exportPeriodRows,
        entries,
        calendarConfig,
        fileName: `faculty-timetable-${activeTeacher.employeeId || "weekly"}-${isoDateString(ws)}.pdf`,
      });
    } else if (dailyView) {
      downloadWeeklyTimetablePdf({
        heading: "Daily Faculty Timetable",
        subtitle: `Faculty: ${activeTeacher.fullName} (${activeTeacher.employeeId || "—"}) · ${selectedDay}`,
        weekStart: ws,
        periodRows: exportPeriodRows,
        entries,
        calendarConfig,
        subView: "day",
        selectedDay,
        fileName: `faculty-timetable-${activeTeacher.employeeId || "daily"}-${isoDateString(ws)}-${selectedDay}.pdf`,
      });
    }
  }, [activeTeacher, weeklyView, dailyView, selectedDay, weekStart, exportPeriodRows, calendarConfig, buildFacultyExportEntries]);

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
            onClick={() => {
              void fetchLiveTimetableData(true);
              void fetchLiveFaculty();
            }}
            disabled={loadingLive || isHierarchyLoading}
            className="h-9 px-3 rounded-[6px] border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingLive || isHierarchyLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>

          {isSchool && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleOpenPeriodModal()}
              className="h-9 px-3 rounded-[6px] border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
            >
              <Settings className="h-3.5 w-3.5 text-[#64748B]" />
              <span>Bell Schedule / Periods</span>
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsCopyModalOpen(true)}
            disabled={!canScheduleSlot}
            title={!canScheduleSlot && missingRequirements.length > 0 ? `Select required fields first: ${missingRequirements.join(", ")}` : undefined}
            className="h-9 px-3 rounded-[6px] border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
          >
            <Copy className="h-3.5 w-3.5 text-[#64748B]" />
            <span>Duplicate Day Schedule</span>
          </Button>

          <Button
            size="sm"
            onClick={() => handleOpenAddSlot()}
            disabled={!canScheduleSlot}
            title={!canScheduleSlot && missingRequirements.length > 0 ? `Select required fields first: ${missingRequirements.join(", ")}` : undefined}
            className="h-9 px-3.5 rounded-[6px] bg-[#F5A000] hover:bg-[#D98E00] text-white text-xs font-semibold gap-1.5 shadow-xs disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Schedule Period Slot</span>
          </Button>
        </div>
      </div>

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
          className="rounded-[6px]"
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
          className="rounded-[6px]"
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
          className="rounded-[6px]"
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
          className="rounded-[6px]"
        />
      </div>

      {(activeLiveError || hierarchyError) && (
        <div role="alert" className="flex items-start gap-2 rounded-[6px] border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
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
        <div role="status" className="flex items-start gap-2 rounded-[6px] border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
          <span>
            <strong>Schedule Period Slot requires:</strong> {missingRequirements.join(" • ")}.{" "}
            {filteredSections.length === 0 && effectiveClassId
              ? "Add a section under Academics → Classes & Sections or select another class."
              : "Choose all required hierarchy filters below to enable period scheduling."}
          </span>
        </div>
      )}

      {/* Top Academic Year, Division, Term, Week & View Mode Controls Bar */}
      <Card className="border-[#E2E8F0] shadow-xs rounded-[6px] bg-white">
        <CardContent className="p-4">
          <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end gap-3 min-w-0">
              {/* Academic Year Selector */}
              <div className="min-w-0 lg:w-[168px] xl:w-[184px]">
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
                  className="h-9 w-full text-xs font-semibold bg-[#F8FAFC] border border-[#E2E8F0] rounded-[6px] px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A] disabled:opacity-60"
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

              {/* Active Division Readout */}
              <div className="min-w-0 lg:w-[130px]">
                <span className="block text-[11px] font-semibold text-[#475569] mb-1 leading-none">
                  Division
                </span>
                <div className="flex h-9 items-center rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-xs font-medium text-[#334155] truncate">
                  {!hasHydrated
                    ? "—"
                    : hydratedDivisionId === ALL_DIVISIONS_ID
                      ? "All divisions"
                      : hydratedDivisionName || "Division"}
                </div>
              </div>

              {/* Academic Term Selector */}
              <div className="min-w-0 lg:w-[170px] xl:w-[190px]">
                <label htmlFor="tt-term-select" className="block text-[11px] font-semibold text-[#475569] mb-1 leading-none">
                  Term / Semester
                </label>
                <select
                  id="tt-term-select"
                  value={effectiveTermId}
                  onChange={(e) => setSelectedTermId(e.target.value)}
                  disabled={availableTerms.length === 0}
                  title={availableTerms.length === 0 && !isHierarchyLoading ? "Full Academic Year (No terms configured)" : undefined}
                  className="h-9 w-full text-xs font-semibold bg-[#F8FAFC] border border-[#E2E8F0] rounded-[6px] px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A] disabled:opacity-70"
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

              {/* Week Navigation */}
              <div className="flex items-end gap-1.5">
                <div>
                  <span className="block text-[11px] font-semibold text-[#475569] mb-1 leading-none">Week</span>
                  <div className="flex h-9 items-center gap-1.5 rounded-[6px] border border-[#E2E8F0] bg-white px-2">
                    <button
                      type="button"
                      data-button-style="preserve"
                      onClick={() => setWeekOffset((current) => current - 1)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                      aria-label="Previous week"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="whitespace-nowrap text-xs font-semibold text-slate-700 min-w-[92px] text-center">
                      {weekStart ? `${formatWeekDate(weekStart)} – ${formatWeekDate(getWeekEnd(weekStart))}` : "—"}
                    </span>
                    <button
                      type="button"
                      data-button-style="preserve"
                      onClick={() => setWeekOffset((current) => current + 1)}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                      aria-label="Next week"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setWeekOffset(0)}
                  className="h-9 rounded-[6px] text-xs"
                >
                  This week
                </Button>
              </div>
            </div>

            {/* View Mode Switcher */}
            <div className="shrink-0 min-w-0">
              <span className="block text-[11px] font-semibold text-[#475569] mb-1 leading-none">
                Workspace View
              </span>
              <nav
                aria-label="Timetable view switcher"
                className="flex flex-wrap sm:flex-nowrap items-center gap-1 bg-[#F1F5F9] p-1 rounded-[6px] border border-[#E2E8F0] min-h-9 lg:h-9"
              >
                <button
                  type="button"
                  data-button-style="preserve"
                  onClick={() => setViewMode("class")}
                  aria-current={viewMode === "class" ? "page" : undefined}
                  className={`h-7 shrink-0 whitespace-nowrap px-2.5 xl:px-3 rounded-[4px] text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                    viewMode === "class"
                      ? "bg-[#123B5A] text-white shadow-xs"
                      : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
                  }`}
                >
                  <Layers className="h-3.5 w-3.5 shrink-0" />
                  <span>Weekly Class Timetable</span>
                </button>
                <button
                  type="button"
                  data-button-style="preserve"
                  onClick={() => setViewMode("teacher")}
                  aria-current={viewMode === "teacher" || viewMode === "day" ? "page" : undefined}
                  className={`h-7 shrink-0 whitespace-nowrap px-2.5 xl:px-3 rounded-[4px] text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                    viewMode === "teacher" || viewMode === "day"
                      ? "bg-[#123B5A] text-white shadow-xs"
                      : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
                  }`}
                >
                  <User className="h-3.5 w-3.5 shrink-0" />
                  <span>Faculty Workload</span>
                </button>
                {isSchool && (
                  <>
                    <button
                      type="button"
                      data-button-style="preserve"
                      onClick={() => setViewMode("substitutions")}
                      aria-current={viewMode === "substitutions" ? "page" : undefined}
                      className={`h-7 shrink-0 whitespace-nowrap px-2.5 xl:px-3 rounded-[4px] text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                        viewMode === "substitutions"
                          ? "bg-[#123B5A] text-white shadow-xs"
                          : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
                      }`}
                    >
                      <UserCheck className="h-3.5 w-3.5 shrink-0" />
                      <span>Daily Substitutions</span>
                    </button>
                    <button
                      type="button"
                      data-button-style="preserve"
                      onClick={() => setViewMode("revisions")}
                      aria-current={viewMode === "revisions" ? "page" : undefined}
                      className={`h-7 shrink-0 whitespace-nowrap px-2.5 xl:px-3 rounded-[4px] text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                        viewMode === "revisions"
                          ? "bg-[#123B5A] text-white shadow-xs"
                          : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
                      }`}
                    >
                      <History className="h-3.5 w-3.5 shrink-0" />
                      <span>Publish &amp; Revisions</span>
                    </button>
                  </>
                )}
              </nav>
            </div>
          </div>
        </CardContent>
      </Card>


      {/* Contextual Summary Card Inspection Panels */}
      {selectedKpiCard === "periods" && (
        <Card className="border-[#E2E8F0] shadow-xs rounded-[6px] bg-white">
          <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                Active Term Scheduled Periods by Day
              </CardTitle>
              <p className="text-xs text-[#64748B] mt-0.5">
                {kpiStats.totalSlots} total sessions across {availableTerms.find((t) => t.id === effectiveTermId)?.name || "Full Academic Year"}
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
                  data-button-style="preserve"
                  onClick={() => {
                    setSelectedDay(d.day);
                    setViewMode("day");
                  }}
                  className="rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#123B5A] p-3 text-left transition-colors cursor-pointer"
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
        <Card className="border-[#E2E8F0] shadow-xs rounded-[6px] bg-white">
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
                    className="flex items-center justify-between rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs"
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
        <Card className="border-[#E2E8F0] shadow-xs rounded-[6px] bg-white">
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
                    className="rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs space-y-0.5"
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
          <Card className="border-[#E2E8F0] shadow-xs rounded-[6px] bg-white">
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
                    className="w-full h-9 text-xs font-medium bg-[#F8FAFC] border border-[#E2E8F0] rounded-[6px] px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A] disabled:opacity-60"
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
                    className="w-full h-9 text-xs font-medium bg-[#F8FAFC] border border-[#E2E8F0] rounded-[6px] px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A] disabled:opacity-60"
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
                    className="w-full h-9 text-xs font-medium bg-[#F8FAFC] border border-[#E2E8F0] rounded-[6px] px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A] disabled:opacity-60"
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

          {/* Weekly Class Timetable (Redesigned Periods x Monday-Sunday Grid + Daily View) */}
          <AdminWeeklyTimetableView
            classLabel={activeClass?.name || ""}
            sectionLabel={activeSection?.name || ""}
            academicYearLabel={currentAY?.name || ""}
            termLabel={availableTerms.find((t) => t.id === effectiveTermId)?.name || "Full Academic Year"}
            hasSelectedSection={Boolean(effectiveSectionId)}
            isLoading={loadingLive}
            hasError={Boolean(activeLiveError)}
            periodConfigs={periodConfigs}
            hasDbPeriodConfig={hasDbPeriodConfig}
            institutionSlots={termSlots}
            slots={classSectionSlots}
            calendarConfig={calendarConfig}
            weekStart={weekStart ?? new Date(2026, 0, 5)}
            onSelectWeekStart={handleSelectWeekStart}
            onShiftWeek={(delta) => setWeekOffset((current) => current + delta)}
            onGoToToday={handleGoToToday}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            onShiftDay={handleShiftDay}
            subView={classSubView}
            onSubViewChange={setClassSubView}
            todayIso={todayIso}
            canScheduleSlot={canScheduleSlot}
            conflictingSlotIds={conflictingSlotIds}
            onAddSlot={handleOpenAddSlot}
            onEditSlot={handleOpenEditSlot}
            onDeleteSlot={handleDeleteSlot}
          />
        </div>
      )}

      {/* =========================================================================
          VIEW 2: FACULTY / TEACHER WORKLOAD VIEW
      ========================================================================= */}
      {(weeklyView || dailyView) && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="border-[#E2E8F0] shadow-xs rounded-[6px] bg-white">
              <CardContent className="p-4 flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="flex-1">
                  <label htmlFor="tt-teacher-select" className="block text-xs font-semibold text-[#475569] mb-1">
                    Select Faculty Member
                  </label>
                  <select
                    id="tt-teacher-select"
                    value={effectiveTeacherId}
                    onChange={(e) => setSelectedTeacherId(e.target.value)}
                    disabled={isLoadingFaculty || effectiveStaff.length === 0}
                    className="w-full h-9 text-xs font-medium bg-[#F8FAFC] border border-[#E2E8F0] rounded-[6px] px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A] disabled:opacity-60"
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
              </CardContent>
            </Card>

            {activeTeacher && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Card className="border-[#E2E8F0] shadow-xs rounded-[6px] bg-white">
                  <CardContent className="p-3">
                    <span className="text-[10px] uppercase tracking-wide text-slate-500 block">Department</span>
                    <span className="font-semibold text-slate-800 text-sm">{activeTeacher.departmentName || "General"}</span>
                  </CardContent>
                </Card>
                <Card className="border-[#E2E8F0] shadow-xs rounded-[6px] bg-white">
                  <CardContent className="p-3">
                    <span className="text-[10px] uppercase tracking-wide text-slate-500 block">Status</span>
                    <Badge variant={activeTeacher.status === "Active" ? "success" : "warning"}>
                      {activeTeacher.status || "Active"}
                    </Badge>
                  </CardContent>
                </Card>
                <Card className="border-[#E2E8F0] shadow-xs rounded-[6px] bg-white">
                  <CardContent className="p-3">
                    <span className="text-[10px] uppercase tracking-wide text-slate-500 block">Weekly Load</span>
                    <span className="font-bold text-[#123B5A] text-sm">
                      {teacherSlots.length} periods ({(
                        teacherSlots.reduce((acc, s) => {
                          const [sh, sm] = s.startTime.split(":").map(Number);
                          const [eh, em] = s.endTime.split(":").map(Number);
                          return acc + Math.max(0, eh * 60 + em - (sh * 60 + sm));
                        }, 0) / 60
                      ).toFixed(1)} hrs)
                    </span>
                  </CardContent>
                </Card>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div role="tablist" aria-label="Faculty workload display mode" className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] p-1">
              <button type="button" role="tab" aria-selected={dailyView} data-button-style="preserve" onClick={() => setViewMode("day")} className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${dailyView ? "bg-[#123B5A] text-white shadow-xs" : "text-[#475569] hover:bg-white/80 hover:text-[#1E293B]"}`}>
                <Clock className="size-3.5" aria-hidden="true" /><span>Daily View</span>
              </button>
              <button type="button" role="tab" aria-selected={weeklyView} data-button-style="preserve" onClick={() => setViewMode("teacher")} className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${weeklyView ? "bg-[#123B5A] text-white shadow-xs" : "text-[#475569] hover:bg-white/80 hover:text-[#1E293B]"}`}>
                <Calendar className="size-3.5" aria-hidden="true" /><span>Weekly View</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleFacultyPrint}
                disabled={!activeTeacher}
                className="h-9 px-3 rounded-[6px] border-[#CBD5E1] bg-white text-xs font-semibold text-[#1E293B] hover:bg-[#F8FAFC] gap-1.5"
              >
                <Printer className="h-3.5 w-3.5 text-[#64748B]" />
                <span>Print / PDF</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleFacultyDownloadPdf}
                disabled={!activeTeacher}
                className="h-9 px-3 rounded-[6px] border-[#CBD5E1] bg-white text-xs font-semibold text-[#1E293B] hover:bg-[#F8FAFC] gap-1.5"
              >
                <Download className="h-3.5 w-3.5 text-[#64748B]" />
                <span>Download PDF</span>
              </Button>
            </div>
          </div>

          {weeklyView ? (
            <Card className="border-[#E2E8F0] shadow-xs rounded-[6px] bg-white overflow-hidden">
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
              {isLoadingFaculty || loadingLive ? (
                <div className="space-y-3 p-5" role="status" aria-label="Loading faculty schedule">
                  <div className="h-8 animate-pulse rounded bg-slate-100" />
                  <div className="h-24 animate-pulse rounded bg-slate-100" />
                  <div className="h-24 animate-pulse rounded bg-slate-100" />
                </div>
              ) : facultyError || activeLiveError ? (
                <div className="p-8 text-center" role="alert">
                  <p className="text-sm font-semibold text-slate-700">
                    {facultyError ? "Faculty list could not be loaded." : "Faculty schedule could not be loaded."}
                  </p>
                  <p className="mt-1 text-xs text-rose-700">{facultyError || activeLiveError}</p>
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-3 rounded-[6px]"
                    onClick={() => {
                      if (facultyError) void fetchLiveFaculty();
                      if (activeLiveError) void fetchLiveTimetableData();
                    }}
                  >
                    Retry
                  </Button>
                </div>
              ) : !activeTeacher ? (
                <div className="p-8 text-center" role="status">
                  <p className="text-sm font-semibold text-slate-700">No faculty schedule to display.</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Choose a division with active faculty profiles to view teaching periods.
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
                  <table className="w-full min-w-[840px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="p-3 font-bold text-slate-700 w-28 text-center border-r border-slate-200">
                          Day
                        </th>
                        {exportPeriodRows.map((row) => (
                          <th
                            key={row.sourceConfig?.id || `row-${row.periodNumber}`}
                            className="p-2.5 font-semibold text-center border-r border-slate-200 min-w-[140px]"
                          >
                            <div className="font-bold">{row.name}</div>
                            <div className="text-[10px] text-slate-500 font-mono mt-0.5">
{formatTimeRange12h(row.startTime, row.endTime)}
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
                          {exportPeriodRows.map((row) => {
                              const slot = daySlots.find((s) => resolveAdminSlotPeriodNumber(s, exportPeriodRows) === row.periodNumber);
                              return (
                                <td key={row.sourceConfig?.id || `row-${row.periodNumber}`} className="p-2 border-r border-slate-200 align-top h-20">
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
          ) : null}
          {dailyView ? (
            <>
              <Card className="border-[#E2E8F0] shadow-xs rounded-[6px] bg-white">
                <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[#475569]">Select Day:</span>
                    <div className="flex flex-wrap items-center gap-1">
                      {DAYS_OF_WEEK.map((day) => (
                        <button
                          key={day}
                          type="button"
                          data-button-style="preserve"
                          onClick={() => setSelectedDay(day)}
                          className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-colors cursor-pointer ${selectedDay === day ? "bg-[#123B5A] text-white shadow-xs" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                        >
                          {day}
                        </button>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>
              <Card className="border-[#E2E8F0] shadow-xs rounded-[6px] bg-white overflow-hidden">
                <CardHeader className="p-4 border-b border-slate-100">
                  <CardTitle className="text-base font-semibold text-slate-900 flex items-center gap-2">
                    <span>Faculty Schedule: {activeTeacher?.fullName || "No faculty selected"} — {selectedDay}</span>
                  </CardTitle>
                </CardHeader>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[840px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="p-3 font-bold text-slate-700 w-24 border-r border-slate-200">Period</th>
                          {exportPeriodRows.map((row) => (
                            <th key={row.sourceConfig?.id || `row-${row.periodNumber}`} className="p-2.5 font-semibold text-center border-r border-slate-200 min-w-[130px]">
                              <div className="font-bold">{row.name}</div>
                              <div className="text-[10px] text-slate-500 font-mono mt-0.5">{formatTimeRange12h(row.startTime, row.endTime)}</div>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="hover:bg-slate-50/40">
                          <td className="p-3 font-bold text-[#123B5A] text-center bg-slate-50/60 border-r border-slate-200">{selectedDay}</td>
                          {exportPeriodRows.map((row) => {
                            const slot = teacherSlots.find((s) => s.dayOfWeek === selectedDay && resolveAdminSlotPeriodNumber(s, exportPeriodRows) === row.periodNumber);
                          return (
                            <td key={row.sourceConfig?.id || `row-${row.periodNumber}`} className="p-2 border-r border-slate-200 align-top h-20">
                              {slot ? (
                                <div className="h-full rounded-md border border-blue-200 p-2 bg-blue-50/50 flex flex-col justify-between">
                                  <div>
                                    <div className="flex items-center justify-between">
                                      <span className="font-mono font-bold text-[#123B5A]">{slot.subjectCode}</span>
                                      <span className="font-semibold text-slate-700 text-[10px]">{slot.sectionName}</span>
                                    </div>
                                    <div className="text-[10px] text-slate-600 truncate mt-0.5">{slot.subjectName}</div>
                                  </div>
                                  <div className="text-[10px] text-slate-600 truncate mt-0.5">{slot.teacherName.split(" ").slice(-1)[0]} • {slot.roomNumber.split(",")[0]}</div>
                                </div>
                              ) : (
                                <div className="h-full flex items-center justify-center text-slate-300 text-[10px]">Free</div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          ) : null}
        </div>
      )}
      {isSchool && viewMode === "substitutions" && (
        <TimetableSubstitutionsPanel onNotice={showToast} />
      )}

      {isSchool && viewMode === "revisions" && (
        <TimetableRevisionsPanel
          sectionId={effectiveSectionId || undefined}
          academicYearId={effectiveAYId || undefined}
          academicTermId={effectiveTermId || undefined}
          slots={effectiveTimetableSlots.filter(
            (s) => !effectiveSectionId || s.sectionId === effectiveSectionId
          )}
          title={`Timetable — ${activeClass?.name || "Class"} ${activeSection?.name || ""}`.trim()}
          subtitle={`Academic Year: ${currentAY?.name || ""}`}
          onNotice={showToast}
        />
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
          <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-[6px] text-xs flex items-center justify-between">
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
          {slotFormScopeKey !== periodScheduleScopeKey && (
            <p className="rounded-[6px] border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900" role="alert">
              The selected institution or academic year changed. Close and reopen this form to load the correct Bell Schedule before saving.
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Day of Week <span className="text-red-500">*</span>
              </label>
              <select
                value={slotDay}
                onChange={(e) => setSlotDay(e.target.value as TimetableDayOfWeek)}
                className="w-full text-xs font-medium bg-white border border-slate-300 rounded-[6px] p-2.5 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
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
                Standard Period Preset
              </label>
              {slotFormPeriodRows.length === 0 && isSlotFormPeriodScheduleLoading && (
                <p className="mb-2 rounded-[6px] border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700" role="status">
                  Loading the saved Bell Schedule for {currentAY?.name || "the selected academic year"}…
                </p>
              )}
              {slotFormPeriodRows.length === 0 && !isSlotFormPeriodScheduleLoading && (
                <p className="mb-2 rounded-[6px] border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900" role="status">
                  {periodConfigLoadState.scopeKey === periodScheduleScopeKey && periodConfigLoadState.status === "loaded"
                    ? `No saved Bell Schedule is configured for ${currentAY?.name || "the selected academic year"}. Presets are unavailable; enter the session times manually.`
                    : `The saved Bell Schedule could not be loaded for ${currentAY?.name || "the selected academic year"}. Presets are unavailable; enter the session times manually.`}
                </p>
              )}
              <select
                value={slotPeriodConfigId}
                onChange={(e) => handlePeriodPresetChange(e.target.value)}
                className="w-full text-xs font-medium bg-white border border-slate-300 rounded-[6px] p-2.5 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
              >
                <option value="" disabled={slotFormPeriodRows.length > 0}>
                  {slotFormPeriodRows.length > 0
                    ? "Choose a teaching period"
                    : isSlotFormPeriodScheduleLoading
                      ? "Loading saved teaching periods…"
                      : "No saved teaching periods"}
                </option>
                {slotFormPeriodRows.map((row) => (
                  <option
                    key={row.sourceConfig?.id || `row-${row.periodNumber}`}
                    value={row.sourceConfig?.id || `row-${row.periodNumber}`}
                  >
                    P{row.periodNumber} ({formatTimeRange12h(row.startTime, row.endTime)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Start Time <span className="text-red-500">*</span>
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
                End Time <span className="text-red-500">*</span>
              </label>
              <Input
                type="time"
                value={slotEndTime}
                onChange={(e) => setSlotEndTime(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
          </div>

          <p className="-mt-2 text-[11px] text-slate-500">
            Selected time range: {formatTimeRange12h(slotStartTime, slotEndTime)}
          </p>
          {selectedPresetTimesDiffer && selectedSlotPreset && (
            <div className="-mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-blue-200 bg-blue-50 p-2.5 text-xs text-blue-900">
              <span>
                Saved session times differ from {selectedSlotPreset.name} ({formatTimeRange12h(selectedSlotPreset.startTime, selectedSlotPreset.endTime)}). They have been kept unchanged.
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSlotStartTime(selectedSlotPreset.startTime);
                  setSlotEndTime(selectedSlotPreset.endTime);
                }}
                className="h-7 rounded-[6px] border-blue-300 bg-white px-2 text-[11px] text-blue-900"
              >
                Apply preset times
              </Button>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Curriculum Subject <span className="text-red-500">*</span>
            </label>
            <select
              value={slotSubjectId}
              onChange={(e) => handleSubjectChange(e.target.value)}
              className="w-full text-xs font-medium bg-white border border-slate-300 rounded-[6px] p-2.5 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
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
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Assigned Faculty Member <span className="text-red-500">*</span>
              </label>
              <select
                value={slotTeacherId}
                onChange={(e) => setSlotTeacherId(e.target.value)}
                disabled={isLoadingFaculty || effectiveStaff.length === 0}
                className="w-full text-xs font-medium bg-white border border-slate-300 rounded-[6px] p-2.5 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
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

          {currentFormConflicts.hasConflicts && (
            <div className="space-y-2 pt-2">
              {currentFormConflicts.conflicts.map((conf, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded-[6px] border text-xs flex items-start gap-2 ${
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
              className="rounded-[6px]"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!currentFormConflicts.canProceed || isSavingSlot || slotFormScopeKey !== periodScheduleScopeKey}
              className="bg-[#F5A000] hover:bg-[#F5A000]/90 text-white rounded-[6px]"
            >
              {isSavingSlot ? "Saving..." : editingSlot ? "Update Session" : "Confirm & Schedule"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* =========================================================================
          MODAL 2: EDITABLE PERIOD / BELL SCHEDULE DRAWER
      ========================================================================= */}
      <Modal
        isOpen={isPeriodModalOpen}
        onClose={() => {
          if (!isSavingPeriodSchedule) setIsPeriodModalOpen(false);
        }}
        title="Institution Bell Schedule & Period Configuration"
        maxWidth="lg"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Edit the periods and break windows for academic year {currentAY?.name || effectiveAYId}. Saving changes the bell schedule only; existing timetable sessions are not rewritten.
          </p>

          {periodScheduleError && (
            <div className="rounded-[6px] border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800" role="alert">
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

          {isPeriodScheduleUsingDefaults && !isLoadingPeriodSchedule && periodDraftScopeKey === periodScheduleScopeKey && (
            <div className="rounded-[6px] border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900" role="status">
              No bell schedule is saved for this academic year. Review or edit these default periods, then select Save Bell Schedule to create the year-specific configuration.
            </div>
          )}

          {isLoadingPeriodSchedule ? (
            <div className="space-y-2" role="status" aria-label="Loading bell schedule">
              {[1, 2, 3, 4].map((row) => (
                <div key={row} className="h-11 animate-pulse rounded bg-slate-100" />
              ))}
            </div>
          ) : periodDraft.length === 0 ? (
            <p className="rounded-[6px] border border-slate-200 bg-slate-50 p-5 text-center text-sm text-slate-600">
              No persisted schedule or default periods are available for this academic year.
            </p>
          ) : (
            <div className="max-h-[55vh] overflow-auto rounded-[6px] border border-slate-200">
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
                        <div className="mt-1 font-sans text-[10px] font-medium text-slate-500">
                          {formatTimeRange12h(period.startTime, period.endTime)}
                        </div>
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
                          className="w-full rounded-[6px] border border-slate-300 bg-white px-2 py-2 text-xs"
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
            <Button type="button" variant="outline" disabled={isSavingPeriodSchedule} onClick={() => setIsPeriodModalOpen(false)} className="rounded-[6px]">
              Close
            </Button>
            <Button
              type="button"
              onClick={() => void handleSavePeriodSchedule()}
              disabled={!isPeriodScheduleReady || periodDraftScopeKey !== periodScheduleScopeKey || isLoadingPeriodSchedule || isSavingPeriodSchedule || periodDraft.length === 0}
              className="bg-[#F5A000] text-white hover:bg-[#F5A000]/90 rounded-[6px]"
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
          <div className="p-3 bg-blue-50 text-blue-800 border border-blue-200 rounded-[6px] text-xs leading-relaxed">
            Quickly duplicate a weekday&apos;s schedule to another weekday. The conflict engine verifies faculty and classroom availability before copying.
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Source Day (Copy From)
              </label>
              <select
                value={copySourceDay}
                onChange={(e) => setCopySourceDay(e.target.value as TimetableDayOfWeek)}
                className="w-full text-xs font-medium bg-white border border-slate-300 rounded-[6px] p-2.5 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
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
                className="w-full text-xs font-medium bg-white border border-slate-300 rounded-[6px] p-2.5 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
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
              className="rounded-[6px]"
            >
              Cancel
            </Button>
            <Button
              onClick={() => void handleExecuteCopy()}
              disabled={isCopyingSchedule || !effectiveClassId || !effectiveSectionId}
              className="bg-[#F5A000] hover:bg-[#F5A000]/90 text-white rounded-[6px]"
            >
              {isCopyingSchedule ? "Copying..." : "Replicate Schedule"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
