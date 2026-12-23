"use client";

import React, { useState, useMemo, useEffect, useCallback } from "react";
import Link from "next/link";
import { useAdminPermissions, useAdminRole } from "@/components/layout/AdminLayout";
import { useInstitution } from "@/lib/store";
import { useDivision, ALL_DIVISIONS_ID } from "@/lib/division-store";
import { isFeatureEnabled } from "@/lib/institution-type-config";
import {
  calculateChildAgeLabel,
  DEFAULT_HIGHER_SECONDARY_STREAMS,
  getDivisionAdmissionFormLabels,
  getDivisionDefaultDocumentNames,
  MONTESSORI_AGE_GROUPS,
  resolveAdmissionDivisionType,
  type AdmissionDivisionType,
} from "@/lib/admissions/division-form-config";
import { downloadCentralExport } from "@/lib/utils/export-client";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { DepartmentStaffPanel } from "@/components/admin/DepartmentStaffPanel";
import { AdmissionEnquiriesPanel, type SeatAvailabilityItem } from "@/components/admin/AdmissionEnquiriesPanel";
import { TabParamSync } from "@/components/shared/TabParamSync";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";

const ADMISSIONS_TABS = ["overview", "enquiries", "applications", "documents", "followups", "history", "team"] as const;
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert } from "@/components/ui/alert";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from "@/components/ui/table";
import {
  UserPlus,
  Plus,
  Search,
  CheckCircle2,
  FileText,
  UserCheck,
  Eye,
  Edit2,
  Trash2,
  GraduationCap,
  Phone,
  Mail,
  MapPin,
  Upload,
  Check,
  X,
  History,
  ShieldCheck,
  ArrowRight,
  Download,
  Clock,
} from "lucide-react";
import {
  AdmissionApplication,
  AdmissionStatus,
  DocumentSubmissionStatus,
} from "@/types/institution";

type AdmissionDepartmentOption = {
  id: string;
  name: string;
  code: string;
  divisionId: string | null;
};

function mapApiAdmission(item: any): AdmissionApplication {
  const normStatus = (s: string): AdmissionStatus => {
    const upper = (s || "SUBMITTED").toUpperCase();
    if (upper === "SUBMITTED") return "Submitted";
    if (upper === "UNDER_REVIEW") return "Under Review";
    if (upper === "APPROVED") return "Approved";
    if (upper === "REJECTED") return "Rejected";
    if (upper === "WAITLISTED") return "Waitlisted";
    if (upper === "ENROLLED") return "Approved";
    return "Submitted";
  };

  const defaultDocs: DocumentSubmissionStatus[] = [
    { documentName: "10th Grade Marksheet", isSubmitted: false },
    { documentName: "12th Grade Marksheet", isSubmitted: false },
    { documentName: "Transfer Certificate (TC)", isSubmitted: false },
    { documentName: "Aadhaar Card / ID Proof", isSubmitted: false },
  ];

  let resolvedDocs: DocumentSubmissionStatus[] = defaultDocs;
  let parsedRaw = item.documents;
  if (!parsedRaw && item.documentsJson) {
    try {
      parsedRaw = typeof item.documentsJson === "string" ? JSON.parse(item.documentsJson) : item.documentsJson;
    } catch {}
  }
  if (Array.isArray(parsedRaw) && parsedRaw.length > 0) {
    resolvedDocs = parsedRaw.map((d: any, idx: number) => ({
      id: d.id ? String(d.id) : `doc-${idx + 1}`,
      documentName: String(d.documentName || "Document"),
      isSubmitted: Boolean(d.isSubmitted || d.hasFile),
      verificationStatus:
        d.verificationStatus === "VERIFIED" || d.verificationStatus === "REJECTED" || d.verificationStatus === "PENDING"
          ? d.verificationStatus
          : "PENDING",
      rejectionReason: d.rejectionReason ? String(d.rejectionReason) : undefined,
      verifiedByUserId: d.verifiedByUserId ? String(d.verifiedByUserId) : undefined,
      verifiedByName: d.verifiedByName ? String(d.verifiedByName) : undefined,
      verifiedAt: d.verifiedAt ? String(d.verifiedAt) : undefined,
      uploadedAt: d.uploadedAt ? String(d.uploadedAt) : undefined,
      fileName: d.fileName ? String(d.fileName) : undefined,
      mimeType: d.mimeType ? String(d.mimeType) : undefined,
      fileSizeBytes: typeof d.fileSizeBytes === "number" ? d.fileSizeBytes : undefined,
      hasFile: Boolean(d.hasFile),
      previewUrl: d.previewUrl ? String(d.previewUrl) : undefined,
      downloadUrl: d.downloadUrl ? String(d.downloadUrl) : undefined,
    }));
  }

  const fullName = item.fullName || `${item.firstName || ""} ${item.lastName || ""}`.trim() || "Applicant";
  return {
    id: item.id,
    applicationNumber: item.applicationNumber || `APP-${item.id.slice(0, 6)}`,
    applicantFirstName: item.firstName || "",
    applicantLastName: item.lastName || "",
    applicantFullName: fullName,
    dob: item.dob ? new Date(item.dob).toISOString().split("T")[0] : "2006-01-01",
    gender: item.gender === "FEMALE" ? "Female" : item.gender === "OTHER" ? "Other" : "Male",
    email: item.email || "",
    phone: item.phone || "",
    addressLine: item.addressLine || "",
    city: item.city || "Bengaluru",
    state: item.state || "Karnataka",
    postalCode: item.postalCode || "560001",
    guardianName: item.guardianName || "Guardian",
    guardianRelation: (item.guardianRelationship as any) || "Father",
    guardianPhone: item.guardianPhone || item.phone || "",
    guardianEmail: item.guardianEmail || item.email || "",
    guardianOccupation: item.guardianOccupation || "",
    divisionId: item.divisionId || item.course?.divisionId || undefined,
    divisionType: item.divisionType || undefined,
    appliedClassId: item.appliedClassId || undefined,
    classAppliedFor: item.classAppliedFor || undefined,
    stream: item.stream || undefined,
    montessoriLevel: item.montessoriLevel || undefined,
    ageGroup: item.ageGroup || undefined,
    departmentId: item.department?.id || item.departmentId || "",
    departmentName: item.department?.name || item.departmentName || "Department",
    courseId: item.courseId || "",
    courseName: item.course?.name || "General Studies",
    academicYearId: item.academicYearId || "",
    academicYearName: item.academicYear?.name || "2026-27",
    previousSchoolOrCollege: item.previousSchoolOrCollege || "",
    previousClassCompleted: item.previousClassCompleted || "",
    previousBoardOrUniversity: item.previousBoardOrUniversity || "",
    previousScorePercentage:
      item.previousScorePercentage !== undefined && item.previousScorePercentage !== null
        ? Number(item.previousScorePercentage)
        : 0,
    passingYear:
      item.passingYear !== undefined && item.passingYear !== null
        ? Number(item.passingYear)
        : 2026,
    qualificationDetails: item.qualificationDetails || "",
    appliedDate: item.createdAt ? new Date(item.createdAt).toISOString().split("T")[0] : new Date().toISOString().split("T")[0],
    status: normStatus(item.status),
    statusHistory: [],
    documents: resolvedDocs,
    documentStatus: item.documentStatus || "PENDING",
    isConvertedToStudent: Boolean(item.convertedStudentId || item.status === "ENROLLED"),
    convertedStudentId: item.convertedStudentId || undefined,
    convertedStudent: item.convertedStudent || null,
  } as any;
}

export default function AdmissionsPage() {
  const adminRole = useAdminRole();
  const adminPermissions = useAdminPermissions();
  const { institutionKind } = useInstitution();
  const { activeDivisionId, activeDivision, divisions } = useDivision();
  const isSchool = institutionKind === "SCHOOL";
  const showEnquiriesTab =
    isSchool || (Boolean(activeDivisionId) && activeDivisionId !== ALL_DIVISIONS_ID);
  const showDepartmentField = isFeatureEnabled(institutionKind, "departments");
  const canImportStudents = hasPermission(adminPermissions, PERMISSIONS.STUDENTS_IMPORT, adminRole);
  const canApproveAdmissions = hasPermission(adminPermissions, PERMISSIONS.ADMISSIONS_APPROVE, adminRole);
  const [admissions, setAdmissions] = useState<AdmissionApplication[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [assignableDepartments, setAssignableDepartments] = useState<AdmissionDepartmentOption[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [academicYears, setAcademicYears] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [sections, setSections] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [admissionsError, setAdmissionsError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"overview" | "enquiries" | "applications" | "documents" | "followups" | "history" | "team">("applications");
  const [seatAvailability, setSeatAvailability] = useState<SeatAvailabilityItem[]>([]);
  const [commStatusMsg, setCommStatusMsg] = useState<string | null>(null);
  const [assessmentDateInput, setAssessmentDateInput] = useState("");
  const [assessmentScoreInput, setAssessmentScoreInput] = useState("");
  const [interviewerInput, setInterviewerInput] = useState("");
  const [followUps, setFollowUps] = useState<any[]>([]);
  const [followUpActionRequired, setFollowUpActionRequired] = useState<any[]>([]);
  const [followUpNotifHistory, setFollowUpNotifHistory] = useState<any[]>([]);
  const [followUpSummary, setFollowUpSummary] = useState({
    total: 0,
    pending: 0,
    dueToday: 0,
    overdue: 0,
    upcoming: 0,
    completed: 0,
    cancelled: 0,
    actionRequiredCount: 0,
  });
  const [followUpFilter, setFollowUpFilter] = useState<"ALL" | "PENDING" | "DUE_TODAY" | "OVERDUE" | "UPCOMING" | "COMPLETED">("ALL");
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [followUpAppId, setFollowUpAppId] = useState("");
  const [followUpDate, setFollowUpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [followUpNextDate, setFollowUpNextDate] = useState("");
  const [followUpChannel, setFollowUpChannel] = useState("PHONE");
  const [followUpNotes, setFollowUpNotes] = useState("");
  const [followUpActionBusy, setFollowUpActionBusy] = useState(false);
  const [followUpErrorMsg, setFollowUpErrorMsg] = useState<string | null>(null);
  const [completingFollowUp, setCompletingFollowUp] = useState<any | null>(null);
  const [completionOutcomeInput, setCompletionOutcomeInput] = useState("");
  const [completionNextDateInput, setCompletionNextDateInput] = useState("");
  const [reschedulingFollowUp, setReschedulingFollowUp] = useState<any | null>(null);
  const [rescheduleDateInput, setRescheduleDateInput] = useState("");
  const [rescheduleNotesInput, setRescheduleNotesInput] = useState("");

  useEffect(() => {
    if (!showEnquiriesTab && activeTab === "enquiries") {
      setActiveTab("applications");
    }
  }, [showEnquiriesTab, activeTab]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const tab = new URLSearchParams(window.location.search).get("tab");
      if (
        tab === "overview" ||
        (tab === "enquiries" && showEnquiriesTab) ||
        tab === "applications" ||
        tab === "documents" ||
        tab === "followups" ||
        tab === "history"
      ) {
        setActiveTab(tab);
      }
    }
  }, [showEnquiriesTab]);

  const divisionScopedCourses = useMemo(() => {
    if (!activeDivisionId || activeDivisionId === ALL_DIVISIONS_ID) {
      return courses;
    }
    return courses.filter((c) =>
      divisions.length <= 1 ? !c.divisionId || c.divisionId === activeDivisionId : c.divisionId === activeDivisionId
    );
  }, [courses, activeDivisionId, divisions.length]);

  const divisionScopedClasses = useMemo(() => {
    if (!activeDivisionId || activeDivisionId === ALL_DIVISIONS_ID) {
      return classes;
    }
    return classes.filter((cl) =>
      divisions.length <= 1 ? !cl.divisionId || cl.divisionId === activeDivisionId : cl.divisionId === activeDivisionId
    );
  }, [classes, activeDivisionId, divisions.length]);

  const divisionScopedSeats = useMemo(() => {
    if (!activeDivisionId || activeDivisionId === ALL_DIVISIONS_ID) {
      return seatAvailability;
    }
    return seatAvailability.filter((s) =>
      divisions.length <= 1 ? !s.divisionId || s.divisionId === activeDivisionId : s.divisionId === activeDivisionId
    );
  }, [seatAvailability, activeDivisionId, divisions.length]);

  const divisionScopedAssignableDepartments = useMemo(() => {
    if (!activeDivisionId || activeDivisionId === ALL_DIVISIONS_ID) {
      return assignableDepartments;
    }
    return assignableDepartments.filter((d) => !d.divisionId || d.divisionId === activeDivisionId);
  }, [assignableDepartments, activeDivisionId]);

  const activeEffectiveDivisionType = useMemo<AdmissionDivisionType>(
    () => resolveAdmissionDivisionType(activeDivision?.type ?? null, institutionKind),
    [activeDivision?.type, institutionKind]
  );

  const resolveAppDivisionType = (app: AdmissionApplication): AdmissionDivisionType => {
    if (app.divisionType) {
      return resolveAdmissionDivisionType(app.divisionType, institutionKind);
    }
    const matchedDiv =
      divisions.find((d) => d.id === app.divisionId) ||
      divisions.find((d) => d.id === courses.find((c) => c.id === app.courseId)?.divisionId);
    return resolveAdmissionDivisionType(matchedDiv?.type ?? null, institutionKind);
  };

  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [selectedApp, setSelectedApp] = useState<AdmissionApplication | null>(null);

  const loadFollowUpOverview = useCallback(async () => {
    try {
      const qs =
        activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID
          ? `?divisionId=${encodeURIComponent(activeDivisionId)}`
          : "";
      const headers: Record<string, string> = {};
      if (activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID) {
        headers["x-division-id"] = activeDivisionId;
      }
      const res = await adminFetch(`/api/admin/admissions/followups${qs}`, {
        cache: "no-store",
        headers,
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && json.data) {
        if (Array.isArray(json.data.followUps)) setFollowUps(json.data.followUps);
        if (Array.isArray(json.data.actionRequired)) setFollowUpActionRequired(json.data.actionRequired);
        if (Array.isArray(json.data.notificationHistory)) setFollowUpNotifHistory(json.data.notificationHistory);
        if (json.data.summary) setFollowUpSummary(json.data.summary);
      }
    } catch {
      // Non-fatal; admissions list still loads
    }
  }, [activeDivisionId]);

  const loadAdmissions = useCallback(async () => {
    try {
      setIsLoading(true);
      setAdmissionsError(null);
      const res = await adminFetch("/api/admin/admissions?includeMeta=true&includeHistory=true");
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setAdmissions(json.data.map(mapApiAdmission));
        setSelectedApp((prev) => {
          if (!prev) return prev;
          const refreshed = json.data.find((item: any) => item.id === prev.id);
          return refreshed ? mapApiAdmission(refreshed) : prev;
        });
        if (json.meta) {
          if (Array.isArray(json.meta.departments)) setDepartments(json.meta.departments);
          if (Array.isArray(json.meta.assignableDepartments)) setAssignableDepartments(json.meta.assignableDepartments);
          if (Array.isArray(json.meta.courses)) setCourses(json.meta.courses);
          if (Array.isArray(json.meta.academicYears)) setAcademicYears(json.meta.academicYears);
          if (Array.isArray(json.meta.classes)) setClasses(json.meta.classes);
          if (Array.isArray(json.meta.sections)) setSections(json.meta.sections);
        }
        if (Array.isArray(json.seatAvailability)) setSeatAvailability(json.seatAvailability);
        if (Array.isArray(json.auditLogs)) setAuditLogs(json.auditLogs);
      } else if (!json.success) {
        setAdmissionsError(json.error || "Failed to load admissions.");
      }
    } catch (err: any) {
      console.error("Failed to load admissions:", err);
      setAdmissionsError(err?.message || "Failed to load admissions.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const refreshAdmissions = async () => {
    await Promise.all([loadAdmissions(), loadFollowUpOverview()]);
  };
  const isAdmissionsLoading = isLoading;

  const loadAcademics = useCallback(async () => {
    // Academic metadata is now loaded via /api/admin/admissions?includeMeta=true
    // so departmental Admissions Officers never hit 403 on /api/admin/academics/*.
  }, []);

  useEffect(() => {
    loadAdmissions();
    loadAcademics();
  }, [loadAdmissions, loadAcademics]);

  useEffect(() => {
    loadFollowUpOverview();
  }, [loadFollowUpOverview]);

  // Search and Filter States
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [deptFilter, setDeptFilter] = useState<string>("ALL");
  const [courseFilter, setCourseFilter] = useState<string>("ALL");

  // Modal States
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<AdmissionApplication | null>(null);

  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [statusToUpdate, setStatusToUpdate] = useState<AdmissionStatus>("Approved");
  const [statusRemarks, setStatusRemarks] = useState("");
  const [statusError, setStatusError] = useState("");

  const [isConvertModalOpen, setIsConvertModalOpen] = useState(false);
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedSectionId, setSelectedSectionId] = useState("");
  const [customRollNumber, setCustomRollNumber] = useState("");
  const [convertResult, setConvertResult] = useState<{ success: boolean; message: string; studentId?: string } | null>(null);

  // Form State
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [dob, setDob] = useState("2008-05-15");
  const [gender, setGender] = useState<"Male" | "Female" | "Other">("Male");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("+91 ");
  const [addressLine, setAddressLine] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [state, setState] = useState("Karnataka");
  const [postalCode, setPostalCode] = useState("560001");

  const [guardianName, setGuardianName] = useState("");
  const [guardianRelation, setGuardianRelation] = useState<"Father" | "Mother" | "Local Guardian" | "Legal Guardian">("Father");
  const [guardianPhone, setGuardianPhone] = useState("+91 ");
  const [guardianEmail, setGuardianEmail] = useState("");
  const [guardianOccupation, setGuardianOccupation] = useState("");

  const [selectedDeptId, setSelectedDeptId] = useState("");
  const selectedDepartmentIsAssignable = divisionScopedAssignableDepartments.some(
    (department) => department.id === selectedDeptId
  );
  const [selectedCourseId, setSelectedCourseId] = useState(courses[0]?.id || "");
  const [appliedClassId, setAppliedClassId] = useState("");
  const [selectedStream, setSelectedStream] = useState("");
  const [montessoriAgeGroup, setMontessoriAgeGroup] = useState<string>(MONTESSORI_AGE_GROUPS[1]);
  const [previousClassCompleted, setPreviousClassCompleted] = useState("");
  const [qualificationDetails, setQualificationDetails] = useState("");
  const [documentsTouched, setDocumentsTouched] = useState(false);
  const [divisionSwitchNotice, setDivisionSwitchNotice] = useState<string | null>(null);
  const [lastModalDivisionKey, setLastModalDivisionKey] = useState<string>("");
  const [selectedAYId, setSelectedAYId] = useState(
    academicYears.find((ay) => ay.status === "ACTIVE")?.id || academicYears[0]?.id || ""
  );

  const [prevSchool, setPrevSchool] = useState("");
  const [prevBoard, setPrevBoard] = useState("CBSE Class 12");
  const [prevScore, setPrevScore] = useState("85.5");
  const [passingYear, setPassingYear] = useState("2026");

  const [documents, setDocuments] = useState<DocumentSubmissionStatus[]>(
    getDivisionDefaultDocumentNames("COLLEGE").map((name, idx) => ({
      documentName: name,
      isSubmitted: idx !== 2,
    }))
  );

  const [formError, setFormError] = useState("");
  const [saveSuccessMessage, setSaveSuccessMessage] = useState("");
  const [expandedDocAppId, setExpandedDocAppId] = useState<string | null>(null);
  const [markAllConfirmApp, setMarkAllConfirmApp] = useState<AdmissionApplication | null>(null);
  const [isMarkingAllVerified, setIsMarkingAllVerified] = useState(false);
  const [rejectingDocKey, setRejectingDocKey] = useState<{
    appId: string;
    docId: string;
    documentName: string;
  } | null>(null);
  const [rejectionReasonInput, setRejectionReasonInput] = useState("");
  const [docActionBusyKey, setDocActionBusyKey] = useState<string | null>(null);
  const [docActionError, setDocActionError] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    applicationNumber: string;
    doc: DocumentSubmissionStatus;
  } | null>(null);

  const formDivisionType: AdmissionDivisionType = useMemo(() => {
    if (editingApp) {
      if (activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID && activeDivision?.type) {
        return resolveAdmissionDivisionType(activeDivision.type, institutionKind);
      }
      return resolveAppDivisionType(editingApp);
    }
    return activeEffectiveDivisionType;
  }, [editingApp, activeDivisionId, activeDivision?.type, activeEffectiveDivisionType, institutionKind, divisions, courses]);

  const formLabels = useMemo(
    () => getDivisionAdmissionFormLabels(formDivisionType),
    [formDivisionType]
  );

  const formScopedClasses = useMemo(() => {
    if (editingApp) {
      const targetDivId =
        activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID
          ? activeDivisionId
          : editingApp.divisionId || courses.find((c) => c.id === editingApp.courseId)?.divisionId;
      if (targetDivId) {
        return classes.filter((cl) => !cl.divisionId || cl.divisionId === targetDivId);
      }
    }
    return divisionScopedClasses;
  }, [editingApp, activeDivisionId, classes, courses, divisionScopedClasses]);

  const formScopedCourses = useMemo(() => {
    if (editingApp) {
      const targetDivId =
        activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID
          ? activeDivisionId
          : editingApp.divisionId || courses.find((c) => c.id === editingApp.courseId)?.divisionId;
      if (targetDivId) {
        return courses.filter((c) => !c.divisionId || c.divisionId === targetDivId);
      }
    }
    return divisionScopedCourses;
  }, [editingApp, activeDivisionId, courses, divisionScopedCourses]);

  const availableHsecStreams = useMemo(() => {
    const classStreams = formScopedClasses
      .map((cl: any) => String(cl.stream || "").trim())
      .filter(Boolean);
    const merged = Array.from(new Set([...classStreams, ...DEFAULT_HIGHER_SECONDARY_STREAMS]));
    return merged;
  }, [formScopedClasses]);

  // Preserve entered personal/guardian/prior/document fields smoothly when division switches mid-entry
  useEffect(() => {
    const currentDivKey = `${activeDivisionId || "ALL"}::${activeEffectiveDivisionType}`;
    if (!isFormModalOpen || editingApp) {
      setLastModalDivisionKey(currentDivKey);
      return;
    }
    if (lastModalDivisionKey && lastModalDivisionKey !== currentDivKey) {
      setDivisionSwitchNotice(
        `Switched active division to ${activeDivision?.name || activeEffectiveDivisionType.replace(/_/g, " ")}. Your entered applicant, guardian, and document details have been preserved.`
      );
      if (activeEffectiveDivisionType === "COLLEGE") {
        if (!divisionScopedCourses.some((c) => c.id === selectedCourseId)) {
          setSelectedCourseId(divisionScopedCourses[0]?.id || "");
        }
      } else {
        if (!divisionScopedClasses.some((cl) => cl.id === appliedClassId)) {
          const nextCls = divisionScopedClasses[0];
          setAppliedClassId(nextCls?.id || "");
          if (activeEffectiveDivisionType === "HIGHER_SECONDARY") {
            setSelectedStream(nextCls?.stream || DEFAULT_HIGHER_SECONDARY_STREAMS[0]);
          }
          if (nextCls?.courseId) setSelectedCourseId(nextCls.courseId);
        }
      }
      if (!documentsTouched) {
        setDocuments(
          getDivisionDefaultDocumentNames(activeEffectiveDivisionType).map((name) => ({
            documentName: name,
            isSubmitted: false,
          }))
        );
      }
    }
    setLastModalDivisionKey(currentDivKey);
  }, [
    activeDivisionId,
    activeDivision?.name,
    activeEffectiveDivisionType,
    isFormModalOpen,
    editingApp,
    lastModalDivisionKey,
    divisionScopedCourses,
    divisionScopedClasses,
    selectedCourseId,
    appliedClassId,
    documentsTouched,
  ]);

  const divisionScopedAdmissions = useMemo(() => {
    if (!activeDivisionId || activeDivisionId === ALL_DIVISIONS_ID) {
      return admissions;
    }
    return admissions.filter((app) => {
      const appDivId =
        app.divisionId || courses.find((c) => c.id === app.courseId)?.divisionId || null;
      return divisions.length <= 1 ? !appDivId || appDivId === activeDivisionId : appDivId === activeDivisionId;
    });
  }, [admissions, activeDivisionId, courses, divisions.length]);

  const tableLabels = useMemo(
    () => getDivisionAdmissionFormLabels(activeEffectiveDivisionType),
    [activeEffectiveDivisionType]
  );

  // Filtered Admissions List
  const filteredAdmissions = useMemo(() => {
    return divisionScopedAdmissions.filter((app) => {
      const matchesSearch =
        searchQuery === "" ||
        app.applicantFullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        app.applicationNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        app.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
        app.phone.includes(searchQuery);

      const matchesStatus = statusFilter === "ALL" || app.status === statusFilter;
      const matchesDept =
        activeEffectiveDivisionType !== "COLLEGE" ||
        deptFilter === "ALL" ||
        app.departmentId === deptFilter;
      const matchesCourse = courseFilter === "ALL" || app.courseId === courseFilter;

      return matchesSearch && matchesStatus && matchesDept && matchesCourse;
    });
  }, [divisionScopedAdmissions, searchQuery, statusFilter, deptFilter, courseFilter, activeEffectiveDivisionType]);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const handleExport = async () => {
    setExporting(true);
    setExportMsg(null);
    try {
      await downloadCentralExport(
        "admissions",
        {
          search: searchQuery || undefined,
          status: statusFilter !== "ALL" ? statusFilter : undefined,
          courseId: courseFilter !== "ALL" ? courseFilter : undefined,
        },
        "admissions"
      );
      setExportMsg({ type: "success", text: "Export downloaded." });
    } catch (err: any) {
      setExportMsg({ type: "error", text: err?.message || "Export failed." });
    } finally {
      setExporting(false);
    }
  };
  const toggleSelect = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const toggleSelectAll = () => {
    const allSelected = filteredAdmissions.length > 0 && filteredAdmissions.every((a) => selectedIds.includes(a.id));
    setSelectedIds(allSelected ? [] : filteredAdmissions.map((a) => a.id));
  };
  const handleBulkApprove = async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Approve ${selectedIds.length} selected application(s)? This cannot be undone.`)) return;
    try {
      const res = await adminFetch("/api/admin/admissions/bulk-approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds }),
      });
      const json = await res.json();
      if (!json.success) {
        setAdmissionsError(json.error || "Bulk approval failed.");
        return;
      }
      setSelectedIds([]);
      await loadAdmissions();
    } catch (err: any) {
      setAdmissionsError(err?.message || "Bulk approval failed.");
    }
  };

  // Statistics
  const stats = useMemo(() => {
    return {
      total: admissions.length,
      submitted: admissions.filter((a) => a.status === "Submitted").length,
      underReview: admissions.filter((a) => a.status === "Under Review").length,
      approved: admissions.filter((a) => a.status === "Approved").length,
      rejected: admissions.filter((a) => a.status === "Rejected").length,
      waitlisted: admissions.filter((a) => a.status === "Waitlisted").length,
      enrolled: admissions.filter((a) => a.isConvertedToStudent).length,
    };
  }, [admissions]);

  const recentAdmissions = useMemo(
    () => [...admissions]
      .sort((a, b) => new Date(b.appliedDate).getTime() - new Date(a.appliedDate).getTime())
      .slice(0, 5),
    [admissions],
  );

  const openApplicationsWithStatus = (nextStatus: string) => {
    setStatusFilter(nextStatus);
    setActiveTab("applications");
  };

  // Open Add Application Modal
  const handleOpenAddModal = () => {
    const divType = activeEffectiveDivisionType;
    const defaultClass = divisionScopedClasses[0];
    setEditingApp(null);
    setFirstName("");
    setLastName("");
    setDob(
      divType === "MONTESSORI"
        ? "2022-05-15"
        : divType === "SCHOOL"
          ? "2014-05-15"
          : divType === "HIGHER_SECONDARY"
            ? "2010-05-15"
            : "2008-05-15"
    );
    setGender("Male");
    setEmail("");
    setPhone("+91 ");
    setAddressLine("");
    setCity("Bengaluru");
    setState("Karnataka");
    setPostalCode("560001");

    setGuardianName("");
    setGuardianRelation("Father");
    setGuardianPhone("+91 ");
    setGuardianEmail("");
    setGuardianOccupation("");

    setSelectedDeptId(divType === "COLLEGE" ? divisionScopedAssignableDepartments[0]?.id || "" : "");
    setAppliedClassId(divType === "COLLEGE" ? "" : defaultClass?.id || "");
    setSelectedStream(
      divType === "HIGHER_SECONDARY"
        ? defaultClass?.stream || DEFAULT_HIGHER_SECONDARY_STREAMS[0]
        : ""
    );
    setMontessoriAgeGroup(MONTESSORI_AGE_GROUPS[1]);
    setSelectedCourseId(
      divType === "COLLEGE"
        ? divisionScopedCourses[0]?.id || courses[0]?.id || ""
        : defaultClass?.courseId || divisionScopedCourses[0]?.id || ""
    );
    setSelectedAYId(
      academicYears.find((ay) => ay.status === "ACTIVE")?.id || academicYears[0]?.id || ""
    );

    setPrevSchool("");
    setPreviousClassCompleted(divType === "SCHOOL" ? "Previous Grade" : "");
    setPrevBoard(
      divType === "HIGHER_SECONDARY"
        ? "CBSE Class 10"
        : divType === "SCHOOL"
          ? "CBSE"
          : divType === "MONTESSORI"
            ? "English"
            : "CBSE Class 12"
    );
    setPrevScore(divType === "MONTESSORI" ? "" : "85.5");
    setPassingYear("2026");
    setQualificationDetails("");

    const defaultDocNames = getDivisionDefaultDocumentNames(divType);
    setDocuments(
      defaultDocNames.map((name) => ({
        documentName: name,
        isSubmitted: false,
      }))
    );
    setDocumentsTouched(false);
    setDivisionSwitchNotice(null);
    setLastModalDivisionKey(`${activeDivisionId || "ALL"}::${divType}`);
    setFormError("");
    setIsFormModalOpen(true);
  };

  // Open Edit Application Modal
  const handleOpenEditModal = (app: AdmissionApplication) => {
    const appDivType = resolveAppDivisionType(app);
    setEditingApp(app);
    setFirstName(app.applicantFirstName);
    setLastName(app.applicantLastName);
    setDob(app.dob);
    setGender(app.gender);
    setEmail(app.email);
    setPhone(app.phone);
    setAddressLine(app.addressLine);
    setCity(app.city);
    setState(app.state);
    setPostalCode(app.postalCode);

    setGuardianName(app.guardianName);
    setGuardianRelation(app.guardianRelation);
    setGuardianPhone(app.guardianPhone);
    setGuardianEmail(app.guardianEmail);
    setGuardianOccupation(app.guardianOccupation);

    setSelectedDeptId(appDivType === "COLLEGE" ? app.departmentId : "");
    setAppliedClassId(app.appliedClassId || "");
    setSelectedStream(app.stream || "");
    setMontessoriAgeGroup(app.ageGroup || MONTESSORI_AGE_GROUPS[1]);
    setSelectedCourseId(app.courseId);
    setSelectedAYId(app.academicYearId);

    setPrevSchool(app.previousSchoolOrCollege || "");
    setPreviousClassCompleted(app.previousClassCompleted || "");
    setPrevBoard(app.previousBoardOrUniversity || "");
    setPrevScore(
      app.previousScorePercentage !== undefined &&
        app.previousScorePercentage !== null &&
        app.previousScorePercentage > 0
        ? String(app.previousScorePercentage)
        : ""
    );
    setPassingYear(app.passingYear ? String(app.passingYear) : "2026");
    setQualificationDetails(app.qualificationDetails || "");

    const standardDocNames = Array.from(getDivisionDefaultDocumentNames(appDivType));
    let initialDocs: DocumentSubmissionStatus[] = [];
    if (Array.isArray(app.documents) && app.documents.length > 0) {
      initialDocs = app.documents.map((found) => ({
        ...found,
        documentName: String(found.documentName || "Document"),
        isSubmitted: Boolean(found.isSubmitted),
      }));
      for (const name of standardDocNames) {
        if (!initialDocs.some((d) => d.documentName.toLowerCase() === name.toLowerCase())) {
          initialDocs.push({ documentName: name, isSubmitted: false });
        }
      }
    } else {
      initialDocs = standardDocNames.map((name) => ({
        documentName: name,
        isSubmitted: false,
      }));
    }

    setDocuments(initialDocs);
    setDocumentsTouched(true);
    setDivisionSwitchNotice(null);
    setFormError("");
    setIsFormModalOpen(true);
  };

  // Open View Details Modal
  const handleOpenDetails = (app: AdmissionApplication) => {
    setSelectedApp(app);
    setIsDetailModalOpen(true);
  };

  // Open Change Status Modal
  const handleOpenStatusModal = (app: AdmissionApplication) => {
    setSelectedApp(app);
    setStatusToUpdate(app.status);
    setStatusRemarks(app.reviewRemarks || "");
    setStatusError("");
    setIsStatusModalOpen(true);
  };

  // Save Status Change
  const handleSaveStatus = async () => {
    if (!selectedApp) return;
    setStatusError("");
    try {
      const statusMap: Record<string, string> = {
        Approved: "APPROVED",
        "Under Review": "UNDER_REVIEW",
        "Assessment / Interview": "ASSESSMENT_INTERVIEW",
        Submitted: "SUBMITTED",
        Rejected: "REJECTED",
        Waitlisted: "WAITLISTED",
      };
      const apiStatus = statusMap[statusToUpdate] || statusToUpdate.toUpperCase();
      const res = await adminFetch("/api/admin/admissions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: selectedApp.id, status: apiStatus, remarks: statusRemarks }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setStatusError(json?.error || "Failed to update application status.");
        return;
      }
      await loadAdmissions();
      setSelectedApp((prev) =>
        prev
          ? {
              ...prev,
              status: statusToUpdate,
              reviewRemarks: statusRemarks,
            }
          : null
      );
      setIsStatusModalOpen(false);
    } catch (err: any) {
      console.error("Status update error:", err);
      setStatusError(err?.message || "Failed to update application status.");
    }
  };

  // Open Convert to Student Modal
  const handleOpenConvertModal = (app: AdmissionApplication) => {
    setSelectedApp(app);
    setConvertResult(null);

    // Pick a matching class for the course (include classes with no courseId in School mode)
    const courseMatches = classes.filter(
      (c: any) => !app.courseId || !c.courseId || c.courseId === app.courseId
    );
    const candidateClasses = courseMatches.length > 0 ? courseMatches : classes;
    const matchingClass = candidateClasses[0];
    const matchingSection = sections.find((s: any) => s.classId === matchingClass?.id) || sections[0];

    setSelectedClassId(matchingClass?.id || "");
    setSelectedSectionId(matchingSection?.id || "");
    setCustomRollNumber("");
    setIsConvertModalOpen(true);
  };

  // Execute Student Conversion
  const handleExecuteConvert = async () => {
    if (!selectedApp) return;

    try {
      const res = await adminFetch("/api/admin/admissions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedApp.id,
          action: "CONVERT",
          classId: selectedClassId || undefined,
          sectionId: selectedSectionId || undefined,
          rollNumber: customRollNumber.trim() ? customRollNumber.trim() : undefined,
        }),
      });

      const json = await res.json();
      setConvertResult({
        success: Boolean(json.success),
        message: json.message || json.error || "Conversion executed.",
        studentId: json.data?.studentId,
      });

      if (json.success) {
        await loadAdmissions();
        setSelectedApp((prev) =>
          prev
            ? {
                ...prev,
                status: "Approved",
                isConvertedToStudent: true,
                convertedStudentId: json.data?.studentId,
              }
            : null
        );
      }
    } catch (err: any) {
      setConvertResult({ success: false, message: err.message || "Conversion failed." });
    }
  };

  // Form Submission (Add or Edit)
  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    if (!firstName.trim() || !lastName.trim()) {
      setFormError("Applicant first and last name are required.");
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email.trim() || !emailRegex.test(email.trim())) {
      setFormError("A valid applicant email address is required (e.g. name@example.com).");
      return;
    }
    if (!phone.trim() || phone.trim() === "+91") {
      setFormError("Applicant phone number is required.");
      return;
    }
    if (!guardianName.trim()) {
      setFormError("Parent/Guardian name is required.");
      return;
    }

    const matchedClass = formScopedClasses.find((cl: any) => cl.id === appliedClassId);
    const resolvedDivisionId =
      activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID
        ? activeDivisionId
        : editingApp?.divisionId || matchedClass?.divisionId || undefined;

    if (formDivisionType === "COLLEGE") {
      if (!selectedCourseId) {
        setFormError("Please select a Degree Program.");
        return;
      }
    } else if (formDivisionType === "SCHOOL") {
      if (formScopedClasses.length > 0 && !appliedClassId) {
        setFormError("Please select Class / Grade Applied For.");
        return;
      }
    } else if (formDivisionType === "HIGHER_SECONDARY") {
      if (formScopedClasses.length > 0 && !appliedClassId) {
        setFormError("Please select Class 11 / 12 Applied For.");
        return;
      }
      if (!selectedStream.trim()) {
        setFormError("Please select an Academic Stream (Science, Commerce, or Arts).");
        return;
      }
    } else if (formDivisionType === "MONTESSORI") {
      if (formScopedClasses.length > 0 && !appliedClassId) {
        setFormError("Please select a Montessori Level / Casa.");
        return;
      }
    }

    const resolvedCourseId =
      formDivisionType === "COLLEGE"
        ? selectedCourseId || formScopedCourses[0]?.id || courses[0]?.id || ""
        : matchedClass?.courseId || selectedCourseId || formScopedCourses[0]?.id || "";

    const selectedDepartmentId =
      formDivisionType === "COLLEGE"
        ? selectedDepartmentIsAssignable
          ? selectedDeptId
          : editingApp?.departmentId && editingApp.departmentId === selectedDeptId
            ? undefined
            : null
        : null;

    const commonDivisionFields = {
      divisionId: resolvedDivisionId || null,
      divisionType: formDivisionType,
      appliedClassId: formDivisionType === "COLLEGE" ? null : appliedClassId || null,
      classAppliedFor: formDivisionType === "COLLEGE" ? null : matchedClass?.name || null,
      stream: formDivisionType === "HIGHER_SECONDARY" ? selectedStream.trim() : null,
      montessoriLevel:
        formDivisionType === "MONTESSORI"
          ? matchedClass?.gradeLevel || matchedClass?.name || null
          : null,
      ageGroup: formDivisionType === "MONTESSORI" ? montessoriAgeGroup : null,
      previousSchoolOrCollege: prevSchool.trim() || null,
      previousClassCompleted:
        formDivisionType === "SCHOOL" ? previousClassCompleted.trim() || null : null,
      previousBoardOrUniversity: prevBoard.trim() || null,
      previousScorePercentage:
        formDivisionType === "MONTESSORI" || !prevScore.trim() ? null : Number(prevScore),
      passingYear:
        formDivisionType === "MONTESSORI" || !passingYear.trim() ? null : Number(passingYear),
      qualificationDetails: qualificationDetails.trim() || null,
    };

    try {
      if (editingApp) {
        const res = await adminFetch("/api/admin/admissions", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: editingApp.id,
            applicantFirstName: firstName.trim(),
            applicantLastName: lastName.trim(),
            applicantFullName: `${firstName.trim()} ${lastName.trim()}`,
            email: email.trim(),
            phone: phone.trim(),
            dob,
            gender: gender.toUpperCase(),
            addressLine,
            city,
            state,
            postalCode,
            guardianName: guardianName.trim(),
            guardianRelationship: guardianRelation,
            guardianPhone: guardianPhone.trim(),
            guardianEmail: guardianEmail.trim(),
            guardianOccupation: guardianOccupation.trim(),
            courseId: resolvedCourseId || editingApp.courseId,
            academicYearId: selectedAYId || editingApp.academicYearId,
            departmentId: formDivisionType === "COLLEGE" ? selectedDepartmentId : null,
            ...commonDivisionFields,
            documents,
          }),
        });
        const json = await res.json();
        if (!json.success) {
          setFormError(json.error || "Failed to update admission application.");
          return;
        }
      } else {
        const res = await adminFetch("/api/admin/admissions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            applicantName: `${firstName.trim()} ${lastName.trim()}`,
            email: email.trim(),
            phone: phone.trim(),
            courseId: resolvedCourseId || undefined,
            academicYearId: selectedAYId || academicYears[0]?.id || "",
            departmentId: formDivisionType === "COLLEGE" ? selectedDepartmentId : null,
            ...commonDivisionFields,
            gender: gender.toUpperCase(),
            dob: new Date(dob),
            addressLine,
            city,
            state,
            postalCode,
            guardianName: guardianName.trim(),
            guardianRelationship: guardianRelation,
            guardianPhone: guardianPhone.trim(),
            guardianEmail: guardianEmail.trim(),
            guardianOccupation: guardianOccupation.trim(),
            documents,
          }),
        });
        const json = await res.json();
        if (!json.success) {
          setFormError(json.error || "Failed to register admission application.");
          return;
        }
      }

      // Clear filters so a newly created/updated application is visible.
      setStatusFilter("ALL");
      setSearchQuery("");
      setDeptFilter("ALL");
      setCourseFilter("ALL");
      await loadAdmissions();
      setIsFormModalOpen(false);
    } catch (err: any) {
      setFormError(err.message || "Failed to save admission application.");
    }
  };

  const handleDeleteAdmission = async (id: string) => {
    try {
      const res = await adminFetch(`/api/admin/admissions?id=${id}`, { method: "DELETE" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setAdmissionsError(json?.error || "Failed to delete admission application.");
        return;
      }
      await loadAdmissions();
      if (selectedApp?.id === id) {
        setIsDetailModalOpen(false);
        setSelectedApp(null);
      }
    } catch (err: any) {
      console.error("Delete error:", err);
      setAdmissionsError(err?.message || "Failed to delete admission application.");
    }
  };

  // Toggle Document Submission
  const handleToggleDocument = (index: number) => {
    setDocumentsTouched(true);
    setDocuments((prev) => {
      const copy = [...prev];
      const nextSubmitted = !copy[index].isSubmitted;
      copy[index] = {
        ...copy[index],
        isSubmitted: nextSubmitted,
        verificationStatus: nextSubmitted ? copy[index].verificationStatus || "PENDING" : "PENDING",
        verifiedAt: nextSubmitted ? copy[index].verifiedAt : undefined,
      };
      return copy;
    });
  };

  const applyUpdatedDocsToState = (
    applicationId: string,
    nextDocs: DocumentSubmissionStatus[],
    documentStatus: string
  ) => {
    const normalized = nextDocs.map((d, idx) => ({
      ...d,
      id: d.id || `doc-${idx + 1}`,
    }));
    setAdmissions((prev) =>
      prev.map((item) =>
        item.id === applicationId
          ? {
              ...item,
              documents: normalized,
              documentStatus: documentStatus as any,
            }
          : item
      )
    );
    setSelectedApp((prev) =>
      prev && prev.id === applicationId
        ? {
            ...prev,
            documents: normalized,
            documentStatus: documentStatus as any,
          }
        : prev
    );
  };

  const handleVerifySingleDocument = async (
    app: AdmissionApplication,
    doc: DocumentSubmissionStatus,
    status: "VERIFIED" | "REJECTED",
    rejectionReason?: string
  ) => {
    if (!doc.id) return;
    if (status === "REJECTED" && !rejectionReason?.trim()) {
      setDocActionError("Please enter a rejection reason before rejecting a document.");
      return;
    }
    const busyKey = `${app.id}:${doc.id}`;
    setDocActionBusyKey(busyKey);
    setDocActionError(null);
    try {
      const res = await adminFetch("/api/admin/admissions/documents", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicationId: app.id,
          action: "VERIFY_DOCUMENT",
          docId: doc.id,
          status,
          rejectionReason: status === "REJECTED" ? rejectionReason?.trim() : undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setDocActionError(json?.error || "Failed to update document verification status.");
        return;
      }
      if (json.data?.documents) {
        applyUpdatedDocsToState(app.id, json.data.documents, json.data.documentStatus || "PENDING");
      }
      setRejectingDocKey(null);
      setRejectionReasonInput("");
      setSaveSuccessMessage(json.message || "Document verification updated.");
      await loadAdmissions();
    } catch (err: any) {
      setDocActionError(err?.message || "Failed to update document verification status.");
    } finally {
      setDocActionBusyKey(null);
    }
  };

  const handleConfirmMarkAllVerified = async () => {
    if (!markAllConfirmApp) return;
    const targetApp = markAllConfirmApp;
    setIsMarkingAllVerified(true);
    setDocActionError(null);
    try {
      const res = await adminFetch("/api/admin/admissions/documents", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          applicationId: targetApp.id,
          action: "MARK_ALL_VERIFIED",
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setDocActionError(json?.error || "Failed to verify submitted documents.");
        return;
      }
      if (json.data?.documents) {
        applyUpdatedDocsToState(targetApp.id, json.data.documents, json.data.documentStatus || "PENDING");
      }
      setMarkAllConfirmApp(null);
      setSaveSuccessMessage(json.message || `Verified eligible documents for ${targetApp.applicantFullName}.`);
      await loadAdmissions();
    } catch (err: any) {
      setDocActionError(err?.message || "Failed to verify submitted documents.");
    } finally {
      setIsMarkingAllVerified(false);
    }
  };

  const handleUploadAdmissionDocument = async (
    app: AdmissionApplication,
    doc: DocumentSubmissionStatus,
    file: File
  ) => {
    const busyKey = `${app.id}:${doc.id || doc.documentName}:upload`;
    setDocActionBusyKey(busyKey);
    setDocActionError(null);
    try {
      const formData = new FormData();
      formData.append("applicationId", app.id);
      if (doc.id) formData.append("docId", doc.id);
      formData.append("documentName", doc.documentName);
      formData.append("file", file);

      const res = await adminFetch("/api/admin/admissions/documents", {
        method: "POST",
        body: formData,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setDocActionError(json?.error || "Failed to upload document file.");
        return;
      }
      if (json.data?.documents) {
        applyUpdatedDocsToState(app.id, json.data.documents, json.data.documentStatus || "PENDING");
      }
      setSaveSuccessMessage(json.message || `Uploaded ${file.name} for verification.`);
      await loadAdmissions();
    } catch (err: any) {
      setDocActionError(err?.message || "Failed to upload document file.");
    } finally {
      setDocActionBusyKey(null);
    }
  };

  const getDocumentStatusBadge = (docStatus?: string) => {
    const upper = String(docStatus || "PENDING").toUpperCase();
    if (upper === "VERIFIED") {
      return <Badge variant="success">Verified</Badge>;
    }
    if (upper === "PARTIALLY_VERIFIED") {
      return <Badge variant="warning">Partially Verified</Badge>;
    }
    if (upper === "REJECTED") {
      return <Badge variant="error">Rejected</Badge>;
    }
    return <Badge variant="neutral">Pending</Badge>;
  };

  const renderDocumentChecklistPanel = (app: AdmissionApplication) => {
    const submittedDocs = app.documents.filter((d) => d.isSubmitted);
    const verifiedSubmittedCount = submittedDocs.filter((d) => d.verificationStatus === "VERIFIED").length;
    const missingCount = app.documents.filter((d) => !d.isSubmitted).length;
    const hasVerifiablePending = submittedDocs.some((d) => d.verificationStatus !== "VERIFIED");

    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#F1F5F9]">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-[#1E293B]">
              {verifiedSubmittedCount}/{app.documents.length} Verified
            </span>
            <span className="text-[#64748B]">•</span>
            <span className="text-[#64748B]">
              {submittedDocs.length}/{app.documents.length} Submitted
            </span>
            {getDocumentStatusBadge(app.documentStatus)}
          </div>
          <Button
            type="button"
            size="sm"
            variant={hasVerifiablePending ? "primary" : "outline"}
            disabled={!hasVerifiablePending || submittedDocs.length === 0 || isMarkingAllVerified}
            title={
              submittedDocs.length === 0
                ? "No submitted documents to verify"
                : !hasVerifiablePending
                  ? missingCount > 0
                    ? "All submitted documents are verified; missing documents stay unverified"
                    : "All documents are already verified"
                  : "Verify all submitted documents for this application"
            }
            onClick={() => {
              setDocActionError(null);
              setMarkAllConfirmApp(app);
            }}
          >
            <ShieldCheck className="w-3.5 h-3.5 mr-1" />
            {submittedDocs.length === 0
              ? "No Submitted Docs"
              : !hasVerifiablePending
                ? "All Submitted Verified"
                : "Mark All Verified"}
          </Button>
        </div>

        <div className="space-y-2">
          {app.documents.map((doc, idx) => {
            const docKey = doc.id || `doc-${idx + 1}`;
            const busy =
              docActionBusyKey === `${app.id}:${docKey}` ||
              docActionBusyKey === `${app.id}:${docKey}:upload`;
            const isRejectingThis =
              rejectingDocKey?.appId === app.id && rejectingDocKey?.docId === docKey;
            const verificationStatus = doc.verificationStatus || "PENDING";

            return (
              <div
                key={docKey}
                className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[#1E293B]">{doc.documentName}</span>
                      {doc.isSubmitted ? (
                        <Badge variant="info">Submitted</Badge>
                      ) : (
                        <Badge variant="neutral">Missing</Badge>
                      )}
                      {doc.isSubmitted && verificationStatus === "VERIFIED" && (
                        <Badge variant="success">Verified</Badge>
                      )}
                      {doc.isSubmitted && verificationStatus === "REJECTED" && (
                        <Badge variant="error">Rejected</Badge>
                      )}
                      {doc.isSubmitted && verificationStatus === "PENDING" && (
                        <Badge variant="warning">Pending Verification</Badge>
                      )}
                    </div>

                    {doc.fileName && (
                      <p className="text-[11px] text-[#475569] truncate">
                        File: <span className="font-medium">{doc.fileName}</span>
                      </p>
                    )}
                    {doc.isSubmitted && doc.verifiedAt && (
                      <p className="text-[11px] text-[#64748B]">
                        {verificationStatus === "REJECTED" ? "Rejected" : "Verified"} by{" "}
                        <span className="font-medium text-[#1E293B]">
                          {doc.verifiedByName || "Institution Admin"}
                        </span>{" "}
                        on {new Date(doc.verifiedAt).toLocaleString()}
                      </p>
                    )}
                    {doc.isSubmitted && verificationStatus === "REJECTED" && doc.rejectionReason && (
                      <p className="text-[11px] text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded px-2 py-1">
                        Reason: {doc.rejectionReason}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {doc.hasFile && doc.previewUrl && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setPreviewDoc({ applicationNumber: app.applicationNumber, doc })}
                      >
                        <Eye className="w-3.5 h-3.5 mr-1" /> Preview
                      </Button>
                    )}
                    {doc.hasFile && doc.downloadUrl && (
                      <a
                        href={doc.downloadUrl}
                        download={doc.fileName || undefined}
                        className="inline-flex items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1E293B] hover:bg-[#F8FAFC] transition-colors"
                      >
                        <Download className="w-3.5 h-3.5 mr-1" /> Download
                      </a>
                    )}
                    <label className="inline-flex items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1E293B] hover:bg-[#F8FAFC] cursor-pointer transition-colors">
                      <Upload className="w-3.5 h-3.5 mr-1" />
                      <span>{doc.hasFile ? "Replace File" : "Upload File"}</span>
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.txt"
                        className="sr-only"
                        disabled={busy}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) {
                            handleUploadAdmissionDocument(app, { ...doc, id: docKey }, file);
                          }
                        }}
                      />
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!doc.isSubmitted || busy || verificationStatus === "VERIFIED"}
                      className={
                        verificationStatus === "VERIFIED"
                          ? "border-[#BBF7D0] bg-[#DCFCE7] text-[#15803D] disabled:opacity-90"
                          : "text-[#15803D] hover:bg-[#F0FDF4]"
                      }
                      title={
                        !doc.isSubmitted
                          ? "Missing/unsubmitted documents cannot be verified"
                          : verificationStatus === "VERIFIED"
                            ? "Document is already verified"
                            : "Mark this document as verified"
                      }
                      onClick={() =>
                        handleVerifySingleDocument(app, { ...doc, id: docKey }, "VERIFIED")
                      }
                    >
                      <Check className="w-3.5 h-3.5 mr-1 text-[#16A34A]" />
                      {verificationStatus === "VERIFIED" ? "Verified" : "Verify"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!doc.isSubmitted || busy}
                      title={
                        !doc.isSubmitted
                          ? "Missing/unsubmitted documents cannot be rejected"
                          : "Reject document with reason"
                      }
                      className="text-[#DC2626] hover:bg-[#FEF2F2]"
                      onClick={() => {
                        setDocActionError(null);
                        setRejectingDocKey({
                          appId: app.id,
                          docId: docKey,
                          documentName: doc.documentName,
                        });
                        setRejectionReasonInput(doc.rejectionReason || "");
                      }}
                    >
                      <X className="w-3.5 h-3.5 mr-1" /> Reject
                    </Button>
                  </div>
                </div>

                {isRejectingThis && (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-[#E2E8F0]">
                    <input
                      type="text"
                      value={rejectionReasonInput}
                      onChange={(e) => setRejectionReasonInput(e.target.value)}
                      placeholder={`Enter rejection reason for ${doc.documentName}...`}
                      aria-label={`Rejection reason for ${doc.documentName}`}
                      className="flex-1 h-8 rounded-md border border-[#FCA5A5] bg-white px-2.5 text-xs text-[#1E293B] focus:border-[#DC2626] focus:outline-none"
                    />
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        disabled={busy || !rejectionReasonInput.trim()}
                        className="bg-[#DC2626] hover:bg-[#B91C1C] text-white"
                        onClick={() =>
                          handleVerifySingleDocument(
                            app,
                            { ...doc, id: docKey },
                            "REJECTED",
                            rejectionReasonInput
                          )
                        }
                      >
                        Confirm Reject
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setRejectingDocKey(null);
                          setRejectionReasonInput("");
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Helper Badge Color
  const getStatusBadge = (status: AdmissionStatus) => {
    switch (status) {
      case "Approved":
        return <Badge variant="success">Approved</Badge>;
      case "Under Review":
        return <Badge variant="warning">Under Review</Badge>;
      case "Submitted":
        return <Badge variant="info">Submitted</Badge>;
      case "Rejected":
        return <Badge variant="error">Rejected</Badge>;
      case "Waitlisted":
        return <Badge variant="navy">Waitlisted</Badge>;
      default:
        return <Badge variant="neutral">{status}</Badge>;
    }
  };

  return (
    <div className="space-y-6">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B]">
            Admissions
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Process candidate applications, track verification checklists, and register approved applicants.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2.5 self-start sm:ml-auto sm:justify-end sm:self-center">
          <Button
            variant="outline"
            size="sm"
            disabled={exporting}
            onClick={handleExport}
            className="h-9 px-3.5 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{exporting ? "Exporting…" : "Export CSV"}</span>
          </Button>
          {canImportStudents && (
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3.5 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] hover:text-[#0F2942] text-xs font-semibold gap-1.5 whitespace-nowrap"
              asChild
            >
              <Link href="/admin/students/import">
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Bulk Import Students</span>
              </Link>
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            className="h-9 px-3.5 rounded-lg text-xs font-semibold gap-1.5 whitespace-nowrap"
            onClick={handleOpenAddModal}
            leftIcon={<Plus className="w-4 h-4" />}
          >
            New Application
          </Button>
        </div>
      </div>
      {exportMsg && (
        <Alert variant={exportMsg.type === "error" ? "error" : "success"} className="mb-3">
          {exportMsg.text}
        </Alert>
      )}

      {/* Portal Tabs */}
      <TabParamSync
        allowedTabs={
          showEnquiriesTab
            ? ADMISSIONS_TABS
            : (["overview", "applications", "documents", "followups", "history", "team"] as const)
        }
        onTabChange={(tab) => setActiveTab(tab as any)}
      />
      <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-[#F1F5F9] p-1.5 border border-[#E2E8F0]">
        {[
          { id: "overview", label: "Overview" },
          ...(showEnquiriesTab ? [{ id: "enquiries", label: "Enquiries & Seats" }] : []),
          { id: "applications", label: `Applications (${stats.total})` },
          { id: "documents", label: "Document Verification" },
          { id: "followups", label: `Follow-ups (${followUps.filter((f) => f.status === "PENDING").length})` },
          { id: "history", label: "Admission History" },
          { id: "team", label: "Department Team" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as any)}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeTab === tab.id
                ? "bg-[#123B5A] text-white shadow-xs"
                : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "overview" && (
        <section className="space-y-5" aria-label="Admissions overview">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5 md:gap-4">
            <InteractiveSummaryCard
              label="Total Applications"
              value={stats.total}
              description={`${stats.submitted} new submissions`}
              icon={<FileText className="h-5 w-5" />}
              accent="navy"
              selected={statusFilter === "ALL"}
              onClick={() => openApplicationsWithStatus("ALL")}
              ariaLabel={`Show all ${stats.total} applications`}
            />
            <InteractiveSummaryCard
              label="Under Review"
              value={stats.underReview}
              description="Verification in progress"
              icon={<ShieldCheck className="h-5 w-5" />}
              accent="amber"
              selected={statusFilter === "Under Review"}
              onClick={() => openApplicationsWithStatus("Under Review")}
              ariaLabel={`Show ${stats.underReview} applications under review`}
            />
            <InteractiveSummaryCard
              label="Approved"
              value={stats.approved}
              description={`${stats.enrolled} enrolled as students`}
              icon={<UserCheck className="h-5 w-5" />}
              accent="green"
              selected={statusFilter === "Approved"}
              onClick={() => openApplicationsWithStatus("Approved")}
              ariaLabel={`Show ${stats.approved} approved applications`}
            />
            <InteractiveSummaryCard
              label="Waitlisted"
              value={stats.waitlisted}
              description="Round 2 candidates"
              icon={<History className="h-5 w-5" />}
              accent="purple"
              selected={statusFilter === "Waitlisted"}
              onClick={() => openApplicationsWithStatus("Waitlisted")}
              ariaLabel={`Show ${stats.waitlisted} waitlisted applications`}
            />
            <InteractiveSummaryCard
              label="Rejected"
              value={stats.rejected}
              description="Cutoff / documents"
              icon={<X className="h-5 w-5" />}
              accent="red"
              selected={statusFilter === "Rejected"}
              onClick={() => openApplicationsWithStatus("Rejected")}
              ariaLabel={`Show ${stats.rejected} rejected applications`}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm font-bold text-[#1E293B]">Admissions Pipeline Summary</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-1 gap-x-8 gap-y-1 text-xs sm:grid-cols-2">
                {[
                  { label: "Submitted", value: stats.submitted, color: "text-[#1E293B]" },
                  { label: "Under Review", value: stats.underReview, color: "text-[#D97706]" },
                  { label: "Approved", value: stats.approved, color: "text-[#16A34A]" },
                  { label: "Waitlisted", value: stats.waitlisted, color: "text-[#7C3AED]" },
                  { label: "Rejected", value: stats.rejected, color: "text-[#DC2626]" },
                  { label: "Enrolled Students", value: stats.enrolled, color: "text-[#123B5A]" },
                  { label: "Pending Follow-ups", value: followUps.filter((followUp) => followUp.status === "PENDING").length, color: "text-[#7C3AED]" },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between gap-3 border-b border-[#F1F5F9] py-2">
                    <span className="text-[#64748B]">{item.label}</span>
                    <span className={`font-bold ${item.color}`}>{item.value}</span>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm font-bold text-[#1E293B]">
                  <Clock className="h-4 w-4 text-[#F5A000]" />
                  Recent Application Activity
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {isAdmissionsLoading ? (
                  <p className="py-4 text-center text-xs text-[#64748B]">Loading recent applications…</p>
                ) : recentAdmissions.length === 0 ? (
                  <p className="py-4 text-center text-xs text-[#64748B]">No applications have been submitted yet.</p>
                ) : (
                  recentAdmissions.map((app) => (
                    <div key={app.id} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-[#F1F5F9] bg-[#F8FAFC] px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#1E293B]">{app.applicantFullName}</p>
                        <p className="mt-0.5 truncate text-[11px] text-[#64748B]" title={`${app.applicationNumber} · ${app.courseName}`}>
                          {app.applicationNumber} · {app.courseName}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {getStatusBadge(app.status)}
                        <span className="text-[10px] text-[#94A3B8]">{app.appliedDate}</span>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </section>
      )}

      {/* Filter and Search Bar */}
      {activeTab === "applications" && (
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-1 items-center gap-3 lg:grid-cols-[minmax(320px,1fr)_auto]">
            {/* Search Input */}
            <div className="relative min-w-0">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
              <input
                type="text"
                placeholder="Search by applicant name, Application ID, email, or phone..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search admission applications"
                className="h-10 w-full rounded-lg border border-[#E2E8F0] bg-white py-2 pl-9 pr-4 text-sm focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              />
            </div>

            {/* Dropdown Filters */}
            <div className="flex flex-wrap items-center gap-2 lg:justify-end">
              <select
                aria-label="Application status filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-10 min-w-[150px] rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#1E293B] focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              >
                <option value="ALL">All Statuses</option>
                <option value="Submitted">Submitted</option>
                <option value="Under Review">Under Review</option>
                <option value="Approved">Approved</option>
                <option value="Waitlisted">Waitlisted</option>
                <option value="Rejected">Rejected</option>
              </select>

              {activeEffectiveDivisionType === "COLLEGE" && (
                <select
                  aria-label="Department filter"
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  className="h-10 max-w-full min-w-[150px] truncate rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#1E293B] focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
                >
                  <option value="ALL">All Departments</option>
                  {divisionScopedAssignableDepartments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} - {d.name}
                    </option>
                  ))}
                </select>
              )}

              <select
                aria-label="Program filter"
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                className="h-10 max-w-full min-w-[150px] truncate rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#1E293B] focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              >
                <option value="ALL">{activeEffectiveDivisionType === "COLLEGE" ? "All Programs" : "All Tracks"}</option>
                {divisionScopedCourses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code}
                  </option>
                ))}
              </select>

              {(searchQuery || statusFilter !== "ALL" || deptFilter !== "ALL" || courseFilter !== "ALL") && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearchQuery("");
                    setStatusFilter("ALL");
                    setDeptFilter("ALL");
                    setCourseFilter("ALL");
                  }}
                  className="text-xs text-[#DC2626]"
                >
                  Clear Filters
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
      )}

      {saveSuccessMessage && (
        <Alert variant="success">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="text-emerald-800 font-medium text-xs">{saveSuccessMessage}</span>
          </div>
        </Alert>
      )}

      {admissionsError && (
        <Alert variant="error">
          <div className="flex items-center justify-between w-full">
            <span>{admissionsError}</span>
            <Button size="sm" variant="outline" onClick={() => refreshAdmissions()}>
              Retry
            </Button>
          </div>
        </Alert>
      )}

      {docActionError && (
        <Alert variant="error">
          <div className="flex items-center justify-between w-full">
            <span>{docActionError}</span>
            <Button size="sm" variant="outline" onClick={() => setDocActionError(null)}>
              Dismiss
            </Button>
          </div>
        </Alert>
      )}

      {activeTab === "documents" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-bold text-[#1E293B]">Document Verification Queue</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Application ID</TableHead>
                  <TableHead>Applicant</TableHead>
                  <TableHead>Checklist</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {admissions.length === 0 ? (
                  <TableEmpty colSpan={5} message="No applications available for document verification." />
                ) : (
                  admissions.map((app) => {
                    const submittedCount = app.documents.filter((d) => d.isSubmitted).length;
                    const verifiedCount = app.documents.filter(
                      (d) => d.isSubmitted && d.verificationStatus === "VERIFIED"
                    ).length;
                    const hasVerifiablePending = app.documents.some(
                      (d) => d.isSubmitted && d.verificationStatus !== "VERIFIED"
                    );
                    const isExpanded = expandedDocAppId === app.id;
                    return (
                      <React.Fragment key={app.id}>
                        <TableRow>
                          <TableCell className="font-mono text-xs font-bold">{app.applicationNumber}</TableCell>
                          <TableCell className="text-xs font-semibold">{app.applicantFullName}</TableCell>
                          <TableCell className="text-xs">
                            <span className="font-semibold text-[#123B5A]">{verifiedCount}/{app.documents.length} Verified</span>
                            <span className="block text-[11px] text-[#64748B]">
                              {submittedCount}/{app.documents.length} Submitted
                            </span>
                          </TableCell>
                          <TableCell>{getDocumentStatusBadge(app.documentStatus)}</TableCell>
                          <TableCell className="text-right space-x-2 whitespace-nowrap">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setExpandedDocAppId(isExpanded ? null : app.id)}
                            >
                              {isExpanded ? "Hide Docs" : "Verify Docs"}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={submittedCount === 0 || !hasVerifiablePending || isMarkingAllVerified}
                              title={
                                submittedCount === 0
                                  ? "No submitted documents available to verify"
                                  : !hasVerifiablePending
                                    ? "All submitted documents are already verified"
                                    : "Verify all submitted documents"
                              }
                              onClick={() => {
                                setDocActionError(null);
                                setMarkAllConfirmApp(app);
                              }}
                            >
                              {submittedCount === 0
                                ? "No Docs"
                                : !hasVerifiablePending
                                  ? "Verified"
                                  : "Mark All Verified"}
                            </Button>
                          </TableCell>
                        </TableRow>
                        {isExpanded && (
                          <TableRow>
                            <TableCell colSpan={5} className="bg-white p-4 border-b border-[#E2E8F0]">
                              {renderDocumentChecklistPanel(app)}
                            </TableCell>
                          </TableRow>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {activeTab === "followups" && (
        <div className="space-y-4">
          {followUpErrorMsg && (
            <Alert variant="error">
              <div className="flex items-center justify-between w-full">
                <span>{followUpErrorMsg}</span>
                <Button size="sm" variant="outline" onClick={() => setFollowUpErrorMsg(null)}>
                  Dismiss
                </Button>
              </div>
            </Alert>
          )}

          {/* Summary Cards + Trigger Due Reminders */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#123B5A]">Admission Follow-ups &amp; Reminders</h2>
              <p className="text-xs text-[#64748B]">
                Track applications awaiting review or documents, monitor overdue/due-today schedules, and notify admissions staff.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={followUpActionBusy}
              onClick={async () => {
                setFollowUpActionBusy(true);
                setFollowUpErrorMsg(null);
                try {
                  const headers: Record<string, string> = { "Content-Type": "application/json" };
                  if (activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID) {
                    headers["x-division-id"] = activeDivisionId;
                  }
                  const res = await adminFetch("/api/admin/admissions/followups", {
                    method: "POST",
                    headers,
                    body: JSON.stringify({
                      action: "TRIGGER_REMINDERS",
                      ...(activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID
                        ? { divisionId: activeDivisionId }
                        : {}),
                    }),
                  });
                  const json = await res.json().catch(() => null);
                  if (!res.ok || !json?.success) {
                    setFollowUpErrorMsg(json?.error || "Failed to send due reminders.");
                  } else {
                    setSaveSuccessMessage(json.message || "Follow-up reminders processed.");
                    await refreshAdmissions();
                  }
                } finally {
                  setFollowUpActionBusy(false);
                }
              }}
            >
              <Clock className="w-3.5 h-3.5 mr-1.5" />
              {followUpActionBusy ? "Processing..." : "Send Due Reminders"}
            </Button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <InteractiveSummaryCard
              label="Pending Follow-ups"
              value={followUpSummary.pending}
              description={`${followUpSummary.upcoming} upcoming scheduled`}
              icon={<Clock className="h-5 w-5" />}
              accent="navy"
              selected={followUpFilter === "PENDING"}
              onClick={() => setFollowUpFilter(followUpFilter === "PENDING" ? "ALL" : "PENDING")}
              ariaLabel={`Filter ${followUpSummary.pending} pending follow-ups`}
            />
            <InteractiveSummaryCard
              label="Due Today"
              value={followUpSummary.dueToday}
              description="Action required today"
              icon={<CheckCircle2 className="h-5 w-5" />}
              accent="amber"
              selected={followUpFilter === "DUE_TODAY"}
              onClick={() => setFollowUpFilter(followUpFilter === "DUE_TODAY" ? "ALL" : "DUE_TODAY")}
              ariaLabel={`Filter ${followUpSummary.dueToday} follow-ups due today`}
            />
            <InteractiveSummaryCard
              label="Overdue"
              value={followUpSummary.overdue}
              description="Past scheduled follow-up date"
              icon={<X className="h-5 w-5" />}
              accent="red"
              selected={followUpFilter === "OVERDUE"}
              onClick={() => setFollowUpFilter(followUpFilter === "OVERDUE" ? "ALL" : "OVERDUE")}
              ariaLabel={`Filter ${followUpSummary.overdue} overdue follow-ups`}
            />
            <InteractiveSummaryCard
              label="Completed"
              value={followUpSummary.completed}
              description={`${followUpActionRequired.length} apps awaiting review/docs`}
              icon={<ShieldCheck className="h-5 w-5" />}
              accent="green"
              selected={followUpFilter === "COMPLETED"}
              onClick={() => setFollowUpFilter(followUpFilter === "COMPLETED" ? "ALL" : "COMPLETED")}
              ariaLabel={`Filter ${followUpSummary.completed} completed follow-ups`}
            />
          </div>

          {/* Applications Requiring Follow-up Action */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm font-bold text-[#1E293B]">
                  Applications Requiring Follow-up ({followUpActionRequired.length})
                </CardTitle>
                <p className="text-xs text-[#64748B]">
                  Pending review or missing/rejected required documents in this view.
                </p>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Application ID</TableHead>
                    <TableHead>Applicant</TableHead>
                    <TableHead>Reason(s)</TableHead>
                    <TableHead>Current Follow-up</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {followUpActionRequired.length === 0 ? (
                    <TableEmpty colSpan={5} message="No applications currently require review or document follow-up." />
                  ) : (
                    followUpActionRequired.map((item) => (
                      <TableRow key={item.applicationId}>
                        <TableCell className="font-mono text-xs font-bold">{item.applicationNumber}</TableCell>
                        <TableCell className="text-xs font-semibold">{item.applicantName}</TableCell>
                        <TableCell className="text-xs">
                          <div className="flex flex-wrap gap-1">
                            {(item.reasons || []).map((r: string, i: number) => (
                              <Badge key={i} variant={r.includes("rejected") ? "error" : r.includes("missing") ? "warning" : "info"}>
                                {r}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs">
                          {item.hasPendingFollowUp ? (
                            <Badge variant={item.activeFollowUpDueState === "OVERDUE" ? "error" : item.activeFollowUpDueState === "DUE_TODAY" ? "warning" : "info"}>
                              {item.activeFollowUpDueState === "OVERDUE"
                                ? `Overdue (${item.activeFollowUpDate})`
                                : item.activeFollowUpDueState === "DUE_TODAY"
                                  ? `Due Today (${item.activeFollowUpDate})`
                                  : `Scheduled (${item.activeFollowUpDate})`}
                            </Badge>
                          ) : (
                            <span className="text-[#94A3B8]">Not scheduled</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setFollowUpAppId(item.applicationId);
                              const missingSummary =
                                item.missingDocumentNames?.length > 0
                                  ? `Request missing documents: ${item.missingDocumentNames.join(", ")}`
                                  : `Follow up on pending application review (${item.applicationNumber})`;
                              setFollowUpNotes(missingSummary);
                            }}
                          >
                            Schedule Follow-up
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Schedule New Follow-up */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-bold text-[#1E293B]">Schedule Applicant Follow-up</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!followUpAppId || !followUpNotes.trim()) return;
                  setFollowUpActionBusy(true);
                  setFollowUpErrorMsg(null);
                  try {
                    const headers: Record<string, string> = { "Content-Type": "application/json" };
                    if (activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID) {
                      headers["x-division-id"] = activeDivisionId;
                    }
                    const res = await adminFetch("/api/admin/admissions/followups", {
                      method: "POST",
                      headers,
                      body: JSON.stringify({
                        applicationId: followUpAppId,
                        followUpDate,
                        nextFollowUpDate: followUpNextDate || null,
                        channel: followUpChannel,
                        notes: followUpNotes,
                        ...(activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID
                          ? { divisionId: activeDivisionId }
                          : {}),
                      }),
                    });
                    const j = await res.json().catch(() => null);
                    if (res.ok && j?.success) {
                      setFollowUpNotes("");
                      setFollowUpNextDate("");
                      setSaveSuccessMessage(j.message || "Follow-up scheduled successfully.");
                      await refreshAdmissions();
                    } else {
                      setFollowUpErrorMsg(j?.error || "Failed to schedule follow-up.");
                    }
                  } finally {
                    setFollowUpActionBusy(false);
                  }
                }}
              >
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Applicant *</label>
                  <select
                    aria-label="Follow-up Applicant"
                    value={followUpAppId}
                    onChange={(e) => setFollowUpAppId(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white"
                  >
                    <option value="">Select Application...</option>
                    {divisionScopedAdmissions.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.applicationNumber} — {a.applicantFullName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Follow-up Date *</label>
                  <input
                    aria-label="Follow-up Date"
                    type="date"
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Next Follow-up (Optional)</label>
                  <input
                    aria-label="Next Follow-up Date"
                    type="date"
                    value={followUpNextDate}
                    onChange={(e) => setFollowUpNextDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Channel &amp; Notes *</label>
                  <div className="flex gap-2">
                    <select
                      aria-label="Follow-up Channel"
                      value={followUpChannel}
                      onChange={(e) => setFollowUpChannel(e.target.value)}
                      className="px-2 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white"
                    >
                      <option value="PHONE">Phone</option>
                      <option value="EMAIL">Email</option>
                      <option value="IN_PERSON">In Person</option>
                      <option value="SMS">SMS</option>
                    </select>
                    <input
                      aria-label="Follow-up Notes"
                      type="text"
                      placeholder="Follow-up notes..."
                      value={followUpNotes}
                      onChange={(e) => setFollowUpNotes(e.target.value)}
                      required
                      className="flex-1 px-3 py-2 text-xs rounded-lg border border-[#E2E8F0]"
                    />
                  </div>
                </div>
                <Button type="submit" size="sm" variant="primary" disabled={followUpActionBusy} className="h-[34px] w-full">
                  Save Follow-up
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Scheduled & Completed Follow-ups Table */}
          <Card>
            <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2">
              <CardTitle className="text-sm font-bold text-[#1E293B]">Follow-up Schedule &amp; History</CardTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                {(["ALL", "OVERDUE", "DUE_TODAY", "UPCOMING", "PENDING", "COMPLETED"] as const).map((tabKey) => (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setFollowUpFilter(tabKey)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      followUpFilter === tabKey
                        ? "bg-[#123B5A] text-white"
                        : "bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
                    }`}
                  >
                    {tabKey === "ALL"
                      ? `All (${followUps.length})`
                      : tabKey === "DUE_TODAY"
                        ? `Due Today (${followUpSummary.dueToday})`
                        : tabKey === "OVERDUE"
                          ? `Overdue (${followUpSummary.overdue})`
                          : tabKey === "UPCOMING"
                            ? `Upcoming (${followUpSummary.upcoming})`
                            : tabKey === "PENDING"
                              ? `Pending (${followUpSummary.pending})`
                              : `Completed (${followUpSummary.completed})`}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Applicant</TableHead>
                    <TableHead>Scheduled Date</TableHead>
                    <TableHead>Channel</TableHead>
                    <TableHead>Notes &amp; Outcome</TableHead>
                    <TableHead>Due Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(() => {
                    const visibleFollowUps = followUps.filter((f) => {
                      if (followUpFilter === "ALL") return true;
                      if (followUpFilter === "PENDING") return f.status === "PENDING";
                      if (followUpFilter === "COMPLETED") return f.status === "COMPLETED";
                      return f.dueState === followUpFilter;
                    });
                    if (visibleFollowUps.length === 0) {
                      return <TableEmpty colSpan={6} message="No follow-ups match the selected filter." />;
                    }
                    return visibleFollowUps.map((f) => {
                      const due = f.dueState || (f.status === "COMPLETED" ? "COMPLETED" : "PENDING");
                      return (
                        <TableRow key={f.id}>
                          <TableCell className="text-xs font-semibold">
                            {f.applicantName}{" "}
                            <span className="text-[#64748B] font-mono">({f.applicationNumber})</span>
                          </TableCell>
                          <TableCell className="text-xs whitespace-nowrap">
                            <div>{f.followUpDate}</div>
                            {f.nextFollowUpDate && (
                              <span className="text-[11px] text-[#64748B]">Next: {f.nextFollowUpDate}</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs">{f.channel}</TableCell>
                          <TableCell className="text-xs max-w-xs">
                            <p className="text-[#1E293B]">{f.notes}</p>
                            {f.outcomeNotes && (
                              <p className="text-[11px] text-[#15803D] mt-0.5">Outcome: {f.outcomeNotes}</p>
                            )}
                          </TableCell>
                          <TableCell>
                            {due === "COMPLETED" ? (
                              <Badge variant="success">Completed</Badge>
                            ) : due === "OVERDUE" ? (
                              <Badge variant="error">Overdue</Badge>
                            ) : due === "DUE_TODAY" ? (
                              <Badge variant="warning">Due Today</Badge>
                            ) : due === "UPCOMING" ? (
                              <Badge variant="info">Upcoming</Badge>
                            ) : (
                              <Badge variant="neutral">{due}</Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right space-x-1.5 whitespace-nowrap">
                            {f.status !== "COMPLETED" && (
                              <>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setCompletingFollowUp(f);
                                    setCompletionOutcomeInput("");
                                    setCompletionNextDateInput("");
                                  }}
                                >
                                  Complete / Next
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setReschedulingFollowUp(f);
                                    setRescheduleDateInput(f.followUpDate);
                                    setRescheduleNotesInput(f.notes);
                                  }}
                                >
                                  Reschedule
                                </Button>
                              </>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    });
                  })()}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Notification Delivery & Audit History */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                Follow-up Notification History ({followUpNotifHistory.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>Event</TableHead>
                    <TableHead>Application</TableHead>
                    <TableHead>Channels</TableHead>
                    <TableHead>Recipients</TableHead>
                    <TableHead>Message Preview</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {followUpNotifHistory.length === 0 ? (
                    <TableEmpty colSpan={6} message="No follow-up reminder notifications recorded yet." />
                  ) : (
                    followUpNotifHistory.slice(0, 25).map((entry) => (
                      <TableRow key={entry.id}>
                        <TableCell className="text-[11px] text-[#64748B] whitespace-nowrap">
                          {new Date(entry.createdAt).toLocaleString()}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              entry.eventType === "OVERDUE"
                                ? "error"
                                : entry.eventType === "DUE_TODAY"
                                  ? "warning"
                                  : entry.eventType === "COMPLETED"
                                    ? "success"
                                    : "info"
                            }
                          >
                            {entry.eventType}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs font-semibold">{entry.applicationNumber}</TableCell>
                        <TableCell className="text-xs">{(entry.channels || []).join(", ")}</TableCell>
                        <TableCell className="text-xs">{entry.recipientCount} staff</TableCell>
                        <TableCell className="text-xs text-[#475569] max-w-sm truncate" title={entry.previewMessage}>
                          {entry.previewMessage}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === "history" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-bold text-[#1E293B]">Admission History &amp; Audit Trail</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Timestamp</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Entity ID</TableHead>
                  <TableHead>Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {auditLogs.length === 0 ? (
                  <TableEmpty colSpan={4} message="No admission audit events recorded yet." />
                ) : (
                  auditLogs.map((log: any) => (
                    <TableRow key={log.id}>
                      <TableCell className="text-xs text-[#64748B]">
                        {new Date(log.createdAt).toLocaleString()}
                      </TableCell>
                      <TableCell>
                        <Badge variant="navy">{log.action}</Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{log.entityId || log.recordId || "—"}</TableCell>
                      <TableCell className="text-xs text-[#475569] max-w-md truncate">
                        {log.newValuesJson || "—"}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {showEnquiriesTab && activeTab === "enquiries" && (
        <AdmissionEnquiriesPanel
          courses={divisionScopedCourses}
          classes={divisionScopedClasses}
          academicYears={academicYears}
          seatAvailability={divisionScopedSeats}
          activeDivisionId={activeDivisionId}
          activeDivisionType={activeDivision?.type ?? null}
          divisionName={activeDivision?.name}
          institutionKind={institutionKind}
          onConverted={() => void loadAdmissions()}
        />
      )}

      {activeTab === "team" && (
        <DepartmentStaffPanel departmentRole="ADMISSIONS_OFFICER" departmentLabel="Admissions Officer" />
      )}

      {/* Main Applications Table */}
      {activeTab === "applications" && (
      <>
      {canApproveAdmissions && selectedIds.length > 0 && (
        <div className="mb-3 flex items-center justify-end gap-2">
          <span className="text-sm text-[#64748B]">{selectedIds.length} selected</span>
          <Button size="sm" onClick={handleBulkApprove}>
            Approve Selected
          </Button>
        </div>
      )}
      <Card>
        <CardContent className="p-0">
          <Table className={`${canApproveAdmissions ? "min-w-[1210px]" : "min-w-[1170px]"} table-fixed`}>
            <colgroup>
              {canApproveAdmissions && <col style={{ width: "40px" }} />}
              <col style={{ width: "140px" }} />
              <col style={{ width: "185px" }} />
              <col style={{ width: "185px" }} />
              <col style={{ width: "120px" }} />
              <col style={{ width: "110px" }} />
              <col style={{ width: "115px" }} />
              <col style={{ width: "145px" }} />
              <col style={{ width: "170px" }} />
            </colgroup>
            <TableHeader>
              <TableRow className="h-11">
                {canApproveAdmissions && (
                  <TableHead className="w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all applications"
                      checked={filteredAdmissions.length > 0 && filteredAdmissions.every((a) => selectedIds.includes(a.id))}
                      onChange={toggleSelectAll}
                    />
                  </TableHead>
                )}
                <TableHead>Application ID</TableHead>
                <TableHead>Applicant</TableHead>
                <TableHead>{tableLabels.programColumnHeader}</TableHead>
                <TableHead>{tableLabels.priorColumnHeader}</TableHead>
                <TableHead>Documents</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Student Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isAdmissionsLoading ? (
                <TableRow>
                  <TableCell colSpan={canApproveAdmissions ? 9 : 8} className="text-center py-8 text-sm text-[#64748B]">
                    Loading admission applications from database...
                  </TableCell>
                </TableRow>
              ) : filteredAdmissions.length === 0 ? (
                <TableEmpty
                  colSpan={canApproveAdmissions ? 9 : 8}
                  message="No admission applications found matching your criteria."
                />
              ) : (
                filteredAdmissions.map((app) => {
                  const verifiedDocs = app.documents.filter(
                    (d) => d.isSubmitted && d.verificationStatus === "VERIFIED"
                  ).length;
                  const totalDocs = app.documents.length;

                  return (
                    <TableRow key={app.id}>
                      {canApproveAdmissions && (
                        <TableCell>
                          <input
                            type="checkbox"
                            aria-label={`Select ${app.applicationNumber}`}
                            checked={selectedIds.includes(app.id)}
                            onChange={() => toggleSelect(app.id)}
                          />
                        </TableCell>
                      )}
                      {/* Application ID */}
                      <TableCell className="align-middle">
                        <span className="inline-block whitespace-nowrap rounded border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-0.5 font-mono text-xs font-bold text-[#123B5A]">
                          {app.applicationNumber}
                        </span>
                        <span className="block text-[10px] text-[#94A3B8] mt-0.5 whitespace-nowrap">
                          {app.appliedDate}
                        </span>
                      </TableCell>

                      {/* Applicant */}
                      <TableCell className="align-middle">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-[#123B5A] text-white flex items-center justify-center font-bold text-xs shrink-0">
                            {app.applicantFirstName[0]}
                            {app.applicantLastName[0]}
                          </div>
                          <div className="min-w-0">
                            <span className="block truncate font-semibold text-[#1E293B]" title={app.applicantFullName}>
                              {app.applicantFullName}
                            </span>
                            <span className="block truncate text-[11px] text-[#64748B]">
                              {app.gender} • {app.dob}
                            </span>
                          </div>
                        </div>
                      </TableCell>

                      {/* Division Program / Class */}
                      <TableCell className="align-middle">
                        {(() => {
                          const appDivType = resolveAppDivisionType(app);
                          const primaryLabel =
                            appDivType === "MONTESSORI"
                              ? app.montessoriLevel || app.classAppliedFor || app.courseName
                              : appDivType === "SCHOOL" || appDivType === "HIGHER_SECONDARY"
                                ? app.classAppliedFor || app.courseName
                                : app.courseName;
                          const subLabel =
                            appDivType === "HIGHER_SECONDARY"
                              ? app.stream ? `Stream: ${app.stream}` : ""
                              : appDivType === "COLLEGE" && app.departmentId
                                ? app.departmentName
                                : appDivType === "MONTESSORI"
                                  ? app.ageGroup || ""
                                  : app.previousClassCompleted
                                    ? `Prev: ${app.previousClassCompleted}`
                                    : "";
                          return (
                            <>
                              <span className="block max-w-full truncate text-xs font-semibold text-[#1E293B]" title={primaryLabel}>
                                {primaryLabel}
                              </span>
                              {subLabel && (
                                <span className="block truncate text-[11px] text-[#64748B]" title={subLabel}>
                                  {subLabel}
                                </span>
                              )}
                            </>
                          );
                        })()}
                      </TableCell>

                      {/* Prior Academic / Age */}
                      <TableCell className="align-middle">
                        {resolveAppDivisionType(app) === "MONTESSORI" ? (
                          <>
                            <span className="whitespace-nowrap text-xs font-bold text-[#123B5A]">
                              {calculateChildAgeLabel(app.dob) || "Early Years"}
                            </span>
                            <span className="block max-w-full truncate text-[10px] text-[#64748B]" title={app.ageGroup || app.previousSchoolOrCollege}>
                              {app.ageGroup || app.previousSchoolOrCollege || "Montessori"}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="whitespace-nowrap text-xs font-bold text-[#123B5A]">
                              {app.previousScorePercentage ? `${app.previousScorePercentage}%` : "—"}
                            </span>
                            <span className="block max-w-full truncate text-[10px] text-[#64748B]" title={app.previousBoardOrUniversity || app.previousSchoolOrCollege}>
                              {app.previousBoardOrUniversity || app.previousSchoolOrCollege || "—"}
                            </span>
                          </>
                        )}
                      </TableCell>

                      {/* Documents Status */}
                      <TableCell className="align-middle">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 whitespace-nowrap">
                            <div className="h-2 w-16 shrink-0 overflow-hidden rounded-full bg-[#E2E8F0]">
                              <div
                                className="bg-[#14B8A6] h-full"
                                style={{ width: `${totalDocs > 0 ? (verifiedDocs / totalDocs) * 100 : 0}%` }}
                              />
                            </div>
                            <span className="font-mono text-[11px] text-[#64748B]">
                              {verifiedDocs}/{totalDocs}
                            </span>
                          </div>
                          <div>{getDocumentStatusBadge(app.documentStatus)}</div>
                        </div>
                      </TableCell>

                      {/* Application Status */}
                      <TableCell className="whitespace-nowrap align-middle">{getStatusBadge(app.status)}</TableCell>

                      {/* Student Enrollment Status */}
                      <TableCell className="align-middle">
                        {app.isConvertedToStudent ? (
                          <div className="inline-flex max-w-full items-center gap-1 rounded-md border border-[#BBF7D0] bg-[#DCFCE7] px-2 py-1 text-[11px] font-bold text-[#16A34A]">
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>
                              {(app as any).convertedStudent?.hasActiveEnrollment
                                ? "Enrolled"
                                : "Student Record Created"}
                            </span>
                          </div>
                        ) : app.status === "Approved" ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleOpenConvertModal(app)}
                            className="h-8 max-w-full px-2 text-[11px]"
                            leftIcon={<UserPlus className="w-3 h-3" />}
                          >
                            Enroll Student
                          </Button>
                        ) : (
                          <span className="whitespace-nowrap text-[11px] text-[#94A3B8]">Not Enrolled</span>
                        )}
                      </TableCell>

                      {/* Actions */}
                      <TableCell className="whitespace-nowrap text-right align-middle">
                        <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                          <button
                            type="button"
                            data-icon-only="true"
                            onClick={() => handleOpenDetails(app)}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#64748B] transition-colors hover:bg-[#EFF6FF] hover:text-[#F5A000] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5A000]"
                            title="View Full Application"
                            aria-label={`View application ${app.applicationNumber}`}
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            data-icon-only="true"
                            onClick={() => handleOpenStatusModal(app)}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#64748B] transition-colors hover:bg-[#FEF3C7] hover:text-[#D97706] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
                            title="Review application and update status"
                            aria-label={`Review application ${app.applicationNumber}`}
                          >
                            <ShieldCheck className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            data-icon-only="true"
                            onClick={() => handleOpenEditModal(app)}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#1E293B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A]"
                            title="Edit Application"
                            aria-label={`Edit application ${app.applicationNumber}`}
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            data-icon-only="true"
                            onClick={() => {
                              if (confirm(`Delete application ${app.applicationNumber} for ${app.applicantFullName}?`)) {
                                handleDeleteAdmission(app.id);
                              }
                            }}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#DC2626] transition-colors hover:bg-[#FEE2E2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]"
                            title="Delete Application"
                            aria-label={`Delete application ${app.applicationNumber}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      </>
      )}

      {/* ================================================================= */}
      {/* 1. APPLICATION DETAILS MODAL                                      */}
      {/* ================================================================= */}
      <Modal
        isOpen={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        title={selectedApp ? `Application: ${selectedApp.applicationNumber}` : "Application Details"}
        description="Comprehensive applicant credentials, document checklist, and status history."
        maxWidth="2xl"
        footer={
          selectedApp ? (
            <div className="flex items-center justify-between w-full">
              <div className="flex items-center gap-2">
                {selectedApp.status === "Approved" && !selectedApp.isConvertedToStudent && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setIsDetailModalOpen(false);
                      handleOpenConvertModal(selectedApp);
                    }}
                    leftIcon={<UserPlus className="w-4 h-4" />}
                  >
                    Register as Enrolled Student
                  </Button>
                )}
                {selectedApp.isConvertedToStudent && (
                  <Link href="/admin/students">
                    <Button variant="outline" size="sm" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                      View in Student Directory ({selectedApp.convertedStudentId})
                    </Button>
                  </Link>
                )}
              </div>
              <Button variant="outline" size="sm" onClick={() => setIsDetailModalOpen(false)}>
                Close
              </Button>
            </div>
          ) : undefined
        }
      >
        {selectedApp && (
          <div className="space-y-6">
            {/* Top Status & Program Bar */}
            {(() => {
              const detailDivType = resolveAppDivisionType(selectedApp);
              const detailLabels = getDivisionAdmissionFormLabels(detailDivType);
              const titleText =
                detailDivType === "MONTESSORI"
                  ? selectedApp.montessoriLevel || selectedApp.classAppliedFor || selectedApp.courseName
                  : detailDivType === "SCHOOL" || detailDivType === "HIGHER_SECONDARY"
                    ? selectedApp.classAppliedFor || selectedApp.courseName
                    : selectedApp.courseName;
              return (
                <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">
                      {detailLabels.programColumnHeader}
                    </span>
                    <h4 className="text-base font-bold text-[#123B5A]">{titleText}</h4>
                    <p className="text-xs text-[#64748B]">
                      {detailDivType === "COLLEGE" && selectedApp.departmentId
                        ? `${selectedApp.departmentName} • `
                        : detailDivType === "HIGHER_SECONDARY" && selectedApp.stream
                          ? `Stream: ${selectedApp.stream} • `
                          : detailDivType === "MONTESSORI" && selectedApp.ageGroup
                            ? `${selectedApp.ageGroup} • `
                            : ""}
                      Academic Year {selectedApp.academicYearName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {getStatusBadge(selectedApp.status)}
                    {selectedApp.isConvertedToStudent ? (
                      <Badge variant="success">Enrolled Student</Badge>
                    ) : (
                      <Badge variant="neutral">Not Enrolled</Badge>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Grid: Applicant & Guardian */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Applicant Card */}
              <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-2.5">
                <h5 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider flex items-center gap-1.5 border-b border-[#F1F5F9] pb-2">
                  <UserCheck className="w-4 h-4 text-[#F5A000]" />
                  <span>Applicant Personal Details</span>
                </h5>
                <div className="text-xs space-y-1.5 text-[#1E293B]">
                  <p><span className="text-[#64748B] font-medium">Full Name:</span> {selectedApp.applicantFullName}</p>
                  <p><span className="text-[#64748B] font-medium">Gender / DOB:</span> {selectedApp.gender} • {selectedApp.dob}</p>
                  <p className="flex items-center gap-1"><Mail className="w-3.5 h-3.5 text-[#64748B]" /> {selectedApp.email}</p>
                  <p className="flex items-center gap-1"><Phone className="w-3.5 h-3.5 text-[#64748B]" /> {selectedApp.phone}</p>
                  <p className="flex items-start gap-1"><MapPin className="w-3.5 h-3.5 text-[#64748B] shrink-0 mt-0.5" /> {selectedApp.addressLine}, {selectedApp.city}, {selectedApp.state} - {selectedApp.postalCode}</p>
                </div>
              </div>

              {/* Guardian Card */}
              <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-2.5">
                <h5 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider flex items-center gap-1.5 border-b border-[#F1F5F9] pb-2">
                  <ShieldCheck className="w-4 h-4 text-[#14B8A6]" />
                  <span>Parent / Guardian Information</span>
                </h5>
                <div className="text-xs space-y-1.5 text-[#1E293B]">
                  <p><span className="text-[#64748B] font-medium">Guardian Name:</span> {selectedApp.guardianName} ({selectedApp.guardianRelation})</p>
                  <p><span className="text-[#64748B] font-medium">Occupation:</span> {selectedApp.guardianOccupation || "Not specified"}</p>
                  <p className="flex items-center gap-1"><Phone className="w-3.5 h-3.5 text-[#64748B]" /> {selectedApp.guardianPhone}</p>
                  <p className="flex items-center gap-1"><Mail className="w-3.5 h-3.5 text-[#64748B]" /> {selectedApp.guardianEmail || "Not provided"}</p>
                </div>
              </div>
            </div>

            {/* Academic Qualification & Documents Checklist */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Prior Qualification / Division Academic Summary */}
              {(() => {
                const detailDivType = resolveAppDivisionType(selectedApp);
                return (
                  <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-2.5">
                    <h5 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider flex items-center gap-1.5 border-b border-[#F1F5F9] pb-2">
                      <GraduationCap className="w-4 h-4 text-[#F5A000]" />
                      <span>
                        {detailDivType === "MONTESSORI"
                          ? "Child Readiness & Care Notes"
                          : "Prior Academic Record"}
                      </span>
                    </h5>
                    {detailDivType === "MONTESSORI" ? (
                      <div className="text-xs space-y-1.5 text-[#1E293B]">
                        <p><span className="text-[#64748B] font-medium">Child Age:</span> {calculateChildAgeLabel(selectedApp.dob) || "—"}</p>
                        <p><span className="text-[#64748B] font-medium">Age Group:</span> {selectedApp.ageGroup || "Not specified"}</p>
                        <p><span className="text-[#64748B] font-medium">Previous Playschool:</span> {selectedApp.previousSchoolOrCollege || "None / Home"}</p>
                        <p><span className="text-[#64748B] font-medium">Care / Readiness Notes:</span> {selectedApp.qualificationDetails || "None noted"}</p>
                      </div>
                    ) : (
                      <div className="text-xs space-y-1.5 text-[#1E293B]">
                        <p><span className="text-[#64748B] font-medium">Institution:</span> {selectedApp.previousSchoolOrCollege || "N/A"}</p>
                        {detailDivType === "SCHOOL" && selectedApp.previousClassCompleted && (
                          <p><span className="text-[#64748B] font-medium">Previous Class Completed:</span> {selectedApp.previousClassCompleted}</p>
                        )}
                        <p><span className="text-[#64748B] font-medium">Board / Exam:</span> {selectedApp.previousBoardOrUniversity || "N/A"}</p>
                        <p><span className="text-[#64748B] font-medium">Score / CGPA:</span> <strong className="text-[#123B5A] text-sm">{selectedApp.previousScorePercentage ? `${selectedApp.previousScorePercentage}%` : "N/A"}</strong></p>
                        <p><span className="text-[#64748B] font-medium">Passing Year:</span> {selectedApp.passingYear || "—"}</p>
                        {selectedApp.qualificationDetails && (
                          <p><span className="text-[#64748B] font-medium">Qualification Summary:</span> {selectedApp.qualificationDetails}</p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Document Checklist */}
              <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-2.5">
                <h5 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider flex items-center gap-1.5 pb-1">
                  <FileText className="w-4 h-4 text-[#14B8A6]" />
                  <span>Submitted Certificates &amp; Verification</span>
                </h5>
                {renderDocumentChecklistPanel(selectedApp)}
              </div>
            </div>

            {/* Assessment & Applicant Communication (School ERP only) */}
            {isSchool && (
              <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-3 bg-[#F8FAFC]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
                <h5 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider">
                  Assessment / Interview &amp; Applicant Communication
                </h5>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { type: "APPLICATION_ACKNOWLEDGEMENT", label: "Send Acknowledgement" },
                    { type: "MISSING_DOCUMENT_REQUEST", label: "Request Missing Docs" },
                    { type: "INTERVIEW_INVITATION", label: "Send Interview Invite" },
                    { type: "ADMISSION_CONFIRMATION", label: "Send Confirmation" },
                  ].map((comm) => (
                    <Button
                      key={comm.type}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        setCommStatusMsg(null);
                        const missingDocs = selectedApp.documents
                          .filter((d) => !d.isSubmitted)
                          .map((d) => d.documentName);
                        const res = await adminFetch("/api/admin/admissions", {
                          method: "PUT",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            id: selectedApp.id,
                            action: "SEND_COMMUNICATION",
                            communicationType: comm.type,
                            missingDocuments: missingDocs,
                          }),
                        });
                        const json = await res.json();
                        setCommStatusMsg(json.message || json.error || "Communication processed.");
                      }}
                    >
                      {comm.label}
                    </Button>
                  ))}
                </div>
              </div>
              {commStatusMsg && (
                <p className="text-xs font-medium text-[#123B5A] bg-white px-3 py-1.5 rounded border border-[#CBD5E1]">
                  {commStatusMsg}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                <Input
                  label="Interview / Assessment Date"
                  type="date"
                  value={assessmentDateInput}
                  onChange={(e) => setAssessmentDateInput(e.target.value)}
                />
                <Input
                  label="Assessment Score"
                  type="number"
                  placeholder="e.g. 85"
                  value={assessmentScoreInput}
                  onChange={(e) => setAssessmentScoreInput(e.target.value)}
                />
                <Input
                  label="Interviewer Name"
                  placeholder="e.g. Vice Principal"
                  value={interviewerInput}
                  onChange={(e) => setInterviewerInput(e.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={async () => {
                    const res = await adminFetch("/api/admin/admissions", {
                      method: "PUT",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        id: selectedApp.id,
                        action: "ASSESSMENT_UPDATE",
                        assessmentDate: assessmentDateInput || undefined,
                        assessmentScore: assessmentScoreInput || undefined,
                        interviewerName: interviewerInput || undefined,
                        assessmentStatus: assessmentScoreInput ? "PASSED" : "SCHEDULED",
                        moveToStage: true,
                      }),
                    });
                    const json = await res.json();
                    setCommStatusMsg(json.message || json.error || "Assessment saved.");
                    if (json.success) await loadAdmissions();
                  }}
                >
                  Save Assessment
                </Button>
              </div>
            </div>
            )}

            {/* Audit & Status History */}
            <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-2.5">
              <h5 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider flex items-center gap-1.5 border-b border-[#F1F5F9] pb-2">
                <History className="w-4 h-4 text-[#F5A000]" />
                <span>Application Timeline & Review Log</span>
              </h5>
              <div className="space-y-2">
                {selectedApp.statusHistory?.map((h, idx) => (
                  <div key={idx} className="flex items-start gap-2.5 text-xs">
                    <div className="w-2 h-2 rounded-full bg-[#F5A000] mt-1.5 shrink-0" />
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#1E293B]">
                          Status set to: <strong>{h.status}</strong>
                        </span>
                        <span className="text-[10px] text-[#94A3B8]">{h.changedAt}</span>
                      </div>
                      <p className="text-[11px] text-[#64748B]">
                        Action by: {h.changedBy} {h.remarks ? `— "${h.remarks}"` : ""}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* ================================================================= */}
      {/* 2. CHANGE STATUS MODAL                                            */}
      {/* ================================================================= */}
      <Modal
        isOpen={isStatusModalOpen}
        onClose={() => setIsStatusModalOpen(false)}
        title="Update Application Status"
        description={selectedApp ? `Applicant: ${selectedApp.applicantFullName} (${selectedApp.applicationNumber})` : "Application Status"}
        maxWidth="md"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setIsStatusModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveStatus}>
              Save Status
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {statusError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {statusError}
            </div>
          )}
          <div>
            <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
              Select Decision Status
            </label>
            <select
              value={statusToUpdate}
              onChange={(e) => setStatusToUpdate(e.target.value as AdmissionStatus)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
            >
              <option value="Submitted">Submitted (Under Initial Review)</option>
              <option value="Under Review">Under Review (Document Verification)</option>
              {isSchool && <option value="Assessment / Interview">Assessment / Interview</option>}
              <option value="Approved">Approved (Eligible for Enrollment)</option>
              {isSchool && <option value="Waitlisted">Waitlisted (Round 2)</option>}
              <option value="Rejected">Rejected (Ineligible)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
              Review Notes / Decision Remarks
            </label>
            <textarea
              rows={3}
              value={statusRemarks}
              onChange={(e) => setStatusRemarks(e.target.value)}
              placeholder="e.g. Approved merit quota seat; document verification complete."
              className="w-full p-2.5 text-xs rounded-lg border border-[#E2E8F0] focus:border-[#F5A000] focus:outline-none"
            />
          </div>
        </div>
      </Modal>

      {/* ================================================================= */}
      {/* 3. CONVERT APPLICATION TO STUDENT MODAL                           */}
      {/* ================================================================= */}
      <Modal
        isOpen={isConvertModalOpen}
        onClose={() => setIsConvertModalOpen(false)}
        title="Register Applicant as Student"
        description="Convert approved admission application into an active student record with cohort allocation."
        maxWidth="lg"
        footer={
          convertResult?.success ? (
            <Button variant="primary" size="sm" onClick={() => setIsConvertModalOpen(false)}>
              Done
            </Button>
          ) : (
            <>
              <Button variant="outline" size="sm" onClick={() => setIsConvertModalOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleExecuteConvert}
                leftIcon={<UserCheck className="w-4 h-4" />}
              >
                Confirm & Enroll Student
              </Button>
            </>
          )
        }
      >
        {selectedApp && (
          <div className="space-y-4">
            {convertResult && (
              <Alert
                variant={convertResult.success ? "success" : "error"}
                title={convertResult.success ? "Enrollment Successful" : "Enrollment Blocked"}
              >
                {convertResult.message}
              </Alert>
            )}

            {!convertResult?.success && (
              <>
                {/* Candidate Summary */}
                <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs space-y-1">
                  <p className="font-bold text-[#123B5A]">Candidate Summary:</p>
                  <p className="text-[#1E3A8A]">
                    <strong>{selectedApp.applicantFullName}</strong> • Application ID: {selectedApp.applicationNumber}
                  </p>
                  <p className="text-[#64748B]">
                    Course: <strong>{selectedApp.courseName}</strong>
                    {showDepartmentField && selectedApp.departmentId ? ` (${selectedApp.departmentName})` : ""}
                  </p>
                  <p className="text-[#64748B]">
                    Guardian: <strong>{selectedApp.guardianName}</strong> ({selectedApp.guardianRelation}) — will be automatically linked as primary guardian.
                  </p>
                </div>

                {/* Cohort Placement */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                      Assign to Class *
                    </label>
                    <select
                      value={selectedClassId}
                      onChange={(e) => {
                        const nextClassId = e.target.value;
                        setSelectedClassId(nextClassId);
                        const firstSec = sections.find((s) => s.classId === nextClassId);
                        setSelectedSectionId(firstSec?.id || "");
                      }}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                    >
                      {(() => {
                        const matching = classes.filter(
                          (c) => !selectedApp.courseId || !c.courseId || c.courseId === selectedApp.courseId
                        );
                        const list = matching.length > 0 ? matching : classes;
                        return list.length === 0 ? (
                          <option value="">No classes configured</option>
                        ) : (
                          list.map((cls) => (
                            <option key={cls.id} value={cls.id}>
                              {cls.name} ({cls.code})
                            </option>
                          ))
                        );
                      })()}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                      Assign Section *
                    </label>
                    <select
                      value={selectedSectionId}
                      onChange={(e) => setSelectedSectionId(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                    >
                      {sections
                        .filter((s) => s.classId === selectedClassId)
                        .map((sec) => {
                          const seat = isSchool
                            ? seatAvailability.find((sa) => sa.sectionId === sec.id)
                            : undefined;
                          const seatLabel = seat
                            ? ` • ${seat.availableSeats}/${seat.capacity} seats free`
                            : "";
                          return (
                            <option key={sec.id} value={sec.id}>
                              {sec.name} ({sec.batchName}) - Room {sec.roomNumber}{seatLabel}
                            </option>
                          );
                        })}
                    </select>
                    {isSchool && (() => {
                      const activeSeat = seatAvailability.find((sa) => sa.sectionId === selectedSectionId);
                      if (!activeSeat) return null;
                      return (
                        <p className={`text-[11px] mt-1 font-medium ${activeSeat.isFull ? "text-red-600" : "text-emerald-700"}`}>
                          {activeSeat.isFull
                            ? `Section full (${activeSeat.enrolledCount}/${activeSeat.capacity} enrolled)`
                            : `${activeSeat.availableSeats} of ${activeSeat.capacity} seats available`}
                        </p>
                      );
                    })()}
                  </div>
                </div>

                <div>
                  <Input
                    label="Assigned Roll Number (Auto-Generated if blank)"
                    placeholder="e.g. 26CSE042"
                    value={customRollNumber}
                    onChange={(e) => setCustomRollNumber(e.target.value)}
                    helperText="Leave blank to use the institutional sequence allocator"
                  />
                </div>

                <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#64748B] flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#14B8A6] shrink-0 mt-0.5" />
                  <span>
                    Duplicate prevention: SST ERP checks against existing student registration numbers and institutional email handles before committing.
                  </span>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>

      {/* ================================================================= */}
      {/* 4. ADD / EDIT APPLICATION MODAL                                   */}
      {/* ================================================================= */}
      <Modal
        isOpen={isFormModalOpen}
        onClose={() => setIsFormModalOpen(false)}
        title={
          editingApp
            ? `${formLabels.modalEditTitlePrefix}: ${editingApp.applicationNumber}`
            : formLabels.modalCreateTitle
        }
        description={
          formDivisionType === "MONTESSORI"
            ? "Capture child age & readiness details, parent contacts, Montessori level, and health/birth records."
            : formDivisionType === "SCHOOL"
              ? "Capture student details, parent contacts, class/grade applied for, previous school, and school documents."
              : formDivisionType === "HIGHER_SECONDARY"
                ? "Capture student details, Class 11/12 & stream selection, Class 10 scores, and admission documents."
                : "Enter applicant credentials, department & degree program, qualifying marks, and certificate checklist."
        }
        maxWidth="2xl"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setIsFormModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleSubmitForm}>
              {editingApp ? "Save Changes" : "Submit Application"}
            </Button>
          </>
        }
      >
        <form onSubmit={handleSubmitForm} className="space-y-5">
          {divisionSwitchNotice && (
            <Alert variant="info">
              <div className="flex items-center justify-between w-full text-xs">
                <span>{divisionSwitchNotice}</span>
                <button
                  type="button"
                  className="ml-2 font-semibold underline"
                  onClick={() => setDivisionSwitchNotice(null)}
                >
                  Dismiss
                </button>
              </div>
            </Alert>
          )}

          {activeDivision?.name && (
            <div className="text-[11px] font-semibold text-[#123B5A] bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-3 py-1.5 flex items-center justify-between">
              <span>
                Active Division Form: {editingApp ? formDivisionType.replace(/_/g, " ") : activeDivision.name} ({formDivisionType.replace(/_/g, " ")})
              </span>
              {formDivisionType === "MONTESSORI" && dob && (
                <span className="text-[#0F766E]">
                  Calculated Age: {calculateChildAgeLabel(dob) || "—"}
                </span>
              )}
            </div>
          )}

          {formError && (
            <Alert variant="error" title="Validation Incomplete">
              {formError}
            </Alert>
          )}

          {/* Section 1: Applicant Details */}
          <div>
            <h4 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider mb-2.5 pb-1 border-b border-[#F1F5F9]">
              1. Applicant Personal & Contact Information
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="First Name *"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="e.g. Aarav"
              />
              <Input
                label="Last Name *"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="e.g. Sharma"
              />
              <Input
                label="Date of Birth *"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
              />
              <div>
                <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                  Gender *
                </label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as "Male" | "Female" | "Other")}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <Input
                label="Email Address *"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="aarav.sharma@gmail.com"
              />
              <Input
                label="Phone Number *"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98450 11223"
              />
              <div className="sm:col-span-2">
                <Input
                  label="Address Line"
                  value={addressLine}
                  onChange={(e) => setAddressLine(e.target.value)}
                  placeholder="Street address, Flat number"
                />
              </div>
              <Input
                label="City"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
              <Input
                label="State"
                value={state}
                onChange={(e) => setState(e.target.value)}
              />
            </div>
          </div>

          {/* Section 2: Parent / Guardian Details */}
          <div>
            <h4 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider mb-2.5 pb-1 border-b border-[#F1F5F9]">
              2. Parent or Guardian Information
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Parent / Guardian Name *"
                value={guardianName}
                onChange={(e) => setGuardianName(e.target.value)}
                placeholder="Rajesh Sharma"
              />
              <div>
                <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                  Relationship *
                </label>
                <select
                  value={guardianRelation}
                  onChange={(e) => setGuardianRelation(e.target.value as "Father" | "Mother" | "Local Guardian" | "Legal Guardian")}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                >
                  <option value="Father">Father</option>
                  <option value="Mother">Mother</option>
                  <option value="Local Guardian">Local Guardian</option>
                  <option value="Legal Guardian">Legal Guardian</option>
                </select>
              </div>
              <Input
                label="Guardian Phone Number *"
                value={guardianPhone}
                onChange={(e) => setGuardianPhone(e.target.value)}
                placeholder="+91 98450 11224"
              />
              <Input
                label="Guardian Email"
                type="email"
                value={guardianEmail}
                onChange={(e) => setGuardianEmail(e.target.value)}
                placeholder="rajesh.sharma@example.com"
              />
              <div className="sm:col-span-2">
                <Input
                  label="Occupation / Employer"
                  value={guardianOccupation}
                  onChange={(e) => setGuardianOccupation(e.target.value)}
                  placeholder="e.g. Senior Software Architect, Infosys"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Division-Specific Academic Program / Class / Level Selection */}
          <div>
            <h4 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider mb-2.5 pb-1 border-b border-[#F1F5F9]">
              {formLabels.academicSectionTitle}
            </h4>
            <div
              className={
                formLabels.showDepartmentField || formLabels.showStreamField
                  ? "grid grid-cols-1 sm:grid-cols-3 gap-3"
                  : "grid grid-cols-1 sm:grid-cols-2 gap-3"
              }
            >
              {formLabels.showDepartmentField && (
                <div>
                  <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                    Department
                  </label>
                  <select
                    aria-label="Academic Department"
                    value={selectedDeptId}
                    onChange={(e) => setSelectedDeptId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                  >
                    <option value="">Select a department</option>
                    {Boolean(
                      editingApp?.departmentId &&
                        editingApp.departmentId === selectedDeptId &&
                        !selectedDepartmentIsAssignable
                    ) && (
                      <option value={selectedDeptId} disabled>
                        {editingApp?.departmentName} (inactive; current assignment)
                      </option>
                    )}
                    {divisionScopedAssignableDepartments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} - {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {formLabels.showDegreeProgramField && (
                <div>
                  <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                    Degree Program *
                  </label>
                  <select
                    aria-label="Degree Program"
                    value={selectedCourseId}
                    onChange={(e) => setSelectedCourseId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                  >
                    <option value="">Select Degree Program</option>
                    {formScopedCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(formLabels.showClassAppliedField || formLabels.showMontessoriFields) && (
                <div>
                  <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                    {formDivisionType === "MONTESSORI"
                      ? "Montessori Level / Casa *"
                      : formDivisionType === "HIGHER_SECONDARY"
                        ? "Class 11 / 12 Applied For *"
                        : "Class / Grade Applied For *"}
                  </label>
                  <select
                    aria-label={
                      formDivisionType === "MONTESSORI"
                        ? "Montessori Level / Casa"
                        : "Class / Grade Applied For"
                    }
                    value={appliedClassId}
                    onChange={(e) => {
                      const nextClassId = e.target.value;
                      setAppliedClassId(nextClassId);
                      const chosenClass = formScopedClasses.find((cl: any) => cl.id === nextClassId);
                      if (chosenClass?.courseId) {
                        setSelectedCourseId(chosenClass.courseId);
                      }
                      if (formDivisionType === "HIGHER_SECONDARY" && chosenClass?.stream) {
                        setSelectedStream(chosenClass.stream);
                      }
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                  >
                    <option value="">
                      {formDivisionType === "MONTESSORI"
                        ? "Select Montessori Level / Casa"
                        : formDivisionType === "HIGHER_SECONDARY"
                          ? "Select Class 11 / 12"
                          : "Select Class / Grade"}
                    </option>
                    {formScopedClasses.map((cl: any) => (
                      <option key={cl.id} value={cl.id}>
                        {cl.name}
                        {cl.stream ? ` (${cl.stream})` : cl.gradeLevel && cl.gradeLevel !== cl.name ? ` (${cl.gradeLevel})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {formLabels.showStreamField && (
                <div>
                  <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                    Academic Stream *
                  </label>
                  <select
                    aria-label="Academic Stream"
                    value={selectedStream}
                    onChange={(e) => setSelectedStream(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                  >
                    <option value="">Select Stream</option>
                    {availableHsecStreams.map((streamOpt) => (
                      <option key={streamOpt} value={streamOpt}>
                        {streamOpt}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {formLabels.showMontessoriFields && (
                <div>
                  <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                    Age Group / Readiness Stage
                  </label>
                  <select
                    aria-label="Age Group / Readiness Stage"
                    value={montessoriAgeGroup}
                    onChange={(e) => setMontessoriAgeGroup(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                  >
                    {MONTESSORI_AGE_GROUPS.map((grp) => (
                      <option key={grp} value={grp}>
                        {grp}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                  Academic Year *
                </label>
                <select
                  aria-label="Academic Year"
                  value={selectedAYId}
                  onChange={(e) => setSelectedAYId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                >
                  {academicYears.map((ay) => (
                    <option key={ay.id} value={ay.id}>
                      AY {ay.name} {ay.isActive ? "(Active)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Section 4: Division-Specific Prior Academic or Child Readiness Information */}
          <div>
            <h4 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider mb-2.5 pb-1 border-b border-[#F1F5F9]">
              {formLabels.priorSectionTitle}
            </h4>
            {formDivisionType === "MONTESSORI" ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={formLabels.priorSchoolLabel}
                  value={prevSchool}
                  onChange={(e) => setPrevSchool(e.target.value)}
                  placeholder="e.g. Little Buds Playschool or Home"
                />
                <Input
                  label={formLabels.priorBoardLabel}
                  value={prevBoard}
                  onChange={(e) => setPrevBoard(e.target.value)}
                  placeholder="e.g. English / Kannada"
                />
                <div className="sm:col-span-2">
                  <Input
                    label="Allergies / Special Care / Readiness Notes"
                    value={qualificationDetails}
                    onChange={(e) => setQualificationDetails(e.target.value)}
                    placeholder="e.g. No allergies; toilet-trained; comfortable with group play"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={formLabels.priorSchoolLabel}
                  value={prevSchool}
                  onChange={(e) => setPrevSchool(e.target.value)}
                  placeholder={
                    formDivisionType === "SCHOOL"
                      ? "e.g. National Public School"
                      : "e.g. Delhi Public School"
                  }
                />
                {formDivisionType === "SCHOOL" && (
                  <Input
                    label="Previous Class / Grade Completed"
                    value={previousClassCompleted}
                    onChange={(e) => setPreviousClassCompleted(e.target.value)}
                    placeholder="e.g. Grade 7"
                  />
                )}
                <Input
                  label={formLabels.priorBoardLabel}
                  value={prevBoard}
                  onChange={(e) => setPrevBoard(e.target.value)}
                  placeholder={
                    formDivisionType === "HIGHER_SECONDARY"
                      ? "e.g. CBSE Class 10 / SSLC"
                      : formDivisionType === "SCHOOL"
                        ? "e.g. CBSE / ICSE / State Board"
                        : "e.g. CBSE Class 12 / Karnataka PU"
                  }
                />
                <Input
                  label={formLabels.priorScoreLabel}
                  value={prevScore}
                  onChange={(e) => setPrevScore(e.target.value)}
                  placeholder="e.g. 92.4"
                />
                <Input
                  label={formDivisionType === "SCHOOL" ? "Last Academic Year" : "Passing Year"}
                  value={passingYear}
                  onChange={(e) => setPassingYear(e.target.value)}
                  placeholder="2026"
                />
                {formDivisionType === "COLLEGE" && (
                  <div className="sm:col-span-2">
                    <Input
                      label="Qualifying Entrance / College Academic Notes"
                      value={qualificationDetails}
                      onChange={(e) => setQualificationDetails(e.target.value)}
                      placeholder="e.g. KCET Rank / JEE Score / PU PCM Aggregate"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Section 5: Documents Checklist */}
          <div>
            <h4 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider mb-2.5 pb-1 border-b border-[#F1F5F9]">
              5. Document Submission Status
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {documents.map((doc, idx) => (
                <label
                  key={idx}
                  className="flex items-center justify-between p-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] cursor-pointer hover:bg-[#F1F5F9] transition-colors"
                >
                  <span className="text-xs text-[#1E293B] font-medium">{doc.documentName}</span>
                  <input
                    type="checkbox"
                    checked={doc.isSubmitted}
                    onChange={() => handleToggleDocument(idx)}
                    className="w-4 h-4 rounded text-[#F5A000] border-[#CBD5E1] focus:ring-[#F5A000]"
                  />
                </label>
              ))}
            </div>
          </div>
        </form>
      </Modal>

      {/* Mark All Verified Confirmation Modal */}
      <Modal
        isOpen={Boolean(markAllConfirmApp)}
        onClose={() => {
          if (!isMarkingAllVerified) setMarkAllConfirmApp(null);
        }}
        title="Confirm Document Verification"
        maxWidth="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isMarkingAllVerified}
              onClick={() => setMarkAllConfirmApp(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={isMarkingAllVerified}
              onClick={handleConfirmMarkAllVerified}
            >
              {isMarkingAllVerified ? "Verifying..." : "Confirm Mark All Verified"}
            </Button>
          </div>
        }
      >
        {markAllConfirmApp && (() => {
          const submittedDocs = markAllConfirmApp.documents.filter((d) => d.isSubmitted);
          const toVerifyDocs = submittedDocs.filter((d) => d.verificationStatus !== "VERIFIED");
          const alreadyVerifiedCount = submittedDocs.length - toVerifyDocs.length;
          const missingDocs = markAllConfirmApp.documents.filter((d) => !d.isSubmitted);

          return (
            <div className="space-y-3 text-xs text-[#1E293B]">
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="font-bold text-[#123B5A]">
                  {markAllConfirmApp.applicationNumber} — {markAllConfirmApp.applicantFullName}
                </p>
                <p className="text-[#64748B] mt-1">
                  This action will verify only submitted documents. Unsubmitted or missing documents will remain unverified.
                </p>
              </div>
              <div className="space-y-1.5">
                <p>
                  <span className="font-semibold">Eligible submitted documents to verify now:</span>{" "}
                  {toVerifyDocs.length}
                </p>
                {alreadyVerifiedCount > 0 && (
                  <p className="text-[#64748B]">
                    Already verified (preserved unchanged): {alreadyVerifiedCount}
                  </p>
                )}
                {missingDocs.length > 0 && (
                  <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-2.5 text-[#92400E]">
                    <p className="font-semibold">
                      {missingDocs.length} missing document(s) will remain unverified:
                    </p>
                    <p className="mt-0.5">
                      {missingDocs.map((d) => d.documentName).join(", ")}
                    </p>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Document Preview Modal */}
      <Modal
        isOpen={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={
          previewDoc
            ? `Document Preview — ${previewDoc.doc.documentName} (${previewDoc.applicationNumber})`
            : "Document Preview"
        }
        maxWidth="4xl"
        footer={
          previewDoc ? (
            <div className="flex items-center justify-between w-full">
              <span className="text-xs text-[#64748B]">
                {previewDoc.doc.fileName || "Uploaded Document"}
              </span>
              <div className="flex items-center gap-2">
                {previewDoc.doc.downloadUrl && (
                  <a
                    href={previewDoc.doc.downloadUrl}
                    download={previewDoc.doc.fileName || undefined}
                    className="inline-flex items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E293B] hover:bg-[#F8FAFC]"
                  >
                    <Download className="w-3.5 h-3.5 mr-1" /> Download
                  </a>
                )}
                <Button type="button" variant="outline" size="sm" onClick={() => setPreviewDoc(null)}>
                  Close
                </Button>
              </div>
            </div>
          ) : undefined
        }
      >
        {previewDoc && previewDoc.doc.previewUrl && (
          <div className="w-full h-[65vh] rounded-lg border border-[#E2E8F0] overflow-hidden bg-[#F8FAFC] flex items-center justify-center">
            {previewDoc.doc.mimeType?.startsWith("image/") ? (
              <img
                src={previewDoc.doc.previewUrl}
                alt={previewDoc.doc.documentName}
                className="max-w-full max-h-full object-contain"
              />
            ) : (
              <iframe
                src={previewDoc.doc.previewUrl}
                title={previewDoc.doc.documentName}
                className="w-full h-full border-0"
              />
            )}
          </div>
        )}
      </Modal>

      {/* Complete Follow-up & Optional Next Date Modal */}
      <Modal
        isOpen={Boolean(completingFollowUp)}
        onClose={() => {
          if (!followUpActionBusy) setCompletingFollowUp(null);
        }}
        title="Complete Admission Follow-up"
        maxWidth="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={followUpActionBusy}
              onClick={() => setCompletingFollowUp(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={followUpActionBusy}
              onClick={async () => {
                if (!completingFollowUp) return;
                setFollowUpActionBusy(true);
                setFollowUpErrorMsg(null);
                try {
                  const headers: Record<string, string> = { "Content-Type": "application/json" };
                  if (activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID) {
                    headers["x-division-id"] = activeDivisionId;
                  }
                  const res = await adminFetch("/api/admin/admissions/followups", {
                    method: "PUT",
                    headers,
                    body: JSON.stringify({
                      followUpId: completingFollowUp.id,
                      status: "COMPLETED",
                      outcomeNotes: completionOutcomeInput.trim() || undefined,
                      nextFollowUpDate: completionNextDateInput || undefined,
                    }),
                  });
                  const json = await res.json().catch(() => null);
                  if (!res.ok || !json?.success) {
                    setFollowUpErrorMsg(json?.error || "Failed to complete follow-up.");
                  } else {
                    setCompletingFollowUp(null);
                    setSaveSuccessMessage(json.message || "Follow-up completed.");
                    await refreshAdmissions();
                  }
                } finally {
                  setFollowUpActionBusy(false);
                }
              }}
            >
              {followUpActionBusy ? "Saving..." : "Mark Completed"}
            </Button>
          </div>
        }
      >
        {completingFollowUp && (
          <div className="space-y-3 text-xs">
            <p className="font-semibold text-[#123B5A]">
              {completingFollowUp.applicationNumber} — {completingFollowUp.applicantName}
            </p>
            <Input
              label="Outcome / Action Taken"
              value={completionOutcomeInput}
              onChange={(e) => setCompletionOutcomeInput(e.target.value)}
              placeholder="e.g. Spoke with guardian; TC promised by Friday"
            />
            <Input
              label="Schedule Next Follow-up Date (Optional)"
              type="date"
              value={completionNextDateInput}
              onChange={(e) => setCompletionNextDateInput(e.target.value)}
            />
          </div>
        )}
      </Modal>

      {/* Reschedule Follow-up Modal */}
      <Modal
        isOpen={Boolean(reschedulingFollowUp)}
        onClose={() => {
          if (!followUpActionBusy) setReschedulingFollowUp(null);
        }}
        title="Reschedule Admission Follow-up"
        maxWidth="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={followUpActionBusy}
              onClick={() => setReschedulingFollowUp(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={followUpActionBusy || !rescheduleDateInput}
              onClick={async () => {
                if (!reschedulingFollowUp) return;
                setFollowUpActionBusy(true);
                setFollowUpErrorMsg(null);
                try {
                  const headers: Record<string, string> = { "Content-Type": "application/json" };
                  if (activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID) {
                    headers["x-division-id"] = activeDivisionId;
                  }
                  const res = await adminFetch("/api/admin/admissions/followups", {
                    method: "PUT",
                    headers,
                    body: JSON.stringify({
                      followUpId: reschedulingFollowUp.id,
                      status: "PENDING",
                      followUpDate: rescheduleDateInput,
                      notes: rescheduleNotesInput.trim() || undefined,
                    }),
                  });
                  const json = await res.json().catch(() => null);
                  if (!res.ok || !json?.success) {
                    setFollowUpErrorMsg(json?.error || "Failed to reschedule follow-up.");
                  } else {
                    setReschedulingFollowUp(null);
                    setSaveSuccessMessage(json.message || "Follow-up rescheduled.");
                    await refreshAdmissions();
                  }
                } finally {
                  setFollowUpActionBusy(false);
                }
              }}
            >
              {followUpActionBusy ? "Saving..." : "Save New Date"}
            </Button>
          </div>
        }
      >
        {reschedulingFollowUp && (
          <div className="space-y-3 text-xs">
            <p className="font-semibold text-[#123B5A]">
              {reschedulingFollowUp.applicationNumber} — {reschedulingFollowUp.applicantName}
            </p>
            <Input
              label="New Follow-up Date *"
              type="date"
              value={rescheduleDateInput}
              onChange={(e) => setRescheduleDateInput(e.target.value)}
            />
            <Input
              label="Updated Notes"
              value={rescheduleNotesInput}
              onChange={(e) => setRescheduleNotesInput(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
async function adminFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, credentials: init?.credentials ?? "include" });
}
