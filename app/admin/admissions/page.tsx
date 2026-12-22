"use client";

import React, { useState, useMemo, useEffect, useCallback } from "react";
import Link from "next/link";
import { useAdminPermissions, useAdminRole } from "@/components/layout/AdminLayout";
import { useInstitution } from "@/lib/store";
import { isFeatureEnabled } from "@/lib/institution-type-config";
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
    resolvedDocs = parsedRaw.map((d: any) => ({
      documentName: String(d.documentName || "Document"),
      isSubmitted: Boolean(d.isSubmitted),
      verifiedAt: d.verifiedAt,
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
    guardianOccupation: item.guardianOccupation || "Self-Employed",
    departmentId: item.department?.id || item.departmentId || "",
    departmentName: item.department?.name || item.departmentName || "Department",
    courseId: item.courseId || "",
    courseName: item.course?.name || "General Studies",
    academicYearId: item.academicYearId || "",
    academicYearName: item.academicYear?.name || "2026-27",
    previousSchoolOrCollege: item.previousSchoolOrCollege || "State High School",
    previousBoardOrUniversity: item.previousBoardOrUniversity || "CBSE",
    previousScorePercentage: item.previousScorePercentage || 85,
    passingYear: item.passingYear || 2026,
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
  const isSchool = institutionKind === "SCHOOL";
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
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [followUpAppId, setFollowUpAppId] = useState("");
  const [followUpDate, setFollowUpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [followUpChannel, setFollowUpChannel] = useState("PHONE");
  const [followUpNotes, setFollowUpNotes] = useState("");

  useEffect(() => {
    if (!isSchool && activeTab === "enquiries") {
      setActiveTab("applications");
    }
  }, [isSchool, activeTab]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const tab = new URLSearchParams(window.location.search).get("tab");
      if (
        tab === "overview" ||
        (tab === "enquiries" && isSchool) ||
        tab === "applications" ||
        tab === "documents" ||
        tab === "followups" ||
        tab === "history"
      ) {
        setActiveTab(tab);
      }
    }
  }, [isSchool]);

  const loadAdmissions = useCallback(async () => {
    try {
      setIsLoading(true);
      setAdmissionsError(null);
      const res = await adminFetch("/api/admin/admissions?includeMeta=true&includeHistory=true");
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setAdmissions(json.data.map(mapApiAdmission));
        if (json.meta) {
          if (Array.isArray(json.meta.departments)) setDepartments(json.meta.departments);
          if (Array.isArray(json.meta.assignableDepartments)) setAssignableDepartments(json.meta.assignableDepartments);
          if (Array.isArray(json.meta.courses)) setCourses(json.meta.courses);
          if (Array.isArray(json.meta.academicYears)) setAcademicYears(json.meta.academicYears);
          if (Array.isArray(json.meta.classes)) setClasses(json.meta.classes);
          if (Array.isArray(json.meta.sections)) setSections(json.meta.sections);
        }
        if (Array.isArray(json.seatAvailability)) setSeatAvailability(json.seatAvailability);
        if (Array.isArray(json.followUps)) setFollowUps(json.followUps);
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

  const refreshAdmissions = loadAdmissions;
  const isAdmissionsLoading = isLoading;

  const loadAcademics = useCallback(async () => {
    // Academic metadata is now loaded via /api/admin/admissions?includeMeta=true
    // so departmental Admissions Officers never hit 403 on /api/admin/academics/*.
  }, []);

  useEffect(() => {
    loadAdmissions();
    loadAcademics();
  }, [loadAdmissions, loadAcademics]);

  // Search and Filter States
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [deptFilter, setDeptFilter] = useState<string>("ALL");
  const [courseFilter, setCourseFilter] = useState<string>("ALL");

  // Modal States
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<AdmissionApplication | null>(null);

  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [selectedApp, setSelectedApp] = useState<AdmissionApplication | null>(null);

  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [statusToUpdate, setStatusToUpdate] = useState<AdmissionStatus>("Approved");
  const [statusRemarks, setStatusRemarks] = useState("");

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
  const selectedDepartmentIsAssignable = assignableDepartments.some((department) => department.id === selectedDeptId);
  const [selectedCourseId, setSelectedCourseId] = useState(courses[0]?.id || "");
  const [selectedAYId, setSelectedAYId] = useState(
    academicYears.find((ay) => ay.status === "ACTIVE")?.id || academicYears[0]?.id || ""
  );

  const [prevSchool, setPrevSchool] = useState("");
  const [prevBoard, setPrevBoard] = useState("CBSE Class 12");
  const [prevScore, setPrevScore] = useState("85.5");
  const [passingYear, setPassingYear] = useState("2026");

  const [documents, setDocuments] = useState<DocumentSubmissionStatus[]>([
    { documentName: "10th Grade Marksheet", isSubmitted: true },
    { documentName: "12th Grade Marksheet", isSubmitted: true },
    { documentName: "Transfer Certificate (TC)", isSubmitted: false },
    { documentName: "Aadhaar Card / ID Proof", isSubmitted: true },
  ]);

  const [formError, setFormError] = useState("");
  const [saveSuccessMessage, setSaveSuccessMessage] = useState("");

  // Filtered Admissions List
  const filteredAdmissions = useMemo(() => {
    return admissions.filter((app) => {
      const matchesSearch =
        searchQuery === "" ||
        app.applicantFullName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        app.applicationNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        app.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
        app.phone.includes(searchQuery);

      const matchesStatus = statusFilter === "ALL" || app.status === statusFilter;
      const matchesDept = deptFilter === "ALL" || app.departmentId === deptFilter;
      const matchesCourse = courseFilter === "ALL" || app.courseId === courseFilter;

      return matchesSearch && matchesStatus && matchesDept && matchesCourse;
    });
  }, [admissions, searchQuery, statusFilter, deptFilter, courseFilter]);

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
    setEditingApp(null);
    setFirstName("");
    setLastName("");
    setDob("2008-05-15");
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

    setSelectedDeptId(assignableDepartments[0]?.id || "");
    setSelectedCourseId(courses[0]?.id || "");
    setSelectedAYId(
      academicYears.find((ay) => ay.status === "ACTIVE")?.id || academicYears[0]?.id || ""
    );

    setPrevSchool("");
    setPrevBoard("CBSE Class 12");
    setPrevScore("85.5");
    setPassingYear("2026");

    setDocuments([
      { documentName: "10th Grade Marksheet", isSubmitted: true },
      { documentName: "12th Grade Marksheet", isSubmitted: true },
      { documentName: "Transfer Certificate (TC)", isSubmitted: false },
      { documentName: "Aadhaar Card / ID Proof", isSubmitted: true },
    ]);

    setFormError("");
    setIsFormModalOpen(true);
  };

  // Open Edit Application Modal
  const handleOpenEditModal = (app: AdmissionApplication) => {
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

    setSelectedDeptId(app.departmentId);
    setSelectedCourseId(app.courseId);
    setSelectedAYId(app.academicYearId);

    setPrevSchool(app.previousSchoolOrCollege);
    setPrevBoard(app.previousBoardOrUniversity);
    setPrevScore(String(app.previousScorePercentage));
    setPassingYear(String(app.passingYear));

    const standardDocNames = [
      "10th Grade Marksheet",
      "12th Grade Marksheet",
      "Transfer Certificate (TC)",
      "Aadhaar Card / ID Proof",
    ];
    let initialDocs: DocumentSubmissionStatus[] = [];
    if (Array.isArray(app.documents) && app.documents.length > 0) {
      initialDocs = standardDocNames.map((name) => {
        const found = app.documents?.find(
          (d) => d.documentName.toLowerCase() === name.toLowerCase()
        );
        return found
          ? { documentName: name, isSubmitted: Boolean(found.isSubmitted), verifiedAt: found.verifiedAt }
          : { documentName: name, isSubmitted: false };
      });
      const extras = app.documents.filter(
        (d) => !standardDocNames.some((sn) => sn.toLowerCase() === d.documentName.toLowerCase())
      );
      initialDocs.push(...extras);
    } else {
      initialDocs = [
        { documentName: "10th Grade Marksheet", isSubmitted: true },
        { documentName: "12th Grade Marksheet", isSubmitted: true },
        { documentName: "Transfer Certificate (TC)", isSubmitted: false },
        { documentName: "Aadhaar Card / ID Proof", isSubmitted: true },
      ];
    }

    setDocuments(initialDocs);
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
    setIsStatusModalOpen(true);
  };

  // Save Status Change
  const handleSaveStatus = async () => {
    if (!selectedApp) return;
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
      const json = await res.json();
      if (json.success) {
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
      }
    } catch (err) {
      console.error("Status update error:", err);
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

    const selectedDepartmentId = selectedDepartmentIsAssignable
      ? selectedDeptId
      : editingApp?.departmentId && editingApp.departmentId === selectedDeptId
        ? undefined
        : null;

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
            courseId: selectedCourseId || editingApp.courseId,
            academicYearId: selectedAYId || editingApp.academicYearId,
            departmentId: showDepartmentField ? selectedDepartmentId : undefined,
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
            courseId: selectedCourseId || courses[0]?.id || "",
            academicYearId: selectedAYId || academicYears[0]?.id || "",
            departmentId: showDepartmentField ? selectedDepartmentId : undefined,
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
      await adminFetch(`/api/admin/admissions?id=${id}`, { method: "DELETE" });
      await loadAdmissions();
      if (selectedApp?.id === id) {
        setIsDetailModalOpen(false);
        setSelectedApp(null);
      }
    } catch (err) {
      console.error("Delete error:", err);
    }
  };

  // Toggle Document Submission
  const handleToggleDocument = (index: number) => {
    setDocuments((prev) => {
      const copy = [...prev];
      copy[index] = {
        ...copy[index],
        isSubmitted: !copy[index].isSubmitted,
        verifiedAt: !copy[index].isSubmitted ? new Date().toISOString().split("T")[0] : undefined,
      };
      return copy;
    });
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
          isSchool
            ? ADMISSIONS_TABS
            : (["overview", "applications", "documents", "followups", "history", "team"] as const)
        }
        onTabChange={(tab) => setActiveTab(tab as any)}
      />
      <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-[#F1F5F9] p-1.5 border border-[#E2E8F0]">
        {[
          { id: "overview", label: "Overview" },
          ...(isSchool ? [{ id: "enquiries", label: "Enquiries & Seats" }] : []),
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

              <select
                aria-label="Department filter"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="h-10 max-w-full min-w-[150px] truncate rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#1E293B] focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              >
                <option value="ALL">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} - {d.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Program filter"
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                className="h-10 max-w-full min-w-[150px] truncate rounded-lg border border-[#E2E8F0] bg-white px-3 text-sm text-[#1E293B] focus:border-[#F5A000] focus:outline-none focus:ring-2 focus:ring-[#F5A000]/20"
              >
                <option value="ALL">All Programs</option>
                {courses.map((c) => (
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
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {admissions.length === 0 ? (
                  <TableEmpty colSpan={4} message="No applications available for document verification." />
                ) : (
                  admissions.map((app) => {
                    const verifiedCount = app.documents.filter((d) => d.isSubmitted).length;
                    return (
                      <TableRow key={app.id}>
                        <TableCell className="font-mono text-xs font-bold">{app.applicationNumber}</TableCell>
                        <TableCell className="text-xs font-semibold">{app.applicantFullName}</TableCell>
                        <TableCell className="text-xs">
                          {verifiedCount}/{app.documents.length} Submitted
                        </TableCell>
                        <TableCell className="text-right space-x-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              const nextDocs = app.documents.map((d) => ({ ...d, isSubmitted: true }));
                              const res = await adminFetch("/api/admin/admissions", {
                                method: "PUT",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  id: app.id,
                                  action: "VERIFY_DOCUMENTS",
                                  documents: nextDocs,
                                }),
                              });
                              const j = await res.json();
                              if (j.success) {
                                setSaveSuccessMessage(`Verified all documents for ${app.applicantFullName}.`);
                                loadAdmissions();
                              } else {
                                alert(j.error || "Failed to verify documents.");
                              }
                            }}
                          >
                            Mark All Verified
                          </Button>
                        </TableCell>
                      </TableRow>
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
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-bold text-[#1E293B]">Schedule Applicant Follow-up</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!followUpAppId || !followUpNotes.trim()) return;
                  const res = await adminFetch("/api/admin/admissions", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      type: "FOLLOWUP",
                      applicationId: followUpAppId,
                      followUpDate,
                      channel: followUpChannel,
                      notes: followUpNotes,
                    }),
                  });
                  const j = await res.json();
                  if (j.success) {
                    setFollowUpNotes("");
                    setSaveSuccessMessage("Follow-up scheduled successfully.");
                    loadAdmissions();
                  } else {
                    alert(j.error || "Failed to schedule follow-up.");
                  }
                }}
              >
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Applicant</label>
                  <select
                    value={followUpAppId}
                    onChange={(e) => setFollowUpAppId(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white"
                  >
                    <option value="">Select Application...</option>
                    {admissions.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.applicationNumber} — {a.applicantFullName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Follow-up Date</label>
                  <input
                    type="date"
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Channel &amp; Notes</label>
                  <div className="flex gap-2">
                    <select
                      value={followUpChannel}
                      onChange={(e) => setFollowUpChannel(e.target.value)}
                      className="px-2 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white"
                    >
                      <option value="PHONE">Phone</option>
                      <option value="EMAIL">Email</option>
                      <option value="IN_PERSON">In Person</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Follow-up notes..."
                      value={followUpNotes}
                      onChange={(e) => setFollowUpNotes(e.target.value)}
                      required
                      className="flex-1 px-3 py-2 text-xs rounded-lg border border-[#E2E8F0]"
                    />
                  </div>
                </div>
                <Button type="submit" size="sm" variant="primary" className="h-[34px] w-full">
                  Save Follow-up
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Applicant</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Channel</TableHead>
                    <TableHead>Notes</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {followUps.length === 0 ? (
                    <TableEmpty colSpan={6} message="No follow-ups scheduled yet." />
                  ) : (
                    followUps.map((f) => (
                      <TableRow key={f.id}>
                        <TableCell className="text-xs font-semibold">
                          {f.applicantName} <span className="text-[#64748B] font-mono">({f.applicationNumber})</span>
                        </TableCell>
                        <TableCell className="text-xs">{f.followUpDate}</TableCell>
                        <TableCell className="text-xs">{f.channel}</TableCell>
                        <TableCell className="text-xs">{f.notes}</TableCell>
                        <TableCell>
                          <Badge variant={f.status === "COMPLETED" ? "success" : "warning"}>{f.status}</Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {f.status !== "COMPLETED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                const res = await adminFetch("/api/admin/admissions", {
                                  method: "PUT",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    action: "UPDATE_FOLLOWUP",
                                    followUpId: f.id,
                                    followUpStatus: "COMPLETED",
                                  }),
                                });
                                if ((await res.json()).success) loadAdmissions();
                              }}
                            >
                              Mark Done
                            </Button>
                          )}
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

      {isSchool && activeTab === "enquiries" && (
        <AdmissionEnquiriesPanel
          courses={courses}
          academicYears={academicYears}
          seatAvailability={seatAvailability}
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
          <Table className={`${canApproveAdmissions ? "min-w-[1165px]" : "min-w-[1125px]"} table-fixed`}>
            <colgroup>
              {canApproveAdmissions && <col style={{ width: "40px" }} />}
              <col style={{ width: "140px" }} />
              <col style={{ width: "185px" }} />
              <col style={{ width: "165px" }} />
              <col style={{ width: "95px" }} />
              <col style={{ width: "100px" }} />
              <col style={{ width: "115px" }} />
              <col style={{ width: "145px" }} />
              <col style={{ width: "180px" }} />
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
                <TableHead>Desired Program</TableHead>
                <TableHead>Prior Score</TableHead>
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
                  const verifiedDocs = app.documents.filter((d) => d.isSubmitted).length;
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

                      {/* Desired Program */}
                      <TableCell className="align-middle">
                        <span className="block max-w-full truncate text-xs font-semibold text-[#1E293B]" title={app.courseName}>
                          {app.courseName}
                        </span>
                        {showDepartmentField && app.departmentId && (
                          <span className="block truncate text-[11px] text-[#64748B]" title={app.departmentName}>
                            {app.departmentName}
                          </span>
                        )}
                      </TableCell>

                      {/* Prior Score */}
                      <TableCell className="align-middle">
                        <span className="whitespace-nowrap text-xs font-bold text-[#123B5A]">
                          {app.previousScorePercentage}%
                        </span>
                        <span className="block max-w-full truncate text-[10px] text-[#64748B]" title={app.previousBoardOrUniversity}>
                          {app.previousBoardOrUniversity}
                        </span>
                      </TableCell>

                      {/* Documents Status */}
                      <TableCell className="align-middle">
                        <div className="flex items-center gap-2 whitespace-nowrap">
                          <div className="h-2 w-16 shrink-0 overflow-hidden rounded-full bg-[#E2E8F0]">
                            <div
                              className="bg-[#14B8A6] h-full"
                              style={{ width: `${(verifiedDocs / totalDocs) * 100}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] text-[#64748B]">
                            {verifiedDocs}/{totalDocs}
                          </span>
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
            <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">
                  Target Degree Program
                </span>
                <h4 className="text-base font-bold text-[#123B5A]">{selectedApp.courseName}</h4>
                <p className="text-xs text-[#64748B]">
                  {showDepartmentField && selectedApp.departmentId ? `${selectedApp.departmentName} • ` : ""}Academic Year {selectedApp.academicYearName}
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
              {/* Prior Qualification */}
              <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-2.5">
                <h5 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider flex items-center gap-1.5 border-b border-[#F1F5F9] pb-2">
                  <GraduationCap className="w-4 h-4 text-[#F5A000]" />
                  <span>Prior Academic Record</span>
                </h5>
                <div className="text-xs space-y-1.5 text-[#1E293B]">
                  <p><span className="text-[#64748B] font-medium">Institution:</span> {selectedApp.previousSchoolOrCollege || "N/A"}</p>
                  <p><span className="text-[#64748B] font-medium">Board / Exam:</span> {selectedApp.previousBoardOrUniversity}</p>
                  <p><span className="text-[#64748B] font-medium">Score / CGPA:</span> <strong className="text-[#123B5A] text-sm">{selectedApp.previousScorePercentage}%</strong></p>
                  <p><span className="text-[#64748B] font-medium">Passing Year:</span> {selectedApp.passingYear}</p>
                </div>
              </div>

              {/* Document Checklist */}
              <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-2.5">
                <h5 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider flex items-center gap-1.5 border-b border-[#F1F5F9] pb-2">
                  <FileText className="w-4 h-4 text-[#14B8A6]" />
                  <span>Submitted Certificates</span>
                </h5>
                <div className="space-y-1.5">
                  {selectedApp.documents.map((doc, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between p-2 rounded-lg bg-[#F8FAFC] text-xs"
                    >
                      <span>{doc.documentName}</span>
                      {doc.isSubmitted ? (
                        <span className="flex items-center gap-1 text-[11px] font-semibold text-[#16A34A]">
                          <Check className="w-3.5 h-3.5" /> Verified
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-[11px] font-semibold text-[#DC2626]">
                          <X className="w-3.5 h-3.5" /> Pending
                        </span>
                      )}
                    </div>
                  ))}
                </div>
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
        title={editingApp ? `Edit Application: ${editingApp.applicationNumber}` : "New Admission Application"}
        description="Enter applicant credentials, guardian contacts, previous scores, and certificate checklists."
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

          {/* Section 3: Desired Program */}
          <div>
            <h4 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider mb-2.5 pb-1 border-b border-[#F1F5F9]">
              {showDepartmentField ? "3. Desired Program & Academic Department" : "3. Desired Program"}
            </h4>
            <div className={showDepartmentField ? "grid grid-cols-1 sm:grid-cols-3 gap-3" : "grid grid-cols-1 sm:grid-cols-2 gap-3"}>
              {showDepartmentField && (
                <div>
                  <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                    Department
                  </label>
                  <select
                    value={selectedDeptId}
                    onChange={(e) => setSelectedDeptId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                  >
                    <option value="">Select a department</option>
                    {Boolean(editingApp?.departmentId && editingApp.departmentId === selectedDeptId && !selectedDepartmentIsAssignable) && (
                      <option value={selectedDeptId} disabled>
                        {editingApp?.departmentName} (inactive; current assignment)
                      </option>
                    )}
                    {assignableDepartments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} - {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                  Degree Program *
                </label>
                <select
                  value={selectedCourseId}
                  onChange={(e) => setSelectedCourseId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1E293B] uppercase tracking-wider mb-1.5">
                  Academic Year *
                </label>
                <select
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

          {/* Section 4: Prior Qualification */}
          <div>
            <h4 className="text-xs font-bold text-[#123B5A] uppercase tracking-wider mb-2.5 pb-1 border-b border-[#F1F5F9]">
              4. Prior Academic Qualifications
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Previous School / College"
                value={prevSchool}
                onChange={(e) => setPrevSchool(e.target.value)}
                placeholder="e.g. Delhi Public School"
              />
              <Input
                label="Board / Qualifying Examination"
                value={prevBoard}
                onChange={(e) => setPrevBoard(e.target.value)}
                placeholder="e.g. CBSE Class 12 / Karnataka PU"
              />
              <Input
                label="Percentage or CGPA *"
                value={prevScore}
                onChange={(e) => setPrevScore(e.target.value)}
                placeholder="e.g. 92.4"
              />
              <Input
                label="Passing Year"
                value={passingYear}
                onChange={(e) => setPassingYear(e.target.value)}
                placeholder="2026"
              />
            </div>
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
    </div>
  );
}
async function adminFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, credentials: init?.credentials ?? "include" });
}
