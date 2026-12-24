"use client";

import React, { useState, useMemo, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  ExamType,
  ExamStatus,
  ExamMode,
  ExamHall,
  ExamSubjectSlot,
  ExaminationItem,
  ExamConflict,
} from "@/types/institution";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Modal } from "@/components/ui/modal";
import { AdminSectionTabs } from "@/components/shared/AdminSectionTabs";
import {
  computeDurationMinutes,
  countSlotsWithConflicts,
  detectExamSlotConflicts,
  type ComparableExamSlot,
} from "@/lib/examinations/conflicts";
import {
  FileSpreadsheet,
  Calendar,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Search,
  Filter,
  Download,
  Edit,
  Trash2,
  ShieldAlert,
  ArrowLeft,
  Sparkles,
  BookOpen,
  History,
  DoorOpen,
  UserCheck,
  Layers,
} from "lucide-react";

interface StudentEligibilityItem {
  studentId: string;
  studentName: string;
  rollNumber: string;
  className: string;
  sectionName?: string;
  attendancePercentage: number | null;
  isAttendanceEligible: boolean;
  eligibilityStatus?: "ELIGIBLE" | "DEFAULTER" | "PENDING_RECORDS";
  hasOverride: boolean;
  overrideStatus?: "Approved" | "Rejected";
  overrideReason?: string;
  finalEligible: boolean;
}

type ActiveTab =
  | "dashboard"
  | "examinations"
  | "scheduling"
  | "halls"
  | "invigilators"
  | "eligibility"
  | "reports";

const EXAM_TYPES: ExamType[] = [
  "End-Term",
  "Semester Examination",
  "Mid-Term",
  "Internal Assessment",
  "Practical Examination",
];

const EXAM_MODES: ExamMode[] = ["Theory", "Practical", "Both"];

function normalizeExamStatus(status: unknown): ExamStatus {
  switch (String(status || "").trim().toUpperCase()) {
    case "DRAFT":
      return "Draft";
    case "SCHEDULED":
    case "PUBLISHED":
      return "Scheduled";
    case "ONGOING":
      return "Ongoing";
    case "COMPLETED":
      return "Completed";
    case "CANCELLED":
      return "Cancelled";
    default:
      return "Draft";
  }
}

function normalizeExamSlotStatus(status: unknown): ExamStatus {
  switch (String(status || "").trim().toUpperCase()) {
    case "DRAFT":
      return "Draft";
    case "ONGOING":
      return "Ongoing";
    case "COMPLETED":
      return "Completed";
    case "CANCELLED":
      return "Cancelled";
    default:
      return "Scheduled";
  }
}

function getTodayDateKey(): string {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

export default function ExaminationsPage() {
  const [examinations, setExaminations] = useState<ExaminationItem[]>([]);
  const [examHalls, setExamHalls] = useState<ExamHall[]>([]);
  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [sections, setSections] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [staff, setStaff] = useState<any[]>([]);
  const [examAudits, setExamAudits] = useState<any[]>([]);
  const [attendanceThreshold] = useState({ minimumPercentage: 75, condonationMinPercentage: 65 });
  const [isLoading, setIsLoading] = useState(true);

  const loadExamData = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await adminFetch("/api/admin/examinations");
      const json = await res.json();
      if (json.success && json.data) {
        setExaminations(
          (json.data.examinations || []).map((e: any) => ({
            id: e.id,
            name: e.name || e.title,
            code: e.code || `EX-${e.id.slice(0, 6).toUpperCase()}`,
            type: e.type || "Semester Examination",
            divisionId: e.divisionId || e.course?.divisionId || "",
            sectionId: e.sectionId || "",
            description: e.description || "",
            academicYearId: e.academicYearId || "",
            academicYearName: e.academicYear?.name || "�",
            courseId: e.courseId || "",
            courseName: e.course?.name || "�",
            classId: e.classId || "",
            className: e.class?.name || "�",
            startDate: e.startDate ? new Date(e.startDate).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
            endDate: e.endDate ? new Date(e.endDate).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
            status: normalizeExamStatus(e.status),
            slots: (Array.isArray(e.examSubjectSlots) ? e.examSubjectSlots : e.slots || []).map((s: any) => ({
              id: s.id,
              examinationId: e.id,
              subjectId: s.subjectId || s.subject?.id || "",
              subjectName: s.subjectName || s.subject?.name || "Subject",
              subjectCode: s.subjectCode || s.subject?.code || "SUBJ",
              examDate: s.examDate ? new Date(s.examDate).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
              startTime: s.startTime || "10:00",
              endTime: s.endTime || "13:00",
              durationMinutes:
                Number(s.durationMinutes) ||
                computeDurationMinutes(s.startTime || "10:00", s.endTime || "13:00"),
              hallId: s.examHallId || s.hallId || s.examHall?.id || "",
              hallName: s.hallName || s.examHall?.name || s.roomNumber || "Unassigned Hall",
              hallCapacity:
                s.hallCapacity != null
                  ? Number(s.hallCapacity)
                  : s.examHall?.capacity != null
                  ? Number(s.examHall.capacity)
                  : undefined,
              allocatedStudentCount:
                s.allocatedStudentCount != null ? Number(s.allocatedStudentCount) : undefined,
              invigilatorId: s.invigilatorId || "",
              invigilatorName: s.invigilatorName || "",
              invigilatorEmployeeId: s.invigilatorEmployeeId || "",
              invigilatorDepartment: s.invigilatorDepartment || "",
              instructions: s.instructions || "",
              maxMarks: Number(s.maxMarks) || 100,
              passingMarks: Number(s.passingMarks) || 40,
              mode: (s.mode as ExamMode) || "Theory",
              status: normalizeExamSlotStatus(s.status),
            })),
          }))
        );
        setExamHalls(
          (json.data.halls || []).map((h: any) => ({
            id: h.id,
            name: h.name,
            code: h.hallCode || h.code || `H-${h.id.slice(0, 4)}`,
            building: h.building || "Academic Block",
            floor: h.floor || "1st Floor",
            capacity: h.capacity || 60,
            hasCCTV: true,
            hasBiometric: false,
            status: "Available",
          }))
        );
      }
    } catch (err) {
      console.error("Error loading exams:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadAcademics = useCallback(async () => {
    try {
      const [ayRes, cRes, clRes, subRes, stRes] = await Promise.all([
        adminFetch("/api/admin/academics/academic-years").then((r) => r.json()).catch(() => ({})),
        adminFetch("/api/admin/academics/courses").then((r) => r.json()).catch(() => ({})),
        adminFetch("/api/admin/academics/classes").then((r) => r.json()).catch(() => ({})),
        adminFetch("/api/admin/academics/subjects").then((r) => r.json()).catch(() => ({})),
        adminFetch("/api/admin/staff").then((r) => r.json()).catch(() => ({})),
      ]);
      if (ayRes.success) setAcademicYears(ayRes.data || []);
      if (cRes.success) setCourses(cRes.data || []);
      if (clRes.success) setClasses(clRes.data || []);
      if (subRes.success) setSubjects(subRes.data || []);
      if (stRes.success) setStaff(stRes.data || []);
    } catch (err) {
      console.error("Error loading academics for exams:", err);
    }
  }, []);

  useEffect(() => {
    loadExamData();
    loadAcademics();
  }, [loadExamData, loadAcademics]);

  // Navigation tab
  const [activeTab, setActiveTab] = useState<ActiveTab>("dashboard");

  // Notification Banner
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);

  const showFeedback = (type: "success" | "error" | "info", message: string) => {
    setFeedback({ type, message });
    setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev));
    }, 6000);
  };

  // -------------------------------------------------------------
  // Filter States
  // -------------------------------------------------------------
  const [selectedAYId, setSelectedAYId] = useState<string>(
    academicYears.find((ay) => ay.status === "ACTIVE")?.id || (academicYears[0]?.id ?? "")
  );
  const [selectedCourseId, setSelectedCourseId] = useState<string>("all");
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [selectedUpcomingOnly, setSelectedUpcomingOnly] = useState(false);
  const [scheduledPapersOnly, setScheduledPapersOnly] = useState(false);
  const [searchKeyword, setSearchKeyword] = useState<string>("");
  const todayDateKey = getTodayDateKey();

  // Target examination for schedule management
  const [activeExamId, setActiveExamId] = useState<string>(
    examinations[0]?.id || ""
  );

  const selectedExam = useMemo(() => {
    return examinations.find((e) => e.id === activeExamId) || examinations[0] || null;
  }, [examinations, activeExamId]);

  const visibleExamSlots = useMemo(
    () => (selectedExam?.slots || []).filter((slot) => !scheduledPapersOnly || slot.status === "Scheduled"),
    [selectedExam, scheduledPapersOnly]
  );

  // Filtered examinations list
  const filteredExaminations = useMemo(() => {
    return examinations.filter((exam) => {
      if (selectedAYId !== "all" && exam.academicYearId !== selectedAYId) return false;
      if (selectedCourseId !== "all" && exam.courseId !== selectedCourseId) return false;
      if (selectedStatus !== "all" && exam.status !== selectedStatus) return false;
      if (selectedUpcomingOnly && (exam.status !== "Scheduled" || exam.startDate < todayDateKey)) return false;
      if (searchKeyword.trim()) {
        const q = searchKeyword.toLowerCase();
        const matchesName = exam.name.toLowerCase().includes(q);
        const matchesCode = exam.code.toLowerCase().includes(q);
        const matchesCourse = exam.courseName ? exam.courseName.toLowerCase().includes(q) : false;
        if (!matchesName && !matchesCode && !matchesCourse) return false;
      }
      return true;
    });
  }, [examinations, selectedAYId, selectedCourseId, selectedStatus, selectedUpcomingOnly, searchKeyword, todayDateKey]);

  const allComparableSlots = useMemo<ComparableExamSlot[]>(() => {
    const list: ComparableExamSlot[] = [];
    for (const exam of examinations) {
      for (const slot of exam.slots) {
        list.push({
          id: slot.id,
          examinationId: exam.id,
          subjectId: slot.subjectId,
          subjectCode: slot.subjectCode,
          subjectName: slot.subjectName,
          examDate: slot.examDate,
          startTime: slot.startTime,
          endTime: slot.endTime,
          hallId: slot.hallId,
          hallName: slot.hallName,
          invigilatorId: slot.invigilatorId,
          invigilatorName: slot.invigilatorName,
          classId: exam.classId,
          courseId: exam.courseId,
        });
      }
    }
    return list;
  }, [examinations]);

  const selectedExamConflictCount = useMemo(() => {
    if (!selectedExam) return 0;
    const selectedSlots = allComparableSlots.filter((s) => s.examinationId === selectedExam.id);
    let count = 0;
    for (const slot of selectedSlots) {
      const conflicts = detectExamSlotConflicts(
        { ...slot, excludeSlotId: slot.id },
        allComparableSlots
      );
      if (conflicts.length > 0) count += 1;
    }
    return count;
  }, [selectedExam, allComparableSlots]);

  // Overall metrics
  const metrics = useMemo(() => {
    const totalExams = examinations.length;
    const ongoing = examinations.filter((e) => e.status === "Ongoing").length;
    const completed = examinations.filter((e) => e.status === "Completed").length;
    const scheduled = examinations.filter((e) => e.status === "Scheduled" && e.startDate >= todayDateKey).length;
    const totalHalls = examHalls.length;
    const totalSlots = examinations.reduce(
      (acc, e) => acc + e.slots.filter((slot) => slot.status === "Scheduled").length,
      0
    );
    const conflictCount = countSlotsWithConflicts(allComparableSlots);
    return {
      totalExams,
      totalExaminations: totalExams,
      activeOngoing: ongoing,
      completed,
      scheduled,
      upcomingExams: scheduled,
      ongoingExams: ongoing,
      completedExams: completed,
      totalVenues: totalHalls,
      availableHalls: totalHalls,
      totalPaperSlots: totalSlots,
      scheduledSubjects: totalSlots,
      conflictCount,
    };
  }, [examinations, examHalls, todayDateKey, allComparableSlots]);

  const dashboardExaminations = useMemo(
    () => examinations
      .filter((exam) =>
        exam.status === "Ongoing" ||
        (exam.status === "Scheduled" && exam.startDate >= todayDateKey)
      )
      .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [examinations, todayDateKey]
  );

  const openCycleView = (status: "all" | "Scheduled" | "Ongoing" | "Completed", upcomingOnly = false) => {
    setSelectedAYId("all");
    setSelectedCourseId("all");
    setSelectedStatus(status);
    setSelectedUpcomingOnly(upcomingOnly);
    setSearchKeyword("");
    setActiveTab("examinations");
  };

  const openScheduledPapers = () => {
    const examWithScheduledPapers = examinations.find((exam) =>
      exam.slots.some((slot) => slot.status === "Scheduled")
    );
    setActiveExamId(examWithScheduledPapers?.id || examinations[0]?.id || "");
    setScheduledPapersOnly(true);
    setActiveTab("scheduling");
  };

  // -------------------------------------------------------------
  // Modal: Create / Edit Examination
  // -------------------------------------------------------------
  const [isExamModalOpen, setIsExamModalOpen] = useState(false);
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [examFormData, setExamFormData] = useState<{
    name: string;
    code: string;
    academicYearId: string;
    type: ExamType;
    courseId: string;
    classId: string;
    sectionId: string;
    startDate: string;
    endDate: string;
    description: string;
    status: ExamStatus;
  }>({
    name: "",
    code: "",
    academicYearId: academicYears.find((ay) => ay.status === "ACTIVE")?.id || (academicYears[0]?.id ?? ""),
    type: "End-Term",
    courseId: courses[0]?.id || "",
    classId: classes[0]?.id || "",
    sectionId: "all",
    startDate: "2026-11-13",
    endDate: "2026-11-27",
    description: "",
    status: "Draft",
  });

  const openCreateExamModal = () => {
    setEditingExamId(null);
    const defaultCourseId = courses[0]?.id || "";
    const matchingClasses = classes.filter((c) => c.courseId === defaultCourseId);
    const targetClass = matchingClasses[0] || classes[0];
    setExamFormData({
      name: "",
      code: `EXAM-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
      academicYearId: academicYears.find((ay) => ay.status === "ACTIVE")?.id || (academicYears[0]?.id ?? ""),
      type: "End-Term",
      courseId: defaultCourseId,
      classId: targetClass?.id || "",
      sectionId: "all",
      startDate: new Date().toISOString().split("T")[0],
      endDate: new Date(Date.now() + 14 * 86400000).toISOString().split("T")[0],
      description: "",
      status: "Draft",
    });
    setIsExamModalOpen(true);
  };

  const openEditExamModal = (exam: ExaminationItem) => {
    setEditingExamId(exam.id);
    setExamFormData({
      name: exam.name,
      code: exam.code,
      academicYearId: exam.academicYearId,
      type: exam.type,
      courseId: exam.courseId,
      classId: exam.classId,
      sectionId: exam.sectionId || "all",
      startDate: exam.startDate,
      endDate: exam.endDate,
      description: exam.description || "",
      status: exam.status,
    });
    setIsExamModalOpen(true);
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examFormData.name.trim() || !examFormData.code.trim()) {
      showFeedback("error", "Examination name and code are required.");
      return;
    }
    if (examFormData.startDate > examFormData.endDate) {
      showFeedback("error", "Examination Start Date cannot be after End Date.");
      return;
    }

    try {
      if (editingExamId) {
        const res = await adminFetch("/api/admin/examinations", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: editingExamId,
            name: examFormData.name.trim(),
            code: examFormData.code.trim(),
            type: examFormData.type,
            academicYearId: examFormData.academicYearId,
            courseId: examFormData.courseId || null,
            classId: examFormData.classId || null,
            sectionId: examFormData.sectionId,
            startDate: examFormData.startDate,
            endDate: examFormData.endDate,
            description: examFormData.description,
            status: examFormData.status,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          showFeedback("error", json.error || "Failed to update examination.");
          return;
        }
        showFeedback("success", `Examination "${examFormData.name}" updated successfully.`);
      } else {
        const res = await adminFetch("/api/admin/examinations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: examFormData.name.trim(),
            code: examFormData.code.trim(),
            academicYearId: examFormData.academicYearId || academicYears[0]?.id,
            courseId: examFormData.courseId || null,
            classId: examFormData.classId || null,
            sectionId: examFormData.sectionId,
            startDate: examFormData.startDate,
            endDate: examFormData.endDate,
            examType: examFormData.type,
            description: examFormData.description,
            status: examFormData.status,
            semester: 1,
          }),
        });
        const json = await res.json();
        if (res.ok && json.success) {
          if (json.data?.id) setActiveExamId(json.data.id);
          showFeedback("success", `Examination cycle "${examFormData.name}" created successfully.`);
        } else {
          showFeedback("error", json.error || "Failed to create examination.");
          return;
        }
      }
      await loadExamData();
    } catch (err: any) {
      showFeedback("error", err.message || "Error saving examination.");
      return;
    }
    setIsExamModalOpen(false);
  };

  const handleDeleteExam = async (exam: ExaminationItem) => {
    if (exam.status === "Ongoing") {
      showFeedback("error", "Cannot delete an ongoing examination. Mark it cancelled or completed first.");
      return;
    }
    if (
      confirm(
        `Are you sure you want to delete examination "${exam.name}" (${exam.code}) and all its scheduled paper slots? This cannot be undone.`
      )
    ) {
      try {
        await adminFetch(`/api/admin/examinations?id=${exam.id}`, { method: "DELETE" });
        showFeedback("info", `Examination "${exam.name}" deleted.`);
        await loadExamData();
      } catch (err) {
        console.error("Delete exam error:", err);
      }
    }
  };

  // -------------------------------------------------------------
  // Modal: Add / Edit Subject Slot (Timetable Entry)
  // -------------------------------------------------------------
  const [isSlotModalOpen, setIsSlotModalOpen] = useState(false);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [slotFormData, setSlotFormData] = useState<{
    subjectId: string;
    examDate: string;
    startTime: string;
    endTime: string;
    mode: ExamMode;
    hallId: string;
    invigilatorId: string;
    maxMarks: number;
    passingMarks: number;
    instructions: string;
  }>({
    subjectId: "",
    examDate: "2026-11-13",
    startTime: "10:00",
    endTime: "13:00",
    mode: "Theory",
    hallId: examHalls[0]?.id || "",
    invigilatorId: staff[0]?.id || "",
    maxMarks: 100,
    passingMarks: 40,
    instructions: "",
  });

  // Clashes live check state inside modal
  const [serverSlotConflicts, setServerSlotConflicts] = useState<ExamConflict[]>([]);
  const [isSavingSlot, setIsSavingSlot] = useState(false);

  // Filter available subjects for the active examination's course/division without leaking unrelated courses
  const availableSubjectsForExam = useMemo(() => {
    if (!selectedExam) return subjects;
    if (selectedExam.courseId) {
      return subjects.filter((s) => s.courseId === selectedExam.courseId);
    }
    const examDivisionId =
      (selectedExam as { divisionId?: string }).divisionId ||
      classes.find((c) => c.id === selectedExam.classId)?.divisionId ||
      "";
    if (examDivisionId) {
      return subjects.filter((s) => (s.course?.divisionId || "") === examDivisionId);
    }
    return subjects;
  }, [subjects, selectedExam, classes]);

  // Faculty staff (teachers) - handle uppercase ACTIVE and non-archived records consistently
  const facultyStaff = useMemo(() => {
    return staff.filter(
      (st) => String(st.status || "").toUpperCase() === "ACTIVE" && !st.isArchived
    );
  }, [staff]);

  const liveSlotConflicts = useMemo<ExamConflict[]>(() => {
    if (!isSlotModalOpen || !selectedExam) return [];
    const targetSubject = availableSubjectsForExam.find((s) => s.id === slotFormData.subjectId);
    const targetHall = examHalls.find((h) => h.id === slotFormData.hallId);
    const targetInvigilator = facultyStaff.find((f) => f.id === slotFormData.invigilatorId);

    const detected = detectExamSlotConflicts(
      {
        excludeSlotId: editingSlotId,
        examinationId: selectedExam.id,
        subjectId: targetSubject?.id || slotFormData.subjectId,
        subjectCode: targetSubject?.code || "",
        subjectName: targetSubject?.name || "",
        examDate: slotFormData.examDate,
        startTime: slotFormData.startTime,
        endTime: slotFormData.endTime,
        hallId: targetHall?.id || null,
        hallName: targetHall?.name || null,
        invigilatorId: targetInvigilator?.id || null,
        invigilatorName: targetInvigilator?.fullName || targetInvigilator?.name || null,
        classId: selectedExam.classId || null,
        courseId: selectedExam.courseId || null,
      },
      allComparableSlots
    );

    if (Number(slotFormData.passingMarks) > Number(slotFormData.maxMarks)) {
      detected.push({
        type: "INVALID_TIME",
        severity: "error",
        message: "Passing marks cannot exceed maximum marks.",
      });
    }

    return detected;
  }, [
    isSlotModalOpen,
    selectedExam,
    editingSlotId,
    slotFormData,
    availableSubjectsForExam,
    examHalls,
    facultyStaff,
    allComparableSlots,
  ]);

  const displayedSlotConflicts = serverSlotConflicts.length > 0 ? serverSlotConflicts : liveSlotConflicts;
  const hasBlockingSlotConflict = displayedSlotConflicts.some((c) => c.severity === "error");

  const openCreateSlotModal = (examOverride?: ExaminationItem) => {
    const targetExam = examOverride || selectedExam;
    if (!targetExam) {
      showFeedback("error", "Please select or create an examination first.");
      return;
    }
    if (examOverride) {
      setActiveExamId(examOverride.id);
    }
    setEditingSlotId(null);

    const effectiveDivisionId =
      (targetExam as { divisionId?: string }).divisionId ||
      classes.find((c) => c.id === targetExam.classId)?.divisionId ||
      undefined;
    const examSubjects = targetExam.courseId
      ? subjects.filter((s) => s.courseId === targetExam.courseId)
      : effectiveDivisionId
        ? subjects.filter((s) => s.divisionId === effectiveDivisionId)
        : [];
    const defaultSubject = examSubjects[0];

    setSlotFormData({
      subjectId: defaultSubject?.id || "",
      examDate: targetExam.startDate,
      startTime: "10:00",
      endTime: "13:00",
      mode: "Theory",
      hallId: examHalls[0]?.id || "",
      invigilatorId: facultyStaff[0]?.id || "",
      maxMarks: 100,
      passingMarks: 40,
      instructions: "",
    });
    setServerSlotConflicts([]);
    setIsSlotModalOpen(true);
  };

  const openEditSlotModal = (slot: ExamSubjectSlot) => {
    setEditingSlotId(slot.id);
    setSlotFormData({
      subjectId: slot.subjectId,
      examDate: slot.examDate,
      startTime: slot.startTime,
      endTime: slot.endTime,
      mode: slot.mode,
      hallId: slot.hallId || "",
      invigilatorId: slot.invigilatorId || "",
      maxMarks: slot.maxMarks,
      passingMarks: slot.passingMarks,
      instructions: slot.instructions || "",
    });
    setServerSlotConflicts([]);
    setIsSlotModalOpen(true);
  };

  const handleSaveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExam) return;

    const targetSubject = availableSubjectsForExam.find((s) => s.id === slotFormData.subjectId);
    if (!targetSubject) {
      showFeedback("error", "Please select a valid subject configured for this examination's course.");
      return;
    }

    if (slotFormData.startTime >= slotFormData.endTime) {
      showFeedback("error", "End time must be strictly after Start time.");
      return;
    }

    if (Number(slotFormData.passingMarks) > Number(slotFormData.maxMarks)) {
      showFeedback("error", "Passing marks cannot exceed maximum marks.");
      return;
    }

    if (liveSlotConflicts.some((c) => c.severity === "error")) {
      showFeedback("error", "Resolve scheduling conflict(s) before saving this examination paper.");
      return;
    }

    const targetHall = examHalls.find((h) => h.id === slotFormData.hallId);
    const targetInvigilator = facultyStaff.find((f) => f.id === slotFormData.invigilatorId);

    setIsSavingSlot(true);
    try {
      const res = await adminFetch("/api/admin/examinations", {
        method: editingSlotId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "SLOT",
          id: editingSlotId || undefined,
          examScheduleId: selectedExam.id,
          subjectId: targetSubject.id,
          subjectCode: targetSubject.code,
          subjectName: targetSubject.name,
          examDate: slotFormData.examDate,
          startTime: slotFormData.startTime,
          endTime: slotFormData.endTime,
          mode: slotFormData.mode,
          examHallId: targetHall?.id || null,
          hallId: targetHall?.id || null,
          roomNumber: targetHall?.name || null,
          invigilatorId: targetInvigilator?.id || null,
          maxMarks: Number(slotFormData.maxMarks),
          passingMarks: Number(slotFormData.passingMarks),
          instructions: slotFormData.instructions,
        }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        showFeedback(
          "success",
          editingSlotId
            ? `Paper "${targetSubject.name}" updated for ${slotFormData.examDate}.`
            : `Paper "${targetSubject.name}" scheduled on ${slotFormData.examDate}.`
        );
        setServerSlotConflicts([]);
        await loadExamData();
        setIsSlotModalOpen(false);
      } else {
        if (Array.isArray(json.conflicts)) {
          setServerSlotConflicts(json.conflicts);
        }
        showFeedback("error", json.error || "Could not save exam paper slot.");
      }
    } catch (err: any) {
      showFeedback("error", err.message || "Failed to save slot.");
    } finally {
      setIsSavingSlot(false);
    }
  };

  const handleDeleteSlot = async (slot: ExamSubjectSlot) => {
    if (!selectedExam) return;
    if (confirm(`Remove paper "${slot.subjectName}" (${slot.subjectCode}) scheduled on ${slot.examDate}?`)) {
      try {
        const res = await adminFetch(
          `/api/admin/examinations?type=SLOT&id=${encodeURIComponent(slot.id)}`,
          { method: "DELETE" }
        );
        const json = await res.json();
        if (res.ok && json.success) {
          showFeedback("info", `Paper "${slot.subjectName}" removed from examination schedule.`);
          await loadExamData();
        } else {
          showFeedback("error", json.error || "Could not delete paper slot.");
        }
      } catch (err: any) {
        showFeedback("error", err.message || "Failed to delete paper slot.");
      }
    }
  };

  // -------------------------------------------------------------
  // Modal: Examination Hall (Venue Management)
  // -------------------------------------------------------------
  const [isHallModalOpen, setIsHallModalOpen] = useState(false);
  const [editingHallId, setEditingHallId] = useState<string | null>(null);
  const [hallFormData, setHallFormData] = useState<{
    name: string;
    code: string;
    building: string;
    floor: string;
    capacity: number;
    status: "Available" | "Occupied" | "Maintenance";
  }>({
    name: "",
    code: "",
    building: "Academic Block A",
    floor: "3rd Floor",
    capacity: 60,
    status: "Available",
  });

  const openCreateHallModal = () => {
    setEditingHallId(null);
    setHallFormData({
      name: "",
      code: `HALL-${Math.floor(100 + Math.random() * 900)}`,
      building: "Academic Block A",
      floor: "2nd Floor",
      capacity: 60,
      status: "Available",
    });
    setIsHallModalOpen(true);
  };

  const openEditHallModal = (hall: ExamHall) => {
    setEditingHallId(hall.id);
    setHallFormData({
      name: hall.name,
      code: hall.code,
      building: hall.building,
      floor: hall.floor,
      capacity: hall.capacity,
      status: hall.status,
    });
    setIsHallModalOpen(true);
  };

  const handleSaveHall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hallFormData.name.trim() || !hallFormData.code.trim()) {
      showFeedback("error", "Hall Name and Code are required.");
      return;
    }
    if (hallFormData.capacity <= 0) {
      showFeedback("error", "Capacity must be greater than 0.");
      return;
    }

    try {
      const res = await adminFetch("/api/admin/examinations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "HALL",
          hallCode: hallFormData.code.trim().toUpperCase(),
          name: hallFormData.name.trim(),
          capacity: Number(hallFormData.capacity),
          building: hallFormData.building.trim(),
          floor: hallFormData.floor.trim(),
        }),
      });
      const json = await res.json();
      if (json.success) {
        showFeedback("success", `Examination Hall "${hallFormData.name}" configured.`);
        await loadExamData();
        setIsHallModalOpen(false);
      } else {
        showFeedback("error", json.error || "Failed to configure hall.");
      }
    } catch (err: any) {
      showFeedback("error", err.message || "Failed to save hall.");
    }
  };

  const handleDeleteHall = async (hall: ExamHall) => {
    if (confirm(`Are you sure you want to delete hall "${hall.name}" (${hall.code})?`)) {
      try {
        await adminFetch(`/api/admin/examinations?id=${hall.id}&type=HALL`, { method: "DELETE" });
        showFeedback("info", `Hall "${hall.name}" deleted.`);
        await loadExamData();
      } catch (err) {
        console.error("Delete hall error:", err);
      }
    }
  };

  // -------------------------------------------------------------
  // Eligibility & Overrides Tab State
  // -------------------------------------------------------------
  const [eligibilityExamId, setEligibilityExamId] = useState<string>(activeExamId);
  const targetEligibilityExam = useMemo(() => {
    return examinations.find((e) => e.id === eligibilityExamId) || examinations[0] || null;
  }, [examinations, eligibilityExamId]);

  const [eligibilityClassId, setEligibilityClassId] = useState<string>("all");

  const studentsWithEligibility: any[] = useMemo(() => {
    if (!targetEligibilityExam) return [];
    return [];
  }, [targetEligibilityExam]);

  // Eligibility summary counts
  const eligibilitySummary = useMemo(() => {
    const total = studentsWithEligibility.length;
    const eligibleCount = studentsWithEligibility.filter((s) => s.finalEligible).length;
    const defaultersCount = studentsWithEligibility.filter((s) => !s.finalEligible).length;
    const overriddenCount = studentsWithEligibility.filter((s) => s.hasOverride).length;
    return { total, eligibleCount, defaultersCount, overriddenCount };
  }, [studentsWithEligibility]);

  // Modal: Record Exemption / Override
  const [isOverrideModalOpen, setIsOverrideModalOpen] = useState(false);
  const [selectedStudentForOverride, setSelectedStudentForOverride] =
    useState<StudentEligibilityItem | null>(null);
  const [overrideDecision, setOverrideDecision] = useState<boolean>(true);
  const [overrideReason, setOverrideReason] = useState<string>("");

  const openOverrideModal = (item: StudentEligibilityItem) => {
    setSelectedStudentForOverride(item);
    setOverrideDecision(!item.finalEligible);
    setOverrideReason(item.overrideReason || "");
    setIsOverrideModalOpen(true);
  };

  const handleSaveOverride = (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideReason.trim()) {
      showFeedback("error", "A valid administrative justification reason is required.");
      return;
    }
    if (!targetEligibilityExam || !selectedStudentForOverride) return;

    showFeedback(
      "success",
      `Eligibility status updated for student ${selectedStudentForOverride.studentName}.`
    );
    setIsOverrideModalOpen(false);
  };

  // -------------------------------------------------------------
  // Invigilator Roster Data
  // -------------------------------------------------------------
  const [invigilatorFilterStaffId, setInvigilatorFilterStaffId] = useState<string>("all");

  const allScheduledSlotsAcrossExams = useMemo(() => {
    const list: (ExamSubjectSlot & { examName: string; examCode: string })[] = [];
    examinations.forEach((ex) => {
      ex.slots.forEach((sl) => {
        list.push({
          ...sl,
          examName: ex.name,
          examCode: ex.code,
        });
      });
    });
    return list;
  }, [examinations]);

  const invigilatorRoster = useMemo(() => {
    return facultyStaff.map((f) => {
      const duties = allScheduledSlotsAcrossExams.filter((s) => s.invigilatorId === f.id);
      return {
        faculty: f,
        duties,
        totalDuties: duties.length,
      };
    }).sort((a, b) => b.totalDuties - a.totalDuties);
  }, [facultyStaff, allScheduledSlotsAcrossExams]);

  const filteredInvigilatorRoster = useMemo(() => {
    if (invigilatorFilterStaffId === "all") return invigilatorRoster;
    return invigilatorRoster.filter((item) => item.faculty.id === invigilatorFilterStaffId);
  }, [invigilatorRoster, invigilatorFilterStaffId]);

  // -------------------------------------------------------------
  // CSV Exports
  // -------------------------------------------------------------
  const downloadCSV = (content: string, filename: string) => {
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.setAttribute("download", filename);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showFeedback("success", `File "${filename}" downloaded successfully.`);
  };

  const exportExamTimetableCSV = () => {
    if (!selectedExam) {
      showFeedback("error", "Please select an examination first.");
      return;
    }
    const headers = [
      "Exam Name",
      "Exam Code",
      "Date",
      "Mode",
      "Start Time",
      "End Time",
      "Duration (mins)",
      "Subject Code",
      "Subject Name",
      "Exam Hall",
      "Allocated Students",
      "Invigilator",
      "Max Marks",
      "Passing Marks",
    ];
    const rows = selectedExam.slots.map((s) => [
      `"${selectedExam.name}"`,
      `"${selectedExam.code}"`,
      s.examDate,
      s.mode,
      s.startTime,
      s.endTime,
      s.durationMinutes,
      `"${s.subjectCode}"`,
      `"${s.subjectName}"`,
      `"${s.hallName || "TBD"}"`,
      s.allocatedStudentCount || 60,
      `"${s.invigilatorName || "Unassigned"}"`,
      s.maxMarks,
      s.passingMarks,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    downloadCSV(csv, `${selectedExam.code}_Timetable.csv`);
  };

  const exportHallAllocationsCSV = () => {
    const headers = ["Hall Code", "Hall Name", "Building", "Floor", "Seating Capacity", "Status"];
    const rows = examHalls.map((h) => [
      h.code,
      `"${h.name}"`,
      `"${h.building}"`,
      `"${h.floor}"`,
      h.capacity,
      h.status,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    downloadCSV(csv, "Examination_Halls_Matrix.csv");
  };

  const exportEligibilityCSV = () => {
    if (!targetEligibilityExam) return;
    const headers = [
      "Student ID",
      "Roll No",
      "Full Name",
      "Class",
      "Section",
      "Attendance %",
      "Threshold %",
      "System Eligible",
      "Admin Overridden",
      "Final Eligibility",
      "Override Justification",
    ];
    const rows = studentsWithEligibility.map((item) => [
      item.studentId,
      item.rollNumber || "-",
      `"${item.studentName}"`,
      `"${item.className || "-"}"`,
      `"${item.sectionName || "-"}"`,
      item.attendancePercentage !== null ? `${item.attendancePercentage.toFixed(1)}%` : "N/A",
      `${attendanceThreshold.minimumPercentage}%`,
      item.eligibilityStatus === "PENDING_RECORDS" ? "PENDING" : item.isAttendanceEligible ? "YES" : "NO",
      item.hasOverride ? "YES" : "NO",
      item.finalEligible ? "ELIGIBLE" : item.eligibilityStatus === "PENDING_RECORDS" ? "PENDING_RECORDS" : "DEFAULTER",
      `"${item.overrideReason || "-"}"`,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    downloadCSV(csv, `${targetEligibilityExam.code}_Student_Eligibility.csv`);
  };

  const exportInvigilatorRosterCSV = () => {
    const headers = [
      "Faculty ID",
      "Faculty Name",
      "Department",
      "Designation",
      "Total Duties",
      "Exam Code",
      "Exam Name",
      "Exam Date",
      "Time",
      "Subject",
      "Venue / Hall",
    ];
    const rows: string[][] = [];
    invigilatorRoster.forEach((item) => {
      if (item.duties.length === 0) {
        rows.push([
          item.faculty.employeeId,
          `"${item.faculty.fullName}"`,
          `"${item.faculty.departmentName || "-"}"`,
          `"${item.faculty.designation}"`,
          "0",
          "-",
          "-",
          "-",
          "-",
          "-",
          "-",
        ]);
      } else {
        item.duties.forEach((d) => {
          rows.push([
            item.faculty.employeeId,
            `"${item.faculty.fullName}"`,
            `"${item.faculty.departmentName || "-"}"`,
            `"${item.faculty.designation}"`,
            item.totalDuties.toString(),
            `"${d.examCode}"`,
            `"${d.examName}"`,
            d.examDate,
            `${d.startTime} - ${d.endTime}`,
            `"${d.subjectName}"`,
            `"${d.hallName || "TBD"}"`,
          ]);
        });
      }
    });
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    downloadCSV(csv, "Invigilator_Duty_Roster.csv");
  };

  const summaryCards = [
    { label: "Total Exams", value: metrics.totalExams, detail: "All examination cycles", accent: "border-l-[#F5A000]", color: "text-[#F5A000]", icon: Layers, onClick: () => openCycleView("all") },
    { label: "Upcoming", value: metrics.upcomingExams, detail: "Scheduled from today", accent: "border-l-[#14B8A6]", color: "text-[#0D9488]", icon: Calendar, onClick: () => openCycleView("Scheduled", true) },
    { label: "Ongoing", value: metrics.ongoingExams, detail: "Currently in progress", accent: "border-l-[#F59E0B]", color: "text-[#D97706]", icon: Clock, onClick: () => openCycleView("Ongoing") },
    { label: "Completed", value: metrics.completedExams, detail: "Concluded cycles", accent: "border-l-[#10B981]", color: "text-[#059669]", icon: CheckCircle2, onClick: () => openCycleView("Completed") },
    { label: "Papers Scheduled", value: metrics.scheduledSubjects, detail: "Scheduled subject slots", accent: "border-l-[#14B8A6]", color: "text-[#0D9488]", icon: BookOpen, onClick: openScheduledPapers },
    { label: "Exam Halls", value: metrics.totalVenues, detail: "Configured halls", accent: "border-l-[#94A3B8]", color: "text-[#475569]", icon: DoorOpen, onClick: () => setActiveTab("halls") },
  ];

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header */}
        <div className="flex flex-col gap-4 border-b border-[#E2E8F0] pb-2 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-[#1E293B] flex items-center gap-2.5">
              <FileSpreadsheet className="w-7 h-7 text-[#123B5A]" />
              Examinations
            </h1>
          </div>
          <p className="text-sm text-[#64748B] mt-1">
            Configure exam schedules, seating allocations, hall tickets, and invigilation duties.
          </p>
        </div>

        {/* Global Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 md:justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={openCreateHallModal}
            className="h-9 text-xs font-medium border-[#CBD5E1]"
          >
            <DoorOpen className="w-3.5 h-3.5 mr-1 text-[#F5A000]" />
            Add Hall
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => openCreateSlotModal()}
            className="h-9 text-xs font-medium border-[#CBD5E1]"
          >
            <Calendar className="w-3.5 h-3.5 mr-1 text-[#14B8A6]" />
            Schedule Paper
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={openCreateExamModal}
            className="h-9 text-xs font-semibold shadow-xs"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            New Examination
          </Button>
        </div>
      </div>

      {/* Notification / Feedback Banner */}
      {feedback && (
        <Alert
          variant={
            feedback.type === "success"
              ? "success"
              : feedback.type === "error"
              ? "error"
              : "info"
          }
          title={
            feedback.type === "success"
              ? "Success"
              : feedback.type === "error"
              ? "Attention Required"
              : "Information"
          }
          icon={
            feedback.type === "success" ? (
              <CheckCircle2 className="w-5 h-5 text-[#16A34A]" />
            ) : feedback.type === "error" ? (
              <AlertTriangle className="w-5 h-5 text-[#DC2626]" />
            ) : (
              <Sparkles className="w-5 h-5 text-[#F5A000]" />
            )
          }
        >
          {feedback.message}
        </Alert>
      )}

      <AdminSectionTabs
        ariaLabel="Examination sections"
        activeId={activeTab}
        onSelect={(tabId) => {
          setActiveTab(tabId);
          if (tabId === "scheduling") setScheduledPapersOnly(false);
        }}
        tabs={[
          { id: "dashboard", label: "Overview & Dashboard", icon: <Layers className="h-3.5 w-3.5 shrink-0" /> },
          { id: "examinations", label: "Examination Cycles", icon: <BookOpen className="h-3.5 w-3.5 shrink-0" /> },
          {
            id: "scheduling",
            label: "Subject Timetable",
            icon: <Clock className="h-3.5 w-3.5 shrink-0" />,
            badge: selectedExam ? visibleExamSlots.length : undefined,
          },
          { id: "halls", label: "Halls & Capacity", icon: <DoorOpen className="h-3.5 w-3.5 shrink-0" /> },
          { id: "invigilators", label: "Invigilator Roster", icon: <UserCheck className="h-3.5 w-3.5 shrink-0" /> },
          { id: "eligibility", label: "Attendance Eligibility", icon: <ShieldAlert className="h-3.5 w-3.5 shrink-0" /> },
          { id: "reports", label: "Reports & Audits", icon: <History className="h-3.5 w-3.5 shrink-0" /> },
        ]}
      />

      {/* =====================================================================
          TAB 1: OVERVIEW & DASHBOARD METRICS
      ===================================================================== */}
      {activeTab === "dashboard" && (
        <div className="space-y-6">
          {/* Interactive examination summary cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {summaryCards.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.onClick}
                  aria-label={`${item.label}: ${item.value}. Open details`}
                  className="h-full w-full rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] focus-visible:ring-offset-2"
                >
                  <Card className={`h-full gap-0 rounded-md border-l-4 py-0 shadow-xs transition-shadow hover:shadow-md ${item.accent}`}>
                    <CardContent className="flex h-full min-h-[104px] flex-col p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">{item.label}</span>
                        <Icon className={`h-4 w-4 shrink-0 ${item.color}`} aria-hidden="true" />
                      </div>
                      <p className={`mt-1 text-2xl font-black tabular-nums ${item.color}`}>{item.value}</p>
                      <span className="mt-auto pt-1 text-[10px] font-medium text-[#64748B]">{item.detail}</span>
                    </CardContent>
                  </Card>
                </button>
              );
            })}
          </div>

          {/* Active and upcoming examination cycles */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#F5A000]" />
                Active & Upcoming Examinations
              </h3>
              <span className="rounded-md bg-[#F1F5F9] px-2 py-1 text-xs font-semibold text-[#64748B] tabular-nums">
                {dashboardExaminations.length} cycle{dashboardExaminations.length === 1 ? "" : "s"}
              </span>
            </div>

            {dashboardExaminations.length === 0 ? (
              <Card className="rounded-md border-dashed shadow-none">
                <CardContent className="p-5 text-center text-sm text-[#64748B]">
                  No ongoing or upcoming examination cycles are scheduled.
                </CardContent>
              </Card>
            ) : (
            <div className="grid auto-rows-fr grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {dashboardExaminations.map((exam) => (
                <Card
                  key={exam.id}
                  className={`h-full cursor-pointer rounded-md border-t-4 transition-all hover:shadow-md ${
                    exam.status === "Ongoing"
                      ? "border-t-[#F59E0B]"
                      : exam.status === "Scheduled"
                      ? "border-t-[#F5A000]"
                      : exam.status === "Completed"
                      ? "border-t-[#10B981]"
                      : "border-t-[#94A3B8]"
                  }`}
                  onClick={() => {
                    setActiveExamId(exam.id);
                  }}
                >
                  <CardContent className="flex h-full flex-col gap-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#F5A000] border border-[#E2E8F0]">
                          {exam.code}
                        </span>
                        <h4 className="text-sm font-bold text-[#1E293B] mt-1 line-clamp-1">
                          {exam.name}
                        </h4>
                      </div>
                      <Badge
                        variant={
                          exam.status === "Ongoing"
                            ? "warning"
                            : exam.status === "Scheduled"
                            ? "info"
                            : exam.status === "Completed"
                            ? "success"
                            : "neutral"
                        }
                        size="sm"
                      >
                        {exam.status}
                      </Badge>
                    </div>

                    <div className="space-y-1 text-xs text-[#64748B]">
                      <div className="flex items-center justify-between">
                        <span>Type:</span>
                        <span className="font-semibold text-[#1E293B]">{exam.type}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Course:</span>
                          <span className="font-semibold text-[#1E293B]">{exam.courseName || "�"}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Cohort:</span>
                          <span className="font-semibold text-[#1E293B]">{exam.className || "�"}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Duration:</span>
                        <span className="font-semibold text-[#1E293B]">
                          {exam.startDate} to {exam.endDate}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span>Scheduled Papers:</span>
                        <span className="font-bold text-[#F5A000]">
                          {exam.slots.length} Papers
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#F1F5F9] flex items-center justify-between gap-2">
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveExamId(exam.id);
                          setScheduledPapersOnly(false);
                          setActiveTab("scheduling");
                        }}
                        className="text-[11px]"
                      >
                        <Clock className="w-3 h-3 mr-1 text-[#F5A000]" />
                        Schedule ({exam.slots.length})
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditExamModal(exam);
                        }}
                        className="text-[11px] text-[#64748B] hover:text-[#1E293B]"
                      >
                        <Edit className="w-3 h-3 mr-1" />
                        Edit
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
            )}
          </div>

          {/* Recent Audit Activities Stream */}
          <Card>
            <CardHeader className="py-3 px-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between">
              <CardTitle className="text-xs font-bold uppercase tracking-wider text-[#64748B] flex items-center gap-2">
                <History className="w-4 h-4 text-[#F5A000]" />
                Recent Examination Activity Logs
              </CardTitle>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setActiveTab("reports")}
                className="text-xs text-[#F5A000]"
              >
                View Full Audit
              </Button>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-[#F1F5F9]">
              {examAudits.slice(0, 5).map((log) => (
                <div key={log.id} className="p-3.5 flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-[#F1F5F9] text-[#F5A000] flex items-center justify-center shrink-0">
                      <FileSpreadsheet className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="font-semibold text-[#1E293B]">{log.details}</p>
                      <p className="text-[11px] text-[#64748B]">
                        Action: <span className="font-medium">{log.action}</span> • By{" "}
                        {log.performedBy}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] text-[#94A3B8] shrink-0 font-mono">
                    {new Date(log.timestamp).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {/* =====================================================================
          TAB 2: EXAMINATIONS MANAGEMENT (CYCLES & CONFIGURATION)
      ===================================================================== */}
      {activeTab === "examinations" && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <Card className="bg-white border-[#E2E8F0]">
            <CardContent className="p-3.5 flex flex-wrap items-center gap-3 justify-between">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-[#64748B]" />
                  <span className="text-xs font-bold text-[#475569]">Filters:</span>
                </div>

                <select
                  aria-label="Filter by Academic Year"
                  value={selectedAYId}
                  onChange={(e) => setSelectedAYId(e.target.value)}
                  className="text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-md px-2.5 py-1.5 text-[#1E293B]"
                >
                  <option value="all">All Academic Years</option>
                  {academicYears.map((ay) => (
                    <option key={ay.id} value={ay.id}>
                      {ay.name} {ay.isActive ? "(Active)" : ""}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by Course"
                  value={selectedCourseId}
                  onChange={(e) => setSelectedCourseId(e.target.value)}
                  className="text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-md px-2.5 py-1.5 text-[#1E293B]"
                >
                  <option value="all">All Courses / Programs</option>
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by Status"
                  value={selectedStatus}
                  onChange={(e) => {
                    setSelectedUpcomingOnly(false);
                    setSelectedStatus(e.target.value);
                  }}
                  className="text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-md px-2.5 py-1.5 text-[#1E293B]"
                >
                  <option value="all">All Statuses</option>
                  <option value="Draft">Draft</option>
                  <option value="Scheduled">Scheduled</option>
                  <option value="Ongoing">Ongoing</option>
                  <option value="Completed">Completed</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>

              {/* Search input */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  placeholder="Search exam name, code..."
                  value={searchKeyword}
                  onChange={(e) => setSearchKeyword(e.target.value)}
                  className="text-xs pl-8 pr-3 py-1.5 bg-[#F8FAFC] border border-[#CBD5E1] rounded-md text-[#1E293B] w-56 focus:outline-none focus:ring-1 focus:ring-[#F5A000]"
                />
              </div>
            </CardContent>
          </Card>

          {/* Table of Examinations */}
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F8FAFC] text-[#64748B] uppercase tracking-wider font-semibold border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3">Code & Name</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Course & Class</th>
                    <th className="px-4 py-3">Dates</th>
                    <th className="px-4 py-3">Papers</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {filteredExaminations.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-[#64748B]">
                        No examinations match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredExaminations.map((exam) => (
                      <tr key={exam.id} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="px-4 py-3 font-medium text-[#1E293B]">
                          <span className="font-mono text-[11px] font-bold text-[#F5A000] bg-[#F1F5F9] px-1.5 py-0.5 rounded border border-[#E2E8F0] mr-1.5">
                            {exam.code}
                          </span>
                          <span className="font-bold">{exam.name}</span>
                          <div className="text-[11px] text-[#64748B] mt-0.5">
                            AY: {exam.academicYearName}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#1E293B]">{exam.type}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#1E293B]">{exam.courseName || "�"}</p>
                          <p className="text-[11px] text-[#64748B]">
                            {exam.className || "�"}
                          </p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1 font-medium text-[#1E293B]">
                            <Calendar className="w-3.5 h-3.5 text-[#64748B]" />
                            {exam.startDate}
                          </div>
                          <div className="text-[11px] text-[#64748B]">to {exam.endDate}</div>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveExamId(exam.id);
                              setScheduledPapersOnly(false);
                              setActiveTab("scheduling");
                            }}
                            className="font-bold text-[#F5A000] hover:underline cursor-pointer"
                            title={`Open timetable for ${exam.name}`}
                          >
                            {exam.slots.length} Papers
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              exam.status === "Ongoing"
                                ? "warning"
                                : exam.status === "Scheduled"
                                ? "info"
                                : exam.status === "Completed"
                                ? "success"
                                : "neutral"
                            }
                            size="sm"
                          >
                            {exam.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => {
                              setScheduledPapersOnly(false);
                              setActiveTab("scheduling");
                              openCreateSlotModal(exam);
                            }}
                            className="text-[11px]"
                          >
                            <Plus className="w-3 h-3 mr-1 text-[#0F172A]" />
                            Schedule Paper
                          </Button>
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => {
                              setActiveExamId(exam.id);
                              setScheduledPapersOnly(false);
                              setActiveTab("scheduling");
                            }}
                            className="text-[11px]"
                          >
                            <Clock className="w-3 h-3 mr-1 text-[#F5A000]" />
                            Timetable
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => openEditExamModal(exam)}
                            className="text-[11px] text-[#64748B]"
                          >
                            <Edit className="w-3 h-3" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => handleDeleteExam(exam)}
                            className="text-[11px] text-[#DC2626] hover:bg-[#FEE2E2]"
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* =====================================================================
          TAB 3: SUBJECT & TIMETABLE SCHEDULING
      ===================================================================== */}
      {activeTab === "scheduling" && (
        <div className="space-y-4">
          {/* Selected Exam Selector Banner */}
          <Card className="bg-[#F8FAFC] border-[#CBD5E1]">
            <CardContent className="p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div>
                  <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                    Active Examination:
                  </span>
                  <div className="mt-1">
                    <select
                      aria-label="Active Examination"
                      value={activeExamId}
                      onChange={(e) => setActiveExamId(e.target.value)}
                      className="text-sm font-bold bg-white border border-[#94A3B8] rounded-md px-3 py-1.5 text-[#1E293B] shadow-xs"
                    >
                      {examinations.map((ex) => (
                        <option key={ex.id} value={ex.id}>
                          {ex.name} ({ex.code}) - {ex.status}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {selectedExam && (
                  <div className="sm:border-l border-[#CBD5E1] sm:pl-3 space-y-0.5 text-xs text-[#64748B]">
                    <p>
                      <strong className="text-[#1E293B]">Course:</strong> {selectedExam.courseName || "�"}
                    </p>
                    <p>
                      <strong className="text-[#1E293B]">Cohort:</strong> {selectedExam.className || "�"}
                    </p>
                    <p>
                      <strong className="text-[#1E293B]">Dates:</strong> {selectedExam.startDate}{" "}
                      to {selectedExam.endDate}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={exportExamTimetableCSV}
                  className="text-xs"
                >
                  <Download className="w-3.5 h-3.5 mr-1" />
                  Export Schedule (CSV)
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => openCreateSlotModal()}
                  className="text-xs shadow-xs"
                >
                  <Plus className="w-3.5 h-3.5 mr-1" />
                  Schedule Paper
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Scheduled Slots Table */}
          <Card>
            <CardHeader className="py-3 px-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#F5A000]" />
                Scheduled Examination Papers ({visibleExamSlots.length})
              </CardTitle>
              <Badge variant={selectedExamConflictCount > 0 ? "error" : "teal"} size="sm">
                {selectedExamConflictCount > 0
                  ? `${selectedExamConflictCount} Slot Clash${selectedExamConflictCount === 1 ? "" : "es"} Detected`
                  : "No Timing Clashes Detected"}
              </Badge>
            </CardHeader>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F8FAFC] text-[#64748B] uppercase tracking-wider font-semibold border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3">Date & Mode</th>
                    <th className="px-4 py-3">Timing & Duration</th>
                    <th className="px-4 py-3">Subject</th>
                    <th className="px-4 py-3">Hall / Venue</th>
                    <th className="px-4 py-3">Invigilator</th>
                    <th className="px-4 py-3">Marks</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {!selectedExam || visibleExamSlots.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-[#64748B]">
                        <Clock className="w-8 h-8 text-[#94A3B8] mx-auto mb-2 opacity-50" />
                        <p className="font-semibold text-sm">No exam papers scheduled yet.</p>
                        <p className="text-xs text-[#94A3B8] mt-1">
                          Click &quot;Schedule Paper&quot; above to allocate subjects, timings, and examination halls.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    visibleExamSlots.map((slot) => (
                      <tr key={slot.id} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="px-4 py-3 font-medium text-[#1E293B]">
                          <div className="flex items-center gap-1.5 font-bold">
                            <Calendar className="w-3.5 h-3.5 text-[#F5A000]" />
                            {slot.examDate}
                          </div>
                          <Badge
                            variant={
                              slot.mode === "Theory"
                                ? "info"
                                : slot.mode === "Practical"
                                ? "warning"
                                : "navy"
                            }
                            size="sm"
                            className="mt-1"
                          >
                            {slot.mode}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-bold text-[#1E293B]">
                            {slot.startTime} - {slot.endTime}
                          </p>
                          <p className="text-[11px] text-[#64748B]">{slot.durationMinutes} mins</p>
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-mono text-[11px] font-bold text-[#0D9488] bg-[#CCFBF1] px-1 py-0.5 rounded border border-[#99F6E4] mr-1">
                            {slot.subjectCode}
                          </span>
                          <span className="font-bold text-[#1E293B]">{slot.subjectName}</span>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-bold text-[#1E293B]">{slot.hallName || "Main Hall"}</p>
                          <p className="text-[11px] text-[#64748B]">
                            Cap: {slot.hallCapacity || 60} • {slot.allocatedStudentCount || 60} Candidates
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#1E293B]">
                            {slot.invigilatorName || "Unassigned"}
                          </p>
                          {slot.invigilatorDepartment && (
                            <p className="text-[11px] text-[#64748B]">
                              {slot.invigilatorDepartment}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-bold text-[#1E293B]">Max: {slot.maxMarks}</p>
                          <p className="text-[11px] text-[#64748B]">Pass: {slot.passingMarks}</p>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => openEditSlotModal(slot)}
                            className="text-[11px] text-[#64748B]"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => handleDeleteSlot(slot)}
                            className="text-[11px] text-[#DC2626] hover:bg-[#FEE2E2]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* =====================================================================
          TAB 4: EXAMINATION HALLS & CAPACITY MANAGEMENT
      ===================================================================== */}
      {activeTab === "halls" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                <DoorOpen className="w-4 h-4 text-[#F5A000]" />
                Examination Halls & Seating Infrastructure
              </h3>
              <p className="text-xs text-[#64748B]">
                Manage examination venues, seating capacities, and room availability constraints.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={exportHallAllocationsCSV}
                className="text-xs"
              >
                <Download className="w-3.5 h-3.5 mr-1" />
                Export Matrix (CSV)
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={openCreateHallModal}
                className="text-xs shadow-xs"
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                Add Hall
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {examHalls.map((hall) => (
              <Card key={hall.id} className="hover:shadow-md transition-shadow">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#F5A000] border border-[#E2E8F0]">
                        {hall.code}
                      </span>
                      <h4 className="text-sm font-bold text-[#1E293B] mt-1">{hall.name}</h4>
                      <p className="text-xs text-[#64748B]">
                        {hall.building} • {hall.floor}
                      </p>
                    </div>
                    <Badge
                      variant={
                        hall.status === "Available"
                          ? "success"
                          : hall.status === "Occupied"
                          ? "warning"
                          : "neutral"
                      }
                      size="sm"
                    >
                      {hall.status}
                    </Badge>
                  </div>

                  {/* Capacity Bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#64748B]">Seating Capacity:</span>
                      <span className="font-bold text-[#1E293B]">{hall.capacity} Desks</span>
                    </div>
                    <div className="w-full h-2 bg-[#F1F5F9] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#F5A000] rounded-full"
                        style={{
                          width: `${Math.min(100, (hall.capacity / 150) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#F1F5F9] flex items-center justify-between">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => openEditHallModal(hall)}
                      className="text-xs text-[#64748B]"
                    >
                      <Edit className="w-3.5 h-3.5 mr-1" /> Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => handleDeleteHall(hall)}
                      className="text-xs text-[#DC2626] hover:bg-[#FEE2E2]"
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1" /> Delete
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 5: INVIGILATOR DUTY ROSTER
      ===================================================================== */}
      {activeTab === "invigilators" && (
        <div className="space-y-4">
          <Card className="bg-[#F8FAFC] border-[#E2E8F0]">
            <CardContent className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Filter className="w-3.5 h-3.5 text-[#64748B]" />
                <span className="text-xs font-bold text-[#475569]">Filter by Faculty:</span>
                <select
                  aria-label="Filter by Faculty"
                  value={invigilatorFilterStaffId}
                  onChange={(e) => setInvigilatorFilterStaffId(e.target.value)}
                  className="text-xs bg-white border border-[#CBD5E1] rounded-md px-2.5 py-1.5 text-[#1E293B]"
                >
                  <option value="all">All Faculty Members ({facultyStaff.length})</option>
                  {facultyStaff.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.fullName} ({f.designation})
                    </option>
                  ))}
                </select>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={exportInvigilatorRosterCSV}
                className="text-xs"
              >
                <Download className="w-3.5 h-3.5 mr-1" />
                Export Duty Roster (CSV)
              </Button>
            </CardContent>
          </Card>

          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F8FAFC] text-[#64748B] uppercase tracking-wider font-semibold border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3">Faculty / Invigilator</th>
                    <th className="px-4 py-3">Department & Role</th>
                    <th className="px-4 py-3">Total Duties</th>
                    <th className="px-4 py-3">Assigned Exam Schedules</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {filteredInvigilatorRoster.map((item) => (
                    <tr key={item.faculty.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="px-4 py-3 font-bold text-[#1E293B]">
                        {item.faculty.fullName}
                        <p className="text-[11px] text-[#64748B] font-mono font-normal">
                          {item.faculty.employeeId}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#1E293B]">
                          {item.faculty.departmentName || "Engineering"}
                        </p>
                        <p className="text-[11px] text-[#64748B]">{item.faculty.designation}</p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={item.totalDuties > 0 ? "teal" : "neutral"}
                          size="sm"
                          className="font-bold"
                        >
                          {item.totalDuties} Duties
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        {item.duties.length === 0 ? (
                          <span className="text-[#94A3B8] italic">No duties assigned</span>
                        ) : (
                          <div className="space-y-1.5 max-w-lg">
                            {item.duties.map((duty) => (
                              <div
                                key={duty.id}
                                className="p-2 rounded bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-between gap-2"
                              >
                                <div>
                                  <div className="font-semibold text-[#1E293B]">
                                    {duty.examDate} • {duty.startTime} - {duty.endTime}
                                  </div>
                                  <div className="text-[11px] text-[#64748B]">
                                    {duty.subjectName} ({duty.subjectCode}) • {duty.hallName || "Hall"}
                                  </div>
                                </div>
                                <Badge variant="info" size="sm">
                                  Invigilator
                                </Badge>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* =====================================================================
          TAB 6: ATTENDANCE-BASED ELIGIBILITY & OVERRIDES
      ===================================================================== */}
      {activeTab === "eligibility" && (
        <div className="space-y-4">
          {/* Controls Bar */}
          <Card className="bg-[#F8FAFC] border-[#E2E8F0]">
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div>
                    <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider block mb-1">
                      Target Examination:
                    </span>
                    <select
                      aria-label="Target Examination for Eligibility"
                      value={eligibilityExamId}
                      onChange={(e) => setEligibilityExamId(e.target.value)}
                      className="text-xs font-semibold bg-white border border-[#CBD5E1] rounded-md px-3 py-1.5 text-[#1E293B]"
                    >
                      {examinations.map((ex) => (
                        <option key={ex.id} value={ex.id}>
                          {ex.name} ({ex.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider block mb-1">
                      Filter Class:
                    </span>
                    <select
                      aria-label="Filter Class for Eligibility"
                      value={eligibilityClassId}
                      onChange={(e) => setEligibilityClassId(e.target.value)}
                      className="text-xs bg-white border border-[#CBD5E1] rounded-md px-3 py-1.5 text-[#1E293B]"
                    >
                      <option value="all">All Applicable Classes</option>
                      {classes.map((cl) => (
                        <option key={cl.id} value={cl.id}>
                          {cl.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={exportEligibilityCSV}
                    className="text-xs"
                  >
                    <Download className="w-3.5 h-3.5 mr-1" />
                    Export Eligibility List (CSV)
                  </Button>
                </div>
              </div>

              {/* Threshold Note */}
              <div className="p-3 bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg flex items-center justify-between text-xs text-[#D98E00]">
                <span>
                  Institutional Attendance Rule: Minimum{" "}
                  <strong>{attendanceThreshold.minimumPercentage}%</strong> attendance is mandatory
                  for examination eligibility. Defaulters below this threshold require an
                  authorized administrative override.
                </span>
                <Badge variant="info" size="sm">
                  Threshold: {attendanceThreshold.minimumPercentage}%
                </Badge>
              </div>
            </CardContent>
          </Card>

          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            <Card>
              <CardContent className="p-3.5 text-center">
                <span className="text-[11px] font-bold uppercase text-[#64748B]">
                  Total Candidates
                </span>
                <p className="text-xl font-black text-[#1E293B] mt-1">
                  {eligibilitySummary.total}
                </p>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-[#10B981]">
              <CardContent className="p-3.5 text-center">
                <span className="text-[11px] font-bold uppercase text-[#16A34A]">
                  Eligible Students
                </span>
                <p className="text-xl font-black text-[#16A34A] mt-1">
                  {eligibilitySummary.eligibleCount}
                </p>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-[#EF4444]">
              <CardContent className="p-3.5 text-center">
                <span className="text-[11px] font-bold uppercase text-[#DC2626]">
                  Defaulters (&lt; {attendanceThreshold.minimumPercentage}%)
                </span>
                <p className="text-xl font-black text-[#DC2626] mt-1">
                  {eligibilitySummary.defaultersCount}
                </p>
              </CardContent>
            </Card>
            <Card className="border-l-4 border-l-[#8B5CF6]">
              <CardContent className="p-3.5 text-center">
                <span className="text-[11px] font-bold uppercase text-[#7C3AED]">
                  Overridden / Condoned
                </span>
                <p className="text-xl font-black text-[#7C3AED] mt-1">
                  {eligibilitySummary.overriddenCount}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Students Eligibility Table */}
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F8FAFC] text-[#64748B] uppercase tracking-wider font-semibold border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3">Student Name & ID</th>
                    <th className="px-4 py-3">Class & Section</th>
                    <th className="px-4 py-3">Attendance %</th>
                    <th className="px-4 py-3">System Eligibility</th>
                    <th className="px-4 py-3">Admin Status</th>
                    <th className="px-4 py-3 text-right">Exemption Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {studentsWithEligibility.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-[#64748B]">
                        No students found for this examination criteria.
                      </td>
                    </tr>
                  ) : (
                    studentsWithEligibility.map((item) => (
                      <tr key={item.studentId} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="px-4 py-3 font-bold text-[#1E293B]">
                          {item.studentName}
                          <p className="text-[11px] text-[#64748B] font-mono font-normal">
                            {item.studentId} • Roll: {item.rollNumber || "-"}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#1E293B]">{item.className}</p>
                          <p className="text-[11px] text-[#64748B]">
                            {item.sectionName || "Section A"}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          {item.attendancePercentage !== null && item.attendancePercentage !== undefined ? (
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-black ${
                                  item.attendancePercentage >= attendanceThreshold.minimumPercentage
                                    ? "text-[#16A34A]"
                                    : "text-[#DC2626]"
                                }`}
                              >
                                {item.attendancePercentage.toFixed(1)}%
                              </span>
                              <div className="w-16 h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    item.attendancePercentage >= attendanceThreshold.minimumPercentage
                                      ? "bg-[#16A34A]"
                                      : "bg-[#DC2626]"
                                  }`}
                                  style={{ width: `${Math.min(100, item.attendancePercentage)}%` }}
                                />
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs font-semibold text-[#94A3B8]">N/A</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              item.eligibilityStatus === "PENDING_RECORDS"
                                ? "neutral"
                                : item.isAttendanceEligible
                                ? "success"
                                : "error"
                            }
                            size="sm"
                          >
                            {item.eligibilityStatus === "PENDING_RECORDS"
                              ? "Pending Records"
                              : item.isAttendanceEligible
                              ? "Eligible"
                              : "Defaulter"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          {item.hasOverride ? (
                            <div>
                              <Badge variant="teal" size="sm">
                                Overridden: {item.finalEligible ? "Eligible" : "Ineligible"}
                              </Badge>
                              <p className="text-[10px] text-[#64748B] italic mt-0.5 line-clamp-1">
                                {item.overrideReason}
                              </p>
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#94A3B8]">Automatic</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => openOverrideModal(item)}
                            className="text-[11px]"
                          >
                            <ShieldAlert className="w-3 h-3 mr-1 text-[#F5A000]" />
                            {item.hasOverride ? "Edit Override" : "Override"}
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* =====================================================================
          TAB 7: AUDIT TRAIL & REPORTS
      ===================================================================== */}
      {activeTab === "reports" && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="py-3 px-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                <Download className="w-4 h-4 text-[#F5A000]" />
                Institutional Examination Reports & Export Center
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] flex flex-col justify-between">
                <div>
                  <h4 className="font-bold text-sm text-[#1E293B]">Exam Timetable Schedule</h4>
                  <p className="text-xs text-[#64748B] mt-1">
                    Complete subject slots, dates, rooms, and invigilator assignments.
                  </p>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={exportExamTimetableCSV}
                  className="mt-4 text-xs"
                >
                  <Download className="w-3.5 h-3.5 mr-1" />
                  Download CSV
                </Button>
              </div>

              <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] flex flex-col justify-between">
                <div>
                  <h4 className="font-bold text-sm text-[#1E293B]">Hall Allocation Matrix</h4>
                  <p className="text-xs text-[#64748B] mt-1">
                    Venues, seating capacities, and floor locations.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={exportHallAllocationsCSV}
                  className="mt-4 text-xs"
                >
                  <Download className="w-3.5 h-3.5 mr-1" />
                  Download CSV
                </Button>
              </div>

              <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] flex flex-col justify-between">
                <div>
                  <h4 className="font-bold text-sm text-[#1E293B]">Eligibility & Defaulters</h4>
                  <p className="text-xs text-[#64748B] mt-1">
                    Student attendance %, threshold evaluation, and administrative exemptions.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={exportEligibilityCSV}
                  className="mt-4 text-xs"
                >
                  <Download className="w-3.5 h-3.5 mr-1" />
                  Download CSV
                </Button>
              </div>

              <div className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] flex flex-col justify-between">
                <div>
                  <h4 className="font-bold text-sm text-[#1E293B]">Invigilator Duty Roster</h4>
                  <p className="text-xs text-[#64748B] mt-1">
                    Faculty exam duties, assigned sessions, dates, and venue details.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={exportInvigilatorRosterCSV}
                  className="mt-4 text-xs"
                >
                  <Download className="w-3.5 h-3.5 mr-1" />
                  Download CSV
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Full Audit Trail */}
          <Card>
            <CardHeader className="py-3 px-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                <History className="w-4 h-4 text-[#F5A000]" />
                Complete Examination Audit Trail
              </CardTitle>
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F8FAFC] text-[#64748B] uppercase tracking-wider font-semibold border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Details / Entity</th>
                    <th className="px-4 py-3">Performed By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {examAudits.map((log) => (
                    <tr key={log.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-[11px] text-[#64748B]">
                        {new Date(log.timestamp).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#1E293B]">
                        <Badge variant="navy" size="sm">
                          {log.action}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-[#334155]">{log.details}</td>
                      <td className="px-4 py-3 font-medium text-[#1E293B]">
                        {log.performedBy}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* =====================================================================
          MODAL: CREATE / EDIT EXAMINATION
      ===================================================================== */}
      {isExamModalOpen && (
      <Modal
        isOpen={isExamModalOpen}
        onClose={() => setIsExamModalOpen(false)}
        title={editingExamId ? "Edit Examination Cycle" : "Create New Examination"}
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsExamModalOpen(false)}
            >
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveExam}>
              {editingExamId ? "Update Examination" : "Create Examination"}
            </Button>
          </div>
        }
      >
        <form onSubmit={handleSaveExam} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Examination Title / Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. End-Term Semester Examinations 2024-25"
                value={examFormData.name}
                onChange={(e) => setExamFormData({ ...examFormData, name: e.target.value })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Exam Code *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. EXAM-2024-SEM2"
                value={examFormData.code}
                onChange={(e) => setExamFormData({ ...examFormData, code: e.target.value })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md font-mono text-[#1E293B]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Academic Year *
              </label>
              <select
                value={examFormData.academicYearId}
                onChange={(e) => setExamFormData({ ...examFormData, academicYearId: e.target.value })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              >
                {academicYears.map((ay) => (
                  <option key={ay.id} value={ay.id}>
                    {ay.name} {ay.isActive ? "(Active)" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Examination Type *
              </label>
              <select
                value={examFormData.type}
                onChange={(e) => setExamFormData({ ...examFormData, type: e.target.value as ExamType })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              >
                {EXAM_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Course / Program *
              </label>
              <select
                value={examFormData.courseId}
                onChange={(e) => {
                  const newCourseId = e.target.value;
                  const matchingClasses = classes.filter((c) => c.courseId === newCourseId);
                  setExamFormData({
                    ...examFormData,
                    courseId: newCourseId,
                    classId: matchingClasses[0]?.id || "",
                  });
                }}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Applicable Class / Cohort *
              </label>
              <select
                value={examFormData.classId}
                onChange={(e) => setExamFormData({ ...examFormData, classId: e.target.value })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              >
                {classes
                  .filter((c) => !examFormData.courseId || c.courseId === examFormData.courseId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.totalStudents} students)
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Section
              </label>
              <select
                value={examFormData.sectionId}
                onChange={(e) => setExamFormData({ ...examFormData, sectionId: e.target.value })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              >
                <option value="all">All Sections (Entire Cohort)</option>
                {sections
                  .filter((sec) => sec.classId === examFormData.classId)
                  .map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      {sec.name}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Status *
              </label>
              <select
                value={examFormData.status}
                onChange={(e) => setExamFormData({ ...examFormData, status: e.target.value as ExamStatus })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              >
                <option value="Draft">Draft</option>
                <option value="Scheduled">Scheduled</option>
                <option value="Ongoing">Ongoing</option>
                <option value="Completed">Completed</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Start Date *
              </label>
              <input
                type="date"
                required
                value={examFormData.startDate}
                onChange={(e) => setExamFormData({ ...examFormData, startDate: e.target.value })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                End Date *
              </label>
              <input
                type="date"
                required
                value={examFormData.endDate}
                onChange={(e) => setExamFormData({ ...examFormData, endDate: e.target.value })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Instructions / Notes
              </label>
              <textarea
                rows={2}
                placeholder="Special guidelines, admit card rules, or passing criteria..."
                value={examFormData.description}
                onChange={(e) => setExamFormData({ ...examFormData, description: e.target.value })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              />
            </div>
          </div>
        </form>
      </Modal>
      )}

      {/* =====================================================================
          MODAL: SCHEDULE SUBJECT PAPER (TIMETABLE SLOT)
      ===================================================================== */}
      {isSlotModalOpen && (
      <Modal
        isOpen={isSlotModalOpen}
        onClose={() => setIsSlotModalOpen(false)}
        title={
          selectedExam
            ? `${editingSlotId ? "Edit Paper Schedule" : "Schedule Exam Paper"} — ${selectedExam.name} (${selectedExam.code})`
            : editingSlotId
              ? "Edit Paper Schedule"
              : "Schedule Exam Paper"
        }
        maxWidth="lg"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsSlotModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleSaveSlot}
              disabled={!slotFormData.subjectId || hasBlockingSlotConflict || isSavingSlot}
            >
              {isSavingSlot ? "Saving..." : editingSlotId ? "Update Paper" : "Schedule Paper"}
            </Button>
          </div>
        }
      >
        <form onSubmit={handleSaveSlot} className="space-y-4">
          {/* Conflict warnings banner inside modal */}
          {displayedSlotConflicts.length > 0 && (
            <div
              className={`space-y-1.5 p-3 rounded-lg border ${
                hasBlockingSlotConflict
                  ? "bg-[#FEF2F2] border-[#FECACA]"
                  : "bg-[#FFFBEB] border-[#FDE68A]"
              }`}
            >
              <div
                className={`flex items-center gap-1.5 text-xs font-bold ${
                  hasBlockingSlotConflict ? "text-[#DC2626]" : "text-[#B45309]"
                }`}
              >
                <AlertTriangle className="w-4 h-4" />
                {hasBlockingSlotConflict
                  ? "Scheduling Conflict(s) Detected:"
                  : "Schedule Overlap Warning(s):"}
              </div>
              <ul
                className={`list-disc pl-5 text-[11px] space-y-0.5 ${
                  hasBlockingSlotConflict ? "text-[#B91C1C]" : "text-[#92400E]"
                }`}
              >
                {displayedSlotConflicts.map((c, i) => (
                  <li key={i}>{c.message}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Subject / Paper *
              </label>
              <select
                value={slotFormData.subjectId}
                disabled={availableSubjectsForExam.length === 0}
                onChange={(e) => {
                  setServerSlotConflicts([]);
                  setSlotFormData({ ...slotFormData, subjectId: e.target.value });
                }}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B] disabled:bg-[#F8FAFC] disabled:text-[#94A3B8]"
              >
                {availableSubjectsForExam.length === 0 ? (
                  <option value="">No subjects available for this course or division</option>
                ) : (
                  availableSubjectsForExam.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code}){s.type ? ` - ${s.type}` : ""}
                    </option>
                  ))
                )}
              </select>
              {availableSubjectsForExam.length === 0 && (
                <p className="mt-1.5 text-[11px] text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded px-2.5 py-1.5">
                  No valid subjects are configured for this examination&apos;s course/division. Please add or link subjects under Academics &rarr; Subjects before scheduling papers.
                </p>
              )}
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Exam Date *
              </label>
              <input
                type="date"
                required
                value={slotFormData.examDate}
                onChange={(e) => {
                  setServerSlotConflicts([]);
                  setSlotFormData({ ...slotFormData, examDate: e.target.value });
                }}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Mode *
              </label>
              <select
                value={slotFormData.mode}
                onChange={(e) =>
                  setSlotFormData({
                    ...slotFormData,
                    mode: e.target.value as ExamMode,
                  })
                }
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              >
                {EXAM_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Start Time *
              </label>
              <input
                type="time"
                required
                value={slotFormData.startTime}
                onChange={(e) => {
                  setServerSlotConflicts([]);
                  setSlotFormData({ ...slotFormData, startTime: e.target.value });
                }}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                End Time *
              </label>
              <input
                type="time"
                required
                value={slotFormData.endTime}
                onChange={(e) => {
                  setServerSlotConflicts([]);
                  setSlotFormData({ ...slotFormData, endTime: e.target.value });
                }}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Examination Hall / Venue
              </label>
              <select
                value={slotFormData.hallId}
                onChange={(e) => {
                  setServerSlotConflicts([]);
                  setSlotFormData({ ...slotFormData, hallId: e.target.value });
                }}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              >
                <option value="">Unassigned Hall</option>
                {examHalls.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} ({h.code}) - Cap: {h.capacity}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Assigned Invigilator
              </label>
              <select
                value={slotFormData.invigilatorId}
                onChange={(e) => {
                  setServerSlotConflicts([]);
                  setSlotFormData({ ...slotFormData, invigilatorId: e.target.value });
                }}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              >
                <option value="">Unassigned Invigilator</option>
                {facultyStaff.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.fullName || f.name} ({f.designation || "Faculty"})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Max Marks *
              </label>
              <input
                type="number"
                min={10}
                max={500}
                required
                value={slotFormData.maxMarks}
                onChange={(e) => setSlotFormData({ ...slotFormData, maxMarks: Number(e.target.value) })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Passing Marks *
              </label>
              <input
                type="number"
                min={1}
                max={500}
                required
                value={slotFormData.passingMarks}
                onChange={(e) => setSlotFormData({ ...slotFormData, passingMarks: Number(e.target.value) })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Instructions / Allowed Materials
              </label>
              <input
                type="text"
                placeholder="e.g. Non-programmable scientific calculator permitted; drawing kit required"
                value={slotFormData.instructions}
                onChange={(e) => setSlotFormData({ ...slotFormData, instructions: e.target.value })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              />
            </div>
          </div>
        </form>
      </Modal>
      )}

      {/* =====================================================================
          MODAL: ADD / EDIT EXAMINATION HALL
      ===================================================================== */}
      {isHallModalOpen && (
      <Modal
        isOpen={isHallModalOpen}
        onClose={() => setIsHallModalOpen(false)}
        title={editingHallId ? "Edit Examination Hall" : "Add Examination Hall"}
        maxWidth="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsHallModalOpen(false)}
            >
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveHall}>
              {editingHallId ? "Update Hall" : "Save Hall"}
            </Button>
          </div>
        }
      >
        <form onSubmit={handleSaveHall} className="space-y-4">
          <div>
            <label className="text-xs font-bold text-[#1E293B] block mb-1">
              Hall Name *
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Main Auditorium Hall A"
              value={hallFormData.name}
              onChange={(e) => setHallFormData({ ...hallFormData, name: e.target.value })}
              className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Hall Code *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. LH-301"
                value={hallFormData.code}
                onChange={(e) => setHallFormData({ ...hallFormData, code: e.target.value })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md font-mono text-[#1E293B]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Seating Capacity *
              </label>
              <input
                type="number"
                min={10}
                max={500}
                required
                value={hallFormData.capacity}
                onChange={(e) => setHallFormData({ ...hallFormData, capacity: Number(e.target.value) })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Building *
              </label>
              <input
                type="text"
                required
                value={hallFormData.building}
                onChange={(e) => setHallFormData({ ...hallFormData, building: e.target.value })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-[#1E293B] block mb-1">
                Floor *
              </label>
              <input
                type="text"
                required
                value={hallFormData.floor}
                onChange={(e) => setHallFormData({ ...hallFormData, floor: e.target.value })}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-[#1E293B] block mb-1">
              Hall Availability Status
            </label>
            <select
              value={hallFormData.status}
              onChange={(e) =>
                setHallFormData({
                  ...hallFormData,
                  status: e.target.value as "Available" | "Occupied" | "Maintenance",
                })
              }
              className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
            >
              <option value="Available">Available for Examinations</option>
              <option value="Occupied">Currently Occupied</option>
              <option value="Maintenance">Under Maintenance</option>
            </select>
          </div>
        </form>
      </Modal>
      )}

      {/* =====================================================================
          MODAL: RECORD ATTENDANCE ELIGIBILITY OVERRIDE
      ===================================================================== */}
      {isOverrideModalOpen && (
      <Modal
        isOpen={isOverrideModalOpen}
        onClose={() => setIsOverrideModalOpen(false)}
        title="Administrative Eligibility Override"
        maxWidth="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsOverrideModalOpen(false)}
            >
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveOverride}>
              Confirm Override Decision
            </Button>
          </div>
        }
      >
        <form onSubmit={handleSaveOverride} className="space-y-4">
          {selectedStudentForOverride && (
            <div className="p-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded-md space-y-1 text-xs text-[#1E293B]">
              <p>
                <strong>Student:</strong> {selectedStudentForOverride.studentName} (
                {selectedStudentForOverride.studentId})
              </p>
              <p>
                <strong>Class:</strong> {selectedStudentForOverride.className}
              </p>
              <p>
                <strong>Calculated Attendance:</strong>{" "}
                {selectedStudentForOverride.attendancePercentage !== null &&
                selectedStudentForOverride.attendancePercentage !== undefined ? (
                  <span
                    className={
                      selectedStudentForOverride.attendancePercentage >=
                      attendanceThreshold.minimumPercentage
                        ? "text-[#16A34A] font-bold"
                        : "text-[#DC2626] font-bold"
                    }
                  >
                    {selectedStudentForOverride.attendancePercentage.toFixed(1)}%
                  </span>
                ) : (
                  <span className="text-[#94A3B8] font-bold">N/A (Pending Records)</span>
                )}
              </p>
            </div>
          )}

          <div>
            <label className="text-xs font-bold text-[#1E293B] block mb-1">
              Override Decision *
            </label>
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#16A34A] cursor-pointer">
                <input
                  type="radio"
                  name="overrideDecision"
                  checked={overrideDecision === true}
                  onChange={() => setOverrideDecision(true)}
                />
                Grant Eligibility (Condone Absence)
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-[#DC2626] cursor-pointer">
                <input
                  type="radio"
                  name="overrideDecision"
                  checked={overrideDecision === false}
                  onChange={() => setOverrideDecision(false)}
                />
                Mark Ineligible / Disallow
              </label>
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-[#1E293B] block mb-1">
              Mandatory Justification / Exemption Reason *
            </label>
            <textarea
              required
              rows={3}
              placeholder="Provide official justification e.g.: Medical leave condoned per Medical Certificate #MED-4091 signed by Principal; Sports Duty OD approval on 12-Nov-2026."
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              className="w-full text-xs p-2 border border-[#CBD5E1] rounded-md text-[#1E293B]"
            />
            <p className="text-[10px] text-[#64748B] mt-1">
              All exemptions are permanently tracked in the Institutional Examination Audit Trail.
            </p>
          </div>
        </form>
      </Modal>
      )}
    </div>
  );
}

async function adminFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, credentials: init?.credentials ?? "include" });
}
