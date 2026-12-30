"use client";

import React, { useState, useMemo, useEffect, useCallback, useRef, useSyncExternalStore } from "react";
import Link from "next/link";
import { useInstitution } from "@/lib/store";
import { useDivision, ALL_DIVISIONS_ID } from "@/lib/division-store";
import { calculateAttendance, RawAttendanceRecord } from "@/lib/services/attendance-calculator";
import {
  AttendanceStatus,
  AttendanceRecord,
  StudentAttendanceSummary,
  ClassAttendanceSummary,
} from "@/types/institution";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Modal } from "@/components/ui/modal";
import { FacultyAttendancePanel } from "@/components/admin/FacultyAttendancePanel";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  CalendarCheck,
  Calendar,
  Users,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  FileSpreadsheet,
  History,
  Download,
  Filter,
  Search,
  Save,
  CheckCheck,
  RotateCcw,
  Sliders,
  Send,
  UserCheck,
  BarChart3,
  Check,
  RefreshCw,
  BookOpen,
  ChevronRight,
  Percent,
} from "lucide-react";

type ActiveTab = "dashboard" | "mark" | "history" | "reports" | "alerts" | "audits" | "faculty";
type SummaryCardKey = "enrolled" | "present" | "absent" | "late" | "leave" | "rate";
type RegisterStatusFilter = "ALL" | AttendanceStatus;
type ReportComplianceFilter = "ALL" | "DEFAULTER" | "AT_RISK" | "ELIGIBLE" | "PENDING";
type AlertSeverityFilter = "ALL" | "DEFAULTER" | "AT_RISK";

interface EnrichedAttendanceRecord extends AttendanceRecord {
  rawStatus?: string;
  divisionId?: string | null;
}

interface ApiSubjectSummary {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  totalRecords: number;
  countableSessions: number;
  attendedCredits: number;
  percentage: number | null;
  formattedPercentage: string;
  hasData: boolean;
}

interface LiveAttendanceAuditRecord {
  id: string;
  attendanceRecordId: string;
  studentId: string;
  studentName: string;
  rollNumber: string;
  attendanceDate: string;
  subjectName: string;
  subjectCode: string;
  periodNumber: number | null;
  previousStatus: string;
  updatedStatus: string;
  reason: string;
  correctedBy: string;
  correctedByUserId: string | null;
  correctedAt: string;
}

const SESSIONS_LIST = [
  "Full Day",
  "Morning Session",
  "Afternoon Session",
  "Period 1 (09:00 - 09:50)",
  "Period 2 (09:50 - 10:40)",
  "Period 3 (11:00 - 11:50)",
  "Period 4 (11:50 - 12:40)",
  "Period 5 (13:30 - 14:20)",
  "Period 6 (14:20 - 15:10)",
];

const PAGE_SIZE = 25;
const emptySubscribe = () => () => {};

function getTodayIstKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function mapRawStatusToUi(raw?: string): AttendanceStatus {
  const norm = String(raw || "").toUpperCase().replace(/\s+/g, "_");
  if (norm === "ABSENT") return "Absent";
  if (norm === "LATE") return "Late";
  if (norm === "EXCUSED" || norm === "ON_LEAVE") return "On Leave";
  return "Present";
}

function mapUiStatusToRaw(status: AttendanceStatus): string {
  if (status === "Absent") return "ABSENT";
  if (status === "Late") return "LATE";
  if (status === "On Leave") return "ON_LEAVE";
  return "PRESENT";
}

function formatAuditStatusLabel(raw?: string): string {
  const norm = String(raw || "").toUpperCase().replace(/\s+/g, "_");
  if (norm === "ON_DUTY") return "On Duty";
  if (norm === "HALF_DAY") return "Half Day";
  return mapRawStatusToUi(raw);
}

function csvEscape(value: unknown): string {
  let str = String(value ?? "");
  const trimmedStart = str.replace(/^[\s\u0000-\u001F\u007F]+/, "");
  if (/^[=+\-@]/.test(trimmedStart)) {
    str = `'${str}`;
  }
  return `"${str.replaceAll('"', '""')}"`;
}

export default function AttendancePage() {
  const hasHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const { activeDivisionId } = useDivision();
  const {
    profile,
    academicYears,
    activeAcademicYear,
    courses,
    classes,
    sections,
    students,
    guardians,
    attendanceThreshold,
    updateAttendanceThreshold,
    attendanceRecords: storeAttendanceRecords,
    saveBatchAttendance,
    institutionKind,
  } = useInstitution();
  const isSchool = institutionKind === "SCHOOL";

  // SSR-safe store snapshots until client hydration completes
  const hydratedAYs = useMemo(() => (hasHydrated ? academicYears : []), [hasHydrated, academicYears]);
  const hydratedCourses = useMemo(() => (hasHydrated ? courses : []), [hasHydrated, courses]);
  const hydratedClasses = useMemo(() => (hasHydrated ? classes : []), [hasHydrated, classes]);
  const hydratedSections = useMemo(() => (hasHydrated ? sections : []), [hasHydrated, sections]);
  const hydratedStudents = useMemo(() => (hasHydrated ? students : []), [hasHydrated, students]);
  const guardianById = useMemo(() => {
    const map = new Map<string, { fullName: string; phone: string; email: string }>();
    if (!hasHydrated) return map;
    for (const g of guardians) {
      map.set(g.id, { fullName: g.fullName, phone: g.phone, email: g.email });
    }
    return map;
  }, [hasHydrated, guardians]);
  const hydratedDivisionId = hasHydrated ? activeDivisionId : undefined;
  const todayIst = useMemo(() => (hasHydrated ? getTodayIstKey() : ""), [hasHydrated]);

  // Active top-level tab + active card selection
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");
  const [selectedCard, setSelectedCard] = useState<SummaryCardKey | null>(null);

  useEffect(() => {
    if (!isSchool && activeTab === "faculty") {
      setActiveTab("dashboard");
    }
  }, [isSchool, activeTab]);

  // Notification Banner
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);

  // Live Database Attendance State
  const [liveAttendanceRecords, setLiveAttendanceRecords] = useState<EnrichedAttendanceRecord[]>([]);
  const [apiSubjectWise, setApiSubjectWise] = useState<ApiSubjectSummary[]>([]);
  const [calendarExclusions, setCalendarExclusions] = useState<{
    holidayDates: string[];
    weekendDays: string[];
  }>({ holidayDates: [], weekendDays: [] });
  const [loadingLive, setLoadingLive] = useState<boolean>(true);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [isApplyingCorrection, setIsApplyingCorrection] = useState<boolean>(false);
  const requestSeqRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Live Correction Audit Trail State
  const [auditRecords, setAuditRecords] = useState<LiveAttendanceAuditRecord[]>([]);
  const [auditTotal, setAuditTotal] = useState<number>(0);
  const [auditPage, setAuditPage] = useState<number>(1);
  const [auditTotalPages, setAuditTotalPages] = useState<number>(1);
  const [loadingAudits, setLoadingAudits] = useState<boolean>(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditSearch, setAuditSearch] = useState<string>("");
  const [debouncedAuditSearch, setDebouncedAuditSearch] = useState<string>("");
  const [auditStartDate, setAuditStartDate] = useState<string>("");
  const [auditEndDate, setAuditEndDate] = useState<string>("");
  const [authenticatedAdminName, setAuthenticatedAdminName] = useState<string>("Authenticated Administrator");
  const auditRequestSeqRef = useRef<number>(0);
  const auditAbortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedAuditSearch(auditSearch);
      setAuditPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [auditSearch]);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { credentials: "include", cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json?.success) return;
        const s = json.data?.session;
        const displayName = s?.fullName || s?.name || s?.email;
        if (typeof displayName === "string" && displayName.trim()) {
          setAuthenticatedAdminName(displayName.trim());
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const fetchAttendanceAudits = useCallback(async () => {
    const seq = ++auditRequestSeqRef.current;
    if (auditAbortControllerRef.current) {
      auditAbortControllerRef.current.abort();
    }
    const controller = new AbortController();
    auditAbortControllerRef.current = controller;

    setLoadingAudits(true);
    setAuditError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(auditPage));
      params.set("take", String(PAGE_SIZE));
      if (activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID) {
        params.set("divisionId", activeDivisionId);
      }
      if (debouncedAuditSearch.trim()) params.set("search", debouncedAuditSearch.trim());
      if (auditStartDate) params.set("startDate", auditStartDate);
      if (auditEndDate) params.set("endDate", auditEndDate);

      const res = await fetch(`/api/admin/attendance/audits?${params.toString()}`, {
        credentials: "include",
        cache: "no-store",
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null);
      if (seq !== auditRequestSeqRef.current) return;

      if (!res.ok || !json?.success || !Array.isArray(json.data)) {
        throw new Error(json?.error || `Failed to load correction audit trail (HTTP ${res.status}).`);
      }

      setAuditRecords(json.data as LiveAttendanceAuditRecord[]);
      setAuditTotal(typeof json.pagination?.total === "number" ? json.pagination.total : json.data.length);
      setAuditTotalPages(
        typeof json.pagination?.totalPages === "number" ? Math.max(1, json.pagination.totalPages) : 1
      );
    } catch (err: any) {
      if (err?.name === "AbortError" || seq !== auditRequestSeqRef.current) return;
      console.warn("[AttendancePage] Audit fetch error:", err.message);
      setAuditError(err.message || "Failed to load attendance correction audit trail.");
    } finally {
      if (seq === auditRequestSeqRef.current) {
        setLoadingAudits(false);
      }
    }
  }, [auditPage, debouncedAuditSearch, auditStartDate, auditEndDate, activeDivisionId]);

  useEffect(() => {
    void fetchAttendanceAudits();
    return () => {
      if (auditAbortControllerRef.current) {
        auditAbortControllerRef.current.abort();
      }
    };
  }, [fetchAttendanceAudits]);

  // Fetch live attendance records from GET /api/admin/attendance
  const fetchLiveAttendance = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoadingLive(true);
    setLiveError(null);
    try {
      const query =
        activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID
          ? `?divisionId=${encodeURIComponent(activeDivisionId)}`
          : "";
      const res = await fetch(`/api/admin/attendance${query}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `HTTP ${res.status}`);
      }
      const json = await res.json();
      if (seq !== requestSeqRef.current) return;

      if (json.success && Array.isArray(json.data)) {
        const mapped: EnrichedAttendanceRecord[] = json.data.map((r: any) => {
          const stName =
            r.student?.fullName ||
            [r.student?.firstName, r.student?.lastName].filter(Boolean).join(" ").trim() ||
            "Student";
          const roll = r.student?.rollNumber || r.student?.admissionNumber || "—";
          const dateStr = r.date ? new Date(r.date).toISOString().split("T")[0] : "";
          const mappedStatus = mapRawStatusToUi(r.status);

          return {
            id: r.id,
            institutionId: r.institutionId || "",
            studentId: r.studentId,
            studentUniqueId: r.student?.admissionNumber || r.studentId,
            studentName: stName,
            rollNumber: roll,
            classId: r.enrollment?.classId || r.student?.currentClassId || "",
            className: r.student?.currentClass?.name || r.enrollment?.course?.name || undefined,
            sectionId: r.student?.currentSectionId || r.enrollment?.section || "",
            sectionName: r.student?.currentSection?.name || r.enrollment?.section || undefined,
            courseId: r.enrollment?.courseId || r.student?.currentCourseId || "",
            academicYearId: r.enrollment?.academicYearId || r.student?.currentAcademicYearId || "",
            divisionId: r.enrollment?.divisionId || r.student?.currentDivisionId || null,
            date: dateStr,
            session: r.subject?.name ? `${r.subject.code || ""} ${r.subject.name}`.trim() : "Full Day",
            status: mappedStatus,
            rawStatus: r.status,
            markedBy: r.recordedByUser?.fullName || "Faculty / Biometric Desk",
            markedAt: r.recordedAt ? new Date(r.recordedAt).toISOString() : "",
            remarks: r.remarks || undefined,
          };
        });
        setLiveAttendanceRecords(mapped);
        if (isSchool && json.calendarExclusions) {
          setCalendarExclusions({
            holidayDates: Array.isArray(json.calendarExclusions.holidayDates)
              ? json.calendarExclusions.holidayDates
              : [],
            weekendDays: Array.isArray(json.calendarExclusions.weekendDays)
              ? json.calendarExclusions.weekendDays.map((w: any) => String(w))
              : ["SUNDAY"],
          });
        } else if (!isSchool) {
          setCalendarExclusions({ holidayDates: [], weekendDays: [] });
        }
        setApiSubjectWise(Array.isArray(json.subjectWise) ? json.subjectWise : []);
      } else {
        throw new Error(json.error || "Invalid response from attendance service.");
      }
    } catch (err: any) {
      if (err?.name === "AbortError" || seq !== requestSeqRef.current) return;
      console.warn("[AttendancePage] Live fetch notice:", err.message);
      setLiveError(err.message || "Failed to load live attendance records from database.");
    } finally {
      if (seq === requestSeqRef.current) {
        setLoadingLive(false);
      }
    }
  }, [activeDivisionId]);

  useEffect(() => {
    void fetchLiveAttendance();
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [fetchLiveAttendance]);

  // Merge DB records with any newly marked session records in client store (deduped)
  const effectiveAttendanceRecords = useMemo<EnrichedAttendanceRecord[]>(() => {
    if (storeAttendanceRecords.length === 0) return liveAttendanceRecords;
    const dbIds = new Set(liveAttendanceRecords.map((r) => r.id));
    const localAdditions = storeAttendanceRecords
      .filter((r) => !dbIds.has(r.id))
      .map((r) => ({
        ...r,
        rawStatus: mapUiStatusToRaw(r.status),
      }));
    return [...localAdditions, ...liveAttendanceRecords];
  }, [liveAttendanceRecords, storeAttendanceRecords]);

  // Enrich records with store student class/section/academicYear where API omits them
  const studentById = useMemo(() => {
    return new Map(hydratedStudents.map((s) => [s.id, s]));
  }, [hydratedStudents]);

  const enrichedRecords = useMemo<EnrichedAttendanceRecord[]>(() => {
    return effectiveAttendanceRecords.map((rec) => {
      const matched = studentById.get(rec.studentId);
      return {
        ...rec,
        classId: rec.classId || matched?.classId || "",
        className: rec.className || matched?.className,
        sectionId: rec.sectionId || matched?.sectionId || "",
        sectionName: rec.sectionName || matched?.sectionName,
        courseId: rec.courseId || matched?.courseId || "",
        academicYearId: rec.academicYearId || matched?.academicYearId || "",
      };
    });
  }, [effectiveAttendanceRecords, studentById]);

  // -------------------------------------------------------------
  // Unified Scope Controls (Academic Year, Date Scope, Cohort)
  // -------------------------------------------------------------
  const [selectedDashboardAYId, setSelectedDashboardAYId] = useState<string>("");
  const effectiveDashboardAYId = useMemo(() => {
    if (!hasHydrated) return "";
    if (selectedDashboardAYId === "all") return "all";
    if (hydratedAYs.some((ay) => ay.id === selectedDashboardAYId)) return selectedDashboardAYId;
    return activeAcademicYear?.id || hydratedAYs[0]?.id || "all";
  }, [hasHydrated, hydratedAYs, selectedDashboardAYId, activeAcademicYear]);

  const [dashboardDateMode, setDashboardDateMode] = useState<"TODAY" | "SPECIFIC" | "ALL">("TODAY");
  const [selectedDashboardDate, setSelectedDashboardDate] = useState<string>("");
  const effectiveDashboardDate = useMemo(() => {
    if (!hasHydrated) return "";
    if (dashboardDateMode === "ALL") return "ALL";
    if (dashboardDateMode === "SPECIFIC" && selectedDashboardDate) return selectedDashboardDate;
    return todayIst;
  }, [hasHydrated, dashboardDateMode, selectedDashboardDate, todayIst]);

  const [dashboardClassFilter, setDashboardClassFilter] = useState<string>("all");

  // Division + AY scoped courses, classes, students
  const scopedCourses = useMemo(() => {
    if (!hydratedDivisionId || hydratedDivisionId === ALL_DIVISIONS_ID) return hydratedCourses;
    const filtered = hydratedCourses.filter((c) => !c.divisionId || c.divisionId === hydratedDivisionId);
    return filtered.length > 0 ? filtered : hydratedCourses;
  }, [hydratedCourses, hydratedDivisionId]);

  const scopedClasses = useMemo(() => {
    return hydratedClasses.filter((c) => {
      const matchDiv =
        !hydratedDivisionId ||
        hydratedDivisionId === ALL_DIVISIONS_ID ||
        !c.divisionId ||
        c.divisionId === hydratedDivisionId;
      const matchAY =
        effectiveDashboardAYId === "all" ||
        !effectiveDashboardAYId ||
        !c.academicYearId ||
        c.academicYearId === effectiveDashboardAYId;
      return matchDiv && matchAY;
    });
  }, [hydratedClasses, hydratedDivisionId, effectiveDashboardAYId]);

  const effectiveDashboardClassFilter = useMemo(() => {
    if (dashboardClassFilter === "all") return "all";
    return scopedClasses.some((c) => c.id === dashboardClassFilter) ? dashboardClassFilter : "all";
  }, [dashboardClassFilter, scopedClasses]);

  const resolveStudentClass = useCallback((student: (typeof hydratedStudents)[number]) => {
    const direct = scopedClasses.find((cls) => cls.id === student.classId);
    if (direct) return direct;
    return scopedClasses.find((cls) =>
      student.courseId === cls.courseId &&
      student.currentSemester === cls.semester &&
      (!student.classId || student.classId === student.courseId)
    );
  }, [scopedClasses]);

  const scopedActiveStudents = useMemo(() => {
    return hydratedStudents.filter((s) => {
      if (s.status !== "Active") return false;
      if (
        hydratedDivisionId &&
        hydratedDivisionId !== ALL_DIVISIONS_ID &&
        (s as any).divisionId &&
        (s as any).divisionId !== hydratedDivisionId
      ) {
        return false;
      }
      if (
        effectiveDashboardAYId &&
        effectiveDashboardAYId !== "all" &&
        s.academicYearId &&
        s.academicYearId !== effectiveDashboardAYId
      ) {
        return false;
      }
      if (effectiveDashboardClassFilter !== "all") {
        if (resolveStudentClass(s)?.id !== effectiveDashboardClassFilter) return false;
      }
      return true;
    });
  }, [hydratedStudents, hydratedDivisionId, effectiveDashboardAYId, effectiveDashboardClassFilter, resolveStudentClass]);

  // Records filtered by AY + Class (across dates in the period for Trends/Compliance/Class Summary)
  const termScopedRecords = useMemo(() => {
    return enrichedRecords.filter((r) => {
      if (
        hydratedDivisionId &&
        hydratedDivisionId !== ALL_DIVISIONS_ID &&
        (r as any).divisionId &&
        (r as any).divisionId !== hydratedDivisionId
      ) {
        return false;
      }
      if (
        effectiveDashboardAYId &&
        effectiveDashboardAYId !== "all" &&
        r.academicYearId &&
        r.academicYearId !== effectiveDashboardAYId
      ) {
        return false;
      }
      if (effectiveDashboardClassFilter !== "all" && r.classId !== effectiveDashboardClassFilter) {
        return false;
      }
      return true;
    });
  }, [enrichedRecords, hydratedDivisionId, effectiveDashboardAYId, effectiveDashboardClassFilter]);

  // Records filtered by exact selected date (for daily KPI counts)
  const dateScopedRecords = useMemo(() => {
    if (!effectiveDashboardDate || effectiveDashboardDate === "ALL") return termScopedRecords;
    return termScopedRecords.filter((r) => r.date === effectiveDashboardDate);
  }, [termScopedRecords, effectiveDashboardDate]);

  // KPI Metrics (date-scoped for Present/Absent/Late/Leave; period-aware Attendance Rate)
  const overallMetrics = useMemo(() => {
    const rawDaily: RawAttendanceRecord[] = dateScopedRecords.map((r) => ({
      id: r.id,
      studentId: r.studentId,
      date: r.date,
      session: r.session,
      status: r.rawStatus || mapUiStatusToRaw(r.status),
    }));
    const dailyCalc = calculateAttendance(rawDaily, {
      minThreshold: attendanceThreshold.minimumPercentage,
      holidayDates: calendarExclusions.holidayDates,
      weekendDays: calendarExclusions.weekendDays,
      precision: 1,
    });

    const rawPeriod: RawAttendanceRecord[] = termScopedRecords.map((r) => ({
      id: r.id,
      studentId: r.studentId,
      date: r.date,
      session: r.session,
      status: r.rawStatus || mapUiStatusToRaw(r.status),
    }));
    const periodCalc = calculateAttendance(rawPeriod, {
      minThreshold: attendanceThreshold.minimumPercentage,
      holidayDates: calendarExclusions.holidayDates,
      weekendDays: calendarExclusions.weekendDays,
      precision: 1,
    });

    const rateCalc = dateScopedRecords.length > 0 ? dailyCalc : periodCalc;

    return {
      totalEnrolled: scopedActiveStudents.length,
      present: dailyCalc.statusCounts.present + dailyCalc.statusCounts.onDuty + dailyCalc.statusCounts.halfDay,
      absent: dailyCalc.statusCounts.absent,
      late: dailyCalc.statusCounts.late,
      onLeave: dailyCalc.statusCounts.excused + dailyCalc.statusCounts.onLeave,
      dailyRecordCount: dateScopedRecords.length,
      percentage: rateCalc.percentage,
      periodRecordCount: termScopedRecords.length,
    };
  }, [dateScopedRecords, termScopedRecords, scopedActiveStudents.length, attendanceThreshold.minimumPercentage]);

  // -------------------------------------------------------------
  // Live-backed Student Summaries & Class Summaries
  // -------------------------------------------------------------
  const computeStudentSummariesForScope = useCallback(
    (classFilter?: string, searchFilter?: string): StudentAttendanceSummary[] => {
      const targetStudents = scopedActiveStudents.filter((s) =>
        !classFilter || classFilter === "all" ? true : resolveStudentClass(s)?.id === classFilter
      );
      const q = (searchFilter || "").trim().toLowerCase();

      const rows = targetStudents.map((student): StudentAttendanceSummary => {
        const studentRecs = termScopedRecords.filter(
          (r) => r.studentId === student.id || (student.rollNumber && r.rollNumber === student.rollNumber)
        );
        const rawRecs: RawAttendanceRecord[] = studentRecs.map((r) => ({
          id: r.id,
          studentId: r.studentId,
          date: r.date,
          session: r.session,
          status: r.rawStatus || mapUiStatusToRaw(r.status),
        }));
        const calc = calculateAttendance(rawRecs, {
          minThreshold: attendanceThreshold.minimumPercentage,
          holidayDates: calendarExclusions.holidayDates,
          weekendDays: calendarExclusions.weekendDays,
          precision: 1,
        });

        const pct = calc.percentage;
        const isBelowThreshold = pct !== null && pct < attendanceThreshold.minimumPercentage;
        const isWarning =
          pct !== null &&
          pct >= attendanceThreshold.minimumPercentage &&
          pct < attendanceThreshold.warningPercentage;

        const firstGuardianId = Array.isArray(student.guardianIds) ? student.guardianIds[0] : undefined;
        const primaryGuardian = firstGuardianId ? guardianById.get(firstGuardianId) : undefined;

        return {
          studentId: student.id,
          studentUniqueId: student.studentId,
          studentName: student.fullName,
          rollNumber: student.rollNumber,
          classId: resolveStudentClass(student)?.id || student.classId,
          className: resolveStudentClass(student)?.name || student.className || "Class",
          sectionId: student.sectionId,
          sectionName: student.sectionName,
          totalSessions: calc.countableSessions,
          presentCount: calc.statusCounts.present + calc.statusCounts.onDuty + calc.statusCounts.halfDay,
          absentCount: calc.statusCounts.absent,
          lateCount: calc.statusCounts.late,
          leaveCount: calc.statusCounts.excused + calc.statusCounts.onLeave,
          percentage: pct,
          isBelowThreshold,
          isWarning,
          guardianName: primaryGuardian?.fullName,
          guardianPhone: primaryGuardian?.phone,
          guardianEmail: primaryGuardian?.email,
        };
      });

      if (!q) return rows;
      return rows.filter(
        (s) =>
          s.studentName.toLowerCase().includes(q) ||
          s.rollNumber.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q)
      );
    },
    [scopedActiveStudents, termScopedRecords, attendanceThreshold, guardianById, resolveStudentClass]
  );

  // Dashboard compliance counts across the active AY/Division scope
  const allStudentSummaries = useMemo(
    () => computeStudentSummariesForScope("all", ""),
    [computeStudentSummariesForScope]
  );

  const defaulterStudents = useMemo(
    () => allStudentSummaries.filter((s) => s.isBelowThreshold),
    [allStudentSummaries]
  );

  const warningStudents = useMemo(
    () => allStudentSummaries.filter((s) => s.isWarning),
    [allStudentSummaries]
  );

  const evaluatedStudentCount = useMemo(
    () => allStudentSummaries.filter((s) => s.percentage !== null).length,
    [allStudentSummaries]
  );

  const classSummaries = useMemo<(ClassAttendanceSummary & { atRiskCount: number })[]>(() => {
    return scopedClasses.map((cls) => {
      const classStudents = scopedActiveStudents.filter((s) => resolveStudentClass(s)?.id === cls.id);
      const classRecords = termScopedRecords.filter((r) => r.classId === cls.id);
      const totalSessions = new Set(classRecords.map((r) => `${r.date}_${r.session}`)).size;

      const rawRecords: RawAttendanceRecord[] = classRecords.map((r) => ({
        id: r.id,
        studentId: r.studentId,
        date: r.date,
        session: r.session,
        status: r.rawStatus || mapUiStatusToRaw(r.status),
      }));
      const calc = calculateAttendance(rawRecords, {
        minThreshold: attendanceThreshold.minimumPercentage,
        holidayDates: calendarExclusions.holidayDates,
        weekendDays: calendarExclusions.weekendDays,
        precision: 1,
      });

      const classStuSummaries = allStudentSummaries.filter((s) => s.classId === cls.id);
      const lowAttendanceCount = classStuSummaries.filter((s) => s.isBelowThreshold).length;
      const atRiskCount = classStuSummaries.filter((s) => s.isWarning).length;

      return {
        classId: cls.id,
        className: cls.name,
        totalEnrolled: classStudents.length,
        totalSessions,
        averagePercentage: calc.percentage,
        lowAttendanceCount,
        atRiskCount,
      };
    });
  }, [scopedClasses, scopedActiveStudents, termScopedRecords, attendanceThreshold.minimumPercentage, allStudentSummaries, resolveStudentClass]);

  // Daily attendance trends from live database records (chronological order for chart)
  const dailyAttendanceTrends = useMemo(() => {
    if (!termScopedRecords || termScopedRecords.length === 0) return [];

    const dateMap = new Map<
      string,
      {
        date: string;
        shortDate: string;
        day: string;
        present: number;
        late: number;
        onDuty: number;
        halfDay: number;
        absent: number;
        leave: number;
        total: number;
        attendedCredits: number;
        countableSessions: number;
        pct: number | null;
      }
    >();

    for (const r of termScopedRecords) {
      const dateStr = r.date;
      if (!dateStr) continue;
      const normStatus = (r.rawStatus || r.status || "").toUpperCase().replace(/\s+/g, "_");

      let entry = dateMap.get(dateStr);
      if (!entry) {
        const d = new Date(`${dateStr}T00:00:00Z`);
        const dayName = isNaN(d.getTime())
          ? ""
          : d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
        const shortDate = isNaN(d.getTime())
          ? dateStr
          : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "UTC" });
        entry = {
          date: dateStr,
          shortDate,
          day: dayName,
          present: 0,
          late: 0,
          onDuty: 0,
          halfDay: 0,
          absent: 0,
          leave: 0,
          total: 0,
          attendedCredits: 0,
          countableSessions: 0,
          pct: null,
        };
        dateMap.set(dateStr, entry);
      }

      entry.total += 1;

      if (normStatus === "PRESENT") {
        entry.present += 1;
        entry.attendedCredits += 1;
        entry.countableSessions += 1;
      } else if (normStatus === "LATE") {
        entry.late += 1;
        entry.attendedCredits += 1;
        entry.countableSessions += 1;
      } else if (normStatus === "ON_DUTY") {
        entry.onDuty += 1;
        entry.attendedCredits += 1;
        entry.countableSessions += 1;
      } else if (normStatus === "HALF_DAY") {
        entry.halfDay += 1;
        entry.attendedCredits += 0.5;
        entry.countableSessions += 1;
      } else if (normStatus === "ON_LEAVE" || normStatus === "EXCUSED") {
        entry.leave += 1;
      } else {
        entry.absent += 1;
        entry.countableSessions += 1;
      }
    }

    return Array.from(dateMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-10)
      .map((row) => ({
        ...row,
        presentDisplay: row.present + row.onDuty + row.halfDay,
        pct:
          row.countableSessions > 0
            ? Math.round((row.attendedCredits / row.countableSessions) * 1000) / 10
            : null,
      }));
  }, [termScopedRecords]);

  // -------------------------------------------------------------
  // Mark Attendance Register State
  // -------------------------------------------------------------
  const [markAYId, setMarkAYId] = useState<string>("");
  const effectiveMarkAYId = useMemo(() => {
    if (!hasHydrated) return "";
    if (hydratedAYs.some((ay) => ay.id === markAYId)) return markAYId;
    if (effectiveDashboardAYId && effectiveDashboardAYId !== "all") return effectiveDashboardAYId;
    return activeAcademicYear?.id || hydratedAYs[0]?.id || "";
  }, [hasHydrated, hydratedAYs, markAYId, effectiveDashboardAYId, activeAcademicYear]);

  const [markCourseId, setMarkCourseId] = useState<string>("all");
  const effectiveMarkCourseId = useMemo(() => {
    if (markCourseId === "all") return "all";
    return scopedCourses.some((c) => c.id === markCourseId) ? markCourseId : "all";
  }, [markCourseId, scopedCourses]);

  const availableClassesForMark = useMemo(() => {
    return scopedClasses.filter((c) => {
      const matchCourse = effectiveMarkCourseId === "all" || c.courseId === effectiveMarkCourseId;
      const matchAY = !effectiveMarkAYId || !c.academicYearId || c.academicYearId === effectiveMarkAYId;
      return matchCourse && matchAY;
    });
  }, [scopedClasses, effectiveMarkCourseId, effectiveMarkAYId]);

  const [markClassId, setMarkClassId] = useState<string>("all");
  const effectiveMarkClassId = useMemo(() => {
    if (markClassId === "all") return "all";
    return availableClassesForMark.some((c) => c.id === markClassId) ? markClassId : "all";
  }, [markClassId, availableClassesForMark]);

  const availableSectionsForMark = useMemo(() => {
    if (effectiveMarkClassId === "all") return [];
    return hydratedSections.filter((s) => s.classId === effectiveMarkClassId);
  }, [hydratedSections, effectiveMarkClassId]);

  const [markSectionId, setMarkSectionId] = useState<string>("all");
  const effectiveMarkSectionId = useMemo(() => {
    if (effectiveMarkClassId === "all" || markSectionId === "all") return "all";
    return availableSectionsForMark.some((s) => s.id === markSectionId)
      ? markSectionId
      : availableSectionsForMark[0]?.id || "all";
  }, [effectiveMarkClassId, markSectionId, availableSectionsForMark]);

  const [markDateOverride, setMarkDateOverride] = useState<string | null>(null);
  const effectiveMarkDate = markDateOverride ?? todayIst;
  const [markSession, setMarkSession] = useState<string>("Full Day");
  const [registerStatusFilter, setRegisterStatusFilter] = useState<RegisterStatusFilter>("ALL");
  const [registerSearch, setRegisterSearch] = useState<string>("");
  const [registerPage, setRegisterPage] = useState<number>(1);
  const markedBy = profile.name ? `${profile.name} Admin` : "Institution Admin";

  // Active enrolled students matching Mark cohort filters
  const enrolledStudentsForMark = useMemo(() => {
    return hydratedStudents.filter((s) => {
      if (s.status !== "Active") return false;
      if (effectiveMarkAYId && s.academicYearId && s.academicYearId !== effectiveMarkAYId) return false;
      if (effectiveMarkCourseId !== "all" && s.courseId && s.courseId !== effectiveMarkCourseId) return false;
      if (effectiveMarkClassId !== "all" && s.classId !== effectiveMarkClassId) return false;
      if (effectiveMarkSectionId !== "all" && s.sectionId && s.sectionId !== effectiveMarkSectionId) return false;
      return true;
    });
  }, [
    hydratedStudents,
    effectiveMarkAYId,
    effectiveMarkCourseId,
    effectiveMarkClassId,
    effectiveMarkSectionId,
  ]);

  // Existing records for selected date & cohort
  const existingRecordsForRegisterDate = useMemo(() => {
    return enrichedRecords.filter((r) => {
      if (effectiveMarkDate && r.date !== effectiveMarkDate) return false;
      if (effectiveMarkClassId !== "all" && r.classId !== effectiveMarkClassId) return false;
      if (effectiveMarkSectionId !== "all" && r.sectionId && r.sectionId !== effectiveMarkSectionId) return false;
      return true;
    });
  }, [enrichedRecords, effectiveMarkDate, effectiveMarkClassId, effectiveMarkSectionId]);

  const existingRecordsForSession = useMemo(() => {
    if (effectiveMarkClassId === "all") return existingRecordsForRegisterDate;
    return existingRecordsForRegisterDate.filter(
      (r) => r.session === markSession || r.session === "Full Day"
    );
  }, [existingRecordsForRegisterDate, effectiveMarkClassId, markSession]);

  // Local overrides for marking table
  const [overrideStatuses, setOverrideStatuses] = useState<
    Record<string, { status?: AttendanceStatus; remarks?: string }>
  >({});

  const getRecordedStatus = useCallback(
    (studentId: string, rollNumber: string): AttendanceStatus | null => {
      const existing = existingRecordsForSession.find(
        (r) => r.studentId === studentId || (rollNumber && rollNumber !== "—" && r.rollNumber === rollNumber)
      );
      return existing ? existing.status : null;
    },
    [existingRecordsForSession]
  );

  const getEffectiveStatus = useCallback(
    (studentId: string, rollNumber: string): AttendanceStatus => {
      if (overrideStatuses[studentId]?.status) {
        return overrideStatuses[studentId].status!;
      }
      return getRecordedStatus(studentId, rollNumber) ?? "Present";
    },
    [overrideStatuses, getRecordedStatus]
  );

  const getEffectiveRemarks = useCallback(
    (studentId: string, rollNumber: string): string => {
      if (overrideStatuses[studentId]?.remarks !== undefined) {
        return overrideStatuses[studentId].remarks!;
      }
      const existing = existingRecordsForSession.find(
        (r) => r.studentId === studentId || (rollNumber && rollNumber !== "—" && r.rollNumber === rollNumber)
      );
      return existing?.remarks ?? "";
    },
    [overrideStatuses, existingRecordsForSession]
  );

  // Students displayed in Mark Register (status-filtered & searched)
  const displayedRegisterStudents = useMemo(() => {
    const q = registerSearch.trim().toLowerCase();
    return enrolledStudentsForMark.filter((s) => {
      if (q) {
        const matchText =
          s.fullName.toLowerCase().includes(q) ||
          s.rollNumber.toLowerCase().includes(q) ||
          (s.studentId || "").toLowerCase().includes(q);
        if (!matchText) return false;
      }
      if (registerStatusFilter === "ALL") return true;
      const recorded = getRecordedStatus(s.id, s.rollNumber);
      const effective = overrideStatuses[s.id]?.status || recorded;
      return effective === registerStatusFilter;
    });
  }, [enrolledStudentsForMark, registerSearch, registerStatusFilter, getRecordedStatus, overrideStatuses]);

  const registerTotalPages = Math.max(1, Math.ceil(displayedRegisterStudents.length / PAGE_SIZE));
  const safeRegisterPage = Math.min(registerPage, registerTotalPages);
  const paginatedRegisterStudents = useMemo(
    () => displayedRegisterStudents.slice((safeRegisterPage - 1) * PAGE_SIZE, safeRegisterPage * PAGE_SIZE),
    [displayedRegisterStudents, safeRegisterPage]
  );

  const handleSetStudentStatus = (studentId: string, status: AttendanceStatus) => {
    setOverrideStatuses((prev) => ({
      ...prev,
      [studentId]: { ...prev[studentId], status },
    }));
  };

  const handleSetStudentRemarks = (studentId: string, remarks: string) => {
    setOverrideStatuses((prev) => ({
      ...prev,
      [studentId]: { ...prev[studentId], remarks },
    }));
  };

  const handleMarkAll = (status: AttendanceStatus) => {
    setOverrideStatuses((prev) => {
      const updated: Record<string, { status?: AttendanceStatus; remarks?: string }> = { ...prev };
      displayedRegisterStudents.forEach((s) => {
        updated[s.id] = { ...updated[s.id], status };
      });
      return updated;
    });
    setFeedback({
      type: "info",
      message: `Marked ${displayedRegisterStudents.length} displayed students as ${status}. Click "Save Attendance Register" to store session updates.`,
    });
  };

  const [isSavingBatch, setIsSavingBatch] = useState(false);

  const handleSaveAttendance = async () => {
    if (isSavingBatch) return;
    if (enrolledStudentsForMark.length === 0) {
      setFeedback({
        type: "error",
        message: "No active students found in the selected cohort to mark attendance.",
      });
      return;
    }

    const targetClassId =
      effectiveMarkClassId !== "all"
        ? effectiveMarkClassId
        : enrolledStudentsForMark[0]?.classId || "";
    const targetCourseId =
      effectiveMarkCourseId !== "all"
        ? effectiveMarkCourseId
        : enrolledStudentsForMark[0]?.courseId || "";
    const targetSectionId =
      effectiveMarkSectionId !== "all"
        ? effectiveMarkSectionId
        : enrolledStudentsForMark[0]?.sectionId || "";

    const entries = enrolledStudentsForMark.map((s) => ({
      studentId: s.id,
      studentUniqueId: s.studentId,
      rollNumber: s.rollNumber,
      studentName: s.fullName,
      status: getEffectiveStatus(s.id, s.rollNumber),
      remarks: getEffectiveRemarks(s.id, s.rollNumber) || undefined,
    }));

    try {
      setIsSavingBatch(true);
      setFeedback(null);
      const res = await fetch("/api/admin/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          academicYearId: effectiveMarkAYId || undefined,
          courseId: targetCourseId || undefined,
          classId: targetClassId || undefined,
          sectionId: targetSectionId || undefined,
          date: effectiveMarkDate,
          records: entries.map((e) => ({
            studentId: e.studentId,
            sectionId: targetSectionId || undefined,
            date: effectiveMarkDate,
            status: mapUiStatusToRaw(e.status),
            remarks: e.remarks,
          })),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || `Failed to save attendance (HTTP ${res.status}).`);
      }

      saveBatchAttendance({
        academicYearId: effectiveMarkAYId,
        courseId: targetCourseId,
        classId: targetClassId,
        sectionId: targetSectionId,
        date: effectiveMarkDate,
        session: markSession,
        markedBy,
        entries,
      });

      setFeedback({
        type: "success",
        message: json.message || `Saved attendance for ${entries.length} students to database.`,
      });
      await fetchLiveAttendance();
    } catch (err: any) {
      setFeedback({
        type: "error",
        message: err?.message || "Unable to persist attendance register.",
      });
    } finally {
      setIsSavingBatch(false);
    }
  };

  // Interactive Summary Card Handler
  const handleSummaryCardClick = (card: SummaryCardKey) => {
    const togglingOff = selectedCard === card;
    if (togglingOff) {
      setSelectedCard(null);
      setRegisterStatusFilter("ALL");
      return;
    }

    setSelectedCard(card);
    setRegisterPage(1);

    if (card === "rate") {
      setReportClassFilter(effectiveDashboardClassFilter);
      setReportComplianceFilter("ALL");
      setReportPage(1);
      setActiveTab("reports");
      return;
    }

    // Cards 1-5 open Mark Attendance Register with matching scope + status filter
    setMarkAYId(effectiveDashboardAYId === "all" ? "" : effectiveDashboardAYId);
    setMarkCourseId("all");
    setMarkClassId(effectiveDashboardClassFilter);
    setMarkSectionId("all");
    setMarkDateOverride(effectiveDashboardDate === "ALL" ? todayIst : effectiveDashboardDate);

    if (card === "enrolled") setRegisterStatusFilter("ALL");
    else if (card === "present") setRegisterStatusFilter("Present");
    else if (card === "absent") setRegisterStatusFilter("Absent");
    else if (card === "late") setRegisterStatusFilter("Late");
    else if (card === "leave") setRegisterStatusFilter("On Leave");

    setActiveTab("mark");
  };

  const handleClearRegisterFilters = () => {
    setRegisterStatusFilter("ALL");
    setRegisterSearch("");
    setMarkCourseId("all");
    setMarkClassId("all");
    setMarkSectionId("all");
    setRegisterPage(1);
    setSelectedCard(null);
  };

  // -------------------------------------------------------------
  // History View State + Pagination
  // -------------------------------------------------------------
  const [historyFilterClass, setHistoryFilterClass] = useState<string>("all");
  const [historyFilterStatus, setHistoryFilterStatus] = useState<string>("all");
  const [historyStartDate, setHistoryStartDate] = useState<string>("");
  const [historyEndDate, setHistoryEndDate] = useState<string>("");
  const [historySearch, setHistorySearch] = useState<string>("");
  const [historyPage, setHistoryPage] = useState<number>(1);

  const filteredHistoryRecords = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return termScopedRecords.filter((r) => {
      if (historyFilterClass !== "all" && r.classId !== historyFilterClass) return false;
      if (historyFilterStatus !== "all" && r.status !== historyFilterStatus) return false;
      if (historyStartDate && r.date < historyStartDate) return false;
      if (historyEndDate && r.date > historyEndDate) return false;
      if (q) {
        const matchesName = r.studentName.toLowerCase().includes(q);
        const matchesRoll = r.rollNumber.toLowerCase().includes(q);
        const matchesDate = r.date.includes(q);
        if (!matchesName && !matchesRoll && !matchesDate) return false;
      }
      return true;
    });
  }, [
    termScopedRecords,
    historyFilterClass,
    historyFilterStatus,
    historyStartDate,
    historyEndDate,
    historySearch,
  ]);

  const historyTotalPages = Math.max(1, Math.ceil(filteredHistoryRecords.length / PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, historyTotalPages);
  const paginatedHistoryRecords = useMemo(
    () => filteredHistoryRecords.slice((safeHistoryPage - 1) * PAGE_SIZE, safeHistoryPage * PAGE_SIZE),
    [filteredHistoryRecords, safeHistoryPage]
  );

  // -------------------------------------------------------------
  // Attendance Correction Modal State
  // -------------------------------------------------------------
  const [correctionTarget, setCorrectionTarget] = useState<EnrichedAttendanceRecord | null>(null);
  const [correctionNewStatus, setCorrectionNewStatus] = useState<AttendanceStatus>("Present");
  const [correctionReason, setCorrectionReason] = useState<string>("");
  const [correctionError, setCorrectionError] = useState<string | null>(null);

  const openCorrectionModal = (rec: EnrichedAttendanceRecord) => {
    setCorrectionTarget(rec);
    setCorrectionNewStatus(rec.status === "Present" ? "On Leave" : "Present");
    setCorrectionReason("");
    setCorrectionError(null);
  };

  const handleApplyCorrection = async () => {
    if (!correctionTarget) return;
    if (!correctionReason.trim()) {
      setCorrectionError("A valid correction reason is required for institutional audit compliance.");
      return;
    }
    if (correctionTarget.status === correctionNewStatus) {
      setCorrectionError("The new status must be different from the currently recorded status.");
      return;
    }

    setIsApplyingCorrection(true);
    setCorrectionError(null);

    try {
      const res = await fetch("/api/admin/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recordId: correctionTarget.id,
          status: mapUiStatusToRaw(correctionNewStatus),
          reason: correctionReason,
          remarks: correctionReason,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update attendance in database.");
      }

      setFeedback({
        type: "success",
        message: data.message || `Attendance for ${correctionTarget.studentName} updated to ${correctionNewStatus}.`,
      });
      setCorrectionTarget(null);
      await Promise.all([fetchLiveAttendance(), fetchAttendanceAudits()]);
    } catch (err: any) {
      console.error("[handleApplyCorrection] API error:", err);
      setCorrectionError(err.message || "Failed to update attendance record in database.");
    } finally {
      setIsApplyingCorrection(false);
    }
  };

  // -------------------------------------------------------------
  // Threshold Configuration & Alerts Filter State
  // -------------------------------------------------------------
  const [customMinThreshold, setCustomMinThreshold] = useState<number>(
    attendanceThreshold.minimumPercentage
  );
  const [thresholdSavedNotice, setThresholdSavedNotice] = useState<boolean>(false);
  const [alertSeverityFilter, setAlertSeverityFilter] = useState<AlertSeverityFilter>("ALL");

  useEffect(() => {
    if (!isSchool) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/admin/attendance/thresholds", { cache: "no-store" });
        const json = await res.json();
        if (active && res.ok && json.success && json.data) {
          const minPct = Number(json.data.minimumPercentage ?? 75);
          const warnPct = Number(json.data.warningPercentage ?? Math.min(100, minPct + 5));
          setCustomMinThreshold(minPct);
          updateAttendanceThreshold({
            minimumPercentage: minPct,
            warningPercentage: warnPct,
          });
        }
      } catch {
        // Keep store default if unavailable
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSchool]);

  const handleSaveThreshold = async () => {
    const nextWarning = Math.min(100, customMinThreshold + 5);
    if (!isSchool) {
      updateAttendanceThreshold({
        minimumPercentage: customMinThreshold,
        warningPercentage: nextWarning,
      });
      setThresholdSavedNotice(true);
      setTimeout(() => setThresholdSavedNotice(false), 3000);
      setFeedback({
        type: "success",
        message: `Minimum attendance threshold updated to ${customMinThreshold}%. Alert rosters recalculated.`,
      });
      return;
    }
    try {
      const res = await fetch("/api/admin/attendance/thresholds", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          minimumPercentage: customMinThreshold,
          warningPercentage: nextWarning,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to save attendance threshold.");
      }
      updateAttendanceThreshold({
        minimumPercentage: customMinThreshold,
        warningPercentage: nextWarning,
      });
      setThresholdSavedNotice(true);
      setTimeout(() => setThresholdSavedNotice(false), 3000);
      setFeedback({
        type: "success",
        message: `Minimum attendance threshold saved to database (${customMinThreshold}%). Alert rosters updated.`,
      });
    } catch (err: any) {
      setFeedback({
        type: "error",
        message: err?.message || "Failed to persist attendance threshold.",
      });
    }
  };

  // -------------------------------------------------------------
  // Reports & Analytics Tab Filters + Pagination
  // -------------------------------------------------------------
  const [reportClassFilter, setReportClassFilter] = useState<string>("all");
  const [reportSearch, setReportSearch] = useState<string>("");
  const [reportComplianceFilter, setReportComplianceFilter] = useState<ReportComplianceFilter>("ALL");
  const [reportPage, setReportPage] = useState<number>(1);

  const studentSummaries = useMemo(() => {
    const base = computeStudentSummariesForScope(reportClassFilter, reportSearch);
    if (reportComplianceFilter === "ALL") return base;
    if (reportComplianceFilter === "DEFAULTER") return base.filter((s) => s.isBelowThreshold);
    if (reportComplianceFilter === "AT_RISK") return base.filter((s) => s.isWarning);
    if (reportComplianceFilter === "PENDING") return base.filter((s) => s.percentage === null);
    return base.filter((s) => s.percentage !== null && !s.isBelowThreshold && !s.isWarning);
  }, [computeStudentSummariesForScope, reportClassFilter, reportSearch, reportComplianceFilter]);

  const reportTotalPages = Math.max(1, Math.ceil(studentSummaries.length / PAGE_SIZE));
  const safeReportPage = Math.min(reportPage, reportTotalPages);
  const paginatedReportStudents = useMemo(
    () => studentSummaries.slice((safeReportPage - 1) * PAGE_SIZE, safeReportPage * PAGE_SIZE),
    [studentSummaries, safeReportPage]
  );

  // Guardian Alert Dispatch Modal State
  const [alertTargetStudent, setAlertTargetStudent] = useState<StudentAttendanceSummary | null>(null);
  const [alertChannel, setAlertChannel] = useState<"sms" | "email" | "both">("both");
  const [alertSending, setAlertSending] = useState(false);
  const [alertSuccessMessage, setAlertSuccessMessage] = useState<string | null>(null);

  const handleDispatchGuardianAlert = async () => {
    if (!alertTargetStudent || alertSending) return;
    if (!isSchool) {
      setAlertSuccessMessage(
        `Official low attendance notice dispatched to ${alertTargetStudent.guardianName} (${alertTargetStudent.guardianPhone}) via ${alertChannel.toUpperCase()}.`
      );
      setTimeout(() => {
        setAlertSuccessMessage(null);
        setAlertTargetStudent(null);
      }, 2200);
      return;
    }
    try {
      setAlertSending(true);
      const res = await fetch("/api/admin/attendance/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: alertTargetStudent.studentId,
          percentage: alertTargetStudent.percentage,
          minThreshold: attendanceThreshold.minimumPercentage,
          channel: alertChannel,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: "error", message: json.error || "Failed to dispatch guardian alert." });
        return;
      }
      setAlertSuccessMessage(
        json.message ||
          `Official low attendance notice dispatched via ${alertChannel.toUpperCase()}.`
      );
      setTimeout(() => {
        setAlertSuccessMessage(null);
        setAlertTargetStudent(null);
      }, 2200);
    } finally {
      setAlertSending(false);
    }
  };

  const handleBulkLowAttendanceAlerts = async () => {
    if (alertSending) return;
    if (!isSchool) {
      setFeedback({
        type: "info",
        message: `Prepared low-attendance alert summary for ${defaulterStudents.length} defaulter(s) below ${attendanceThreshold.minimumPercentage}%.`,
      });
      return;
    }
    try {
      setAlertSending(true);
      const res = await fetch("/api/admin/attendance/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "BULK_DEFAULTERS",
          minThreshold: attendanceThreshold.minimumPercentage,
          channel: "both",
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setFeedback({ type: "success", message: json.message || "Bulk low-attendance alerts dispatched." });
      } else {
        setFeedback({ type: "error", message: json.error || "Failed to run bulk low-attendance alerts." });
      }
    } finally {
      setAlertSending(false);
    }
  };

  // Export CSV Function
  const handleExportCSV = () => {
    const headers = [
      "Roll Number",
      "Student Name",
      "Class",
      "Section",
      "Total Sessions",
      "Present",
      "Absent",
      "Late",
      "On Leave",
      "Attendance Percentage",
      "Compliance Status",
      "Guardian Name",
      "Guardian Phone",
    ];

    const rows = studentSummaries.map((s) => [
      s.rollNumber,
      s.studentName,
      s.className,
      s.sectionName || "N/A",
      s.totalSessions,
      s.presentCount,
      s.absentCount,
      s.lateCount,
      s.leaveCount,
      s.percentage !== null ? `${s.percentage}%` : "N/A",
      s.percentage === null
        ? "Pending (No Sessions)"
        : s.isBelowThreshold
          ? `Defaulter (<${attendanceThreshold.minimumPercentage}%)`
          : s.isWarning
            ? "At Risk"
            : "Compliant",
      s.guardianName || "N/A",
      s.guardianPhone || "N/A",
    ]);

    const csv = [headers, ...rows].map((cols) => cols.map(csvEscape).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `SST_ERP_Attendance_Report_${todayIst || "export"}.csv`;
    link.click();
    URL.revokeObjectURL(url);

    setFeedback({
      type: "success",
      message: `Exported attendance report for ${studentSummaries.length} student(s) to CSV.`,
    });
  };

  const activeLiveError = hasHydrated ? liveError : null;
  const unavailable = Boolean(activeLiveError && liveAttendanceRecords.length === 0);

  return (
    <div className="space-y-5 pb-12">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight">
            Attendance
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Institutional attendance registers, daily/period marking, low-attendance alerts, and auditable correction records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchLiveAttendance()}
            disabled={loadingLive}
            className="h-9 px-3 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingLive ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCSV}
            disabled={!hasHydrated}
            className="h-9 px-3 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-[#F5A000]" />
            <span>Export Register</span>
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => setActiveTab("mark")}
            className="h-9 px-3.5 rounded-lg bg-[#F5A000] hover:bg-[#D98E00] text-white text-xs font-semibold gap-1.5 shadow-xs"
          >
            <CalendarCheck className="w-3.5 h-3.5" />
            <span>Mark Attendance</span>
          </Button>
        </div>
      </div>

      {/* API Error Banner */}
      {activeLiveError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="flex-1">{activeLiveError}</span>
          <button
            type="button"
            onClick={() => void fetchLiveAttendance()}
            disabled={loadingLive}
            className="text-xs font-semibold underline underline-offset-2 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Global Feedback Banner */}
      {feedback && (
        <Alert
          variant={feedback.type === "success" ? "success" : feedback.type === "error" ? "error" : "info"}
          title={feedback.type === "success" ? "Operation Successful" : feedback.type === "error" ? "Action Required" : "System Notice"}
          icon={
            feedback.type === "success" ? (
              <CheckCircle2 className="w-5 h-5 text-[#16A34A]" />
            ) : feedback.type === "error" ? (
              <AlertTriangle className="w-5 h-5 text-[#DC2626]" />
            ) : (
              <Calendar className="w-5 h-5 text-[#F5A000]" />
            )
          }
        >
          <div className="flex items-center justify-between">
            <span>{feedback.message}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs underline ml-4 cursor-pointer hover:opacity-80"
            >
              Dismiss
            </button>
          </div>
        </Alert>
      )}

      {/* Pill Navigation Strip (6 tabs aligned on desktop, wraps cleanly on small viewports) */}
      <nav
        aria-label="Attendance management sections"
        className="flex w-full max-w-full flex-wrap items-center gap-1.5 rounded-xl bg-[#F1F5F9] p-1.5 border border-[#E2E8F0]"
      >
        {[
          { id: "dashboard" as const, label: "Dashboard & Analytics", icon: BarChart3 },
          { id: "mark" as const, label: "Mark Attendance Register", icon: CalendarCheck },
          { id: "history" as const, label: "Attendance History & Logs", icon: History },
          { id: "reports" as const, label: "Attendance Reports", icon: FileSpreadsheet },
          {
            id: "alerts" as const,
            label: "Low Attendance Alerts",
            icon: AlertTriangle,
            badge: hasHydrated && defaulterStudents.length > 0 ? defaulterStudents.length : 0,
            badgeTone: "bg-[#DC2626] text-white",
          },
          {
            id: "audits" as const,
            label: "Correction Audit Trail",
            icon: UserCheck,
            badge: hasHydrated && auditTotal > 0 ? auditTotal : 0,
            badgeTone: "bg-[#14B8A6] text-white",
          },
          ...(isSchool
            ? [{ id: "faculty" as const, label: "Staff & Teacher Attendance", icon: Users }]
            : []),
        ].map(({ id, label, icon: Icon, badge, badgeTone }) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setSelectedCard(null);
              setActiveTab(id);
            }}
            aria-current={activeTab === id ? "page" : undefined}
            className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] ${
              activeTab === id
                ? "bg-[#123B5A] text-white shadow-xs"
                : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{label}</span>
            {Boolean(badge) && (
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-extrabold leading-none ${badgeTone}`}>
                {badge}
              </span>
            )}
          </button>
        ))}
      </nav>

      {/* ========================================================= */}
      {/* TAB 1: ATTENDANCE DASHBOARD & OVERVIEW                    */}
      {/* ========================================================= */}
      {activeTab === "dashboard" && (
        <div className="space-y-5">
          {/* Unified Scope Bar (Academic Year, Date, Cohort) */}
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
            <CardContent className="p-3.5 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
                <div>
                  <label htmlFor="att-scope-ay" className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Academic Year Scope
                  </label>
                  <select
                    id="att-scope-ay"
                    value={effectiveDashboardAYId}
                    onChange={(e) => setSelectedDashboardAYId(e.target.value)}
                    disabled={!hasHydrated}
                    className="w-full h-9 text-xs font-semibold bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A]"
                  >
                    <option value="all">All Academic Years</option>
                    {hydratedAYs.map((ay) => (
                      <option key={ay.id} value={ay.id}>
                        AY {ay.name} {ay.isActive ? "(Active)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="att-scope-class" className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Class / Cohort
                  </label>
                  <select
                    id="att-scope-class"
                    value={effectiveDashboardClassFilter}
                    onChange={(e) => setDashboardClassFilter(e.target.value)}
                    disabled={!hasHydrated}
                    className="w-full h-9 text-xs font-semibold bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A]"
                  >
                    <option value="all">All Classes &amp; Cohorts</option>
                    {scopedClasses.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name} ({cls.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="att-scope-date" className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Daily KPI Date (IST)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="att-scope-date"
                      type="date"
                      value={dashboardDateMode === "ALL" ? "" : effectiveDashboardDate}
                      onChange={(e) => {
                        if (e.target.value) {
                          setSelectedDashboardDate(e.target.value);
                          setDashboardDateMode("SPECIFIC");
                        } else {
                          setDashboardDateMode("TODAY");
                        }
                      }}
                      className="h-9 flex-1 text-xs font-semibold bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 text-[#1E293B] focus:outline-none focus:ring-1 focus:ring-[#123B5A]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setDashboardDateMode((prev) => (prev === "ALL" ? "TODAY" : "ALL"));
                      }}
                      className={`h-9 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors shrink-0 cursor-pointer ${
                        dashboardDateMode === "ALL"
                          ? "bg-[#123B5A] text-white border-[#123B5A]"
                          : "bg-white text-[#475569] border-[#CBD5E1] hover:bg-[#F8FAFC]"
                      }`}
                      title="Toggle between Today's IST date and All Recorded Dates"
                    >
                      {dashboardDateMode === "ALL" ? "All Dates" : "Today"}
                    </button>
                  </div>
                </div>
              </div>

              {(dashboardDateMode !== "TODAY" || effectiveDashboardClassFilter !== "all" || selectedDashboardAYId !== "") && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSelectedDashboardAYId("");
                    setDashboardDateMode("TODAY");
                    setSelectedDashboardDate("");
                    setDashboardClassFilter("all");
                    setSelectedCard(null);
                  }}
                  className="h-9 px-3 text-xs font-semibold shrink-0"
                >
                  Reset Scope
                </Button>
              )}
            </CardContent>
          </Card>

          {/* Row 1: 6 Interactive Summary Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
            <InteractiveSummaryCard
              label="Total Enrolled"
              value={!hasHydrated ? "—" : overallMetrics.totalEnrolled}
              description={!hasHydrated ? "Loading..." : effectiveDashboardClassFilter === "all" ? "All active cohorts" : "Selected cohort"}
              icon={<Users className="w-5 h-5" />}
              accent="amber"
              selected={selectedCard === "enrolled"}
              ariaLabel="Total Enrolled. Open Mark Attendance Register with all enrolled students"
              onClick={() => handleSummaryCardClick("enrolled")}
              preventTextSelection
            />

            <InteractiveSummaryCard
              label="Present Today"
              value={unavailable || !hasHydrated ? "—" : overallMetrics.present}
              description={
                unavailable
                  ? "Data unavailable"
                  : dashboardDateMode === "ALL"
                    ? "All recorded sessions"
                    : `${effectiveDashboardDate || "Today"} (IST)`
              }
              icon={<CheckCircle2 className="w-5 h-5" />}
              accent="green"
              selected={selectedCard === "present"}
              ariaLabel="Present Today. Open Mark Attendance Register filtered to Present"
              onClick={() => handleSummaryCardClick("present")}
              preventTextSelection
            />

            <InteractiveSummaryCard
              label="Absent"
              value={unavailable || !hasHydrated ? "—" : overallMetrics.absent}
              description={unavailable ? "Data unavailable" : "Open Absent register"}
              icon={<XCircle className="w-5 h-5" />}
              accent="red"
              selected={selectedCard === "absent"}
              ariaLabel="Absent. Open Mark Attendance Register filtered to Absent"
              onClick={() => handleSummaryCardClick("absent")}
              preventTextSelection
            />

            <InteractiveSummaryCard
              label="Late Arrivals"
              value={unavailable || !hasHydrated ? "—" : overallMetrics.late}
              description={unavailable ? "Data unavailable" : "Open Late register"}
              icon={<Clock className="w-5 h-5" />}
              accent="amber"
              selected={selectedCard === "late"}
              ariaLabel="Late Arrivals. Open Mark Attendance Register filtered to Late"
              onClick={() => handleSummaryCardClick("late")}
              preventTextSelection
            />

            <InteractiveSummaryCard
              label="On Leave"
              value={unavailable || !hasHydrated ? "—" : overallMetrics.onLeave}
              description={unavailable ? "Data unavailable" : "Authorized leaves"}
              icon={<Calendar className="w-5 h-5" />}
              accent="teal"
              selected={selectedCard === "leave"}
              ariaLabel="On Leave. Open Mark Attendance Register filtered to On Leave"
              onClick={() => handleSummaryCardClick("leave")}
              preventTextSelection
            />

            <InteractiveSummaryCard
              label="Attendance Rate"
              value={
                unavailable || !hasHydrated
                  ? "—"
                  : overallMetrics.percentage !== null && overallMetrics.percentage !== undefined
                    ? `${overallMetrics.percentage}%`
                    : "N/A"
              }
              description={
                unavailable
                  ? "Data unavailable"
                  : overallMetrics.periodRecordCount === 0
                    ? "No sessions recorded"
                    : "Open Attendance Reports"
              }
              icon={<Percent className="w-5 h-5" />}
              accent="navy"
              selected={selectedCard === "rate"}
              ariaLabel="Attendance Rate. Open Attendance Reports summary"
              onClick={() => handleSummaryCardClick("rate")}
              preventTextSelection
            />
          </div>

          {/* Row 2: Attendance Trend by Date (left 2 cols) + Attendance Compliance Alert (right 1 col) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
            {/* Attendance Trend by Date */}
            <Card className="lg:col-span-2 border-[#E2E8F0] shadow-xs rounded-xl bg-white flex flex-col h-full">
              <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm font-bold text-[#1E293B]">Attendance Trend by Date</CardTitle>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Date-wise student presence across recorded instructional sessions
                  </p>
                </div>
                <Badge variant="teal" size="sm">
                  {dailyAttendanceTrends.length > 0
                    ? `${dailyAttendanceTrends.length} Session Day${dailyAttendanceTrends.length === 1 ? "" : "s"}`
                    : effectiveDashboardAYId && effectiveDashboardAYId !== "all"
                      ? hydratedAYs.find((a) => a.id === effectiveDashboardAYId)?.name || "Active AY"
                      : "All Terms"}
                </Badge>
              </CardHeader>

              <CardContent className="p-4 flex-1 flex flex-col justify-between gap-4">
                {unavailable ? (
                  <div className="flex-1 flex flex-col items-center justify-center rounded-lg border border-dashed border-[#FECACA] bg-[#FEF2F2]/60 px-4 py-8 text-center min-h-[190px]">
                    <AlertTriangle className="w-6 h-6 text-[#DC2626] mb-2" />
                    <p className="text-xs font-semibold text-[#991B1B]">Unable to load attendance trend data</p>
                    <p className="text-[11px] text-[#B91C1C] mt-1">{activeLiveError}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void fetchLiveAttendance()}
                      className="mt-3 h-8 px-3 text-xs"
                    >
                      Retry
                    </Button>
                  </div>
                ) : loadingLive && dailyAttendanceTrends.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center min-h-[190px] text-xs text-[#64748B] gap-2">
                    <Clock className="w-4 h-4 animate-spin text-[#123B5A]" />
                    <span>Loading recorded attendance sessions...</span>
                  </div>
                ) : dailyAttendanceTrends.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-6 text-center min-h-[180px]">
                    <CalendarCheck className="w-6 h-6 text-[#94A3B8] mb-2" />
                    <p className="text-xs font-semibold text-[#334155]">
                      No attendance sessions have been recorded for the selected period.
                    </p>
                    <p className="text-[11px] text-[#64748B] mt-1 max-w-md">
                      Record a daily or period-wise attendance register to track student presence trends over time.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setRegisterStatusFilter("ALL");
                        setActiveTab("mark");
                      }}
                      className="mt-3 h-8 px-3 rounded-lg bg-[#123B5A] hover:bg-[#0F2E4A] text-white text-xs font-semibold gap-1.5"
                    >
                      <CalendarCheck className="w-3.5 h-3.5" />
                      <span>Open Attendance Register</span>
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="h-[220px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={dailyAttendanceTrends}
                          margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                          <XAxis
                            dataKey="shortDate"
                            stroke="#64748B"
                            fontSize={11}
                            tickLine={false}
                            axisLine={{ stroke: "#CBD5E1" }}
                          />
                          <YAxis
                            stroke="#64748B"
                            fontSize={11}
                            allowDecimals={false}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            contentStyle={{
                              borderRadius: "0.5rem",
                              border: "1px solid #E2E8F0",
                              fontSize: "12px",
                            }}
                          />
                          <Bar dataKey="presentDisplay" stackId="a" name="Present" fill="#16A34A" radius={[0, 0, 0, 0]} />
                          <Bar dataKey="late" stackId="a" name="Late Arrival" fill="#F59E0B" />
                          <Bar dataKey="leave" stackId="a" name="Authorized Leave" fill="#0284C7" />
                          <Bar dataKey="absent" stackId="a" name="Unexcused Absence" fill="#DC2626" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-5 pt-2 border-t border-[#F1F5F9] text-xs font-medium text-[#64748B]">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#16A34A]" /> Present
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" /> Late Arrival
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#0284C7]" /> Authorized Leave
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#DC2626]" /> Unexcused Absence
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Attendance Compliance Alert */}
            <Card className="border-[#E2E8F0] border-t-4 border-t-[#F59E0B] shadow-xs rounded-xl bg-white flex flex-col h-full">
              <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-2">
                <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" />
                  <span>Attendance Compliance Alert</span>
                </CardTitle>
                <Badge variant="neutral" size="sm">
                  Min {attendanceThreshold.minimumPercentage}%
                </Badge>
              </CardHeader>

              <CardContent className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div className="space-y-3">
                  <p className="text-xs text-[#64748B]">
                    Students below the mandatory{" "}
                    <strong className="text-[#1E293B]">{attendanceThreshold.minimumPercentage}%</strong> threshold
                    or in the{" "}
                    <strong className="text-[#1E293B]">
                      {attendanceThreshold.minimumPercentage}%–{attendanceThreshold.warningPercentage}%
                    </strong>{" "}
                    watch band are flagged for academic review.
                  </p>

                  <button
                    type="button"
                    onClick={() => {
                      setAlertSeverityFilter("DEFAULTER");
                      setActiveTab("alerts");
                    }}
                    className="w-full p-3 rounded-lg bg-[#FEF2F2] hover:bg-[#FEE2E2]/80 border border-[#FECACA] flex items-center justify-between text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]"
                  >
                    <div>
                      <span className="text-xs font-bold text-[#991B1B] block">Defaulter Students</span>
                      <span className="text-[11px] text-[#B91C1C]">
                        Below {attendanceThreshold.minimumPercentage}% eligibility threshold
                      </span>
                    </div>
                    <span className="text-2xl font-black text-[#DC2626] tabular-nums">
                      {unavailable || !hasHydrated ? "—" : defaulterStudents.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAlertSeverityFilter("AT_RISK");
                      setActiveTab("alerts");
                    }}
                    className="w-full p-3 rounded-lg bg-[#FFFBEB] hover:bg-[#FEF3C7]/80 border border-[#FDE68A] flex items-center justify-between text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
                  >
                    <div>
                      <span className="text-xs font-bold text-[#92400E] block">At-Risk Students</span>
                      <span className="text-[11px] text-[#B45309]">
                        Attendance between {attendanceThreshold.minimumPercentage}% and {attendanceThreshold.warningPercentage}%
                      </span>
                    </div>
                    <span className="text-2xl font-black text-[#D97706] tabular-nums">
                      {unavailable || !hasHydrated ? "—" : warningStudents.length}
                    </span>
                  </button>

                  {!unavailable && hasHydrated && defaulterStudents.length === 0 && warningStudents.length === 0 && (
                    <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2.5 text-[11px] text-[#475569] flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
                      <span>
                        {evaluatedStudentCount === 0
                          ? "No student attendance sessions evaluated yet."
                          : `All ${evaluatedStudentCount} evaluated student(s) currently meet the ${attendanceThreshold.warningPercentage}% target.`}
                      </span>
                    </div>
                  )}
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full h-9 text-xs font-semibold border-[#CBD5E1] text-[#1E293B] hover:bg-[#F8FAFC]"
                  onClick={() => {
                    setAlertSeverityFilter("ALL");
                    setActiveTab("alerts");
                  }}
                >
                  View Defaulters &amp; Notify Guardians
                </Button>
              </CardContent>
            </Card>
          </div>

          {/* Row 3: Class Performance Summary + Subject-wise Attendance Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
            {/* Class Performance Summary */}
            <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white flex flex-col h-full">
              <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm font-bold text-[#1E293B]">Class Performance Summary</CardTitle>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Click any class cohort to open its detailed Attendance Report
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setReportClassFilter("all");
                    setReportComplianceFilter("ALL");
                    setActiveTab("reports");
                  }}
                  className="h-7 px-2 text-xs font-semibold text-[#123B5A]"
                >
                  All Reports
                </Button>
              </CardHeader>

              <CardContent className="p-4 flex-1 flex flex-col">
                {!hasHydrated || classSummaries.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center rounded-md border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-4 text-center min-h-[96px]">
                    <Users className="w-5 h-5 text-[#94A3B8] mb-1.5" />
                    <p className="text-xs font-semibold text-[#475569]">No class cohorts configured for this scope.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#F1F5F9]">
                    {classSummaries.map((cls) => {
                      const hasSessions = cls.totalSessions > 0 && cls.averagePercentage !== null;
                      return (
                        <button
                          key={cls.classId}
                          type="button"
                          onClick={() => {
                            setReportClassFilter(cls.classId);
                            setReportComplianceFilter("ALL");
                            setReportPage(1);
                            setActiveTab("reports");
                          }}
                          className="w-full min-h-14 flex items-center justify-between gap-3 py-2 px-2 rounded-md hover:bg-[#F8FAFC] text-left transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A]"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-xs text-[#1E293B] group-hover:text-[#123B5A] block truncate">
                              {cls.className}
                            </span>
                            <span className="text-[11px] text-[#64748B]">
                              {cls.totalEnrolled} Enrolled · {cls.totalSessions} Session{cls.totalSessions === 1 ? "" : "s"}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <div className="text-right">
                              <span className="font-black text-[#123B5A] text-sm block tabular-nums">
                                {hasSessions ? `${cls.averagePercentage}%` : "N/A"}
                              </span>
                              {!hasSessions ? (
                                <span className="text-[10px] text-[#64748B] font-semibold">No sessions</span>
                              ) : cls.lowAttendanceCount > 0 ? (
                                <span className="text-[10px] text-[#DC2626] font-bold">
                                  {cls.lowAttendanceCount} Defaulter{cls.lowAttendanceCount === 1 ? "" : "s"}
                                </span>
                              ) : cls.atRiskCount > 0 ? (
                                <span className="text-[10px] text-[#D97706] font-bold">
                                  {cls.atRiskCount} At Risk
                                </span>
                              ) : (
                                <span className="text-[10px] text-[#16A34A] font-bold">Compliant</span>
                              )}
                            </div>
                            <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#123B5A]" />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Subject-wise Attendance Breakdown (from existing GET /api/admin/attendance metrics) */}
            <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white flex flex-col h-full">
              <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-[#123B5A]" />
                    <span>Subject-wise Attendance</span>
                  </CardTitle>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Subject attendance rates from recorded instructional sessions
                  </p>
                </div>
                <Badge variant="neutral" size="sm">
                  {apiSubjectWise.length} Subject{apiSubjectWise.length === 1 ? "" : "s"}
                </Badge>
              </CardHeader>

              <CardContent className="p-4 flex-1 flex flex-col">
                {unavailable ? (
                  <div className="flex-1 flex items-center justify-center rounded-md border border-dashed border-[#FECACA] bg-[#FEF2F2]/60 px-4 py-4 text-center text-xs text-[#B91C1C] min-h-[96px]">
                    Subject breakdown unavailable while attendance API is offline.
                  </div>
                ) : apiSubjectWise.length === 0 ? (
                  <div className="flex-1 flex flex-row items-center justify-center gap-3 rounded-md border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-4 text-left min-h-[96px]">
                    <BookOpen className="w-5 h-5 text-[#94A3B8] mb-1.5" />
                    <div>
                      <p className="text-xs font-semibold text-[#475569]">No subject-wise sessions recorded yet.</p>
                      <p className="text-[11px] text-[#64748B] mt-0.5">
                        Subject percentages will populate automatically once session attendance is logged.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {apiSubjectWise.slice(0, 6).map((sub) => (
                      <div key={sub.subjectId} className="space-y-1">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className="font-semibold text-[#1E293B] truncate">
                            <span className="font-mono text-[#123B5A]">{sub.subjectCode}</span> — {sub.subjectName}
                          </span>
                          <span className="font-bold text-[#123B5A] shrink-0 tabular-nums">
                            {sub.percentage !== null ? `${sub.percentage}%` : "N/A"}{" "}
                            <span className="text-[10px] font-normal text-[#64748B]">
                              ({sub.countableSessions} sessions)
                            </span>
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-[#E2E8F0] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              sub.percentage === null
                                ? "bg-slate-300"
                                : sub.percentage < attendanceThreshold.minimumPercentage
                                  ? "bg-[#DC2626]"
                                  : sub.percentage < attendanceThreshold.warningPercentage
                                    ? "bg-[#F59E0B]"
                                    : "bg-[#16A34A]"
                            }`}
                            style={{ width: `${sub.percentage !== null ? Math.min(100, sub.percentage) : 0}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 2: MARK ATTENDANCE REGISTER                           */}
      {/* ========================================================= */}
      {activeTab === "mark" && (
        <div className="space-y-5">
          {/* Cohort & Session Filter Header */}
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
            <CardHeader className="p-4 border-b border-[#E2E8F0]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-sm font-bold text-[#1E293B]">Attendance Register Selection</CardTitle>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Select academic cohort, date, and instructional session to view or mark attendance
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs text-[#64748B]">
                  <span className="w-2 h-2 rounded-full bg-[#16A34A]" />
                  <span>
                    Marking Officer: <strong>{markedBy}</strong>
                  </span>
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                {/* 1. Academic Year */}
                <div>
                  <label htmlFor="att-mark-ay" className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                    Academic Year
                  </label>
                  <select
                    id="att-mark-ay"
                    value={effectiveMarkAYId}
                    onChange={(e) => {
                      setMarkAYId(e.target.value);
                      setRegisterPage(1);
                    }}
                    className="w-full h-9 text-xs font-medium border border-[#CBD5E1] rounded-lg px-2.5 bg-white text-[#1E293B]"
                  >
                    {hydratedAYs.map((ay) => (
                      <option key={ay.id} value={ay.id}>
                        AY {ay.name} {ay.isActive ? "(Active)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 2. Course */}
                <div>
                  <label htmlFor="att-mark-course" className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                    Course / Degree
                  </label>
                  <select
                    id="att-mark-course"
                    value={effectiveMarkCourseId}
                    onChange={(e) => {
                      const nextCourse = e.target.value;
                      setMarkCourseId(nextCourse);
                      setMarkClassId("all");
                      setMarkSectionId("all");
                      setRegisterPage(1);
                    }}
                    className="w-full h-9 text-xs font-medium border border-[#CBD5E1] rounded-lg px-2.5 bg-white text-[#1E293B]"
                  >
                    <option value="all">All Courses</option>
                    {scopedCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} – {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 3. Class */}
                <div>
                  <label htmlFor="att-mark-class" className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                    Class &amp; Cohort
                  </label>
                  <select
                    id="att-mark-class"
                    value={effectiveMarkClassId}
                    onChange={(e) => {
                      const nextClass = e.target.value;
                      setMarkClassId(nextClass);
                      setMarkSectionId("all");
                      setRegisterPage(1);
                    }}
                    className="w-full h-9 text-xs font-medium border border-[#CBD5E1] rounded-lg px-2.5 bg-white text-[#1E293B]"
                  >
                    <option value="all">All Classes</option>
                    {availableClassesForMark.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 4. Section */}
                <div>
                  <label htmlFor="att-mark-section" className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                    Section
                  </label>
                  <select
                    id="att-mark-section"
                    value={effectiveMarkSectionId}
                    onChange={(e) => {
                      setMarkSectionId(e.target.value);
                      setRegisterPage(1);
                    }}
                    disabled={effectiveMarkClassId === "all" || availableSectionsForMark.length === 0}
                    className="w-full h-9 text-xs font-medium border border-[#CBD5E1] rounded-lg px-2.5 bg-white text-[#1E293B] disabled:opacity-60"
                  >
                    <option value="all">All Sections</option>
                    {availableSectionsForMark.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}{s.roomNumber ? ` (${s.roomNumber})` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 5. Date */}
                <div>
                  <label htmlFor="att-mark-date" className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                    Date (IST)
                  </label>
                  <input
                    id="att-mark-date"
                    type="date"
                    value={effectiveMarkDate}
                    onChange={(e) => {
                      setMarkDateOverride(e.target.value || todayIst);
                      setRegisterPage(1);
                    }}
                    className="w-full h-9 text-xs font-medium border border-[#CBD5E1] rounded-lg px-2.5 bg-white text-[#1E293B]"
                  />
                </div>

                {/* 6. Session */}
                <div>
                  <label htmlFor="att-mark-session" className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                    Period / Session
                  </label>
                  <select
                    id="att-mark-session"
                    value={markSession}
                    onChange={(e) => setMarkSession(e.target.value)}
                    className="w-full h-9 text-xs font-medium border border-[#CBD5E1] rounded-lg px-2.5 bg-white text-[#1E293B]"
                  >
                    {SESSIONS_LIST.map((sess) => (
                      <option key={sess} value={sess}>
                        {sess}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Search + Status Filter + Active Filter Bar */}
              <div className="pt-3 border-t border-[#F1F5F9] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative w-56">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#94A3B8]" />
                    <input
                      type="text"
                      placeholder="Search student or roll no..."
                      value={registerSearch}
                      onChange={(e) => {
                        setRegisterSearch(e.target.value);
                        setRegisterPage(1);
                      }}
                      className="w-full h-8 text-xs pl-8 pr-2.5 border border-[#CBD5E1] rounded-lg bg-[#F8FAFC] text-[#1E293B]"
                    />
                  </div>

                  <select
                    aria-label="Filter register status"
                    value={registerStatusFilter}
                    onChange={(e) => {
                      setRegisterStatusFilter(e.target.value as RegisterStatusFilter);
                      setRegisterPage(1);
                    }}
                    className="h-8 text-xs font-medium border border-[#CBD5E1] rounded-lg px-2.5 bg-[#F8FAFC] text-[#1E293B]"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="Present">Present Only</option>
                    <option value="Absent">Absent Only</option>
                    <option value="Late">Late Arrivals</option>
                    <option value="On Leave">On Leave</option>
                  </select>

                  {(registerStatusFilter !== "ALL" || registerSearch || effectiveMarkClassId !== "all" || effectiveMarkCourseId !== "all") && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleClearRegisterFilters}
                      className="h-8 px-2.5 text-xs font-semibold text-[#123B5A]"
                    >
                      Clear Filter
                    </Button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={existingRecordsForSession.length > 0 ? "teal" : "navy"} size="md">
                    {existingRecordsForSession.length > 0
                      ? `${existingRecordsForSession.length} Recorded on ${effectiveMarkDate}`
                      : `Showing ${displayedRegisterStudents.length} of ${enrolledStudentsForMark.length} Enrolled`}
                  </Badge>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleMarkAll("Present")}
                    disabled={displayedRegisterStudents.length === 0}
                    className="h-8 px-2.5 text-xs"
                    leftIcon={<CheckCheck className="w-3.5 h-3.5 text-[#16A34A]" />}
                  >
                    Mark All Present
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleMarkAll("Absent")}
                    disabled={displayedRegisterStudents.length === 0}
                    className="h-8 px-2.5 text-xs"
                    leftIcon={<XCircle className="w-3.5 h-3.5 text-[#DC2626]" />}
                  >
                    Mark All Absent
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Active Status Filter Notice */}
          {registerStatusFilter !== "ALL" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-900">
              <span>
                Showing enrolled students with status <strong>{registerStatusFilter}</strong> on{" "}
                <strong>{effectiveMarkDate}</strong> ({displayedRegisterStudents.length} matching).
              </span>
              <button
                type="button"
                onClick={handleClearRegisterFilters}
                className="font-semibold underline cursor-pointer"
              >
                Show all enrolled students
              </button>
            </div>
          )}

          {/* Student Roster Table */}
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
            <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-3">
              <div>
                <CardTitle className="text-sm font-bold text-[#1E293B]">Attendance Register Roster</CardTitle>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Record individual presence, absence, late arrivals, or authorized leaves
                </p>
              </div>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handleSaveAttendance}
                disabled={enrolledStudentsForMark.length === 0}
                className="h-9 px-3.5 text-xs"
                leftIcon={<Save className="w-3.5 h-3.5" />}
              >
                Save Attendance Register
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {paginatedRegisterStudents.length === 0 ? (
                <div className="p-10 text-center text-[#64748B]">
                  <Users className="w-8 h-8 mx-auto text-[#CBD5E1] mb-2" />
                  <p className="text-sm font-semibold">
                    {registerStatusFilter !== "ALL"
                      ? `No students currently marked as "${registerStatusFilter}" for ${effectiveMarkDate}.`
                      : "No active students match the selected cohort filters."}
                  </p>
                  {registerStatusFilter !== "ALL" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleClearRegisterFilters}
                      className="mt-3 h-8 text-xs"
                    >
                      Clear Status Filter
                    </Button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFC] text-[#475569] uppercase font-bold text-[11px] border-b border-[#E2E8F0]">
                      <tr>
                        <th className="py-3 px-4">Student ID &amp; Roll No</th>
                        <th className="py-3 px-4">Student Name</th>
                        <th className="py-3 px-4">Attendance Status</th>
                        <th className="py-3 px-4">Remarks / Note</th>
                        <th className="py-3 px-4 text-right">Profile</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {paginatedRegisterStudents.map((s) => {
                        const currentStatus = getEffectiveStatus(s.id, s.rollNumber);
                        const currentRemarks = getEffectiveRemarks(s.id, s.rollNumber);
                        return (
                          <tr key={s.id} className="hover:bg-[#F8FAFC] transition-colors">
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span className="font-extrabold text-[#123B5A] block">{s.rollNumber}</span>
                              <span className="text-[10px] text-[#64748B]">{s.studentId}</span>
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-full bg-[#123B5A]/10 text-[#123B5A] flex items-center justify-center font-bold text-xs shrink-0">
                                  {(s.firstName?.[0] || "S")}
                                  {(s.lastName?.[0] || "")}
                                </div>
                                <div>
                                  <span className="font-bold text-[#1E293B] block">{s.fullName}</span>
                                  <span className="text-[10px] text-[#64748B]">{s.className} · {s.sectionName || "Section A"}</span>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {(["Present", "Absent", "Late", "On Leave"] as AttendanceStatus[]).map((st) => {
                                  const activeStyle =
                                    st === "Present"
                                      ? "bg-[#16A34A] text-white"
                                      : st === "Absent"
                                        ? "bg-[#DC2626] text-white"
                                        : st === "Late"
                                          ? "bg-[#D97706] text-white"
                                          : "bg-[#0284C7] text-white";
                                  return (
                                    <button
                                      key={st}
                                      type="button"
                                      onClick={() => handleSetStudentStatus(s.id, st)}
                                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                                        currentStatus === st
                                          ? `${activeStyle} shadow-xs`
                                          : "bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
                                      }`}
                                    >
                                      {currentStatus === st && <Check className="w-3 h-3" />}
                                      <span>{st}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <input
                                type="text"
                                placeholder="Optional remark..."
                                value={currentRemarks}
                                onChange={(e) => handleSetStudentRemarks(s.id, e.target.value)}
                                className="w-full min-w-[160px] text-xs border border-[#CBD5E1] rounded-lg px-2.5 py-1.5 bg-white text-[#1E293B] focus:border-[#123B5A] focus:outline-none"
                              />
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <Link
                                href={`/admin/students?search=${encodeURIComponent(s.rollNumber || s.studentId || s.fullName)}`}
                                className="inline-flex h-7 items-center justify-center rounded-[6px] border border-[#E2E8F0] bg-white px-2 text-xs font-semibold text-[#123B5A] hover:bg-slate-50"
                              >
                                Profile
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="p-4 bg-[#F8FAFC] border-t border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs text-[#64748B]">
                  <span>
                    Page {safeRegisterPage} of {registerTotalPages} · {displayedRegisterStudents.length} students
                  </span>
                  {registerTotalPages > 1 && (
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safeRegisterPage <= 1}
                        onClick={() => setRegisterPage((p) => Math.max(1, p - 1))}
                        className="h-7 px-2 text-xs"
                      >
                        Prev
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safeRegisterPage >= registerTotalPages}
                        onClick={() => setRegisterPage((p) => Math.min(registerTotalPages, p + 1))}
                        className="h-7 px-2 text-xs"
                      >
                        Next
                      </Button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setOverrideStatuses({})}
                    className="h-8 text-xs"
                    leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                  >
                    Reset Roster
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={handleSaveAttendance}
                    disabled={enrolledStudentsForMark.length === 0}
                    className="h-8 text-xs"
                    leftIcon={<Save className="w-3.5 h-3.5" />}
                  >
                    Save Attendance Register
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 3: ATTENDANCE HISTORY & LOGS                          */}
      {/* ========================================================= */}
      {activeTab === "history" && (
        <div className="space-y-5">
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
            <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold text-[#1E293B]">Attendance Register History</CardTitle>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Search and inspect recorded attendance logs across dates and cohorts
                </p>
              </div>
              <Badge variant="teal" size="sm">
                {filteredHistoryRecords.length} Records Found
              </Badge>
            </CardHeader>
            <CardContent className="p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label htmlFor="att-hist-search" className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                    Search Student / Roll No
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#94A3B8]" />
                    <input
                      id="att-hist-search"
                      type="text"
                      placeholder="Name, roll no, date..."
                      value={historySearch}
                      onChange={(e) => {
                        setHistorySearch(e.target.value);
                        setHistoryPage(1);
                      }}
                      className="w-full h-9 text-xs pl-8 pr-3 border border-[#CBD5E1] rounded-lg bg-white text-[#1E293B]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="att-hist-class" className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                    Filter Cohort
                  </label>
                  <select
                    id="att-hist-class"
                    value={historyFilterClass}
                    onChange={(e) => {
                      setHistoryFilterClass(e.target.value);
                      setHistoryPage(1);
                    }}
                    className="w-full h-9 text-xs border border-[#CBD5E1] rounded-lg px-2.5 bg-white text-[#1E293B]"
                  >
                    <option value="all">All Classes</option>
                    {scopedClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="att-hist-status" className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                    Status
                  </label>
                  <select
                    id="att-hist-status"
                    value={historyFilterStatus}
                    onChange={(e) => {
                      setHistoryFilterStatus(e.target.value);
                      setHistoryPage(1);
                    }}
                    className="w-full h-9 text-xs border border-[#CBD5E1] rounded-lg px-2.5 bg-white text-[#1E293B]"
                  >
                    <option value="all">All Statuses</option>
                    <option value="Present">Present Only</option>
                    <option value="Absent">Absent Only</option>
                    <option value="Late">Late Arrivals</option>
                    <option value="On Leave">Authorized Leave</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="att-hist-from" className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                    From Date
                  </label>
                  <input
                    id="att-hist-from"
                    type="date"
                    value={historyStartDate}
                    onChange={(e) => {
                      setHistoryStartDate(e.target.value);
                      setHistoryPage(1);
                    }}
                    className="w-full h-9 text-xs border border-[#CBD5E1] rounded-lg px-2.5 bg-white text-[#1E293B]"
                  />
                </div>

                <div>
                  <label htmlFor="att-hist-to" className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                    To Date
                  </label>
                  <input
                    id="att-hist-to"
                    type="date"
                    value={historyEndDate}
                    onChange={(e) => {
                      setHistoryEndDate(e.target.value);
                      setHistoryPage(1);
                    }}
                    className="w-full h-9 text-xs border border-[#CBD5E1] rounded-lg px-2.5 bg-white text-[#1E293B]"
                  />
                </div>
              </div>
              {(historyFilterClass !== "all" || historyFilterStatus !== "all" || historyStartDate || historyEndDate || historySearch) && (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setHistoryFilterClass("all");
                      setHistoryFilterStatus("all");
                      setHistoryStartDate("");
                      setHistoryEndDate("");
                      setHistorySearch("");
                      setHistoryPage(1);
                    }}
                    className="h-7 px-2.5 text-xs font-semibold"
                  >
                    Clear History Filters
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-[#475569] uppercase font-bold text-[11px] border-b border-[#E2E8F0]">
                    <tr>
                      <th className="py-3 px-4">Date &amp; Session</th>
                      <th className="py-3 px-4">Student &amp; Roll No</th>
                      <th className="py-3 px-4">Class &amp; Section</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Recorded By / Remarks</th>
                      <th className="py-3 px-4 text-right">Auditable Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {loadingLive ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-[#64748B]">
                          <div className="flex items-center justify-center gap-2">
                            <Clock className="w-4 h-4 animate-spin text-[#123B5A]" />
                            <span>Loading live institutional attendance records...</span>
                          </div>
                        </td>
                      </tr>
                    ) : paginatedHistoryRecords.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-[#64748B]">
                          No attendance records matched the specified filter criteria.
                        </td>
                      </tr>
                    ) : (
                      paginatedHistoryRecords.map((r) => (
                        <tr key={r.id} className="hover:bg-[#F8FAFC] transition-colors">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className="font-bold text-[#1E293B] block">{r.date}</span>
                            <span className="text-[10px] text-[#64748B]">{r.session}</span>
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-bold text-[#123B5A] block">{r.studentName}</span>
                            <span className="text-[10px] text-[#64748B]">Roll: {r.rollNumber}</span>
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-medium text-[#1E293B] block">{r.className || "Class Cohort"}</span>
                            <span className="text-[10px] text-[#64748B]">{r.sectionName || "Section A"}</span>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <Badge
                              variant={
                                r.status === "Present"
                                  ? "teal"
                                  : r.status === "Absent"
                                    ? "error"
                                    : r.status === "Late"
                                      ? "warning"
                                      : "navy"
                              }
                              size="sm"
                            >
                              {r.status}
                            </Badge>
                            {r.isCorrected && (
                              <span className="text-[9px] bg-[#EFF6FF] text-[#123B5A] border border-[#BFDBFE] px-1.5 py-0.5 rounded ml-1 font-semibold">
                                Corrected
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span className="text-[#1E293B] block">{r.remarks || "—"}</span>
                            <span className="text-[10px] text-[#64748B]">By {r.markedBy}</span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => openCorrectionModal(r)}
                              className="h-7 px-2.5 text-xs"
                              leftIcon={<RotateCcw className="w-3 h-3 text-[#F5A000]" />}
                            >
                              Correct Record
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {filteredHistoryRecords.length > PAGE_SIZE && (
                <div className="px-4 py-3 border-t border-[#E2E8F0] flex items-center justify-between text-xs text-[#64748B]">
                  <span>
                    Page {safeHistoryPage} of {historyTotalPages} · {filteredHistoryRecords.length} records
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={safeHistoryPage <= 1}
                      onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                      className="h-7 px-2.5 text-xs"
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={safeHistoryPage >= historyTotalPages}
                      onClick={() => setHistoryPage((p) => Math.min(historyTotalPages, p + 1))}
                      className="h-7 px-2.5 text-xs"
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 4: ATTENDANCE REPORTS & METRICS                       */}
      {/* ========================================================= */}
      {activeTab === "reports" && (
        <div className="space-y-5">
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
            <CardHeader className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E8F0]">
              <div>
                <CardTitle className="text-sm font-bold text-[#1E293B]">Student Attendance Reports &amp; Compliance</CardTitle>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Aggregate attendance percentages and compliance status across evaluated sessions
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportCSV}
                className="h-9 px-3 text-xs font-semibold"
                leftIcon={<Download className="w-3.5 h-3.5 text-[#F5A000]" />}
              >
                Download CSV
              </Button>
            </CardHeader>

            <CardContent className="p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#94A3B8]" />
                  <input
                    type="text"
                    placeholder="Search student name, roll number..."
                    value={reportSearch}
                    onChange={(e) => {
                      setReportSearch(e.target.value);
                      setReportPage(1);
                    }}
                    className="w-full h-9 text-xs pl-8 pr-3 border border-[#CBD5E1] rounded-lg bg-white text-[#1E293B]"
                  />
                </div>

                <select
                  aria-label="Filter report class"
                  value={reportClassFilter}
                  onChange={(e) => {
                    setReportClassFilter(e.target.value);
                    setReportPage(1);
                  }}
                  className="w-full h-9 text-xs border border-[#CBD5E1] rounded-lg px-2.5 bg-white text-[#1E293B]"
                >
                  <option value="all">All Classes &amp; Cohorts</option>
                  {scopedClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter compliance status"
                  value={reportComplianceFilter}
                  onChange={(e) => {
                    setReportComplianceFilter(e.target.value as ReportComplianceFilter);
                    setReportPage(1);
                  }}
                  className="w-full h-9 text-xs border border-[#CBD5E1] rounded-lg px-2.5 bg-white text-[#1E293B]"
                >
                  <option value="ALL">All Compliance Statuses</option>
                  <option value="ELIGIBLE">Eligible (&gt;= {attendanceThreshold.warningPercentage}%)</option>
                  <option value="AT_RISK">At Risk ({attendanceThreshold.minimumPercentage}%–{attendanceThreshold.warningPercentage}%)</option>
                  <option value="DEFAULTER">Defaulter (&lt; {attendanceThreshold.minimumPercentage}%)</option>
                  <option value="PENDING">Pending (No Sessions)</option>
                </select>

                <div className="flex items-center justify-between lg:justify-end gap-2 text-xs text-[#64748B]">
                  <span className="flex items-center gap-1.5">
                    <Filter className="w-3.5 h-3.5 text-[#F5A000]" />
                    Showing {studentSummaries.length} Students
                  </span>
                  {(reportClassFilter !== "all" || reportSearch || reportComplianceFilter !== "ALL") && (
                    <button
                      type="button"
                      onClick={() => {
                        setReportClassFilter("all");
                        setReportSearch("");
                        setReportComplianceFilter("ALL");
                        setReportPage(1);
                      }}
                      className="text-[#123B5A] font-semibold underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8FAFC] text-[#475569] uppercase font-bold text-[11px] border-b border-[#E2E8F0]">
                    <tr>
                      <th className="py-3 px-4">Roll No</th>
                      <th className="py-3 px-4">Student Name</th>
                      <th className="py-3 px-4">Class &amp; Section</th>
                      <th className="py-3 px-4 text-center">Sessions</th>
                      <th className="py-3 px-4 text-center">Present</th>
                      <th className="py-3 px-4 text-center">Absent</th>
                      <th className="py-3 px-4 text-center">Late</th>
                      <th className="py-3 px-4 text-center">Leave</th>
                      <th className="py-3 px-4 text-right">Attendance Rate</th>
                      <th className="py-3 px-4 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {paginatedReportStudents.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-10 text-center text-[#64748B]">
                          No student attendance summaries match the current filter criteria.
                        </td>
                      </tr>
                    ) : (
                      paginatedReportStudents.map((s) => (
                        <tr key={s.studentId} className="hover:bg-[#F8FAFC] transition-colors">
                          <td className="py-3 px-4 font-mono font-bold text-[#123B5A] whitespace-nowrap">
                            {s.rollNumber}
                          </td>
                          <td className="py-3 px-4">
                            <span className="font-bold text-[#1E293B] block">{s.studentName}</span>
                            <span className="text-[10px] text-[#64748B]">{s.studentUniqueId}</span>
                          </td>
                          <td className="py-3 px-4">
                            <span className="text-[#1E293B] block">{s.className}</span>
                            <span className="text-[10px] text-[#64748B]">{s.sectionName || "Section A"}</span>
                          </td>
                          <td className="py-3 px-4 text-center font-bold text-[#1E293B] tabular-nums">{s.totalSessions}</td>
                          <td className="py-3 px-4 text-center font-bold text-[#16A34A] tabular-nums">{s.presentCount}</td>
                          <td className="py-3 px-4 text-center font-bold text-[#DC2626] tabular-nums">{s.absentCount}</td>
                          <td className="py-3 px-4 text-center font-bold text-[#D97706] tabular-nums">{s.lateCount}</td>
                          <td className="py-3 px-4 text-center font-bold text-[#0284C7] tabular-nums">{s.leaveCount}</td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="flex flex-col items-end">
                              <span className="font-black text-[#123B5A] text-sm tabular-nums">
                                {s.percentage !== null && s.percentage !== undefined ? `${s.percentage}%` : "N/A"}
                              </span>
                              <div className="w-16 bg-[#E2E8F0] h-1.5 rounded-full overflow-hidden mt-1">
                                <div
                                  className={`h-full rounded-full ${
                                    s.percentage === null
                                      ? "bg-slate-300"
                                      : s.isBelowThreshold
                                        ? "bg-[#DC2626]"
                                        : s.isWarning
                                          ? "bg-[#F59E0B]"
                                          : "bg-[#16A34A]"
                                  }`}
                                  style={{ width: `${s.percentage !== null ? Math.min(100, s.percentage) : 0}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-center whitespace-nowrap">
                            {s.percentage === null ? (
                              <Badge variant="neutral" size="sm">Pending</Badge>
                            ) : s.isBelowThreshold ? (
                              <Badge variant="error" size="sm">Defaulter</Badge>
                            ) : s.isWarning ? (
                              <Badge variant="warning" size="sm">At Risk</Badge>
                            ) : (
                              <Badge variant="teal" size="sm">Eligible</Badge>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {studentSummaries.length > PAGE_SIZE && (
                <div className="flex items-center justify-between text-xs text-[#64748B]">
                  <span>
                    Page {safeReportPage} of {reportTotalPages} · {studentSummaries.length} students
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={safeReportPage <= 1}
                      onClick={() => setReportPage((p) => Math.max(1, p - 1))}
                      className="h-7 px-2.5 text-xs"
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={safeReportPage >= reportTotalPages}
                      onClick={() => setReportPage((p) => Math.min(reportTotalPages, p + 1))}
                      className="h-7 px-2.5 text-xs"
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 5: LOW ATTENDANCE ALERTS & CONFIGURATION              */}
      {/* ========================================================= */}
      {activeTab === "alerts" && (
        <div className="space-y-5">
          {/* Threshold Configuration Card */}
          <Card className="border-[#E2E8F0] border-l-4 border-l-[#F5A000] shadow-xs rounded-xl bg-white">
            <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-[#F5A000]" />
                  Institutional Minimum Attendance Threshold
                </CardTitle>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Configure the mandatory minimum attendance percentage for examination eligibility
                </p>
              </div>
              {thresholdSavedNotice && (
                <Badge variant="teal" size="md">
                  Threshold Settings Saved
                </Badge>
              )}
            </CardHeader>
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 bg-[#F8FAFC] p-4 rounded-xl border border-[#E2E8F0]">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[#1E293B]">
                    Minimum Attendance Required:{" "}
                    <span className="text-[#F5A000] text-sm">{customMinThreshold}%</span>
                  </label>
                  <p className="text-[11px] text-[#64748B]">
                    Standard institutional compliance policy sets a {attendanceThreshold.minimumPercentage}% minimum ({attendanceThreshold.warningPercentage}% watch threshold).
                  </p>
                </div>

                <div className="flex items-center gap-3 sm:ml-auto">
                  <input
                    type="range"
                    min="50"
                    max="90"
                    step="1"
                    value={customMinThreshold}
                    onChange={(e) => setCustomMinThreshold(Number(e.target.value))}
                    className="w-40 sm:w-48 accent-[#F5A000]"
                  />
                  <span className="text-sm font-extrabold text-[#123B5A] w-12 text-center">
                    {customMinThreshold}%
                  </span>
                  <Button type="button" variant="primary" size="sm" onClick={handleSaveThreshold} className="h-8 text-xs">
                    Save Threshold
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[#64748B] font-semibold">Show Cohort:</span>
                {(
                  [
                    { id: "ALL", label: `All Flagged (${defaulterStudents.length + warningStudents.length})` },
                    { id: "DEFAULTER", label: `Defaulters (${defaulterStudents.length})` },
                    { id: "AT_RISK", label: `At Risk (${warningStudents.length})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setAlertSeverityFilter(item.id)}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                      alertSeverityFilter === item.id
                        ? "bg-[#123B5A] text-white"
                        : "bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          {(alertSeverityFilter === "ALL" || alertSeverityFilter === "DEFAULTER") && (
            <Card className="border-[#E2E8F0] border-t-4 border-t-[#DC2626] shadow-xs rounded-xl bg-white overflow-hidden">
              <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-bold flex items-center gap-2 text-[#991B1B]">
                    <AlertTriangle className="w-4 h-4 text-[#DC2626]" />
                    Defaulter Students Below Threshold ({defaulterStudents.length})
                  </CardTitle>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Students below {attendanceThreshold.minimumPercentage}% attendance
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    isLoading={alertSending}
                    onClick={handleBulkLowAttendanceAlerts}
                    className="h-8 text-xs"
                    leftIcon={<Send className="w-3.5 h-3.5" />}
                  >
                    Send All Parent Alerts
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleExportCSV}
                    className="h-8 text-xs"
                    leftIcon={<Download className="w-3.5 h-3.5 text-[#DC2626]" />}
                  >
                    Export List
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {defaulterStudents.length === 0 ? (
                  <div className="p-10 text-center text-[#16A34A]">
                    <CheckCircle2 className="w-8 h-8 mx-auto text-[#16A34A] mb-2" />
                    <p className="text-sm font-bold">No students are currently below {attendanceThreshold.minimumPercentage}% attendance.</p>
                    <p className="text-xs text-[#64748B] mt-1">
                      {evaluatedStudentCount === 0
                        ? "No evaluated attendance sessions exist for the current scope yet."
                        : `All ${evaluatedStudentCount} evaluated student(s) meet the minimum threshold.`}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#FEF2F2] text-[#991B1B] uppercase font-bold text-[11px] border-b border-[#FECACA]">
                        <tr>
                          <th className="py-3 px-4">Roll No</th>
                          <th className="py-3 px-4">Student Name</th>
                          <th className="py-3 px-4">Class &amp; Section</th>
                          <th className="py-3 px-4 text-center">Sessions Attended</th>
                          <th className="py-3 px-4 text-right">Attendance Rate</th>
                          <th className="py-3 px-4">Guardian Contact</th>
                          <th className="py-3 px-4 text-right">Intervention Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#FEE2E2]">
                        {defaulterStudents.map((s) => (
                          <tr key={s.studentId} className="hover:bg-[#FEF2F2]/50 transition-colors">
                            <td className="py-3 px-4 font-mono font-bold text-[#DC2626]">{s.rollNumber}</td>
                            <td className="py-3 px-4">
                              <span className="font-bold text-[#1E293B] block">{s.studentName}</span>
                              <span className="text-[10px] text-[#64748B]">{s.studentUniqueId}</span>
                            </td>
                            <td className="py-3 px-4">
                              <span className="text-[#1E293B] block">{s.className}</span>
                              <span className="text-[10px] text-[#64748B]">{s.sectionName || "Section A"}</span>
                            </td>
                            <td className="py-3 px-4 text-center font-bold text-[#1E293B]">
                              {s.presentCount + s.lateCount} / {s.totalSessions}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <span className="text-sm font-black text-[#DC2626] block">
                                {s.percentage !== null ? `${s.percentage}%` : "N/A"}
                              </span>
                              <span className="text-[10px] text-[#991B1B] font-semibold">
                                Shortfall: {s.percentage !== null ? (attendanceThreshold.minimumPercentage - s.percentage).toFixed(1) : "0.0"}%
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <span className="font-bold text-[#1E293B] block">{s.guardianName || "Guardian On Record"}</span>
                              <span className="text-[10px] text-[#64748B]">{s.guardianPhone || s.guardianEmail || "Not on file"}</span>
                            </td>
                            <td className="py-3 px-4 text-right">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 px-2.5 text-xs border-[#FECACA] hover:bg-[#FEE2E2] text-[#DC2626]"
                                onClick={() => setAlertTargetStudent(s)}
                                leftIcon={<Send className="w-3 h-3 text-[#DC2626]" />}
                              >
                                Prepare Notice
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {(alertSeverityFilter === "ALL" || alertSeverityFilter === "AT_RISK") && (
            <Card className="border-[#E2E8F0] border-t-4 border-t-[#F59E0B] shadow-xs rounded-xl bg-white overflow-hidden">
              <CardHeader className="p-4 border-b border-[#E2E8F0]">
                <CardTitle className="text-sm font-bold text-[#D97706] flex items-center gap-2">
                  <Clock className="w-4 h-4" />
                  At-Risk Students ({attendanceThreshold.minimumPercentage}% to {attendanceThreshold.warningPercentage}%)
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {warningStudents.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#64748B]">
                    No students currently in the {attendanceThreshold.minimumPercentage}%–{attendanceThreshold.warningPercentage}% watch band.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#FFFBEB] text-[#92400E] uppercase font-bold text-[11px] border-b border-[#FDE68A]">
                        <tr>
                          <th className="py-2.5 px-4">Roll No</th>
                          <th className="py-2.5 px-4">Student Name</th>
                          <th className="py-2.5 px-4">Class</th>
                          <th className="py-2.5 px-4 text-right">Attendance %</th>
                          <th className="py-2.5 px-4 text-right">Advisory Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#FEF3C7]">
                        {warningStudents.map((s) => (
                          <tr key={s.studentId} className="hover:bg-[#FFFBEB]/50 transition-colors">
                            <td className="py-2.5 px-4 font-mono font-bold text-[#D97706]">{s.rollNumber}</td>
                            <td className="py-2.5 px-4 font-bold text-[#1E293B]">{s.studentName}</td>
                            <td className="py-2.5 px-4 text-[#64748B]">{s.className}</td>
                            <td className="py-2.5 px-4 text-right font-black text-[#D97706]">{s.percentage}%</td>
                            <td className="py-2.5 px-4 text-right">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                onClick={() => setAlertTargetStudent(s)}
                              >
                                Prepare Advisory
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 6: CORRECTION AUDIT TRAIL LOG                         */}
      {/* ========================================================= */}
      {activeTab === "audits" && (
        <div className="space-y-5">
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
            <CardHeader className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2E8F0]">
              <div>
                <CardTitle className="text-sm font-bold flex items-center gap-2 text-[#1E293B]">
                  <History className="w-4 h-4 text-[#F5A000]" />
                  Attendance Correction Audit Trail
                </CardTitle>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Historical log of authorized attendance adjustments and compliance justifications
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void fetchAttendanceAudits()}
                  disabled={loadingAudits}
                  leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loadingAudits ? "animate-spin" : ""}`} />}
                >
                  Refresh
                </Button>
                <Badge variant="navy" size="md">
                  {auditTotal} Audit {auditTotal === 1 ? "Entry" : "Entries"}
                </Badge>
              </div>
            </CardHeader>

            {/* Filter Controls */}
            <div className="p-4 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[200px]">
                <label className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                  Search Student, Roll No, Reason or Admin
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={auditSearch}
                    onChange={(e) => {
                      setAuditSearch(e.target.value);
                    }}
                    placeholder="Filter by student, roll number, reason..."
                    className="w-full text-xs pl-8 pr-3 py-2 border border-[#CBD5E1] rounded-lg bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                  Corrected From
                </label>
                <input
                  type="date"
                  value={auditStartDate}
                  onChange={(e) => {
                    setAuditStartDate(e.target.value);
                    setAuditPage(1);
                  }}
                  className="text-xs px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-[#475569] uppercase tracking-wider block mb-1">
                  Corrected To
                </label>
                <input
                  type="date"
                  value={auditEndDate}
                  onChange={(e) => {
                    setAuditEndDate(e.target.value);
                    setAuditPage(1);
                  }}
                  className="text-xs px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                />
              </div>
              {(auditSearch || auditStartDate || auditEndDate) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setAuditSearch("");
                    setDebouncedAuditSearch("");
                    setAuditStartDate("");
                    setAuditEndDate("");
                    setAuditPage(1);
                  }}
                >
                  Clear Filters
                </Button>
              )}
            </div>

            <CardContent className="p-0">
              {auditError ? (
                <div className="p-8 text-center">
                  <AlertTriangle className="w-8 h-8 mx-auto text-[#DC2626] mb-2" />
                  <p className="text-sm font-semibold text-[#991B1B]">{auditError}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    onClick={() => void fetchAttendanceAudits()}
                  >
                    Retry
                  </Button>
                </div>
              ) : loadingAudits ? (
                <div className="p-10 text-center text-[#64748B]">
                  <RefreshCw className="w-6 h-6 mx-auto animate-spin text-[#123B5A] mb-2" />
                  <p className="text-xs font-medium">Loading attendance correction audit trail...</p>
                </div>
              ) : auditRecords.length === 0 ? (
                <div className="p-10 text-center text-[#64748B]">
                  <CheckCircle2 className="w-8 h-8 mx-auto text-[#CBD5E1] mb-2" />
                  <p className="text-sm font-semibold">No attendance corrections on record.</p>
                  <p className="text-xs mt-1">
                    {auditSearch || auditStartDate || auditEndDate
                      ? "No correction audit entries match your active filters."
                      : "All registers currently reflect original marking data."}
                  </p>
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAFC] text-[#475569] uppercase font-bold text-[11px] border-b border-[#E2E8F0]">
                        <tr>
                          <th className="py-3 px-4">Audit Timestamp</th>
                          <th className="py-3 px-4">Student &amp; Roll No</th>
                          <th className="py-3 px-4">Date, Subject &amp; Period</th>
                          <th className="py-3 px-4">Status Transition</th>
                          <th className="py-3 px-4">Institutional Reason</th>
                          <th className="py-3 px-4">Authorized By</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        {auditRecords.map((a) => (
                          <tr key={a.id} className="hover:bg-[#F8FAFC] transition-colors">
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span className="font-bold text-[#1E293B] block">
                                {new Date(a.correctedAt).toLocaleDateString("en-IN", {
                                  year: "numeric",
                                  month: "short",
                                  day: "numeric",
                                })}
                              </span>
                              <span className="text-[10px] text-[#64748B]">
                                {new Date(a.correctedAt).toLocaleTimeString("en-IN", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <span className="font-bold text-[#123B5A] block">{a.studentName}</span>
                              <span className="text-[10px] text-[#64748B]">Roll: {a.rollNumber}</span>
                            </td>
                            <td className="py-3 px-4">
                              <span className="font-medium text-[#1E293B] block">
                                {a.attendanceDate || "—"}
                              </span>
                              <span className="text-[10px] text-[#64748B]">
                                {a.subjectCode || a.subjectName
                                  ? `${a.subjectCode ? `${a.subjectCode} ` : ""}${a.subjectName}`.trim()
                                  : "Session"}
                                {a.periodNumber !== null ? ` · Period ${a.periodNumber}` : ""}
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-1.5 font-bold">
                                <span className="text-[#DC2626] line-through">
                                  {formatAuditStatusLabel(a.previousStatus)}
                                </span>
                                <span className="text-[#64748B]">-&gt;</span>
                                <span className="text-[#16A34A]">
                                  {formatAuditStatusLabel(a.updatedStatus)}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-4 max-w-xs">
                              <p className="text-[#1E293B] font-medium leading-relaxed">
                                {a.reason || "—"}
                              </p>
                            </td>
                            <td className="py-3 px-4">
                              <span className="font-semibold text-[#123B5A] block">{a.correctedBy}</span>
                              <span className="text-[10px] text-[#14B8A6] font-bold">
                                Verified Audit Record
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {auditTotalPages > 1 && (
                    <div className="px-4 py-3 border-t border-[#E2E8F0] flex items-center justify-between text-xs text-[#64748B]">
                      <span>
                        Page {auditPage} of {auditTotalPages} · {auditTotal} records
                      </span>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={auditPage <= 1 || loadingAudits}
                          onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                        >
                          Previous
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={auditPage >= auditTotalPages || loadingAudits}
                          onClick={() => setAuditPage((p) => Math.min(auditTotalPages, p + 1))}
                        >
                          Next
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {isSchool && activeTab === "faculty" && <FacultyAttendancePanel />}

      {/* MODAL: CORRECTION AUDIT MODAL */}
      {correctionTarget && (
        <Modal
          isOpen={true}
          onClose={() => setCorrectionTarget(null)}
          title="Attendance Record Correction"
          maxWidth="md"
        >
          <div className="space-y-4">
            <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-[#64748B]">Student:</span>
                <span className="font-bold text-[#1E293B]">
                  {correctionTarget.studentName} ({correctionTarget.rollNumber})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Class Cohort:</span>
                <span className="font-medium text-[#1E293B]">
                  {correctionTarget.className || "Class"} – {correctionTarget.sectionName || "Section A"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Session Date:</span>
                <span className="font-medium text-[#1E293B]">
                  {correctionTarget.date} ({correctionTarget.session})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64748B]">Current Status:</span>
                <Badge
                  variant={
                    correctionTarget.status === "Present"
                      ? "teal"
                      : correctionTarget.status === "Absent"
                        ? "error"
                        : "warning"
                  }
                  size="sm"
                >
                  {correctionTarget.status}
                </Badge>
              </div>
            </div>

            {correctionError && (
              <Alert variant="error" title="Validation Error">
                {correctionError}
              </Alert>
            )}

            <div>
              <label className="text-xs font-bold text-[#475569] uppercase tracking-wider block mb-1.5">
                New Corrected Status <span className="text-[#DC2626]">*</span>
              </label>
              <div className="grid grid-cols-4 gap-2">
                {(["Present", "Absent", "Late", "On Leave"] as AttendanceStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setCorrectionNewStatus(st)}
                    className={`p-2 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                      correctionNewStatus === st
                        ? "bg-[#F5A000] text-white border-[#F5A000] shadow-xs"
                        : "bg-white text-[#475569] border-[#CBD5E1] hover:bg-[#F1F5F9]"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-[#475569] uppercase tracking-wider block mb-1.5">
                Correction Justification &amp; Reason <span className="text-[#DC2626]">*</span>
              </label>
              <textarea
                rows={3}
                placeholder="State the verifiable reason (e.g., medical slip submitted to HOD office)..."
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                className="w-full text-xs border border-[#CBD5E1] rounded-lg p-2.5 bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#475569] uppercase tracking-wider block mb-1.5">
                Authorizing Administrator
              </label>
              <div className="w-full text-xs border border-[#E2E8F0] rounded-lg p-2 bg-[#F8FAFC] text-[#334155] font-semibold">
                {authenticatedAdminName}
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#E2E8F0]">
              <Button type="button" variant="outline" size="sm" onClick={() => setCorrectionTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void handleApplyCorrection()}
                disabled={isApplyingCorrection}
                leftIcon={<Save className="w-4 h-4" />}
              >
                {isApplyingCorrection ? "Saving to Database..." : "Apply & Record Audit"}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL: GUARDIAN ALERT DISPATCH PREVIEW */}
      {alertTargetStudent && (
        <Modal
          isOpen={true}
          onClose={() => setAlertTargetStudent(null)}
          title="Low Attendance Guardian Notice"
          maxWidth="md"
        >
          <div className="space-y-4">
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-[#991B1B] font-semibold">Student:</span>
                <span className="font-bold text-[#1E293B]">
                  {alertTargetStudent.studentName} ({alertTargetStudent.rollNumber})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#991B1B] font-semibold">Attendance Rate:</span>
                <span className="font-black text-[#DC2626]">
                  {alertTargetStudent.percentage}% (Threshold: {attendanceThreshold.minimumPercentage}%)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#991B1B] font-semibold">Primary Guardian:</span>
                <span className="font-bold text-[#1E293B]">
                  {alertTargetStudent.guardianName || "Guardian On Record"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#991B1B] font-semibold">Contact Details:</span>
                <span className="text-[#1E293B]">
                  {alertTargetStudent.guardianPhone || alertTargetStudent.guardianEmail || "Not on file"}
                </span>
              </div>
            </div>

            {alertSuccessMessage && (
              <Alert variant="success" title="Notice Prepared">
                {alertSuccessMessage}
              </Alert>
            )}

            <div>
              <label className="text-xs font-bold text-[#475569] uppercase tracking-wider block mb-1.5">
                Notification Channel
              </label>
              <div className="grid grid-cols-3 gap-2 text-xs">
                {(["sms", "email", "both"] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setAlertChannel(ch)}
                    className={`p-2.5 rounded-lg font-bold border transition-all cursor-pointer uppercase ${
                      alertChannel === ch
                        ? "bg-[#123B5A] text-white border-[#123B5A] shadow-xs"
                        : "bg-white text-[#475569] border-[#CBD5E1] hover:bg-[#F1F5F9]"
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#64748B]">
              <p className="font-bold text-[#1E293B] mb-1">Standard Institutional Notice Text:</p>
              <p className="italic">
                &ldquo;Dear Guardian, this is an official institutional advisory. Your ward {alertTargetStudent.studentName} has recorded {alertTargetStudent.percentage}% attendance, which is below the mandatory {attendanceThreshold.minimumPercentage}% institutional threshold. Please contact the department mentor.&rdquo;
              </p>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#E2E8F0]">
              <Button type="button" variant="outline" size="sm" onClick={() => setAlertTargetStudent(null)}>
                Close
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handleDispatchGuardianAlert}
                leftIcon={<Send className="w-4 h-4" />}
              >
                Prepare Notice
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
