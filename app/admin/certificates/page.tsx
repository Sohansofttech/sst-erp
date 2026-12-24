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
  CANONICAL_CERTIFICATE_TYPES,
  getCertificateTypeDefaultMeta,
  getCertificateTypeLabel,
} from "@/lib/certificates/types";
import {
  CertificatePriority,
  CertificateApplicationStatus,
  CertificateApplicationItem,
  IssuedCertificateItem,
} from "@/types/institution";

interface CanonicalCertificateTemplate {
  id: string;
  institutionId: string;
  name: string;
  code: string;
  type: string;
  description?: string | null;
  templateBody: string;
  headerHtml?: string | null;
  footerHtml?: string | null;
  requiresApproval: boolean;
  validityMonths?: number | null;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

interface PersistedNumberConfig {
  id: string;
  certificateType: string;
  templateId?: string | null;
  prefix: string;
  suffix?: string | null;
  includeYear: boolean;
  delimiter: string;
  sequenceLength: number;
  currentSequence: number;
  resetPeriod?: string | null;
  isActive: boolean;
  template?: { id: string; name: string; code: string; type: string } | null;
}

interface TemplateFormState {
  id?: string;
  name: string;
  code: string;
  type: string;
  description: string;
  templateBody: string;
  headerHtml: string;
  footerHtml: string;
  requiresApproval: boolean;
  validityMonths: string;
  isActive: boolean;
}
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
  const [certificateTemplates, setCertificateTemplates] = useState<CanonicalCertificateTemplate[]>([]);
  const [numberConfigs, setNumberConfigs] = useState<PersistedNumberConfig[]>([]);
  const [issuedCertificates, setIssuedCertificates] = useState<any[]>([]);
  const [certificateApplications, setCertificateApplications] = useState<any[]>([]);
  const [teacherRequests, setTeacherRequests] = useState<any[]>([]);
  const [applicationsError, setApplicationsError] = useState<string | null>(null);
  const [certificateAudits, setCertificateAudits] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const loadCertificates = React.useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/admin/certificates", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setLoadError(false);
        setApplicationsError(json.data.applicationsError || null);
        const templatesList: CanonicalCertificateTemplate[] = Array.isArray(json.data.templates)
          ? json.data.templates
          : [];
        setCertificateTemplates(templatesList);

        const configsList: PersistedNumberConfig[] = Array.isArray(json.data.numberConfigs)
          ? json.data.numberConfigs
          : [];
        setNumberConfigs(configsList);

        setCertificateApplications(
          (Array.isArray(json.data.applications) ? json.data.applications : []).map((application: any) => {
            const student = application.student || {};
            let parsedMeta: any = {};
            try {
              if (application.additionalData) parsedMeta = JSON.parse(application.additionalData);
            } catch {}
            const feeCleared = application.feeCleared !== false;
            const duesCleared = application.duesCleared !== false;
            const checks = [
              {
                checkId: "fee-clearance",
                name: "Institutional Fee Clearance",
                status: feeCleared ? "PASSED" : "FAILED",
                details: feeCleared ? "No blocking institutional fee dues recorded." : "Outstanding fee clearance check.",
                isMandatory: true,
                canOverride: !feeCleared,
              },
              {
                checkId: "dues-clearance",
                name: "Departmental & Hostel Dues",
                status: duesCleared ? "PASSED" : "FAILED",
                details: duesCleared ? "All departmental and hostel clearances verified." : "Pending departmental or hostel dues.",
                isMandatory: true,
                canOverride: !duesCleared,
              },
            ];
            const canIssue = feeCleared && duesCleared;
            const linkedIssued = Array.isArray(application.issuedCertificates)
              ? application.issuedCertificates[0]
              : null;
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
              certificateType: application.template?.type || "BONAFIDE",
              certificateTypeLabel:
                application.template?.name || getCertificateTypeLabel(application.template?.type),
              purpose: application.purpose || "—",
              supportingDocuments: [],
              priority: parsedMeta?.priority || "Normal",
              status: normalizeCertificateApplicationStatus(application.status),
              rawStatus: application.status,
              requestDate: application.submittedAt ? new Date(application.submittedAt).toISOString().slice(0, 10) : "—",
              requestedBy: "Applicant",
              generatedCertificateId: linkedIssued?.id || undefined,
              generatedCertificateNumber: linkedIssued?.certificateNumber || undefined,
              eligibilityResult: {
                isEligible: canIssue,
                canIssue,
                checks,
                summary: canIssue
                  ? "All institutional eligibility checks satisfied."
                  : "Pending fee/dues clearance or authorized override.",
                hasMissingIntegration: false,
              },
            };
          })
        );
        setIssuedCertificates(
          (json.data.issued || []).map((c: any) => {
            let snapshot: any = {};
            try {
              if (typeof c.contentSnapshot === "string") snapshot = JSON.parse(c.contentSnapshot);
            } catch {}
            return {
              id: c.id,
              certificateNumber: c.certificateNumber,
              verificationCode: c.verificationCode,
              certificateType: c.certificateType,
              certificateTypeLabel: c.template?.name || getCertificateTypeLabel(c.certificateType),
              title: c.title,
              templateId: c.templateId,
              applicationId: c.applicationId,
              studentId: c.studentId,
              studentUniqueId: c.student?.studentUniqueId || "—",
              studentName: c.student
                ? c.student.fullName || `${c.student.firstName} ${c.student.lastName}`.trim()
                : snapshot.studentName || "Student",
              rollNumber: c.student?.rollNumber || snapshot.rollNumber || "—",
              courseName: c.student?.currentCourse?.name || "—",
              departmentName: c.student?.currentDepartment?.name || "—",
              academicYearName: "—",
              bodyText:
                snapshot.bodyText ||
                c.template?.templateBody ||
                "Official institutional certificate issued.",
              purpose: snapshot.purpose || "",
              issuedDate: c.issuedAt ? new Date(c.issuedAt).toISOString().slice(0, 10) : "—",
              issueDate: c.issuedAt ? new Date(c.issuedAt).toISOString().slice(0, 10) : "—",
              status: normalizeIssuedCertificateStatus(c.status),
              signatoryName: "Head of Institution",
              signatoryTitle: "Principal / Registrar",
              issuedBy: c.issuedByUserId || "Institution Admin",
              revocationReason: c.revocationReason || "",
            };
          })
        );
        setCertificateAudits(
          (Array.isArray(json.data.auditLogs) ? json.data.auditLogs : []).map((log: any) => ({
            id: log.id,
            action: log.action,
            studentName:
              log.student?.fullName ||
              (log.student ? `${log.student.firstName} ${log.student.lastName}`.trim() : null),
            certificateNumber: log.issuedCertificate?.certificateNumber || null,
            applicationId: log.application?.applicationNumber || log.applicationId || null,
            details: `${log.action}${log.previousStatus && log.newStatus ? `: ${log.previousStatus} → ${log.newStatus}` : ""}`,
            reason: log.reason,
            performedBy: log.performedByUser?.fullName || "Institution Admin",
            timestamp: log.createdAt ? new Date(log.createdAt).toLocaleString() : "—",
          }))
        );
        setTeacherRequests(Array.isArray(json.data.teacherRequests) ? json.data.teacherRequests : []);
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
  }>({
    name: "Campus Institute",
    code: "CAMPUS",
    addressLine1: "Knowledge Campus",
    city: "Bengaluru",
    state: "Karnataka",
    postalCode: "560001",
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
          };
          setProfile({
            name: inst.name || json.data.session.institutionName || "Campus Portal",
            code: inst.code || "INST",
            addressLine1: inst.address || "Campus Main",
            city: inst.city || "",
            state: inst.state || "",
            postalCode: inst.postalCode || "",
          });
        } else if (json.success && json.data?.session?.institutionName) {
          const instName = json.data.session.institutionName;
          setProfile((p) => ({ ...p, name: instName }));
        }
      })
      .catch(() => {});
  }, []);

  // Notifications
  const [actionAlert, setActionAlert] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);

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

  const [tempNumberCertType, setTempNumberCertType] = useState("ALL");
  const [tempNumberPrefix, setTempNumberPrefix] = useState("CERT");
  const [tempNumberSuffix, setTempNumberSuffix] = useState("");
  const [tempUseAY, setTempUseAY] = useState(true);
  const [tempSeparator, setTempSeparator] = useState("/");
  const [tempPadding, setTempPadding] = useState(4);
  const [tempResetPeriod, setTempResetPeriod] = useState("YEARLY");
  const [tempCurrentSequence, setTempCurrentSequence] = useState(0);
  const [isSavingNumberConfig, setIsSavingNumberConfig] = useState(false);

  // Sync numbering editor fields whenever persisted configs load or selected scope changes
  React.useEffect(() => {
    const matched =
      numberConfigs.find((c) => c.certificateType === tempNumberCertType) ||
      (tempNumberCertType === "ALL" ? numberConfigs[0] : undefined);
    if (matched) {
      setTempNumberPrefix(matched.prefix || "CERT");
      setTempNumberSuffix(matched.suffix || "");
      setTempSeparator(matched.delimiter || "/");
      setTempPadding(Number(matched.sequenceLength) || 4);
      setTempUseAY(Boolean(matched.includeYear));
      setTempResetPeriod(matched.resetPeriod || (matched.includeYear ? "YEARLY" : "NEVER"));
      setTempCurrentSequence(Number(matched.currentSequence) || 0);
    } else if (numberConfigs.length === 0) {
      setTempCurrentSequence(0);
    }
  }, [numberConfigs, tempNumberCertType]);

  // Modals
  const [showNewAppModal, setShowNewAppModal] = useState(false);
  const [newAppMode, setNewAppMode] = useState<"APPLICATION" | "DIRECT_ISSUE">("APPLICATION");
  const [newAppSubmitting, setNewAppSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [selectedAppForDetail, setSelectedAppForDetail] = useState<CertificateApplicationItem | null>(null);

  // Keep open detail modal synchronized with reloaded server applications
  React.useEffect(() => {
    setSelectedAppForDetail((prev) => {
      if (!prev) return null;
      return certificateApplications.find((a) => a.id === prev.id) || prev;
    });
  }, [certificateApplications]);
  const [selectedCertForPreview, setSelectedCertForPreview] = useState<IssuedCertificateItem | null>(null);
  const [selectedCertForReissue, setSelectedCertForReissue] = useState<IssuedCertificateItem | null>(null);
  const [selectedCertForRevoke, setSelectedCertForRevoke] = useState<IssuedCertificateItem | null>(null);
  const [templateModalMode, setTemplateModalMode] = useState<"create" | "edit" | null>(null);
  const [templateForm, setTemplateForm] = useState<TemplateFormState>({
    name: "",
    code: "",
    type: "BONAFIDE",
    description: "",
    templateBody: getCertificateTypeDefaultMeta("BONAFIDE").defaultBody,
    headerHtml: "",
    footerHtml: "",
    requiresApproval: true,
    validityMonths: "",
    isActive: true,
  });
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [templateFormError, setTemplateFormError] = useState<string | null>(null);

  const activeCertificateTemplates = useMemo(
    () => certificateTemplates.filter((t) => Boolean(t.isActive)),
    [certificateTemplates]
  );

  // Form States for Modals
  // New App Form
  const [newAppStudentId, setNewAppStudentId] = useState("");
  const [newAppTemplateId, setNewAppTemplateId] = useState("");
  const [newAppCertType, setNewAppCertType] = useState<string>("BONAFIDE");
  const [newAppPriority, setNewAppPriority] = useState<CertificatePriority>("Normal");
  const [newAppPurpose, setNewAppPurpose] = useState("");
  const [newAppRemarks, setNewAppRemarks] = useState("");

  // Default student & active BONAFIDE template once loaded
  React.useEffect(() => {
    if (!newAppStudentId && students.length > 0) {
      setNewAppStudentId(students[0].id);
    }
  }, [students, newAppStudentId]);

  React.useEffect(() => {
    if (activeCertificateTemplates.length === 0) {
      setNewAppTemplateId("");
      return;
    }
    const stillActive = activeCertificateTemplates.find((t) => t.id === newAppTemplateId);
    if (stillActive) return;
    const preferred =
      activeCertificateTemplates.find((t) => t.type === "BONAFIDE") ||
      activeCertificateTemplates[0];
    setNewAppTemplateId(preferred.id);
    setNewAppCertType(preferred.type);
  }, [activeCertificateTemplates, newAppTemplateId]);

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

  // Active status transition flag
  const [isTransitioning, setIsTransitioning] = useState(false);

  const handleTeacherRequestDecision = async (requestId: string, status: "APPROVED" | "REJECTED") => {
    try {
      setIsTransitioning(true);
      const res = await fetch("/api/admin/certificates", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "TEACHER_REQUEST",
          requestId,
          status,
          adminRemarks:
            status === "APPROVED"
              ? "Approved via Institution Certificates Registry"
              : "Declined by Institution Admin",
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setActionAlert({
          type: "error",
          message: json?.error || "Could not update faculty certificate request.",
        });
        return;
      }
      setActionAlert({
        type: "success",
        message: json.message || `Faculty certificate request ${status.toLowerCase()}.`,
      });
      await loadCertificates();
    } catch {
      setActionAlert({
        type: "error",
        message: "Unable to reach certificate service.",
      });
    } finally {
      setIsTransitioning(false);
    }
  };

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
    setModalError(null);
    if (!newAppPurpose.trim()) {
      setModalError("Purpose of certificate request is mandatory.");
      return;
    }

    const activeTmpl =
      activeCertificateTemplates.find((t) => t.id === newAppTemplateId) ||
      activeCertificateTemplates.find((t) => t.type === newAppCertType);

    if (!activeTmpl) {
      setModalError(
        "No active certificate template selected. Create or activate a template under Templates & Types first."
      );
      return;
    }

    const targetStudentId = newAppStudentId || students[0]?.id;
    if (!targetStudentId) {
      setModalError("Please select an enrolled student.");
      return;
    }

    try {
      setNewAppSubmitting(true);
      const isWorkflowApplication = newAppMode === "APPLICATION";
      const payload = isWorkflowApplication
        ? {
            type: "APPLICATION",
            templateId: activeTmpl.id,
            studentId: targetStudentId,
            certificateType: activeTmpl.type,
            purpose: newAppPurpose.trim(),
            remarks: newAppRemarks.trim() || undefined,
            priority: newAppPriority,
          }
        : {
            templateId: activeTmpl.id,
            studentId: targetStudentId,
            certificateType: activeTmpl.type,
            title: activeTmpl.name || getCertificateTypeLabel(activeTmpl.type),
            purpose: newAppPurpose.trim(),
            certificateData: {
              purpose: newAppPurpose.trim(),
              remarks: newAppRemarks.trim(),
            },
          };

      const res = await fetch("/api/admin/certificates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        setActionAlert({
          type: "success",
          message:
            json.message ||
            (isWorkflowApplication
              ? "Certificate request created."
              : "Certificate issued successfully."),
        });
        setShowNewAppModal(false);
        setModalError(null);
        setNewAppPurpose("");
        setNewAppRemarks("");
        await loadCertificates();
        setActiveTab(isWorkflowApplication ? "applications" : "issued");
      } else {
        setModalError(json.error || "Failed to process certificate request.");
      }
    } catch (err: any) {
      setModalError(err.message || "Error submitting certificate request.");
    } finally {
      setNewAppSubmitting(false);
    }
  };

  const handleTransition = async (
    id: string,
    newStatus: CertificateApplicationStatus | string,
    metadata?: { reason?: string; notes?: string }
  ): Promise<boolean> => {
    try {
      setIsTransitioning(true);
      const res = await fetch("/api/admin/certificates", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "APPLICATION_TRANSITION",
          applicationId: id,
          newStatus,
          reason: metadata?.reason,
          notes: metadata?.notes,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setActionAlert({
          type: "success",
          message: json.message || `Application transitioned to ${newStatus}.`,
        });
        await loadCertificates();
        if (json.data?.issuedCertificate) {
          setSelectedAppForDetail(null);
        }
        return true;
      }
      setActionAlert({
        type: "error",
        message: json.error || "Failed to update application status.",
      });
      return false;
    } catch (err: any) {
      setActionAlert({
        type: "error",
        message: err.message || "Error updating application status.",
      });
      return false;
    } finally {
      setIsTransitioning(false);
    }
  };

  const handleExecuteOverride = async () => {
    if (!selectedAppForDetail) return;
    if (!overrideReasonInput || overrideReasonInput.trim().length < 5) {
      setActionAlert({
        type: "error",
        message: "Override justification must be at least 5 characters.",
      });
      return;
    }
    try {
      setIsTransitioning(true);
      const res = await fetch("/api/admin/certificates", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "APPLICATION_TRANSITION",
          applicationId: selectedAppForDetail.id,
          newStatus: (selectedAppForDetail as any).rawStatus || selectedAppForDetail.status,
          overrideDues: true,
          overrideReason: overrideReasonInput.trim(),
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setActionAlert({
          type: "success",
          message: "Eligibility override persisted and audited.",
        });
        setShowOverridePrompt(false);
        setOverrideReasonInput("");
        await loadCertificates();
      } else {
        setActionAlert({
          type: "error",
          message: json.error || "Failed to record override.",
        });
      }
    } catch (err: any) {
      setActionAlert({
        type: "error",
        message: err.message || "Error recording override.",
      });
    } finally {
      setIsTransitioning(false);
    }
  };

  const handleGenerateCertificate = async (app: CertificateApplicationItem) => {
    await handleTransition(app.id, "ISSUED");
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
      if (json.success && json.data?.certificate) {
        setVerifyResult(json.data);
      } else {
        setVerifyResult({
          certificate: null,
          verified: false,
          message:
            json.error ||
            "No issued certificate matched this certificate number or verification code.",
        });
      }
    } catch {
      setVerifyResult({
        certificate: null,
        verified: false,
        message: "Verification lookup failed. Please try again.",
      });
    }
    setVerifyPerformed(true);
  };

  const openCreateTemplateModal = () => {
    const meta = getCertificateTypeDefaultMeta("BONAFIDE");
    setTemplateFormError(null);
    setTemplateForm({
      name: meta.label,
      code: meta.defaultCode,
      type: meta.type,
      description: "",
      templateBody: meta.defaultBody,
      headerHtml: "",
      footerHtml: "",
      requiresApproval: true,
      validityMonths: "",
      isActive: true,
    });
    setTemplateModalMode("create");
  };

  const openEditTemplateModal = (tpl: CanonicalCertificateTemplate) => {
    setTemplateFormError(null);
    setTemplateForm({
      id: tpl.id,
      name: tpl.name || getCertificateTypeLabel(tpl.type),
      code: tpl.code || "",
      type: tpl.type || "BONAFIDE",
      description: tpl.description || "",
      templateBody: tpl.templateBody || "",
      headerHtml: tpl.headerHtml || "",
      footerHtml: tpl.footerHtml || "",
      requiresApproval: Boolean(tpl.requiresApproval),
      validityMonths: tpl.validityMonths ? String(tpl.validityMonths) : "",
      isActive: Boolean(tpl.isActive),
    });
    setTemplateModalMode("edit");
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setTemplateFormError(null);

    if (!templateForm.name.trim() || templateForm.name.trim().length < 2) {
      setTemplateFormError("Template name is required (min 2 characters).");
      return;
    }
    if (!templateForm.code.trim() || templateForm.code.trim().length < 2) {
      setTemplateFormError("Template code is required (min 2 characters).");
      return;
    }
    if (!templateForm.templateBody.trim() || templateForm.templateBody.trim().length < 10) {
      setTemplateFormError("Template body text is required (min 10 characters).");
      return;
    }

    const isEdit = templateModalMode === "edit" && Boolean(templateForm.id);
    try {
      setIsSavingTemplate(true);
      const res = await fetch("/api/admin/certificates", {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "TEMPLATE",
          ...(isEdit ? { id: templateForm.id } : {}),
          name: templateForm.name.trim(),
          code: templateForm.code.trim().toUpperCase(),
          certificateType: templateForm.type,
          description: templateForm.description.trim() || null,
          templateBody: templateForm.templateBody.trim(),
          headerHtml: templateForm.headerHtml.trim() || null,
          footerHtml: templateForm.footerHtml.trim() || null,
          requiresApproval: templateForm.requiresApproval,
          validityMonths: templateForm.validityMonths.trim()
            ? Number(templateForm.validityMonths.trim())
            : null,
          isActive: templateForm.isActive,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setActionAlert({
          type: "success",
          message: json.message || (isEdit ? "Template updated." : "Template created."),
        });
        setTemplateModalMode(null);
        await loadCertificates();
      } else {
        setTemplateFormError(json.error || "Failed to save certificate template.");
      }
    } catch (err: any) {
      setTemplateFormError(err.message || "Error saving certificate template.");
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const handleSaveNumberingConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const prefix = tempNumberPrefix.trim().toUpperCase();
    if (!prefix) {
      setActionAlert({ type: "error", message: "Prefix is required." });
      return;
    }

    try {
      setIsSavingNumberConfig(true);
      const res = await fetch("/api/admin/certificates", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "NUMBER_CONFIG",
          certificateType: tempNumberCertType,
          prefix,
          suffix: tempNumberSuffix.trim() || null,
          delimiter: tempSeparator,
          sequenceLength: Number(tempPadding) || 4,
          includeYear: tempUseAY,
          resetPeriod: tempUseAY ? tempResetPeriod : "NEVER",
          isActive: true,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setActionAlert({
          type: "success",
          message: json.message || "Certificate numbering configuration saved.",
        });
        await loadCertificates();
      } else {
        setActionAlert({
          type: "error",
          message: json.error || "Failed to save certificate numbering configuration.",
        });
      }
    } catch (err: any) {
      setActionAlert({
        type: "error",
        message: err.message || "Error saving certificate numbering configuration.",
      });
    } finally {
      setIsSavingNumberConfig(false);
    }
  };

  const handlePrintCertificate = () => {
    window.print();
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
      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #printable-certificate-area,
          #printable-certificate-area * {
            visibility: visible;
          }
          #printable-certificate-area {
            position: fixed;
            left: 0;
            top: 0;
            width: 100vw;
            height: 100vh;
            margin: 0;
            padding: 2.5cm 2cm;
            background: white !important;
            box-shadow: none !important;
            border: none !important;
          }
        }
      `}</style>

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
            href="/verify"
            target="_blank"
            rel="noopener noreferrer"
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
            <Plus className="w-4 h-4" /> Walk-in / Admin-Assisted Request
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
                      <span className="font-bold text-[#1E293B] block">
                        {tpl.name || getCertificateTypeLabel(tpl.type)}
                      </span>
                      <span className="text-[10px] font-mono text-[#64748B]">
                        Code: {tpl.code} | {getCertificateTypeLabel(tpl.type)}
                      </span>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                        tpl.isActive
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-200 text-slate-600"
                      }`}
                    >
                      {tpl.isActive ? "Active" : "Inactive"}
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
                      {t.name || getCertificateTypeLabel(t.type)} ({t.code})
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
                          {(app as any).certificateTypeLabel || getCertificateTypeLabel(app.certificateType)}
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

          {teacherRequests.length > 0 && (
            <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F8FAFC]">
                <div>
                  <h3 className="text-xs font-bold text-[#1E293B] uppercase tracking-wider">
                    Faculty Service &amp; Employment Certificate Requests ({teacherRequests.length})
                  </h3>
                  <p className="text-[11px] text-[#64748B]">
                    Self-service experience, service, NOC, and employment verification requests submitted by faculty members
                  </p>
                </div>
              </div>
              <div className="divide-y divide-[#F1F5F9]">
                {teacherRequests.map((tr) => (
                  <div key={tr.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-bold text-[#1E293B]">
                        {tr.teacherName} ({tr.employeeId || "Faculty"}) · {tr.title}
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        Type: {tr.certificateType} · Purpose: {tr.purpose}
                      </p>
                      {tr.adminRemarks && (
                        <p className="text-[11px] text-[#123B5A] mt-0.5">Remarks: {tr.adminRemarks}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                          tr.status === "APPROVED"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : tr.status === "REJECTED"
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : "bg-amber-50 text-amber-700 border-amber-200"
                        }`}
                      >
                        {tr.status}
                      </span>
                      {tr.status === "PENDING" && (
                        <>
                          <button
                            type="button"
                            disabled={isTransitioning}
                            onClick={() => void handleTeacherRequestDecision(tr.id, "APPROVED")}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px] hover:bg-emerald-700 cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={isTransitioning}
                            onClick={() => void handleTeacherRequestDecision(tr.id, "REJECTED")}
                            className="px-2.5 py-1 rounded-lg border border-rose-300 text-rose-700 font-bold text-[11px] hover:bg-rose-50 cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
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
                        {(cert as any).certificateTypeLabel || getCertificateTypeLabel(cert.certificateType)}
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
          {verifyPerformed && (() => {
            const verifiedCert = verifyResult?.certificate;
            const matchedFullCert = verifiedCert
              ? issuedCertificates.find(
                  (c) =>
                    c.id === verifiedCert.id ||
                    c.certificateNumber === verifiedCert.certificateNumber
                )
              : undefined;
            const isRevoked = Boolean(
              verifiedCert &&
                (!verifyResult?.verified ||
                  String(verifiedCert.status || "").toUpperCase().includes("REVOKED"))
            );
            const issuedOnText = verifiedCert?.issuedDate
              ? new Date(verifiedCert.issuedDate).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })
              : verifiedCert?.issueDate || "—";

            return (
              <div>
                {!verifiedCert ? (
                  <div className="p-6 bg-white rounded-xl border border-red-200 text-center space-y-2">
                    <XCircle className="w-8 h-8 text-red-500 mx-auto" />
                    <h4 className="text-xs font-bold text-[#1E293B]">Record Not Found</h4>
                    <p className="text-[11px] text-[#64748B]">
                      {verifyResult?.message ||
                        "No issued certificate matched this certificate number or verification code."}
                    </p>
                  </div>
                ) : (
                  <div className="bg-white rounded-xl border border-emerald-200 shadow-xs overflow-hidden">
                    <div
                      className={`p-4 border-b flex items-center justify-between ${
                        !isRevoked
                          ? "bg-emerald-50 text-emerald-900 border-emerald-100"
                          : "bg-red-50 text-red-900 border-red-100"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {!isRevoked ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                        ) : (
                          <AlertTriangle className="w-5 h-5 text-red-600" />
                        )}
                        <div>
                          <span className="text-xs font-extrabold uppercase tracking-wider block">
                            Status: {isRevoked ? "REVOKED" : "VERIFIED / ACTIVE"}
                          </span>
                          <span className="text-[11px] font-mono">
                            {verifiedCert.certificateNumber}
                          </span>
                        </div>
                      </div>

                      {matchedFullCert && (
                        <button
                          type="button"
                          onClick={() => setSelectedCertForPreview(matchedFullCert)}
                          className="px-3 py-1 bg-white border border-[#CBD5E1] rounded-lg text-xs font-bold text-[#1E293B] hover:bg-[#F8FAFC]"
                        >
                          View Preview
                        </button>
                      )}
                    </div>

                    <div className="p-5 space-y-3 text-xs">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <span className="text-[10px] text-[#94A3B8] font-bold uppercase">
                            Student Name
                          </span>
                          <p className="font-bold text-[#1E293B]">
                            {verifiedCert.studentName}
                          </p>
                          <p className="text-[11px] text-[#64748B]">
                            Roll: {verifiedCert.studentRoll || verifiedCert.rollNumber || "—"}
                          </p>
                        </div>

                        <div>
                          <span className="text-[10px] text-[#94A3B8] font-bold uppercase">
                            Certificate Type
                          </span>
                          <p className="font-bold text-[#1E293B]">
                            {getCertificateTypeLabel(verifiedCert.certificateType)}
                          </p>
                          <p className="text-[11px] text-[#64748B]">
                            Issued on: {issuedOnText}
                          </p>
                        </div>
                      </div>

                      <div className="p-3 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0] space-y-1">
                        <span className="text-[10px] text-[#94A3B8] font-bold uppercase">
                          Verification Summary
                        </span>
                        <p className="text-[#1E293B] font-medium">
                          {matchedFullCert?.bodyText || verifiedCert.title || "Verified institutional credential"}
                        </p>
                        <p className="text-[11px] font-mono text-[#64748B]">
                          Verification Code: {verifiedCert.verificationCode || "—"}
                        </p>
                      </div>

                      {isRevoked && matchedFullCert?.revocationReason && (
                        <div className="p-3 bg-red-50 rounded-lg border border-red-200 text-red-800 text-[11px]">
                          <strong>Revocation Justification:</strong> &ldquo;
                          {matchedFullCert.revocationReason}&rdquo;
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 5: CERTIFICATE TEMPLATES CONFIGURATION                                */}
      {/* ========================================================================= */}
      {activeTab === "templates" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#1E293B]">Configured Certificate Templates</h2>
              <p className="text-xs text-[#64748B]">
                Create, activate, or customize certificate templates, codes, approval policies, and wording
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateTemplateModal}
              style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
              className="h-9 px-3.5 rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer hover:brightness-95 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" /> Create Template
            </button>
          </div>

          {certificateTemplates.length === 0 && !isLoading ? (
            <div className="bg-white p-8 rounded-xl border border-dashed border-[#CBD5E1] text-center space-y-2">
              <p className="text-xs font-semibold text-[#1E293B]">No certificate templates configured yet</p>
              <p className="text-[11px] text-[#64748B]">
                Create a template (for example, Bonafide Certificate) so students and admins can submit requests.
              </p>
            </div>
          ) : (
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
                          {getCertificateTypeLabel(tpl.type)} • Code: {tpl.code}
                        </span>
                        <h3 className="text-sm font-bold text-[#1E293B] mt-1.5">
                          {tpl.name || getCertificateTypeLabel(tpl.type)}
                        </h3>
                      </div>

                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          tpl.isActive
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {tpl.isActive ? "Active" : "Inactive"}
                      </span>
                    </div>

                    {tpl.description && (
                      <p className="text-[11px] text-[#64748B] mt-1">{tpl.description}</p>
                    )}

                    <p className="text-xs text-[#64748B] mt-2 line-clamp-3 italic font-serif">
                      &ldquo;{tpl.templateBody}&rdquo;
                    </p>

                    <div className="flex flex-wrap gap-1.5 pt-3">
                      <span
                        className={`text-[10px] border px-1.5 py-0.2 rounded font-semibold ${
                          tpl.requiresApproval
                            ? "bg-amber-50 text-amber-800 border-amber-200"
                            : "bg-emerald-50 text-emerald-800 border-emerald-200"
                        }`}
                      >
                        {tpl.requiresApproval ? "Requires Approval" : "Auto-Eligible"}
                      </span>
                      <span className="text-[10px] bg-slate-50 text-slate-700 border border-slate-200 px-1.5 py-0.2 rounded font-semibold">
                        Validity: {tpl.validityMonths ? `${tpl.validityMonths} months` : "Permanent"}
                      </span>
                      <span className="text-[10px] font-mono bg-blue-50 text-blue-700 border border-blue-200 px-1.5 py-0.2 rounded font-semibold">
                        Type: {tpl.type}
                      </span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-between text-xs text-[#64748B]">
                    <span>Code: <strong className="font-mono text-[#1E293B]">{tpl.code}</strong></span>
                    <button
                      type="button"
                      onClick={() => openEditTemplateModal(tpl)}
                      className="px-2.5 py-1 rounded-lg border border-[#CBD5E1] text-[var(--admin-primary-btn)] font-bold hover:bg-[#EFF6FF] cursor-pointer"
                    >
                      Configure
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {loadError && (
            <button type="button" onClick={loadCertificates} className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-50">
              Retry loading certificate templates
            </button>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 6: NUMBERING POLICY CONFIGURATION                                     */}
      {/* ========================================================================= */}
      {activeTab === "numbering" && (
        <div className="max-w-2xl mx-auto space-y-5">
          <div className="bg-white p-6 rounded-xl border border-[#E2E8F0] shadow-xs space-y-5">
            <div>
              <h2 className="text-sm font-bold text-[#1E293B]">
                Institutional Certificate Numbering Policy
              </h2>
              <p className="text-xs text-[#64748B]">
                Configure uniform numbering prefixes, delimiters, sequence padding, and reset policies.
                Updating a rule never resets existing certificate sequence counters.
              </p>
            </div>

            <form onSubmit={handleSaveNumberingConfig} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#1E293B] mb-1">
                    Certificate Type Scope
                  </label>
                  <select
                    value={tempNumberCertType}
                    onChange={(e) => setTempNumberCertType(e.target.value)}
                    className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs bg-white focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                  >
                    <option value="ALL">All Certificate Types (Institution Default)</option>
                    {CANONICAL_CERTIFICATE_TYPES.map((item) => (
                      <option key={item.type} value={item.type}>
                        {item.label} ({item.type})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1E293B] mb-1">
                    Reset Period
                  </label>
                  <select
                    value={tempResetPeriod}
                    onChange={(e) => setTempResetPeriod(e.target.value)}
                    className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs bg-white focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                  >
                    <option value="YEARLY">Yearly (Calendar Year)</option>
                    <option value="ACADEMIC_YEAR">Academic Year</option>
                    <option value="MONTHLY">Monthly</option>
                    <option value="NEVER">Continuous (Never Reset)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#1E293B] mb-1">
                    Institutional Prefix <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={tempNumberPrefix}
                    onChange={(e) => setTempNumberPrefix(e.target.value)}
                    required
                    maxLength={20}
                    placeholder="e.g. SST"
                    className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs font-mono font-bold uppercase focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1E293B] mb-1">
                    Optional Suffix
                  </label>
                  <input
                    type="text"
                    value={tempNumberSuffix}
                    onChange={(e) => setTempNumberSuffix(e.target.value)}
                    maxLength={20}
                    placeholder="e.g. REG"
                    className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs font-mono font-bold uppercase focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#1E293B] mb-1">
                    Delimiter / Separator
                  </label>
                  <select
                    value={tempSeparator}
                    onChange={(e) => setTempSeparator(e.target.value)}
                    className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs font-mono font-bold bg-white focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                  >
                    <option value="/">Slash (/)</option>
                    <option value="-">Hyphen (-)</option>
                    <option value=".">Dot (.)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1E293B] mb-1">
                    Sequence Digit Padding
                  </label>
                  <select
                    value={tempPadding}
                    onChange={(e) => setTempPadding(Number(e.target.value))}
                    className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs bg-white focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                  >
                    <option value={3}>3 Digits (001)</option>
                    <option value={4}>4 Digits (0001)</option>
                    <option value={5}>5 Digits (00001)</option>
                    <option value={6}>6 Digits (000001)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1E293B] mb-1">
                    Current Issued Sequence
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={String(tempCurrentSequence)}
                    className="w-full h-9 px-3 border border-[#E2E8F0] rounded-lg text-xs font-mono bg-[#F8FAFC] text-[#64748B]"
                  />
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
                  Include Year / Academic Year Segment in Certificate Numbers
                </label>
              </div>

              {/* Live Sample Preview */}
              <div className="p-4 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] space-y-1">
                <span className="text-[10px] font-bold text-[#64748B] uppercase">
                  Next Generated Number Preview
                </span>
                <p className="font-mono text-sm font-extrabold text-[var(--admin-primary-btn)]">
                  {[
                    tempNumberPrefix.trim().toUpperCase() || "CERT",
                    tempNumberCertType === "ALL" ? "BC" : null,
                    tempUseAY
                      ? tempResetPeriod === "ACADEMIC_YEAR"
                        ? "2026-27"
                        : String(new Date().getFullYear())
                      : null,
                    String(tempCurrentSequence + 1).padStart(Number(tempPadding) || 4, "0"),
                    tempNumberSuffix.trim().toUpperCase() || null,
                  ]
                    .filter(Boolean)
                    .join(tempSeparator || "/")}
                </p>
              </div>

              <button
                type="submit"
                disabled={isSavingNumberConfig}
                style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                className="w-full py-2.5 rounded-lg text-xs font-bold shadow-xs transition-colors cursor-pointer hover:brightness-95 disabled:opacity-60"
              >
                {isSavingNumberConfig ? "Saving Configuration..." : "Save Numbering Configuration"}
              </button>
            </form>
          </div>

          {numberConfigs.length > 0 && (
            <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-xs overflow-hidden">
              <div className="p-4 border-b border-[#E2E8F0]">
                <h3 className="text-xs font-bold text-[#1E293B]">Saved Numbering Rules ({numberConfigs.length})</h3>
              </div>
              <div className="divide-y divide-[#E2E8F0]">
                {numberConfigs.map((cfg) => (
                  <div key={cfg.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-bold text-[#1E293B] block">
                        {cfg.certificateType === "ALL"
                          ? "All Certificate Types (Default)"
                          : getCertificateTypeLabel(cfg.certificateType)}
                      </span>
                      <span className="text-[11px] font-mono text-[#64748B]">
                        Prefix: {cfg.prefix} · Delimiter: &ldquo;{cfg.delimiter}&rdquo; · Pad: {cfg.sequenceLength} · Seq: {cfg.currentSequence}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTempNumberCertType(cfg.certificateType)}
                      className="px-2.5 py-1 rounded-lg border border-[#CBD5E1] text-xs font-bold text-[var(--admin-primary-btn)] hover:bg-[#EFF6FF] cursor-pointer"
                    >
                      Edit Rule
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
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
              {modalError && (
                <div role="alert" className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-800">
                  {modalError}
                </div>
              )}

              {/* Mode Switch */}
              <div>
                <label className="block text-xs font-bold text-[#1E293B] mb-1">
                  Request Processing Mode
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewAppMode("APPLICATION")}
                    className={`py-1.5 px-2 text-xs font-bold rounded-lg border cursor-pointer ${
                      newAppMode === "APPLICATION"
                        ? "bg-[var(--admin-primary-btn)] text-[var(--admin-primary-btn-text)] border-[var(--admin-primary-btn)]"
                        : "border-[#E2E8F0] text-[#64748B] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    Submit for Approval Workflow
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewAppMode("DIRECT_ISSUE")}
                    className={`py-1.5 px-2 text-xs font-bold rounded-lg border cursor-pointer ${
                      newAppMode === "DIRECT_ISSUE"
                        ? "bg-[var(--admin-primary-btn)] text-[var(--admin-primary-btn-text)] border-[var(--admin-primary-btn)]"
                        : "border-[#E2E8F0] text-[#64748B] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    Issue Directly
                  </button>
                </div>
              </div>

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
                  Certificate Type & Active Template <span className="text-red-500">*</span>
                </label>
                {activeCertificateTemplates.length === 0 ? (
                  <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-center justify-between gap-2">
                    <span>No active templates available. Inactive templates cannot be requested.</span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewAppModal(false);
                        setActiveTab("templates");
                        openCreateTemplateModal();
                      }}
                      className="px-2.5 py-1 rounded bg-white border border-amber-300 font-bold shrink-0 cursor-pointer hover:bg-amber-100"
                    >
                      + Create Template
                    </button>
                  </div>
                ) : (
                  <select
                    value={newAppTemplateId}
                    onChange={(e) => {
                      const selected = activeCertificateTemplates.find((t) => t.id === e.target.value);
                      setNewAppTemplateId(e.target.value);
                      if (selected) setNewAppCertType(selected.type);
                    }}
                    className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs bg-white text-[#1E293B] focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                  >
                    {activeCertificateTemplates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name || getCertificateTypeLabel(t.type)} — {getCertificateTypeLabel(t.type)} ({t.code})
                      </option>
                    ))}
                  </select>
                )}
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
                  onClick={() => {
                    setShowNewAppModal(false);
                    setModalError(null);
                  }}
                  className="px-4 py-2 rounded-lg border border-[#CBD5E1] text-xs font-bold text-[#64748B] hover:bg-[#F8FAFC] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={newAppSubmitting || activeCertificateTemplates.length === 0}
                  style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                  className="px-4 py-2 rounded-lg text-xs font-bold shadow-xs cursor-pointer hover:brightness-95 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {newAppSubmitting
                    ? "Submitting..."
                    : newAppMode === "DIRECT_ISSUE"
                    ? "Issue Certificate"
                    : "Submit Application"}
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
                  {(selectedAppForDetail as any).certificateTypeLabel || getCertificateTypeLabel(selectedAppForDetail.certificateType)}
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
              <div className="flex items-center gap-2 flex-wrap">
                {selectedAppForDetail.status === "Submitted" && (
                  <button
                    type="button"
                    disabled={isTransitioning}
                    onClick={() => handleTransition(selectedAppForDetail.id, "UNDER_VERIFICATION")}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-2xs cursor-pointer disabled:opacity-50"
                  >
                    Move to Under Review
                  </button>
                )}

                {(selectedAppForDetail.status === "Under Review" ||
                  selectedAppForDetail.status === "Submitted" ||
                  selectedAppForDetail.status === "Additional Info Required") && (
                  <>
                    <button
                      type="button"
                      disabled={isTransitioning || !selectedAppForDetail.eligibilityResult.canIssue}
                      onClick={() => handleTransition(selectedAppForDetail.id, "APPROVED")}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg shadow-2xs cursor-pointer disabled:opacity-50 ${
                        selectedAppForDetail.eligibilityResult.canIssue
                          ? "bg-teal-600 hover:bg-teal-700 text-white"
                          : "bg-slate-200 text-slate-500 cursor-not-allowed"
                      }`}
                    >
                      Approve Application
                    </button>

                    <button
                      type="button"
                      disabled={isTransitioning}
                      onClick={() => setShowRejectPrompt(true)}
                      className="px-3 py-1.5 border border-red-300 text-red-700 hover:bg-red-50 text-xs font-bold rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      Reject
                    </button>

                    <button
                      type="button"
                      disabled={isTransitioning}
                      onClick={() => setShowInfoPrompt(true)}
                      className="px-3 py-1.5 border border-amber-300 text-amber-800 hover:bg-amber-50 text-xs font-bold rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      Request Info
                    </button>
                  </>
                )}

                {selectedAppForDetail.status === "Approved" && (
                  <button
                    type="button"
                    disabled={isTransitioning}
                    onClick={() => handleGenerateCertificate(selectedAppForDetail)}
                    style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                    className="px-4 py-2 text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer hover:brightness-95 disabled:opacity-50"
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
        <div className="fixed inset-0 z-50 bg-[#0F172A]/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[96vh] overflow-y-auto border border-[#E2E8F0] shadow-2xl flex flex-col">
            {/* Modal Control Bar */}
            <div className="p-4 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F8FAFC]">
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
            <div className="p-8 sm:p-12 bg-slate-100 overflow-x-auto flex justify-center">
              <div
                id="printable-certificate-area"
                className="w-full max-w-[800px] bg-white border-8 border-double border-[#123B5A] p-10 sm:p-14 shadow-lg relative text-[#1E293B] space-y-8"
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
                    {selectedCertForPreview.institutionName}
                  </h1>
                  <p className="text-xs font-bold text-[#64748B]">
                    {selectedCertForPreview.affiliation} • {selectedCertForPreview.accreditation}
                  </p>
                  <p className="text-[11px] text-[#64748B] max-w-xl mx-auto">
                    {selectedCertForPreview.institutionAddress} | Email:{" "}
                    {selectedCertForPreview.institutionEmail} | Phone:{" "}
                    {selectedCertForPreview.institutionPhone}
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
                    {selectedCertForPreview.title}
                  </h2>
                </div>

                {/* Main Body Text */}
                <div className="text-center px-4 sm:px-8 py-4 space-y-6">
                  <p className="text-sm sm:text-base leading-loose font-serif text-[#1E293B]">
                    {selectedCertForPreview.bodyText}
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
                disabled={isTransitioning}
                onClick={async () => {
                  if (selectedAppForDetail) {
                    const ok = await handleTransition(selectedAppForDetail.id, "REJECTED", {
                      reason: rejectionReasonInput.trim(),
                    });
                    if (ok) {
                      setShowRejectPrompt(false);
                      setRejectionReasonInput("");
                    }
                  }
                }}
                className="px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold shadow-xs disabled:opacity-50"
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
                disabled={isTransitioning}
                onClick={async () => {
                  if (selectedAppForDetail) {
                    const ok = await handleTransition(selectedAppForDetail.id, "DOCUMENTS_REQUIRED", {
                      notes: infoNotesInput.trim(),
                    });
                    if (ok) {
                      setShowInfoPrompt(false);
                      setInfoNotesInput("");
                    }
                  }
                }}
                className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold shadow-xs disabled:opacity-50"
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
      {/* MODAL 9: CREATE / CONFIGURE TEMPLATE MODAL                                */}
      {/* ========================================================================= */}
      {templateModalMode && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-[#E2E8F0] shadow-xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
              <h3 className="text-sm font-bold text-[#1E293B]">
                {templateModalMode === "create"
                  ? "Create Certificate Template"
                  : `Configure Template: ${templateForm.name || getCertificateTypeLabel(templateForm.type)}`}
              </h3>
              <button
                type="button"
                onClick={() => setTemplateModalMode(null)}
                className="text-[#64748B] hover:text-[#1E293B] font-bold text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveTemplate} className="space-y-4">
              {templateFormError && (
                <div role="alert" className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-800">
                  {templateFormError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#1E293B] mb-1">
                    Template Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={templateForm.name}
                    onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })}
                    placeholder="e.g. Bonafide Certificate"
                    className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1E293B] mb-1">
                    Template Code / Prefix <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={templateForm.code}
                    onChange={(e) =>
                      setTemplateForm({ ...templateForm, code: e.target.value.toUpperCase() })
                    }
                    placeholder="e.g. BC"
                    className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs font-mono font-bold uppercase focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#1E293B] mb-1">
                    Certificate Type <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={templateForm.type}
                    onChange={(e) => {
                      const nextType = e.target.value;
                      const meta = getCertificateTypeDefaultMeta(nextType);
                      setTemplateForm((prev) => ({
                        ...prev,
                        type: nextType,
                        name: templateModalMode === "create" ? meta.label : prev.name,
                        code: templateModalMode === "create" ? meta.defaultCode : prev.code,
                        templateBody:
                          templateModalMode === "create" ? meta.defaultBody : prev.templateBody,
                      }));
                    }}
                    className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs bg-white focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                  >
                    {CANONICAL_CERTIFICATE_TYPES.map((item) => (
                      <option key={item.type} value={item.type}>
                        {item.label} ({item.type})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#1E293B] mb-1">
                    Validity (Months, optional)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={templateForm.validityMonths}
                    onChange={(e) =>
                      setTemplateForm({ ...templateForm, validityMonths: e.target.value })
                    }
                    placeholder="Leave blank for permanent"
                    className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1E293B] mb-1">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  value={templateForm.description}
                  onChange={(e) => setTemplateForm({ ...templateForm, description: e.target.value })}
                  placeholder="When and to whom this certificate is issued"
                  className="w-full h-9 px-3 border border-[#CBD5E1] rounded-lg text-xs focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#1E293B] mb-1">
                  Template Body Text <span className="text-red-500">*</span>
                  <span className="font-normal text-[#64748B] ml-1">
                    (Supports {"{{studentName}}"}, {"{{rollNumber}}"}, {"{{courseName}}"}, {"{{academicYear}}"})
                  </span>
                </label>
                <textarea
                  required
                  value={templateForm.templateBody}
                  onChange={(e) => setTemplateForm({ ...templateForm, templateBody: e.target.value })}
                  rows={4}
                  className="w-full p-2.5 border border-[#CBD5E1] rounded-lg text-xs font-serif leading-relaxed focus:outline-hidden focus:border-[var(--admin-primary-btn)]"
                />
              </div>

              <div className="space-y-2 pt-2 border-t border-[#E2E8F0]">
                <label className="flex items-center gap-2 text-xs text-[#1E293B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={templateForm.requiresApproval}
                    onChange={(e) =>
                      setTemplateForm({ ...templateForm, requiresApproval: e.target.checked })
                    }
                    className="rounded border-[#CBD5E1] text-[var(--admin-primary-btn)]"
                  />
                  Require administrative approval workflow before issuance
                </label>

                <label className="flex items-center gap-2 text-xs text-[#1E293B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={templateForm.isActive}
                    onChange={(e) =>
                      setTemplateForm({ ...templateForm, isActive: e.target.checked })
                    }
                    className="rounded border-[#CBD5E1] text-[var(--admin-primary-btn)]"
                  />
                  Active (available for student & admin certificate requests)
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setTemplateModalMode(null)}
                  className="px-3 py-1.5 border border-[#CBD5E1] rounded-lg text-xs font-bold text-[#64748B] hover:bg-[#F8FAFC]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingTemplate}
                  style={{ backgroundColor: "var(--admin-primary-btn)", color: "var(--admin-primary-btn-text)" }}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs cursor-pointer hover:brightness-95 disabled:opacity-60"
                >
                  {isSavingTemplate
                    ? "Saving..."
                    : templateModalMode === "create"
                    ? "Create Template"
                    : "Save Changes"}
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
