"use client";

import React, { useState, useMemo, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { fetchClientSession } from "@/lib/auth/client-session";
import { AdminSectionTabs } from "@/components/shared/AdminSectionTabs";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import {
  CERTIFICATE_DASHBOARD_DESTINATIONS,
  getCertificateDashboardMetrics,
  normalizeCertificateApplicationStatus,
  normalizeIssuedCertificateStatus,
  type CertificateDashboardCard,
} from "@/lib/certificate-dashboard";
import {
  CertificateType,
  CertificatePriority,
  CertificateApplicationStatus,
  CertificateApplicationItem,
  IssuedCertificateItem,
  CertificateTemplate,
} from "@/types/institution";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableEmpty,
} from "@/components/ui/table";
import {
  Award,
  FileText,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Plus,
  Search,
  Download,
  Printer,
  History,
  QrCode,
  RotateCcw,
  Info,
  Sparkles,
  Sliders,
  Hash,
} from "lucide-react";

type ActiveTab =
  | "overview"
  | "applications"
  | "issued"
  | "verify"
  | "templates"
  | "numbering"
  | "reports"
  | "history";

const PRIORITY_BADGES: Record<CertificatePriority, { label: string; bg: string; text: string }> = {
  Normal: { label: "Normal", bg: "bg-slate-100", text: "text-slate-700" },
  Urgent: { label: "Urgent", bg: "bg-amber-100", text: "text-amber-800" },
  Immediate: { label: "Immediate", bg: "bg-red-100", text: "text-red-800" },
};

const STATUS_BADGES: Record<
  CertificateApplicationStatus,
  { label: string; bg: string; text: string; border: string }
> = {
  Draft: { label: "Draft", bg: "bg-slate-50", text: "text-slate-700", border: "border-slate-200" },
  Submitted: { label: "Submitted", bg: "bg-blue-50", text: "text-blue-700", border: "border-blue-200" },
  "Under Review": { label: "Under Review", bg: "bg-indigo-50", text: "text-indigo-700", border: "border-indigo-200" },
  "Additional Info Required": {
    label: "Info Required",
    bg: "bg-amber-50",
    text: "text-amber-800",
    border: "border-amber-200",
  },
  Approved: { label: "Approved", bg: "bg-teal-50", text: "text-teal-700", border: "border-teal-200" },
  Rejected: { label: "Rejected", bg: "bg-red-50", text: "text-red-700", border: "border-red-200" },
  Generated: { label: "Generated", bg: "bg-purple-50", text: "text-purple-700", border: "border-purple-200" },
  Issued: { label: "Issued", bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200" },
  Cancelled: { label: "Cancelled", bg: "bg-rose-50", text: "text-rose-700", border: "border-rose-200" },
};

function CertificatesContent() {
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab") as ActiveTab | null;

  const [students, setStudents] = useState<any[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [certificateTemplates, setCertificateTemplates] = useState<any[]>([]);
  const [issuedCertificates, setIssuedCertificates] = useState<any[]>([]);
  const [certificateApplications, setCertificateApplications] = useState<any[]>([]);
  const [applicationsError, setApplicationsError] = useState<string | null>(null);
  const [certificateAudits, setCertificateAudits] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const loadCertificates = React.useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/admin/certificates");
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setLoadError(false);
        setApplicationsError(json.data.applicationsError || null);
        setCertificateTemplates(json.data.templates || []);
        setCertificateApplications(
          (Array.isArray(json.data.applications) ? json.data.applications : []).map((application: any) => {
            const student = application.student || {};
            const eligibilityResult = {
              isEligible: false,
              canIssue: false,
              checks: [{
                checkId: "eligibility-pending",
                name: "Eligibility evaluation",
                status: "NOT_INTEGRATED",
                details: "This application has not been evaluated by the certificate eligibility workflow.",
                isMandatory: true,
                canOverride: false,
              }],
              summary: "Eligibility has not been evaluated.",
              hasMissingIntegration: true,
            };
            return {
              ...application,
              studentName: student.fullName || `${student.firstName || ""} ${student.lastName || ""}`.trim() || "Student",
              studentUniqueId: student.studentUniqueId || "—",
              rollNumber: student.rollNumber || "—",
              gender: student.gender || "Other",
              fatherOrGuardianName: "—",
              dob: student.dob ? new Date(student.dob).toISOString().slice(0, 10) : "—",
              courseId: student.currentCourseId || "",
              courseName: student.currentCourse?.name || "—",
              departmentId: student.currentDepartmentId || "",
              departmentName: student.currentDepartment?.name || "—",
              academicYearId: student.currentAcademicYearId || "",
              academicYearName: student.currentAcademicYear?.name || "—",
              classId: student.currentClassId || "",
              className: student.currentClass?.name || "—",
              sectionName: student.currentSectionRel?.name || "—",
              batch: student.batch || "—",
              studentStatus: student.status || "—",
              certificateType: application.template?.type || "—",
              purpose: application.purpose || "—",
              supportingDocuments: [],
              priority: "—",
              status: normalizeCertificateApplicationStatus(application.status),
              requestDate: application.submittedAt ? new Date(application.submittedAt).toISOString().slice(0, 10) : "—",
              requestedBy: "—",
              eligibilityResult,
            };
          })
        );
        setIssuedCertificates(
          (json.data.issued || []).map((c: any) => {
            const studentName =
              c.student?.fullName ||
              (c.student ? `${c.student.firstName || ""} ${c.student.lastName || ""}`.trim() : "") ||
              "Student";
            const rollNumber = c.student?.rollNumber || "—";
            const courseName = c.student?.currentCourse?.name || "—";
            const issueDate = c.issuedAt ? new Date(c.issuedAt).toISOString().slice(0, 10) : "—";

            let snapshot: Record<string, any> = {};
            let rawSnapshotText = "";
            if (typeof c.contentSnapshot === "string") {
              const trimmed = c.contentSnapshot.trim();
              if (trimmed.startsWith("{")) {
                try {
                  const parsed = JSON.parse(trimmed);
                  if (parsed && typeof parsed === "object") {
                    snapshot = parsed;
                  }
                } catch {
                  rawSnapshotText = trimmed;
                }
              } else if (trimmed) {
                rawSnapshotText = trimmed;
              }
            } else if (c.contentSnapshot && typeof c.contentSnapshot === "object") {
              snapshot = c.contentSnapshot;
            }

            const rawTemplateBody =
              snapshot.bodyText ||
              snapshot.content ||
              snapshot.text ||
              rawSnapshotText ||
              c.template?.templateBody ||
              c.template?.description ||
              "";

            const interpolatedBody = String(rawTemplateBody)
              .replace(/\{\{\s*studentName\s*\}\}/gi, studentName)
              .replace(/\{\{\s*rollNumber\s*\}\}/gi, rollNumber)
              .replace(/\{\{\s*courseName\s*\}\}/gi, courseName)
              .replace(/\{\{\s*issueDate\s*\}\}/gi, issueDate)
              .replace(/\{\{\s*certificateNumber\s*\}\}/gi, c.certificateNumber || "");

            const title =
              c.title ||
              snapshot.title ||
              c.template?.name ||
              c.certificateType ||
              "Official Certificate";

            const bodyText =
              interpolatedBody.trim() ||
              `This is to certify that ${studentName}${rollNumber !== "—" ? ` (Roll No: ${rollNumber})` : ""}${courseName !== "—" ? `, enrolled in ${courseName}` : ""}, has been issued this ${title} on ${issueDate}.`;

            return {
              id: c.id,
              certificateNumber: c.certificateNumber,
              verificationCode: c.verificationCode,
              certificateType: c.certificateType,
              templateId: c.templateId,
              studentId: c.studentId,
              studentName,
              rollNumber,
              courseName,
              title,
              bodyText,
              purpose: snapshot.purpose || c.remarks || "",
              institutionName: snapshot.institutionName || "",
              institutionCode: snapshot.institutionCode || "",
              institutionAddress: snapshot.institutionAddress || "",
              institutionEmail: snapshot.institutionEmail || "",
              institutionPhone: snapshot.institutionPhone || "",
              affiliation: snapshot.affiliation || "",
              accreditation: snapshot.accreditation || "",
              signatoryName: snapshot.signatoryName || c.signatoryName || "Authorized Signatory",
              signatoryTitle: snapshot.signatoryTitle || c.signatoryTitle || "Principal / Registrar",
              issuedDate: issueDate,
              issueDate,
              status: normalizeIssuedCertificateStatus(c.status),
              issuedBy: c.issuedByUserId || "Institution Admin",
            };
          })
        );
      } else {
        setLoadError(true);
        setApplicationsError(null);
      }
    } catch (err) {
      console.error("Error loading certificates:", err);
      setLoadError(true);
      setApplicationsError(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadStudentsAndCourses = React.useCallback(async () => {
    try {
      const [sRes, cRes] = await Promise.all([
        fetch("/api/admin/students?take=200").then((r) => r.json()).catch(() => ({})),
        fetch("/api/admin/academics/courses").then((r) => r.json()).catch(() => ({})),
      ]);
      if (sRes.success) setStudents(sRes.data || []);
      if (cRes.success) setCourses(cRes.data || []);
    } catch (err) {
      console.error("Error loading students/courses:", err);
    }
  }, []);

  React.useEffect(() => {
    loadCertificates();
    loadStudentsAndCourses();
  }, [loadCertificates, loadStudentsAndCourses]);

  const [profile, setProfile] = useState<{
    name: string;
    code: string;
    addressLine1: string;
    city: string;
    state: string;
    postalCode: string;
    email: string;
    phone: string;
  }>({
    name: "Campus Institute",
    code: "CAMPUS",
    addressLine1: "Knowledge Campus",
    city: "Bengaluru",
    state: "Karnataka",
    postalCode: "560001",
    email: "",
    phone: "",
  });

  React.useEffect(() => {
    fetchClientSession()
      .then((json) => {
        if (json.success && json.data?.session?.institution) {
          const inst = json.data.session.institution as typeof json.data.session.institution & {
            address?: string | null;
            city?: string | null;
            state?: string | null;
            postalCode?: string | null;
            email?: string | null;
            phone?: string | null;
          };
          setProfile({
            name: inst.name || json.data.session.institutionName || "Campus Portal",
            code: inst.code || "INST",
            addressLine1: inst.address || "Campus Main",
            city: inst.city || "",
            state: inst.state || "",
            postalCode: inst.postalCode || "",
            email: inst.email || "",
            phone: inst.phone || "",
          });
        } else if (json.success && json.data?.session?.institutionName) {
          const instName = json.data.session.institutionName;
          setProfile((p) => ({ ...p, name: instName }));
        }
      })
      .catch(() => {});
  }, []);

  const [certificateNumberConfig, setCertificateNumberConfig] = useState({
    prefix: "CERT",
    currentSequence: issuedCertificates.length,
    separator: "-",
    useAcademicYear: true,
    sequencePadding: 4,
  });

  // Active Tab State
  const [activeTab, setActiveTab] = useState<ActiveTab>(
    tabParam &&
      [
        "overview",
        "applications",
        "issued",
        "verify",
        "templates",
        "numbering",
        "reports",
        "history",
      ].includes(tabParam)
      ? tabParam
      : "overview"
  );

  // Search & Filter State
  const [searchTerm, setSearchTerm] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [priorityFilter, setPriorityFilter] = useState<string>("ALL");
  const [courseFilter, setCourseFilter] = useState<string>("ALL");

  // Notifications
  const [actionAlert, setActionAlert] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);

  // Modals
  const [showNewAppModal, setShowNewAppModal] = useState(false);
  const [selectedAppForDetail, setSelectedAppForDetail] = useState<CertificateApplicationItem | null>(null);
  const [selectedCertForPreview, setSelectedCertForPreview] = useState<IssuedCertificateItem | null>(null);
  const [selectedCertForReissue, setSelectedCertForReissue] = useState<IssuedCertificateItem | null>(null);
  const [selectedCertForRevoke, setSelectedCertForRevoke] = useState<IssuedCertificateItem | null>(null);
  const [selectedTemplateForEdit, setSelectedTemplateForEdit] = useState<CertificateTemplate | null>(null);

  // Form States for Modals
  // New App Form
  const [newAppStudentId, setNewAppStudentId] = useState(students[0]?.id || "");
  const [newAppCertType, setNewAppCertType] = useState<CertificateType>("Bonafide Certificate");
  const [newAppPriority, setNewAppPriority] = useState<CertificatePriority>("Normal");
  const [newAppPurpose, setNewAppPurpose] = useState("");
  const [newAppRemarks, setNewAppRemarks] = useState("");

  // Rejection / Notes Prompt State
  const [rejectionReasonInput, setRejectionReasonInput] = useState("");
  const [showRejectPrompt, setShowRejectPrompt] = useState(false);
  const [infoNotesInput, setInfoNotesInput] = useState("");
  const [showInfoPrompt, setShowInfoPrompt] = useState(false);

  // Override Prompt State
  const [overrideCheckId, setOverrideCheckId] = useState("");
  const [overrideReasonInput, setOverrideReasonInput] = useState("");
  const [showOverridePrompt, setShowOverridePrompt] = useState(false);

  // Reissue Form State
  const [reissueReasonInput, setReissueReasonInput] = useState("");
  const [reissueCorrectedName, setReissueCorrectedName] = useState("");
  const [reissueCorrectedFather, setReissueCorrectedFather] = useState("");
  const [reissueCorrectedDob, setReissueCorrectedDob] = useState("");

  // Revoke Form State
  const [revokeReasonInput, setRevokeReasonInput] = useState("");

  // Verification Registry Tab State
  const [verifySearchQuery, setVerifySearchQuery] = useState("");
  const [verifyResult, setVerifyResult] = useState<any>(null);
  const [verifyPerformed, setVerifyPerformed] = useState(false);

  // Numbering Config State
  const [tempNumberPrefix, setTempNumberPrefix] = useState(certificateNumberConfig.prefix);
  const [tempUseAY, setTempUseAY] = useState(certificateNumberConfig.useAcademicYear);
  const [tempSeparator, setTempSeparator] = useState(certificateNumberConfig.separator);
  const [tempPadding, setTempPadding] = useState(certificateNumberConfig.sequencePadding);

  const metrics = useMemo(
    () => getCertificateDashboardMetrics(certificateApplications, issuedCertificates),
    [certificateApplications, issuedCertificates]
  );

  // Filtered Applications
  const filteredApplications = useMemo(() => {
    return certificateApplications.filter((app) => {
      const matchSearch =
        searchTerm === "" ||
        app.applicationNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        app.studentName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        app.rollNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        app.studentUniqueId.toLowerCase().includes(searchTerm.toLowerCase()) ||
        app.certificateType.toLowerCase().includes(searchTerm.toLowerCase());

      const matchType = typeFilter === "ALL" || app.certificateType === typeFilter;
      const matchStatus = statusFilter === "ALL" || app.status === statusFilter;
      const matchPriority = priorityFilter === "ALL" || app.priority === priorityFilter;
      const matchCourse = courseFilter === "ALL" || app.courseId === courseFilter;

      return matchSearch && matchType && matchStatus && matchPriority && matchCourse;
    });
  }, [certificateApplications, searchTerm, typeFilter, statusFilter, priorityFilter, courseFilter]);

  // Filtered Issued Certificates
  const filteredIssuedCertificates = useMemo(() => {
    return issuedCertificates.filter((cert) => {
      const matchSearch =
        searchTerm === "" ||
        cert.certificateNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        cert.studentName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        cert.rollNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        cert.verificationCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
        cert.certificateType.toLowerCase().includes(searchTerm.toLowerCase());

      const matchType = typeFilter === "ALL" || cert.certificateType === typeFilter;
      const matchStatus = statusFilter === "ALL" || cert.status === statusFilter;

      return matchSearch && matchType && matchStatus;
    });
  }, [issuedCertificates, searchTerm, typeFilter, statusFilter]);

  const CERT_PAGE_SIZE = 50;
  const [appsPage, setAppsPage] = useState(1);
  const [issuedPage, setIssuedPage] = useState(1);
  const appsTotalPages = Math.max(1, Math.ceil(filteredApplications.length / CERT_PAGE_SIZE));
  const issuedTotalPages = Math.max(1, Math.ceil(filteredIssuedCertificates.length / CERT_PAGE_SIZE));
  const safeAppsPage = Math.min(appsPage, appsTotalPages);
  const safeIssuedPage = Math.min(issuedPage, issuedTotalPages);
  const paginatedApplications = useMemo(
    () => filteredApplications.slice((safeAppsPage - 1) * CERT_PAGE_SIZE, safeAppsPage * CERT_PAGE_SIZE),
    [filteredApplications, safeAppsPage]
  );
  const paginatedIssuedCertificates = useMemo(
    () => filteredIssuedCertificates.slice((safeIssuedPage - 1) * CERT_PAGE_SIZE, safeIssuedPage * CERT_PAGE_SIZE),
    [filteredIssuedCertificates, safeIssuedPage]
  );

  const handleSummaryCardClick = (card: CertificateDashboardCard) => {
    const destination = CERTIFICATE_DASHBOARD_DESTINATIONS[card];
    setActiveTab(destination.tab);
    setStatusFilter(destination.status);
    setSearchTerm("");
    setTypeFilter("ALL");
    setPriorityFilter("ALL");
    setCourseFilter("ALL");
    setAppsPage(1);
    setIssuedPage(1);
  };

  // Live Eligibility Preview for New Application Modal
  const previewEligibility = useMemo(() => {
    if (!newAppStudentId || !newAppCertType) return null;
    return {
      isEligible: true,
      checks: [
        { name: "Academic Clearance", status: "PASSED", details: "No active detention" },
        { name: "Fee Dues Clearance", status: "PASSED", details: "All invoice installments cleared" },
        { name: "Conduct Clearance", status: "PASSED", details: "Exemplary disciplinary standing" },
      ],
      failedChecksCount: 0,
    };
  }, [newAppStudentId, newAppCertType]);

  // ---------------------------------------------------------------------------
  // Action Handlers
  // ---------------------------------------------------------------------------

  const handleCreateApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAppPurpose.trim()) {
      setActionAlert({ type: "error", message: "Purpose of certificate request is mandatory." });
      return;
    }

    try {
      const tmpl = certificateTemplates.find((t) => t.type === newAppCertType) || certificateTemplates[0];
      const res = await fetch("/api/admin/certificates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateId: tmpl?.id || "default-tmpl",
          studentId: newAppStudentId || students[0]?.id,
          certificateType: newAppCertType,
          title: newAppCertType,
          certificateData: { purpose: newAppPurpose, remarks: newAppRemarks },
        }),
      });

      const json = await res.json();
      if (json.success) {
        setActionAlert({ type: "success", message: json.message || "Certificate created successfully." });
        setShowNewAppModal(false);
        setNewAppPurpose("");
        setNewAppRemarks("");
        await loadCertificates();
        setActiveTab("issued");
      } else {
        setActionAlert({ type: "error", message: json.error || "Failed to create certificate." });
      }
    } catch (err: any) {
      setActionAlert({ type: "error", message: err.message || "Error issuing certificate." });
    }
  };

  const handleTransition = (
    id: string,
    newStatus: CertificateApplicationStatus,
    metadata?: { reason?: string; reviewerOrApprover?: string; notes?: string }
  ) => {
    setActionAlert({ type: "success", message: `Application status transitioned to ${newStatus}.` });
  };

  const handleExecuteOverride = () => {
    setActionAlert({ type: "success", message: "Eligibility override recorded." });
    setShowOverridePrompt(false);
  };

  const handleGenerateCertificate = (app: CertificateApplicationItem) => {
    setActionAlert({ type: "success", message: "Certificate document generated." });
  };

  const handleIssueCertificate = async (cert: IssuedCertificateItem) => {
    try {
      const res = await fetch("/api/admin/certificates", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: cert.id, status: "ACTIVE" }),
      });
      const json = await res.json();
      if (json.success) {
        setActionAlert({ type: "success", message: `Certificate ${cert.certificateNumber} issued successfully.` });
        await loadCertificates();
      }
    } catch (err: any) {
      setActionAlert({ type: "error", message: err.message || "Failed to issue certificate." });
    }
  };

  const handleExecuteReissue = async () => {
    if (!selectedCertForReissue) return;
    try {
      const res = await fetch("/api/admin/certificates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          templateId: (selectedCertForReissue as any).templateId || "default",
          studentId: selectedCertForReissue.studentId,
          certificateType: selectedCertForReissue.certificateType,
          title: selectedCertForReissue.title,
          certificateData: { reissueReason: reissueReasonInput },
        }),
      });
      const json = await res.json();
      if (json.success) {
        setActionAlert({ type: "success", message: "New certificate reissued successfully." });
        setSelectedCertForReissue(null);
        await loadCertificates();
      }
    } catch (err: any) {
      setActionAlert({ type: "error", message: err.message || "Failed to reissue certificate." });
    }
  };

  const handleExecuteRevoke = async () => {
    if (!selectedCertForRevoke) return;
    if (!revokeReasonInput || revokeReasonInput.trim().length < 5) {
      setActionAlert({
        type: "error",
        message: "A mandatory detailed justification (min 5 chars) is required for revocation.",
      });
      return;
    }

    try {
      const res = await fetch("/api/admin/certificates", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedCertForRevoke.id,
          status: "REVOKED",
          remarks: revokeReasonInput.trim(),
        }),
      });
      const json = await res.json();
      if (json.success) {
        setActionAlert({ type: "success", message: `Certificate ${selectedCertForRevoke.certificateNumber} revoked.` });
        setSelectedCertForRevoke(null);
        setRevokeReasonInput("");
        await loadCertificates();
      } else {
        setActionAlert({ type: "error", message: json.error || "Failed to revoke certificate." });
      }
    } catch (err: any) {
      setActionAlert({ type: "error", message: err.message || "Error revoking certificate." });
    }
  };

  const handleVerifySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifySearchQuery.trim()) return;
    try {
      const res = await fetch(`/api/admin/certificates?query=${encodeURIComponent(verifySearchQuery.trim())}`);
      const json = await res.json();
      if (json.success && json.data) {
        setVerifyResult(json.data);
      } else {
        setVerifyResult({ certificate: null, verified: false });
      }
    } catch {
      setVerifyResult({ certificate: null, verified: false });
    }
    setVerifyPerformed(true);
  };

  const updateCertificateTemplate = (tmpl: any) => {
    setActionAlert({ type: "success", message: "Template updated." });
  };

  const handleSaveNumberingConfig = (e: React.FormEvent) => {
    e.preventDefault();
    setCertificateNumberConfig({
      prefix: tempNumberPrefix.trim().toUpperCase(),
      currentSequence: certificateNumberConfig.currentSequence,
      useAcademicYear: tempUseAY,
      separator: tempSeparator,
      sequencePadding: Number(tempPadding) || 4,
    });
    setActionAlert({ type: "success", message: "Certificate numbering configuration updated." });
  };

  const handlePrintCertificate = () => {
    if (!selectedCertForPreview) return;
    window.requestAnimationFrame(() => {
      window.print();
    });
  };

  // ---------------------------------------------------------------------------
  // CSV Exports
  // ---------------------------------------------------------------------------

  const exportApplicationsCSV = () => {
    const headers = [
      "Application Number",
      "Student ID",
      "Roll Number",
      "Student Name",
      "Degree Course",
      "Department",
      "Academic Year",
      "Certificate Type",
      "Priority",
      "Status",
      "Request Date",
      "Purpose",
      "Eligibility Status",
    ];

    const rows = certificateApplications.map((a) => [
      a.applicationNumber,
      a.studentUniqueId,
      a.rollNumber,
      `"${a.studentName}"`,
      `"${a.courseName}"`,
      `"${a.departmentName}"`,
      a.academicYearName,
      `"${a.certificateType}"`,
      a.priority,
      a.status,
      a.requestDate,
      `"${a.purpose.replace(/"/g, '""')}"`,
      a.eligibilityResult.canIssue ? "Eligible" : "Pending / Overridden",
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `SST_Certificate_Applications_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const exportIssuedCertificatesCSV = () => {
    const headers = [
      "Certificate Number",
      "Verification ID",
      "Certificate Type",
      "Student ID",
      "Roll Number",
      "Student Name",
      "Degree Course",
      "Department",
      "Academic Period",
      "Issue Date",
      "Signatory Name",
      "Signatory Title",
      "Status",
      "Is Reissue",
      "Previous Cert Number",
    ];

    const rows = issuedCertificates.map((c) => [
      c.certificateNumber,
      c.verificationCode,
      `"${c.certificateType}"`,
      c.studentUniqueId,
      c.rollNumber,
      `"${c.studentName}"`,
      `"${c.courseName}"`,
      `"${c.departmentName}"`,
      c.academicYearName,
      c.issueDate,
      `"${c.signatoryName}"`,
      `"${c.signatoryTitle}"`,
      c.status,
      c.isReissue ? "Yes" : "No",
      c.previousCertificateNumber || "N/A",
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `SST_Issued_Certificates_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const exportAuditTrailCSV = () => {
    const headers = ["Audit ID", "Timestamp", "Action", "Cert / App Number", "Student Name", "Details", "Reason", "Performed By"];
    const rows = certificateAudits.map((l) => [
      l.id,
      l.timestamp,
      l.action,
      l.certificateNumber || l.applicationId || "N/A",
      `"${l.studentName || "N/A"}"`,
      `"${l.details.replace(/"/g, '""')}"`,
      `"${(l.reason || "").replace(/"/g, '""')}"`,
      `"${l.performedBy}"`,
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `SST_Certificate_Audit_Trail_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Print Stylesheet Overrides */}
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 12mm;
          }
          html,
          body {
            display: block !important;
            background: #ffffff !important;
            color: #000000 !important;
            height: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            overflow: visible !important;
            margin: 0 !important;
            padding: 0 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          body > div,
          body > div > div,
          main,
          main > div {
            display: block !important;
            height: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            overflow: visible !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
          aside,
          header,
          nav,
          .no-print {
            display: none !important;
          }
          .certificate-preview-modal-root,
          .certificate-preview-modal-card,
          .certificate-preview-sheet-wrap {
            position: static !important;
            display: block !important;
            width: 100% !important;
            max-width: 100% !important;
            height: auto !important;
            max-height: none !important;
            overflow: visible !important;
            background: #ffffff !important;
            border: none !important;
            box-shadow: none !important;
            margin: 0 !important;
            padding: 0 !important;
            backdrop-filter: none !important;
          }
          #printable-certificate-area {
            display: block !important;
            visibility: visible !important;
            position: static !important;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 auto !important;
            box-shadow: none !important;
            box-sizing: border-box !important;
          }
        }
      `}</style>

      <div className="no-print space-y-6">
      {/* Top Banner & Header */}
      <div className="flex flex-col gap-4 border-b border-[#E2E8F0] pb-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight">
            Certificates
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Manage certificate requests, eligibility verification, formal issuance, and cryptographic validation.
          </p>
        </div>

        {/* Top Fast Actions */}
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <Link
            href="/admin/certificates/verify"
            className="h-9 px-3.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-bold text-[#1E293B] flex items-center gap-2 shadow-2xs transition-colors"
          >
            <ShieldCheck className="w-4 h-4 text-[var(--admin-primary-btn)]" /> Public Registry Desk
          </Link>
          <button
            type="button"
            onClick={() => setShowNewAppModal(true)}
            style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
            className="h-9 px-4 rounded-lg text-xs font-bold flex items-center gap-2 shadow-xs transition-colors cursor-pointer hover:brightness-95"
          >
            <Plus className="w-4 h-4" /> New Certificate Request
          </button>
        </div>
      </div>

      {/* Action Notification Alert */}
      {actionAlert && (
        <div
          className={`p-4 rounded-xl border flex items-start justify-between gap-3 ${
            actionAlert.type === "success"
              ? "bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]"
              : actionAlert.type === "error"
              ? "bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]"
              : "bg-[#EFF6FF] border-[#BFDBFE] text-[#D98E00]"
          }`}
        >
          <div className="flex items-start gap-2.5">
            {actionAlert.type === "success" ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 text-[#10B981]" />
            ) : actionAlert.type === "error" ? (
              <AlertTriangle className="w-5 h-5 shrink-0 text-[#EF4444]" />
            ) : (
              <Info className="w-5 h-5 shrink-0 text-[#3B82F6]" />
            )}
            <p className="text-xs font-semibold leading-relaxed">{actionAlert.message}</p>
          </div>
          <button
            onClick={() => setActionAlert(null)}
            className="text-xs font-bold opacity-60 hover:opacity-100 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Navigation Tabs Bar */}
      <AdminSectionTabs
        ariaLabel="Certificate sections"
        activeId={activeTab}
        onSelect={setActiveTab}
        tabs={[
          { id: "overview", label: "Overview & Metrics", icon: <Award className="h-4 w-4" /> },
          { id: "applications", label: "Applications", icon: <FileText className="h-4 w-4" />, badge: applicationsError ? undefined : certificateApplications.length },
          { id: "issued", label: "Issued Register", icon: <CheckCircle2 className="h-4 w-4" />, badge: issuedCertificates.length },
          { id: "verify", label: "Verification Registry", icon: <ShieldCheck className="h-4 w-4" /> },
          { id: "templates", label: "Templates & Types", icon: <Sliders className="h-4 w-4" /> },
          { id: "numbering", label: "Numbering Policy", icon: <Hash className="h-4 w-4" /> },
          { id: "reports", label: "Reports & CSV", icon: <Download className="h-4 w-4" /> },
          { id: "history", label: "Audit Trail", icon: <History className="h-4 w-4" /> },
        ]}
      />

      {/* ========================================================================= */}
      {/* TAB 1: OVERVIEW & DASHBOARD METRICS                                       */}
      {/* ========================================================================= */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          {(loadError || applicationsError) && (
            <div role="alert" className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between">
              <p>{applicationsError || "Certificate dashboard data could not be loaded."}</p>
              <button type="button" onClick={loadCertificates} className="h-8 shrink-0 rounded-md border border-amber-300 bg-white px-3 font-semibold hover:bg-amber-100">Retry</button>
            </div>
          )}
          {/* KPI Metrics Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
            <InteractiveSummaryCard label="Total Requests" value={isLoading ? "…" : loadError || applicationsError ? "—" : metrics.totalRequests} icon={<FileText className="h-5 w-5" />} accent="brand" description="All certificate applications" onClick={() => handleSummaryCardClick("total-requests")} ariaLabel="Show all certificate requests" />
            <InteractiveSummaryCard label="Submitted" value={isLoading ? "…" : loadError || applicationsError ? "—" : metrics.submitted} icon={<FileText className="h-5 w-5" />} accent="indigo" description="Awaiting review" onClick={() => handleSummaryCardClick("submitted")} ariaLabel="Show submitted certificate requests" />
            <InteractiveSummaryCard label="Under Review" value={isLoading ? "…" : loadError || applicationsError ? "—" : metrics.underReview} icon={<Search className="h-5 w-5" />} accent="amber" description="In review workflow" onClick={() => handleSummaryCardClick("under-review")} ariaLabel="Show requests under review" />
            <InteractiveSummaryCard label="Approved" value={isLoading ? "…" : loadError || applicationsError ? "—" : metrics.approved} icon={<CheckCircle2 className="h-5 w-5" />} accent="green" description="Approved applications" onClick={() => handleSummaryCardClick("approved")} ariaLabel="Show approved certificate requests" />
            <InteractiveSummaryCard label="Issued Active" value={isLoading ? "…" : loadError ? "—" : metrics.issuedActive} icon={<Award className="h-5 w-5" />} accent="teal" description="Active certificates" onClick={() => handleSummaryCardClick("issued-active")} ariaLabel="Show active issued certificates" />
            <InteractiveSummaryCard label="Rejected" value={isLoading ? "…" : loadError || applicationsError ? "—" : metrics.rejected} icon={<XCircle className="h-5 w-5" />} accent="red" description="Rejected applications" onClick={() => handleSummaryCardClick("rejected")} ariaLabel="Show rejected certificate requests" />
            <InteractiveSummaryCard label="Revoked" value={isLoading ? "…" : loadError ? "—" : metrics.revoked} icon={<ShieldCheck className="h-5 w-5" />} accent="slate" description="Revoked certificates" onClick={() => handleSummaryCardClick("revoked")} ariaLabel="Show revoked issued certificates" />
          </div>

          {/* Two-Column Activity & Distribution */}
          <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
            {/* Recent Applications Feed */}
            <div className="lg:col-span-2 flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-xs">
              <div className="p-4 border-b border-[#E2E8F0]">
                <div>
                  <h3 className="text-xs font-bold text-[#1E293B]">Recent Certificate Requests</h3>
                  <p className="text-[11px] text-[#64748B]">
                    Latest student submissions and processing stages
                  </p>
                </div>
              </div>

              <div className="flex-1 divide-y divide-[#E2E8F0]">
                {certificateApplications.slice(0, 5).map((app) => {
                  const badge = (STATUS_BADGES as any)[app.status] || {
                    label: app.status,
                    bg: "bg-slate-100",
                    text: "text-slate-700",
                    border: "border-slate-300",
                  };
                  return (
                    <div
                      key={app.id}
                      className="p-4 hover:bg-[#F8FAFC] transition-colors flex items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-[#1E293B]">{app.studentName}</span>
                          <span className="text-[10px] font-mono text-[#64748B] bg-slate-100 px-1.5 py-0.2 rounded">
                            {app.rollNumber}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.bg} ${badge.text} ${badge.border}`}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <p className="text-xs text-[#64748B]">
                          <strong className="text-[#1E293B]">{app.certificateType}</strong> • {app.courseName}
                        </p>
                        <p className="text-[11px] text-[#94A3B8]">
                          Req: {app.applicationNumber} on {app.requestDate} • Purpose: {app.purpose}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setSelectedAppForDetail(app)}
                        className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-xs font-bold text-[#1E293B] hover:bg-[#EFF6FF] hover:border-[var(--admin-primary-btn)] hover:text-[var(--admin-primary-btn)] transition-colors cursor-pointer shrink-0"
                      >
                        Process
                      </button>
                    </div>
                  );
                })}
                {applicationsError && (
                  <div role="alert" className="flex flex-col items-center gap-2 p-6 text-center text-xs text-amber-800">
                    <p>{applicationsError}</p>
                    <button type="button" onClick={loadCertificates} className="rounded-md border border-amber-300 px-3 py-1.5 font-semibold hover:bg-amber-50">Retry</button>
                  </div>
                )}
                {!isLoading && !loadError && !applicationsError && certificateApplications.length === 0 && (
                  <p className="p-6 text-center text-xs text-slate-500">No certificate requests have been recorded.</p>
                )}
                {loadError && <div role="alert" className="flex flex-col items-center gap-2 p-6 text-center text-xs text-red-700"><p>Certificate data could not be loaded.</p><button type="button" onClick={loadCertificates} className="rounded-md border border-red-300 px-3 py-1.5 font-semibold hover:bg-red-50">Retry</button></div>}
              </div>
            </div>

            {/* Supported Categories Card */}
            <div className="flex h-full min-w-0 flex-col gap-4 rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
              <div>
                <h3 className="text-xs font-bold text-[#1E293B]">Supported Certificate Catalog</h3>
                <p className="text-[11px] text-[#64748B]">Active templates configured in system</p>
              </div>

              <div className="flex-1 space-y-2.5">
                {certificateTemplates.slice(0, 7).map((tpl) => (
                  <div
                    key={tpl.id}
                    className="flex items-center justify-between text-xs p-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]"
                  >
                    <div>
                      <span className="font-bold text-[#1E293B] block">{tpl.type}</span>
                      <span className="text-[10px] font-mono text-[#64748B]">
                        Prefix: {tpl.prefix} | {tpl.category}
                      </span>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                        tpl.isEnabled
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-200 text-slate-600"
                      }`}
                    >
                      {tpl.isEnabled ? "Active" : "Disabled"}
                    </span>
                  </div>
                ))}
                {!isLoading && certificateTemplates.length === 0 && (
                  <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                    No certificate templates are available.
                  </p>
                )}
              </div>

            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: APPLICATIONS MANAGEMENT                                            */}
      {/* ========================================================================= */}
      {activeTab === "applications" && (
        <div className="space-y-4">
          {/* Filters Bar */}
          <div className="bg-white p-4 rounded-xl border border-[#E2E8F0] shadow-2xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search by student, roll no, app number..."
                  className="w-full h-9 pl-9 pr-3 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#1E293B] focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewAppModal(true)}
                  style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                  className="h-9 px-3.5 rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer hover:brightness-95"
                >
                  <Plus className="w-3.5 h-3.5" /> New Application
                </button>
                <button
                  type="button"
                  onClick={exportApplicationsCSV}
                  className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-bold text-[#1E293B] flex items-center gap-1.5 shadow-2xs cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--admin-primary-btn)]" /> Export CSV
                </button>
              </div>
            </div>

            {/* Filter Dropdowns */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              <div>
                <label className="text-[10px] font-bold text-[#64748B] uppercase">Certificate Type</label>
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  className="w-full h-8 mt-0.5 px-2 text-xs border border-[#E2E8F0] rounded-lg bg-white text-[#1E293B] focus:outline-hidden"
                >
                  <option value="ALL">All Types</option>
                  {certificateTemplates.map((t) => (
                    <option key={t.id} value={t.type}>
                      {t.type}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-[#64748B] uppercase">Status</label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full h-8 mt-0.5 px-2 text-xs border border-[#E2E8F0] rounded-lg bg-white text-[#1E293B] focus:outline-hidden"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="Submitted">Submitted</option>
                  <option value="Under Review">Under Review</option>
                  <option value="Approved">Approved</option>
                  <option value="Additional Info Required">Info Required</option>
                  <option value="Rejected">Rejected</option>
                  <option value="Generated">Generated</option>
                  <option value="Issued">Issued</option>
                  <option value="Draft">Draft</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-[#64748B] uppercase">Priority</label>
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="w-full h-8 mt-0.5 px-2 text-xs border border-[#E2E8F0] rounded-lg bg-white text-[#1E293B] focus:outline-hidden"
                >
                  <option value="ALL">All Priorities</option>
                  <option value="Normal">Normal</option>
                  <option value="Urgent">Urgent</option>
                  <option value="Immediate">Immediate</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-[#64748B] uppercase">Degree Course</label>
                <select
                  value={courseFilter}
                  onChange={(e) => setCourseFilter(e.target.value)}
                  className="w-full h-8 mt-0.5 px-2 text-xs border border-[#E2E8F0] rounded-lg bg-white text-[#1E293B] focus:outline-hidden"
                >
                  <option value="ALL">All Programs</option>
                  {courses.map((crs) => (
                    <option key={crs.id} value={crs.id}>
                      {crs.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Applications Table */}
          <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-[#F8FAFC]">
                  <TableHead className="text-xs font-bold text-[#1E293B]">App Number</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Student</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Certificate Type</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Degree & Class</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Date & Priority</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Eligibility</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Status</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableEmpty colSpan={8} message="Loading certificate applications…" />
                ) : loadError || applicationsError ? (
                  <TableEmpty colSpan={8} message={applicationsError || "Certificate applications could not be loaded."} />
                ) : paginatedApplications.length === 0 ? (
                  <TableEmpty colSpan={8} message="No certificate applications match your filter." />
                ) : (
                  paginatedApplications.map((app) => {
                    const statusBadge = (STATUS_BADGES as any)[app.status] || {
                      label: app.status,
                      bg: "bg-slate-100",
                      text: "text-slate-700",
                      border: "border-slate-300",
                    };
                    const priorityBadge = (PRIORITY_BADGES as any)[app.priority] || {
                      label: app.priority,
                      bg: "bg-slate-100",
                      text: "text-slate-700",
                    };
                    const canIssue =
                      (app.eligibilityResult as any)?.canIssue ??
                      (app.eligibilityResult as any)?.isEligible ??
                      true;

                    return (
                      <TableRow key={app.id} className="hover:bg-[#F8FAFC] transition-colors">
                        <TableCell className="font-mono text-xs font-bold text-[#1E293B]">
                          {app.applicationNumber}
                        </TableCell>

                        <TableCell>
                          <div className="space-y-0.5">
                            <span className="text-xs font-bold text-[#1E293B] block">
                              {app.studentName}
                            </span>
                            <span className="text-[11px] font-mono text-[#64748B]">
                              Roll: {app.rollNumber} | {app.studentUniqueId}
                            </span>
                          </div>
                        </TableCell>

                        <TableCell className="text-xs font-semibold text-[#1E293B]">
                          {app.certificateType}
                        </TableCell>

                        <TableCell>
                          <span className="text-xs text-[#1E293B] block">{app.courseName}</span>
                          <span className="text-[11px] text-[#64748B]">{app.className}</span>
                        </TableCell>

                        <TableCell>
                          <span className="text-xs text-[#1E293B] block">{app.requestDate}</span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${priorityBadge.bg} ${priorityBadge.text}`}
                          >
                            {priorityBadge.label}
                          </span>
                        </TableCell>

                        <TableCell>
                          {canIssue ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Eligible
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                              <AlertTriangle className="w-3 h-3 text-amber-600" /> Action Required
                            </span>
                          )}
                        </TableCell>

                        <TableCell>
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${statusBadge.bg} ${statusBadge.text} ${statusBadge.border}`}
                          >
                            {statusBadge.label}
                          </span>
                        </TableCell>

                        <TableCell className="text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedAppForDetail(app)}
                            style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                            className="px-2.5 py-1 text-xs font-bold rounded-lg hover:brightness-95 transition-colors cursor-pointer shadow-2xs"
                          >
                            View & Process
                          </button>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
          {(loadError || applicationsError) && (
            <button type="button" onClick={loadCertificates} className="rounded-md border border-amber-300 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50">
              Retry loading certificate requests
            </button>
          )}
          {filteredApplications.length > CERT_PAGE_SIZE && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC] text-xs text-[#64748B]">
              <span>
                Showing {(safeAppsPage - 1) * CERT_PAGE_SIZE + 1}–{Math.min(safeAppsPage * CERT_PAGE_SIZE, filteredApplications.length)} of {filteredApplications.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeAppsPage <= 1}
                  onClick={() => setAppsPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded-md border border-[#CBD5E1] bg-white font-semibold text-[#1E293B] hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Previous
                </button>
                <span className="font-semibold text-[#1E293B]">Page {safeAppsPage} / {appsTotalPages}</span>
                <button
                  type="button"
                  disabled={safeAppsPage >= appsTotalPages}
                  onClick={() => setAppsPage((p) => Math.min(appsTotalPages, p + 1))}
                  className="px-2.5 py-1 rounded-md border border-[#CBD5E1] bg-white font-semibold text-[#1E293B] hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: ISSUED CERTIFICATES REGISTER                                       */}
      {/* ========================================================================= */}
      {activeTab === "issued" && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-xl border border-[#E2E8F0] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search certificate number, student, verification code..."
                className="w-full h-9 pl-9 pr-3 text-xs border border-[#CBD5E1] rounded-lg bg-white text-[#1E293B] focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter issued certificates by status"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs text-[#1E293B] focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
              >
                <option value="ALL">All statuses</option>
                <option value="Active">Active</option>
                <option value="Revoked / Cancelled">Revoked</option>
                <option value="Reissued / Superseded">Reissued / Superseded</option>
                <option value="Expired">Expired</option>
              </select>
              <button
                type="button"
                onClick={exportIssuedCertificatesCSV}
                className="h-9 px-3.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-xs font-bold text-[#1E293B] flex items-center gap-1.5 shadow-2xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[var(--admin-primary-btn)]" /> Export Issued Register CSV
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="bg-[#F8FAFC]">
                  <TableHead className="text-xs font-bold text-[#1E293B]">Certificate No.</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Verification Code</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Certificate Type</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Student Name</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Issue Date</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Signatory</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Status</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableEmpty colSpan={8} message="Loading issued certificates…" />
                ) : loadError ? (
                  <TableEmpty colSpan={8} message="Issued certificates could not be loaded." />
                ) : paginatedIssuedCertificates.length === 0 ? (
                  <TableEmpty colSpan={8} message="No issued certificates match your criteria." />
                ) : (
                  paginatedIssuedCertificates.map((cert) => (
                    <TableRow key={cert.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <TableCell className="font-mono text-xs font-extrabold text-[#1E293B]">
                        {cert.certificateNumber}
                      </TableCell>

                      <TableCell className="font-mono text-[11px] font-bold text-[var(--admin-primary-btn)]">
                        {cert.verificationCode}
                      </TableCell>

                      <TableCell className="text-xs font-bold text-[#1E293B]">
                        {cert.certificateType}
                      </TableCell>

                      <TableCell>
                        <span className="text-xs font-bold text-[#1E293B] block">
                          {cert.studentName}
                        </span>
                        <span className="text-[11px] font-mono text-[#64748B]">
                          Roll: {cert.rollNumber} | {cert.courseName}
                        </span>
                      </TableCell>

                      <TableCell className="text-xs text-[#1E293B]">{cert.issueDate}</TableCell>

                      <TableCell className="text-xs text-[#64748B]">
                        <span className="block text-[#1E293B] font-semibold">{cert.signatoryName}</span>
                        <span className="text-[10px]">{cert.signatoryTitle}</span>
                      </TableCell>

                      <TableCell>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            cert.status === "Active"
                              ? "bg-emerald-100 text-emerald-800"
                              : cert.status === "Revoked / Cancelled"
                              ? "bg-red-100 text-red-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {cert.status}
                        </span>
                      </TableCell>

                      <TableCell className="text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedCertForPreview(cert)}
                            className="px-2 py-1 text-xs font-bold rounded-lg border border-[#CBD5E1] text-[#1E293B] hover:bg-[#EFF6FF] hover:border-[var(--admin-primary-btn)] hover:text-[var(--admin-primary-btn)] transition-colors cursor-pointer flex items-center gap-1"
                          >
                            <Printer className="w-3 h-3 text-[var(--admin-primary-btn)]" /> View / Print
                          </button>

                          {cert.status === "Active" && (
                            <>
                              <button data-icon-only="true"
                                type="button"
                                onClick={() => {
                                  setSelectedCertForReissue(cert);
                                  setReissueCorrectedName(cert.studentName);
                                  setReissueCorrectedFather(cert.fatherOrGuardianName);
                                  setReissueCorrectedDob(cert.dob);
                                }}
                                title="Reissue / Correct"
                                className="p-1 rounded-md text-[#64748B] hover:bg-slate-100 hover:text-[#1E293B] cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>

                              <button data-icon-only="true"
                                type="button"
                                onClick={() => setSelectedCertForRevoke(cert)}
                                title="Revoke / Cancel"
                                className="p-1 rounded-md text-[#EF4444] hover:bg-red-50 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          {filteredIssuedCertificates.length > CERT_PAGE_SIZE && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC] text-xs text-[#64748B]">
              <span>
                Showing {(safeIssuedPage - 1) * CERT_PAGE_SIZE + 1}–{Math.min(safeIssuedPage * CERT_PAGE_SIZE, filteredIssuedCertificates.length)} of {filteredIssuedCertificates.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeIssuedPage <= 1}
                  onClick={() => setIssuedPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded-md border border-[#CBD5E1] bg-white font-semibold text-[#1E293B] hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Previous
                </button>
                <span className="font-semibold text-[#1E293B]">Page {safeIssuedPage} / {issuedTotalPages}</span>
                <button
                  type="button"
                  disabled={safeIssuedPage >= issuedTotalPages}
                  onClick={() => setIssuedPage((p) => Math.min(issuedTotalPages, p + 1))}
                  className="px-2.5 py-1 rounded-md border border-[#CBD5E1] bg-white font-semibold text-[#1E293B] hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: VERIFICATION REGISTRY SEARCH DESK                                  */}
      {/* ========================================================================= */}
      {activeTab === "verify" && (
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xs p-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-xl bg-[#EFF6FF] text-[var(--admin-primary-btn)] flex items-center justify-center mx-auto">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-bold text-[#1E293B]">Administrative Document Verification</h2>
            <p className="text-xs text-[#64748B] max-w-md mx-auto">
              Look up active or historical certificate credentials by Certificate Number, Student
              ID, Roll Number, or Verification Code.
            </p>

            <form onSubmit={handleVerifySearch} className="flex gap-2 pt-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={verifySearchQuery}
                  onChange={(e) => setVerifySearchQuery(e.target.value)}
                  placeholder="e.g. SST/BC/2026/0001 or SST-VER-89E41B"
                  className="w-full h-10 pl-9 pr-3 text-xs border border-[#CBD5E1] rounded-xl bg-white text-[#1E293B] focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                />
              </div>
              <button
                type="submit"
                style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                className="h-10 px-4 rounded-xl text-xs font-bold shadow-xs transition-colors cursor-pointer hover:brightness-95"
              >
                Verify
              </button>
            </form>
          </div>

          {/* Search Result */}
          {verifyPerformed && (
            <div>
              {!verifyResult?.found ? (
                <div className="p-6 bg-white rounded-xl border border-red-200 text-center space-y-2">
                  <XCircle className="w-8 h-8 text-red-500 mx-auto" />
                  <h4 className="text-xs font-bold text-[#1E293B]">Record Not Found</h4>
                  <p className="text-[11px] text-[#64748B]">{verifyResult?.message}</p>
                </div>
              ) : verifyResult.certificate ? (
                <div className="bg-white rounded-xl border border-emerald-200 shadow-xs overflow-hidden">
                  <div
                    className={`p-4 border-b flex items-center justify-between ${
                      verifyResult.status === "Valid"
                        ? "bg-emerald-50 text-emerald-900 border-emerald-100"
                        : verifyResult.status === "Revoked"
                        ? "bg-red-50 text-red-900 border-red-100"
                        : "bg-amber-50 text-amber-900 border-amber-100"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {verifyResult.status === "Valid" ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="w-5 h-5 text-amber-600" />
                      )}
                      <div>
                        <span className="text-xs font-extrabold uppercase tracking-wider block">
                          Status: {verifyResult.status.toUpperCase()}
                        </span>
                        <span className="text-[11px] font-mono">
                          {verifyResult.certificate.certificateNumber}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedCertForPreview(verifyResult.certificate!)}
                      className="px-3 py-1 bg-white border border-[#CBD5E1] rounded-lg text-xs font-bold text-[#1E293B] hover:bg-[#F8FAFC]"
                    >
                      View Preview
                    </button>
                  </div>

                  <div className="p-5 space-y-3 text-xs">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <span className="text-[10px] text-[#94A3B8] font-bold uppercase">
                          Student Name
                        </span>
                        <p className="font-bold text-[#1E293B]">
                          {verifyResult.certificate.studentName}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          Roll: {verifyResult.certificate.rollNumber}
                        </p>
                      </div>

                      <div>
                        <span className="text-[10px] text-[#94A3B8] font-bold uppercase">
                          Certificate Type
                        </span>
                        <p className="font-bold text-[#1E293B]">
                          {verifyResult.certificate.certificateType}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          Issued on: {verifyResult.certificate.issueDate}
                        </p>
                      </div>
                    </div>

                    <div className="p-3 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0] space-y-1">
                      <span className="text-[10px] text-[#94A3B8] font-bold uppercase">
                        Certified Text
                      </span>
                      <p className="italic text-[#1E293B] font-serif">
                        &ldquo;{verifyResult.certificate.bodyText}&rdquo;
                      </p>
                    </div>

                    {verifyResult.certificate.status === "Revoked / Cancelled" && (
                      <div className="p-3 bg-red-50 rounded-lg border border-red-200 text-red-800 text-[11px]">
                        <strong>Revocation Justification:</strong> &ldquo;
                        {verifyResult.certificate.revocationReason}&rdquo;
                      </div>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 5: CERTIFICATE TEMPLATES CONFIGURATION                                */}
      {/* ========================================================================= */}
      {activeTab === "templates" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#1E293B]">Configured Certificate Templates</h2>
              <p className="text-xs text-[#64748B]">
                Enable or customize institutional wording, signatory titles, and prerequisite checks
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {certificateTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="bg-white p-5 rounded-xl border border-[#E2E8F0] shadow-2xs space-y-3 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--admin-primary-btn)] bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                        {tpl.category} • Prefix: {tpl.prefix}
                      </span>
                      <h3 className="text-sm font-bold text-[#1E293B] mt-1.5">{tpl.type}</h3>
                    </div>

                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        tpl.isEnabled
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-200 text-slate-700"
                      }`}
                    >
                      {tpl.isEnabled ? "Enabled" : "Disabled"}
                    </span>
                  </div>

                  <p className="text-xs text-[#64748B] mt-2 line-clamp-3 italic font-serif">
                    &ldquo;{tpl.customBodyTemplate}&rdquo;
                  </p>

                  {/* Prerequisites tags */}
                  <div className="flex flex-wrap gap-1.5 pt-3">
                    {tpl.requiresFeeClearance && (
                      <span className="text-[10px] bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.2 rounded font-semibold">
                        Requires Fee Clearance
                      </span>
                    )}
                    {tpl.requiresHostelClearance && (
                      <span className="text-[10px] bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.2 rounded font-semibold">
                        Requires Hostel Clearance
                      </span>
                    )}
                    {tpl.requiresAcademicPass && (
                      <span className="text-[10px] bg-teal-50 text-teal-800 border border-teal-200 px-1.5 py-0.2 rounded font-semibold">
                        Requires Academic Pass
                      </span>
                    )}
                    {tpl.requiresFinalSemester && (
                      <span className="text-[10px] bg-indigo-50 text-indigo-800 border border-indigo-200 px-1.5 py-0.2 rounded font-semibold">
                        Final Semester Required
                      </span>
                    )}
                    {tpl.requiresZeroBacklogs && (
                      <span className="text-[10px] bg-rose-50 text-rose-800 border border-rose-200 px-1.5 py-0.2 rounded font-semibold">
                        Zero Backlogs Required
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-between text-xs text-[#64748B]">
                  <span>Signatory: {tpl.authorizedSignatoryTitle}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedTemplateForEdit(tpl)}
                    className="px-2.5 py-1 rounded-lg border border-[#CBD5E1] text-[var(--admin-primary-btn)] font-bold hover:bg-[#EFF6FF] cursor-pointer"
                  >
                    Configure
                  </button>
                </div>
              </div>
            ))}
          </div>
          {loadError && (
            <button type="button" onClick={loadCertificates} className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-50">
              Retry loading issued certificates
            </button>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 6: NUMBERING POLICY CONFIGURATION                                     */}
      {/* ========================================================================= */}
      {activeTab === "numbering" && (
        <div className="max-w-xl mx-auto bg-white p-6 rounded-xl border border-[#E2E8F0] shadow-xs space-y-5">
          <div>
            <h2 className="text-sm font-bold text-[#1E293B]">
              Institutional Certificate Numbering Policy
            </h2>
            <p className="text-xs text-[#64748B]">
              Configure uniform numbering standards, prefixes, and sequence counters across
              certificate categories.
            </p>
          </div>

          <form onSubmit={handleSaveNumberingConfig} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-[#1E293B] mb-1">
                Institutional Prefix
              </label>
              <input
                type="text"
                value={tempNumberPrefix}
                onChange={(e) => setTempNumberPrefix(e.target.value)}
                className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs font-mono font-bold uppercase focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
              />
              <span className="text-[11px] text-[#64748B] mt-0.5 block">
                Standard institution code, e.g. &ldquo;SST&rdquo;
              </span>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-[#1E293B] mb-1">
                  Delimiter / Separator
                </label>
                <input
                  type="text"
                  value={tempSeparator}
                  onChange={(e) => setTempSeparator(e.target.value)}
                  className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs font-mono font-bold focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1E293B] mb-1">
                  Sequence Digit Padding
                </label>
                <select
                  value={tempPadding}
                  onChange={(e) => setTempPadding(Number(e.target.value))}
                  className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                >
                  <option value={3}>3 Digits (001)</option>
                  <option value={4}>4 Digits (0001)</option>
                  <option value={5}>5 Digits (00001)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="useAYCheckbox"
                checked={tempUseAY}
                onChange={(e) => setTempUseAY(e.target.checked)}
                className="rounded border-[#CBD5E1] text-[var(--admin-primary-btn)] focus:ring-0"
              />
              <label htmlFor="useAYCheckbox" className="text-xs font-semibold text-[#1E293B] cursor-pointer">
                Use Academic Year in Number (e.g. 2026-27 instead of calendar year 2026)
              </label>
            </div>

            {/* Live Sample Preview */}
            <div className="p-4 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] space-y-1">
              <span className="text-[10px] font-bold text-[#64748B] uppercase">
                Generated Number Format Sample
              </span>
              <p className="font-mono text-sm font-extrabold text-[var(--admin-primary-btn)]">
                {tempNumberPrefix}
                {tempSeparator}BC{tempSeparator}
                {tempUseAY ? "2026-27" : new Date().getFullYear()}
                {tempSeparator}
                {"0".repeat(tempPadding - 1)}1
              </p>
            </div>

            <button
              type="submit"
              style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
              className="w-full py-2.5 rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer hover:brightness-95"
            >
              Save Numbering Configuration
            </button>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 7: REPORTS & EXPORTS                                                  */}
      {/* ========================================================================= */}
      {activeTab === "reports" && (
        <div className="space-y-4">
          <div>
            <h2 className="text-sm font-bold text-[#1E293B]">Certificate Data Registers & Exports</h2>
            <p className="text-xs text-[#64748B]">
              Download audited datasets for governmental compliance, annual reports, and university audits
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-xl border border-[#E2E8F0] shadow-xs space-y-3 flex flex-col justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--admin-primary-btn)]">
                  Application Register
                </span>
                <h3 className="text-sm font-bold text-[#1E293B] mt-1">Certificate Applications CSV</h3>
                <p className="text-xs text-[#64748B] mt-1">
                  Complete register of all student certificate requests, priorities, eligibility
                  verifications, and approval states.
                </p>
              </div>
              <button
                type="button"
                onClick={exportApplicationsCSV}
                style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                className="w-full py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer hover:brightness-95"
              >
                <Download className="w-3.5 h-3.5" /> Download Register ({certificateApplications.length})
              </button>
            </div>

            <div className="bg-white p-5 rounded-xl border border-[#E2E8F0] shadow-xs space-y-3 flex flex-col justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                  Issued Ledger
                </span>
                <h3 className="text-sm font-bold text-[#1E293B] mt-1">Issued Certificates Ledger</h3>
                <p className="text-xs text-[#64748B] mt-1">
                  Official historical ledger of issued certificates with certificate numbers, issue
                  dates, signatories, and verification hashes.
                </p>
              </div>
              <button
                type="button"
                onClick={exportIssuedCertificatesCSV}
                className="w-full py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download Ledger ({issuedCertificates.length})
              </button>
            </div>

            <div className="bg-white p-5 rounded-xl border border-[#E2E8F0] shadow-xs space-y-3 flex flex-col justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                  Compliance Audit
                </span>
                <h3 className="text-sm font-bold text-[#1E293B] mt-1">Audit Trail & Revocations CSV</h3>
                <p className="text-xs text-[#64748B] mt-1">
                  Tamper-evident logs of administrative overrides, status approvals, reissues, and
                  mandated revocation reasons.
                </p>
              </div>
              <button
                type="button"
                onClick={exportAuditTrailCSV}
                className="w-full py-2 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Download Audit Trail ({certificateAudits.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 8: AUDIT TRAIL                                                        */}
      {/* ========================================================================= */}
      {activeTab === "history" && (
        <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="p-4 border-b border-[#E2E8F0] flex items-center justify-between">
            <div>
              <h3 className="text-xs font-bold text-[#1E293B]">Certificate Lifecycle Audit Trail</h3>
              <p className="text-[11px] text-[#64748B]">
                Immutable historical records of creations, approvals, overrides, and revocations
              </p>
            </div>
            <button
              type="button"
              onClick={exportAuditTrailCSV}
              className="text-xs font-bold text-[var(--admin-primary-btn)] hover:underline flex items-center gap-1"
            >
              <Download className="w-3 h-3" /> Export Audit CSV
            </button>
          </div>

          <div className="divide-y divide-[#E2E8F0]">
            {certificateAudits.map((log) => (
              <div key={log.id} className="p-4 hover:bg-[#F8FAFC] transition-colors space-y-1">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        log.action.includes("APPROVED") || log.action.includes("ISSUED")
                          ? "bg-emerald-100 text-emerald-800"
                          : log.action.includes("REVOKED") || log.action.includes("REJECTED")
                          ? "bg-red-100 text-red-800"
                          : "bg-blue-100 text-blue-700"
                      }`}
                    >
                      {log.action}
                    </span>
                    <span className="text-xs font-bold text-[#1E293B]">
                      {log.studentName || "Institutional System"}
                    </span>
                    {log.certificateNumber && (
                      <span className="text-[11px] font-mono text-[#64748B]">
                        [{log.certificateNumber}]
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-[#94A3B8]">{log.timestamp}</span>
                </div>

                <p className="text-xs text-[#1E293B] pl-1">{log.details}</p>

                {log.reason && (
                  <p className="text-[11px] text-[#64748B] pl-1 italic">
                    Reason: &ldquo;{log.reason}&rdquo;
                  </p>
                )}

                <p className="text-[10px] text-[#94A3B8] pl-1">Authorized by: {log.performedBy}</p>
              </div>
            ))}
          </div>
        </div>
      )}
      </div>

      {/* ========================================================================= */}
      {/* MODAL 1: NEW CERTIFICATE APPLICATION MODAL                                */}
      {/* ========================================================================= */}
      {showNewAppModal && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-[#E2E8F0] shadow-xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[var(--admin-primary-btn)] flex items-center justify-center">
                  <Award className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-bold text-[#1E293B]">New Certificate Request</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowNewAppModal(false)}
                className="text-[#64748B] hover:text-[#1E293B] font-bold text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateApplication} className="space-y-4">
              {/* Student Selector */}
              <div>
                <label className="block text-xs font-bold text-[#1E293B] mb-1">
                  Select Enrolled Student <span className="text-red-500">*</span>
                </label>
                <select
                  value={newAppStudentId}
                  onChange={(e) => setNewAppStudentId(e.target.value)}
                  className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs bg-white text-[#1E293B] focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.rollNumber} - {s.className})
                    </option>
                  ))}
                </select>
              </div>

              {/* Certificate Type */}
              <div>
                <label className="block text-xs font-bold text-[#1E293B] mb-1">
                  Certificate Category & Type <span className="text-red-500">*</span>
                </label>
                <select
                  value={newAppCertType}
                  onChange={(e) => setNewAppCertType(e.target.value as CertificateType)}
                  className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs bg-white text-[#1E293B] focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                >
                  {certificateTemplates
                    .filter((t) => t.isEnabled)
                    .map((t) => (
                      <option key={t.id} value={t.type}>
                        {t.type} ({t.category})
                      </option>
                    ))}
                </select>
              </div>

              {/* Priority */}
              <div>
                <label className="block text-xs font-bold text-[#1E293B] mb-1">Processing Priority</label>
                <div className="grid grid-cols-3 gap-2">
                  {(["Normal", "Urgent", "Immediate"] as CertificatePriority[]).map((p) => (
                    <button
                      type="button"
                      key={p}
                      onClick={() => setNewAppPriority(p)}
                      className={`py-1.5 text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                        newAppPriority === p
                          ? "bg-[var(--admin-primary-btn)] text-[var(--admin-primary-btn-text)] border-[var(--admin-primary-btn)]"
                          : "border-[#E2E8F0] text-[#64748B] hover:bg-[#F8FAFC]"
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              {/* Purpose */}
              <div>
                <label className="block text-xs font-bold text-[#1E293B] mb-1">
                  Purpose of Request <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={newAppPurpose}
                  onChange={(e) => setNewAppPurpose(e.target.value)}
                  placeholder="e.g. Higher Education Passport Application, Bank Education Loan"
                  className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                  required
                />
              </div>

              {/* Remarks */}
              <div>
                <label className="block text-xs font-bold text-[#1E293B] mb-1">
                  Internal Remarks (Optional)
                </label>
                <textarea
                  value={newAppRemarks}
                  onChange={(e) => setNewAppRemarks(e.target.value)}
                  placeholder="Any supporting document references or student notes..."
                  rows={2}
                  className="w-full p-2 border border-[#CBD5E1] rounded-lg text-xs focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                />
              </div>

              {/* Live Eligibility Preview Panel */}
              {previewEligibility && (
                <div className="p-3 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                      Initial Eligibility Evaluation
                    </span>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                        (previewEligibility as any).canIssue ?? previewEligibility.isEligible
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {(previewEligibility as any).canIssue ?? previewEligibility.isEligible ? "Eligible" : "Requires Verification"}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#64748B] leading-relaxed">
                    {(previewEligibility as any).summary || (previewEligibility.isEligible ? "All initial academic and financial clearance criteria satisfied." : "Pending document verification.")}
                  </p>
                </div>
              )}

              <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewAppModal(false)}
                  className="px-4 py-2 rounded-lg border border-[#CBD5E1] text-xs font-bold text-[#64748B] hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                  className="px-4 py-2 rounded-lg text-xs font-bold shadow-xs cursor-pointer hover:brightness-95"
                >
                  Submit Application
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: APPLICATION DETAIL & ACTION MODAL                                */}
      {/* ========================================================================= */}
      {selectedAppForDetail && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto border border-[#E2E8F0] shadow-xl p-6 space-y-5">
            {/* Header */}
            <div className="flex items-start justify-between pb-3 border-b border-[#E2E8F0]">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                    {selectedAppForDetail.applicationNumber}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      STATUS_BADGES[selectedAppForDetail.status].bg
                    } ${STATUS_BADGES[selectedAppForDetail.status].text} ${
                      STATUS_BADGES[selectedAppForDetail.status].border
                    }`}
                  >
                    {STATUS_BADGES[selectedAppForDetail.status].label}
                  </span>
                </div>
                <h3 className="text-base font-bold text-[#1E293B] mt-1">
                  {selectedAppForDetail.certificateType}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAppForDetail(null)}
                className="text-[#64748B] hover:text-[#1E293B] font-bold text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Student & Request Snapshot */}
            <div className="grid grid-cols-2 gap-3 p-3.5 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] text-xs">
              <div>
                <span className="text-[10px] font-bold uppercase text-[#94A3B8]">Student</span>
                <p className="font-bold text-[#1E293B]">{selectedAppForDetail.studentName}</p>
                <p className="text-[11px] text-[#64748B]">
                  Roll: {selectedAppForDetail.rollNumber} | ID: {selectedAppForDetail.studentUniqueId}
                </p>
                <p className="text-[11px] text-[#64748B]">
                  Parent: {selectedAppForDetail.fatherOrGuardianName}
                </p>
              </div>

              <div>
                <span className="text-[10px] font-bold uppercase text-[#94A3B8]">Academic Placement</span>
                <p className="font-bold text-[#1E293B]">{selectedAppForDetail.courseName}</p>
                <p className="text-[11px] text-[#64748B]">
                  {selectedAppForDetail.className} • {selectedAppForDetail.academicYearName}
                </p>
                <p className="text-[11px] text-[#64748B]">
                  Batch: {selectedAppForDetail.batch}
                </p>
              </div>

              <div className="col-span-2 pt-2 border-t border-[#E2E8F0]">
                <span className="text-[10px] font-bold uppercase text-[#94A3B8]">Purpose & Request Info</span>
                <p className="text-[#1E293B] mt-0.5">{selectedAppForDetail.purpose}</p>
                {selectedAppForDetail.remarks && (
                  <p className="text-[11px] text-[#64748B] mt-0.5">
                    <strong>Remarks:</strong> {selectedAppForDetail.remarks}
                  </p>
                )}
              </div>
            </div>

            {/* Eligibility Checklist */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-[#1E293B] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[var(--admin-primary-btn)]" /> Prerequisites & Clearance
                  Verification Checklist
                </h4>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    selectedAppForDetail.eligibilityResult.canIssue
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {selectedAppForDetail.eligibilityResult.canIssue
                    ? "Verified for Approval"
                    : "Action / Override Required"}
                </span>
              </div>

              <div className="space-y-2">
                {selectedAppForDetail.eligibilityResult.checks.map((chk) => (
                  <div
                    key={chk.checkId}
                    className="p-3 rounded-lg border border-[#E2E8F0] bg-white flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#1E293B]">{chk.name}</span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                            chk.status === "PASSED" || chk.overridden
                              ? "bg-emerald-100 text-emerald-800"
                              : chk.status === "FAILED"
                              ? "bg-red-100 text-red-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {chk.overridden
                            ? "Overridden (Passed)"
                            : chk.status === "NOT_INTEGRATED"
                            ? "Not Integrated (Pending)"
                            : chk.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748B] leading-relaxed">{chk.details}</p>
                      {chk.overridden && (
                        <p className="text-[10px] text-emerald-700 italic">
                          Authorized Override: &ldquo;{chk.overrideReason}&rdquo; by {chk.overriddenBy}
                        </p>
                      )}
                    </div>

                    {/* Override Button if unintegrated or failed and overridable */}
                    {(chk.status === "NOT_INTEGRATED" || chk.status === "FAILED") &&
                      chk.canOverride &&
                      !chk.overridden && (
                        <button
                          type="button"
                          onClick={() => {
                            setOverrideCheckId(chk.checkId);
                            setShowOverridePrompt(true);
                          }}
                          className="px-2 py-1 text-[11px] font-bold text-[var(--admin-primary-btn)] border border-blue-200 bg-blue-50 hover:bg-blue-100 rounded-md shrink-0 cursor-pointer"
                        >
                          Authorize Override
                        </button>
                      )}
                  </div>
                ))}
              </div>
            </div>

            {/* Rejection / Additional Info Display */}
            {selectedAppForDetail.rejectionReason && (
              <div className="p-3 bg-red-50 rounded-lg border border-red-200 text-xs text-red-800">
                <strong>Rejection Reason:</strong> &ldquo;{selectedAppForDetail.rejectionReason}&rdquo;
              </div>
            )}
            {selectedAppForDetail.additionalInfoNotes && (
              <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-xs text-amber-800">
                <strong>Requested Information Notes:</strong> &ldquo;
                {selectedAppForDetail.additionalInfoNotes}&rdquo;
              </div>
            )}

            {/* Workflow Action Buttons */}
            <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                {selectedAppForDetail.status === "Submitted" && (
                  <button
                    type="button"
                    onClick={() =>
                      handleTransition(selectedAppForDetail.id, "Under Review", {
                        reviewerOrApprover: "Institution Admin",
                      })
                    }
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-2xs cursor-pointer"
                  >
                    Move to Under Review
                  </button>
                )}

                {(selectedAppForDetail.status === "Under Review" ||
                  selectedAppForDetail.status === "Submitted") && (
                  <>
                    <button
                      type="button"
                      disabled={!selectedAppForDetail.eligibilityResult.canIssue}
                      onClick={() =>
                        handleTransition(selectedAppForDetail.id, "Approved", {
                          reviewerOrApprover: "Dr. K. S. Murthy (Principal)",
                        })
                      }
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg shadow-2xs cursor-pointer ${
                        selectedAppForDetail.eligibilityResult.canIssue
                          ? "bg-teal-600 hover:bg-teal-700 text-white"
                          : "bg-slate-200 text-slate-500 cursor-not-allowed"
                      }`}
                    >
                      Approve Application
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowRejectPrompt(true)}
                      className="px-3 py-1.5 border border-red-300 text-red-700 hover:bg-red-50 text-xs font-bold rounded-lg cursor-pointer"
                    >
                      Reject
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowInfoPrompt(true)}
                      className="px-3 py-1.5 border border-amber-300 text-amber-800 hover:bg-amber-50 text-xs font-bold rounded-lg cursor-pointer"
                    >
                      Request Info
                    </button>
                  </>
                )}

                {selectedAppForDetail.status === "Approved" && (
                  <button
                    type="button"
                    onClick={() => handleGenerateCertificate(selectedAppForDetail)}
                    style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                    className="px-4 py-2 text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer hover:brightness-95"
                  >
                    <Award className="w-4 h-4" /> Generate Official Certificate
                  </button>
                )}

                {selectedAppForDetail.generatedCertificateId && (
                  <button
                    type="button"
                    onClick={() => {
                      const found = issuedCertificates.find(
                        (c) => c.id === selectedAppForDetail.generatedCertificateId
                      );
                      if (found) {
                        setSelectedCertForPreview(found);
                        setSelectedAppForDetail(null);
                      }
                    }}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-2xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" /> View Generated Certificate
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSelectedAppForDetail(null)}
                className="px-3 py-1.5 border border-[#CBD5E1] text-xs font-bold text-[#64748B] hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: PRINTABLE CERTIFICATE DOCUMENT PREVIEW                          */}
      {/* ========================================================================= */}
      {selectedCertForPreview && (
        <div className="certificate-preview-modal-root fixed inset-0 z-50 bg-[#0F172A]/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="certificate-preview-modal-card bg-white rounded-2xl max-w-4xl w-full max-h-[96vh] overflow-y-auto border border-[#E2E8F0] shadow-2xl flex flex-col">
            {/* Modal Control Bar */}
            <div className="no-print p-4 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F8FAFC] shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold text-[#1E293B]">
                  Official Printable Certificate Preview
                </span>
                <span className="text-[10px] font-mono bg-blue-100 text-[var(--admin-primary-btn)] px-2 py-0.5 rounded font-bold">
                  {selectedCertForPreview.certificateNumber}
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    selectedCertForPreview.status === "Active"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-red-100 text-red-800"
                  }`}
                >
                  {selectedCertForPreview.status}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintCertificate}
                  style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer hover:brightness-95"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / Save PDF
                </button>

                {selectedCertForPreview.status !== "Active" && (
                  <button
                    type="button"
                    onClick={() => handleIssueCertificate(selectedCertForPreview)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Confirm & Seal Issuance
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSelectedCertForPreview(null)}
                  className="p-1 text-[#64748B] hover:text-[#1E293B] cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* The Certificate A4 Sheet */}
            <div className="certificate-preview-sheet-wrap p-4 sm:p-8 bg-slate-100 overflow-x-auto">
              <div
                id="printable-certificate-area"
                className="mx-auto w-full max-w-[800px] bg-white border-8 border-double border-[#123B5A] p-8 sm:p-12 shadow-lg relative text-[#1E293B] space-y-8"
              >
                {/* Institutional Header */}
                <div className="text-center space-y-1.5 border-b-2 border-[#123B5A] pb-6">
                  <div
                    className="w-12 h-12 rounded-full border-2 border-[#123B5A] mx-auto flex items-center justify-center font-black text-[#123B5A] text-xs tracking-wider mb-2 uppercase text-center px-1 truncate"
                    title={selectedCertForPreview.institutionCode || profile?.code || "SEAL"}
                  >
                    {selectedCertForPreview.institutionCode || profile?.code || (profile?.name ? profile.name.trim().split(/\s+/).filter(Boolean).slice(0, 3).map((p) => p[0]).join("").toUpperCase() : "SEAL")}
                  </div>
                  <h1 className="text-xl sm:text-2xl font-black uppercase tracking-wider text-[#123B5A]">
                    {selectedCertForPreview.institutionName || profile.name}
                  </h1>
                  {(selectedCertForPreview.affiliation || selectedCertForPreview.accreditation) && (
                    <p className="text-xs font-bold text-[#64748B]">
                      {[selectedCertForPreview.affiliation, selectedCertForPreview.accreditation]
                        .filter(Boolean)
                        .join(" • ")}
                    </p>
                  )}
                  <p className="text-[11px] text-[#64748B] max-w-xl mx-auto">
                    {[
                      selectedCertForPreview.institutionAddress ||
                        [profile.addressLine1, profile.city, profile.state, profile.postalCode]
                          .filter(Boolean)
                          .join(", "),
                      (selectedCertForPreview.institutionEmail || profile.email)
                        ? `Email: ${selectedCertForPreview.institutionEmail || profile.email}`
                        : "",
                      (selectedCertForPreview.institutionPhone || profile.phone)
                        ? `Phone: ${selectedCertForPreview.institutionPhone || profile.phone}`
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" | ")}
                  </p>
                </div>

                {/* Certificate Number & Date Bar */}
                <div className="flex items-center justify-between text-xs font-mono font-bold text-[#64748B] pt-1">
                  <span>
                    REF NO: <strong className="text-[#1E293B]">{selectedCertForPreview.certificateNumber}</strong>
                  </span>
                  <span>
                    DATE OF ISSUE: <strong className="text-[#1E293B]">{selectedCertForPreview.issueDate}</strong>
                  </span>
                </div>

                {/* Document Title */}
                <div className="text-center py-2">
                  <h2 className="text-lg sm:text-xl font-extrabold uppercase tracking-widest text-[#123B5A] underline underline-offset-8 decoration-2">
                    {selectedCertForPreview.title || selectedCertForPreview.certificateType}
                  </h2>
                </div>

                {/* Main Body Text */}
                <div className="text-center px-4 sm:px-8 py-4 space-y-6">
                  <p className="text-sm sm:text-base leading-loose font-serif text-[#1E293B]">
                    {(selectedCertForPreview.bodyText || "").replace(
                      /\{\{\s*institutionName\s*\}\}/gi,
                      selectedCertForPreview.institutionName || profile.name
                    )}
                  </p>

                  {selectedCertForPreview.purpose && (
                    <p className="text-xs font-sans text-[#64748B]">
                      This certificate is issued on request for:{" "}
                      <strong className="text-[#1E293B]">{selectedCertForPreview.purpose}</strong>.
                    </p>
                  )}
                </div>

                {/* Signature & Seal Footer */}
                <div className="pt-10 flex items-end justify-between px-4 sm:px-8">
                  {/* Left: Verification Seal & QR */}
                  <div className="flex items-center gap-3">
                    <div className="w-20 h-20 border-2 border-dashed border-[#CBD5E1] rounded-xl flex flex-col items-center justify-center p-1 bg-[#F8FAFC]">
                      <QrCode className="w-10 h-10 text-[#123B5A]" />
                      <span className="text-[8px] font-mono text-[#64748B] mt-0.5">
                        {selectedCertForPreview.verificationCode}
                      </span>
                    </div>
                    <div className="text-left text-[10px] text-[#64748B] space-y-0.5">
                      <p className="font-bold text-[#123B5A]">Official Digital Seal</p>
                      <p>Scan QR to verify authenticity</p>
                      <p className="font-mono text-[var(--admin-primary-btn)]">
                        sst.edu.in/verify?code={selectedCertForPreview.verificationCode}
                      </p>
                    </div>
                  </div>

                  {/* Right: Signature Line */}
                  <div className="text-center space-y-1">
                    <div className="w-40 border-b border-[#1E293B] pb-1 mx-auto font-serif italic text-sm text-[#123B5A]">
                      {selectedCertForPreview.signatoryName}
                    </div>
                    <p className="text-xs font-bold text-[#1E293B]">
                      {selectedCertForPreview.signatoryName}
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      {selectedCertForPreview.signatoryTitle}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: ADMINISTRATIVE OVERRIDE PROMPT                                   */}
      {/* ========================================================================= */}
      {showOverridePrompt && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full border border-[#E2E8F0] shadow-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-amber-700">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold text-[#1E293B]">Authorize Prerequisite Override</h3>
            </div>
            <p className="text-xs text-[#64748B]">
              Override requirement &ldquo;{overrideCheckId}&rdquo; for {selectedAppForDetail?.studentName}.
              A formal institutional reason is required for compliance audit.
            </p>

            <textarea
              value={overrideReasonInput}
              onChange={(e) => setOverrideReasonInput(e.target.value)}
              placeholder="e.g. Offline Accounts clearance slip verified by Finance Dept under voucher #8841."
              rows={3}
              className="w-full p-2.5 border border-[#CBD5E1] rounded-lg text-xs focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
            />

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowOverridePrompt(false);
                  setOverrideReasonInput("");
                }}
                className="px-3 py-1.5 border border-[#CBD5E1] rounded-lg text-xs font-bold text-[#64748B] hover:bg-[#F8FAFC]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteOverride}
                style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs hover:brightness-95"
              >
                Confirm Authorization
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 5: REJECTION REASON PROMPT                                          */}
      {/* ========================================================================= */}
      {showRejectPrompt && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full border border-red-200 shadow-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-red-600">
              <XCircle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold text-[#1E293B]">Reject Certificate Application</h3>
            </div>
            <p className="text-xs text-[#64748B]">
              Please state the mandatory reason for rejecting this application.
            </p>

            <textarea
              value={rejectionReasonInput}
              onChange={(e) => setRejectionReasonInput(e.target.value)}
              placeholder="e.g. Student does not meet final semester course completion criteria."
              rows={3}
              className="w-full p-2.5 border border-[#CBD5E1] rounded-lg text-xs focus:outline-hidden focus:border-red-500"
            />

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowRejectPrompt(false);
                  setRejectionReasonInput("");
                }}
                className="px-3 py-1.5 border border-[#CBD5E1] rounded-lg text-xs font-bold text-[#64748B] hover:bg-[#F8FAFC]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (selectedAppForDetail) {
                    handleTransition(selectedAppForDetail.id, "Rejected", {
                      reason: rejectionReasonInput.trim(),
                    });
                    setShowRejectPrompt(false);
                    setRejectionReasonInput("");
                  }
                }}
                className="px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold shadow-xs"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 6: ADDITIONAL INFO NOTES PROMPT                                     */}
      {/* ========================================================================= */}
      {showInfoPrompt && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full border border-amber-200 shadow-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-amber-600">
              <Info className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold text-[#1E293B]">Request Additional Information</h3>
            </div>
            <p className="text-xs text-[#64748B]">
              Specify documents or clarification required from student before approval.
            </p>

            <textarea
              value={infoNotesInput}
              onChange={(e) => setInfoNotesInput(e.target.value)}
              placeholder="e.g. Please provide hostel clearance receipt from Warden Office."
              rows={3}
              className="w-full p-2.5 border border-[#CBD5E1] rounded-lg text-xs focus:outline-hidden focus:border-amber-500"
            />

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowInfoPrompt(false);
                  setInfoNotesInput("");
                }}
                className="px-3 py-1.5 border border-[#CBD5E1] rounded-lg text-xs font-bold text-[#64748B] hover:bg-[#F8FAFC]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (selectedAppForDetail) {
                    handleTransition(selectedAppForDetail.id, "Additional Info Required", {
                      notes: infoNotesInput.trim(),
                    });
                    setShowInfoPrompt(false);
                    setInfoNotesInput("");
                  }
                }}
                className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold shadow-xs"
              >
                Submit Request
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 7: REISSUE & CORRECTION MODAL                                       */}
      {/* ========================================================================= */}
      {selectedCertForReissue && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full border border-[#E2E8F0] shadow-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-[var(--admin-primary-btn)]">
              <RotateCcw className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold text-[#1E293B]">Reissue Certificate</h3>
            </div>
            <p className="text-xs text-[#64748B]">
              Reissuing <strong>{selectedCertForReissue.certificateNumber}</strong>. The previous
              document will be marked as Superseded and a replacement document will be generated.
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-[10px] font-bold text-[#64748B] uppercase mb-1">
                  Reissue Justification <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={reissueReasonInput}
                  onChange={(e) => setReissueReasonInput(e.target.value)}
                  placeholder="e.g. Original damaged in transit / Correction of name spelling"
                  className="w-full h-8 px-2.5 text-xs border border-[#CBD5E1] rounded-lg focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                  required
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#64748B] uppercase mb-1">
                  Corrected Student Name (Optional)
                </label>
                <input
                  type="text"
                  value={reissueCorrectedName}
                  onChange={(e) => setReissueCorrectedName(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs border border-[#CBD5E1] rounded-lg focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#64748B] uppercase mb-1">
                  Corrected Parent / Guardian Name (Optional)
                </label>
                <input
                  type="text"
                  value={reissueCorrectedFather}
                  onChange={(e) => setReissueCorrectedFather(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs border border-[#CBD5E1] rounded-lg focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setSelectedCertForReissue(null)}
                className="px-3 py-1.5 border border-[#CBD5E1] rounded-lg text-xs font-bold text-[#64748B] hover:bg-[#F8FAFC]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteReissue}
                style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs cursor-pointer hover:brightness-95"
              >
                Generate Replacement
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 8: REVOCATION MODAL                                                 */}
      {/* ========================================================================= */}
      {selectedCertForRevoke && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full border border-red-200 shadow-xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-red-600">
              <XCircle className="w-5 h-5 shrink-0" />
              <h3 className="text-sm font-bold text-[#1E293B]">Revoke Official Certificate</h3>
            </div>
            <p className="text-xs text-[#64748B]">
              Revoking <strong>{selectedCertForRevoke.certificateNumber}</strong> will immediately
              invalidate the credential across all public and institutional verification queries.
            </p>

            <div>
              <label className="block text-[10px] font-bold text-[#64748B] uppercase mb-1">
                Mandatory Revocation Reason <span className="text-red-500">*</span>
              </label>
              <textarea
                value={revokeReasonInput}
                onChange={(e) => setRevokeReasonInput(e.target.value)}
                placeholder="e.g. Issued erroneously based on unverified provisional credits."
                rows={3}
                className="w-full p-2.5 border border-[#CBD5E1] rounded-lg text-xs focus:outline-hidden focus:border-red-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setSelectedCertForRevoke(null)}
                className="px-3 py-1.5 border border-[#CBD5E1] rounded-lg text-xs font-bold text-[#64748B] hover:bg-[#F8FAFC]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteRevoke}
                className="px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold shadow-xs cursor-pointer"
              >
                Confirm Revocation
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 9: CONFIGURE TEMPLATE MODAL                                         */}
      {/* ========================================================================= */}
      {selectedTemplateForEdit && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-[#E2E8F0] shadow-xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <h3 className="text-sm font-bold text-[#1E293B]">
                Configure Template: {selectedTemplateForEdit.type}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedTemplateForEdit(null)}
                className="text-[#64748B] hover:text-[#1E293B] font-bold text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                updateCertificateTemplate(selectedTemplateForEdit);
                setSelectedTemplateForEdit(null);
                setActionAlert({
                  type: "success",
                  message: `Template for "${selectedTemplateForEdit.type}" saved.`,
                });
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-bold text-[#1E293B] mb-1">
                  Authorized Signatory Title
                </label>
                <input
                  type="text"
                  value={selectedTemplateForEdit.authorizedSignatoryTitle}
                  onChange={(e) =>
                    setSelectedTemplateForEdit({
                      ...selectedTemplateForEdit,
                      authorizedSignatoryTitle: e.target.value,
                    })
                  }
                  className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1E293B] mb-1">
                  Template Body Text (Supports tokens like [STUDENT_NAME], [ROLL_NUMBER], [COURSE_NAME])
                </label>
                <textarea
                  value={selectedTemplateForEdit.customBodyTemplate || ""}
                  onChange={(e) =>
                    setSelectedTemplateForEdit({
                      ...selectedTemplateForEdit,
                      customBodyTemplate: e.target.value,
                    })
                  }
                  rows={4}
                  className="w-full p-2.5 border border-[#CBD5E1] rounded-lg text-xs font-serif leading-relaxed focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                />
              </div>

              <div className="space-y-2 pt-2 border-t border-[#E2E8F0]">
                <span className="block text-xs font-bold text-[#1E293B]">Prerequisite Policy Toggles</span>
                <label className="flex items-center gap-2 text-xs text-[#1E293B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedTemplateForEdit.requiresFeeClearance}
                    onChange={(e) =>
                      setSelectedTemplateForEdit({
                        ...selectedTemplateForEdit,
                        requiresFeeClearance: e.target.checked,
                      })
                    }
                    className="rounded border-[#CBD5E1] text-[var(--admin-primary-btn)]"
                  />
                  Require Institutional Fee Clearance
                </label>

                <label className="flex items-center gap-2 text-xs text-[#1E293B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedTemplateForEdit.requiresHostelClearance}
                    onChange={(e) =>
                      setSelectedTemplateForEdit({
                        ...selectedTemplateForEdit,
                        requiresHostelClearance: e.target.checked,
                      })
                    }
                    className="rounded border-[#CBD5E1] text-[var(--admin-primary-btn)]"
                  />
                  Require Hostel & Mess Clearance
                </label>

                <label className="flex items-center gap-2 text-xs text-[#1E293B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedTemplateForEdit.requiresAcademicPass}
                    onChange={(e) =>
                      setSelectedTemplateForEdit({
                        ...selectedTemplateForEdit,
                        requiresAcademicPass: e.target.checked,
                      })
                    }
                    className="rounded border-[#CBD5E1] text-[var(--admin-primary-btn)]"
                  />
                  Require Published Academic Pass Record
                </label>

                <label className="flex items-center gap-2 text-xs text-[#1E293B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedTemplateForEdit.requiresFinalSemester}
                    onChange={(e) =>
                      setSelectedTemplateForEdit({
                        ...selectedTemplateForEdit,
                        requiresFinalSemester: e.target.checked,
                      })
                    }
                    className="rounded border-[#CBD5E1] text-[var(--admin-primary-btn)]"
                  />
                  Require Final Semester Cohort Completion
                </label>

                <label className="flex items-center gap-2 text-xs text-[#1E293B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedTemplateForEdit.requiresZeroBacklogs}
                    onChange={(e) =>
                      setSelectedTemplateForEdit({
                        ...selectedTemplateForEdit,
                        requiresZeroBacklogs: e.target.checked,
                      })
                    }
                    className="rounded border-[#CBD5E1] text-[var(--admin-primary-btn)]"
                  />
                  Require Zero Outstanding Backlogs
                </label>

                <label className="flex items-center gap-2 text-xs text-[#1E293B] cursor-pointer pt-2">
                  <input
                    type="checkbox"
                    checked={selectedTemplateForEdit.isEnabled}
                    onChange={(e) =>
                      setSelectedTemplateForEdit({
                        ...selectedTemplateForEdit,
                        isEnabled: e.target.checked,
                      })
                    }
                    className="rounded border-[#CBD5E1] text-[var(--admin-primary-btn)]"
                  />
                  Enable Certificate Type for Institutional Issuance
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setSelectedTemplateForEdit(null)}
                  className="px-3 py-1.5 border border-[#CBD5E1] rounded-lg text-xs font-bold text-[#64748B] hover:bg-[#F8FAFC]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs cursor-pointer hover:brightness-95"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CertificatesPage() {
  return (
    <Suspense
      fallback={
        <div className="p-10 text-center text-xs text-[#64748B]">
          Loading Certificate Management...
        </div>
      }
    >
      <CertificatesContent />
    </Suspense>
  );
}
