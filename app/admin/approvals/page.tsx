"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { PageHeader, Tabs, TabsList, TabsTrigger } from "@/components/shared";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableEmpty } from "@/components/ui/table";
import { Modal } from "@/components/ui/modal";
import { Input } from "@/components/ui/input";
import {
  CheckCircle,
  XCircle,
  Clock,
  User,
  ShieldCheck,
  Search,
  AlertCircle,
  AlertTriangle,
  Mail,
  RefreshCw,
} from "lucide-react";


export interface ImportedStudentApprovalRecord {
  id: string;
  institutionId: string;
  institutionName: string;
  importJobId: string;
  importBatchName: string;
  importFileType: string;
  rowNumber: number;
  operation: string;
  approvalStatus: "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | string;
  studentId: string | null;
  fullName: string;
  rollNumber: string;
  admissionNumber: string;
  email: string | null;
  phone: string | null;
  academicYearName: string | null;
  courseCode: string | null;
  departmentName: string | null;
  semester: number;
  section: string;
  batch: string | null;
  submittedAt: string | null;
  reviewedByUserId: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  accountProvisionStatus: string | null;
  hasLinkedAccount: boolean;
  linkedAccountActive: boolean;
  latestEmailJob: {
    id: string;
    purpose: string;
    status: string;
    attempts: number;
    maxAttempts: number;
    providerUsed: string | null;
    lastError: string | null;
    lastAttemptAt: string | null;
    sentAt: string | null;
  } | null;
  createdAt: string;
}

export default function ApprovalsPage() {
  const [activeTab, setActiveTab] = useState<
    "APPROVALS" | "PROFILE_CORRECTIONS" | "IMPORTED_STUDENTS"
  >("APPROVALS");

  // --- Bulk Imported Student Approvals State ---
  const [importedRecords, setImportedRecords] = useState<ImportedStudentApprovalRecord[]>([]);
  const [importedBatches, setImportedBatches] = useState<Array<{
    id: string;
    institutionId: string;
    institutionName: string;
    fileName: string;
    fileType: string;
    totalRows: number;
    stagedRows: number;
    submittedAt: string | null;
    approvalSummaryStatus: string;
    pendingCount: number;
    approvedCount: number;
    rejectedCount: number;
    createCount: number;
    updateCount: number;
  }>>([]);
  const [importedSummary, setImportedSummary] = useState({
    pending: 0,
    approved: 0,
    rejected: 0,
    pendingCreateCount: 0,
    pendingUpdateCount: 0,
    emailPendingCount: 0,
    emailSentCount: 0,
    emailFailedCount: 0,
  });
  const [loadingImported, setLoadingImported] = useState(true);
  const [importedStatusFilter, setImportedStatusFilter] = useState<"ALL" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED">("PENDING_APPROVAL");
  const [importedOperationFilter, setImportedOperationFilter] = useState<"ALL" | "CREATE" | "UPDATE">("ALL");
  const [selectedImportJobId, setSelectedImportJobId] = useState<string>("");
  const [importedSearch, setImportedSearch] = useState("");
  const [selectedImportIds, setSelectedImportIds] = useState<string[]>([]);
  const [processingBulkImport, setProcessingBulkImport] = useState(false);
  const [retryingEmails, setRetryingEmails] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [bulkRejectModal, setBulkRejectModal] = useState<{
    isOpen: boolean;
    recordIds: string[];
    reason: string;
  }>({
    isOpen: false,
    recordIds: [],
    reason: "",
  });
  const [bulkApproveConfirmModal, setBulkApproveConfirmModal] = useState<{
    isOpen: boolean;
    recordIds: string[];
  }>({
    isOpen: false,
    recordIds: [],
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      const tabParam = new URLSearchParams(window.location.search).get("tab");
      if (
        tabParam === "IMPORTED_STUDENTS" ||
        tabParam === "APPROVALS" ||
        tabParam === "PROFILE_CORRECTIONS"
      ) {
        setActiveTab(tabParam);
      }
    }
  }, []);

  // --- Administrative Approvals State ---
  const [requests, setRequests] = useState<any[]>([]);
  const [loadingApprovals, setLoadingApprovals] = useState(true);
  const [approvalsError, setApprovalsError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [profileStatusFilter, setProfileStatusFilter] = useState("ALL");
  const [profileCorrectionModal, setProfileCorrectionModal] = useState<{
    isOpen: boolean;
    request: any | null;
    remarks: string;
    submitting: boolean;
    error?: string | null;
  }>({
    isOpen: false,
    request: null,
    remarks: "",
    submitting: false,
    error: null,
  });
  const [decisionModal, setDecisionModal] = useState<{
    isOpen: boolean;
    id: string;
    status: "APPROVED" | "REJECTED";
    remarks: string;
    submitting?: boolean;
    error?: string | null;
  }>({
    isOpen: false,
    id: "",
    status: "APPROVED",
    remarks: "",
    submitting: false,
    error: null,
  });
  const [selectedRequestDetail, setSelectedRequestDetail] = useState<any | null>(null);
  const requestsAbortRef = useRef<AbortController | null>(null);
  const importedAbortRef = useRef<AbortController | null>(null);


  // Fetch approvals
  const fetchRequests = useCallback(async () => {
    requestsAbortRef.current?.abort();
    const controller = new AbortController();
    requestsAbortRef.current = controller;
    try {
      setLoadingApprovals(true);
      setApprovalsError(null);
      const res = await fetch("/api/admin/approvals", {
        credentials: "include",
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !Array.isArray(json.data)) {
        throw new Error(json?.error || `Failed to load approval requests (HTTP ${res.status}).`);
      }
      setRequests(json.data);
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      console.warn("Failed to load approval requests:", err);
      setApprovalsError(err?.message || "Unable to load approval requests.");
    } finally {
      if (!controller.signal.aborted) {
        setLoadingApprovals(false);
      }
    }
  }, []);

  const fetchImportedApprovals = useCallback(async () => {
    importedAbortRef.current?.abort();
    const controller = new AbortController();
    importedAbortRef.current = controller;
    try {
      setLoadingImported(true);
      const params = new URLSearchParams();
      if (importedStatusFilter) params.append("status", importedStatusFilter);
      if (importedOperationFilter !== "ALL") params.append("operation", importedOperationFilter);
      if (selectedImportJobId) params.append("importJobId", selectedImportJobId);
      if (importedSearch.trim()) params.append("q", importedSearch.trim());
      const res = await fetch(`/api/admin/approvals/imported-students?${params.toString()}`, {
        credentials: "include",
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json?.data) {
        throw new Error(json?.error || `Failed to load imported student approvals (HTTP ${res.status}).`);
      }
      setImportedRecords(json.data.records || []);
      setImportedBatches(json.data.batches || []);
      if (json.data.summary) setImportedSummary((prev) => ({ ...prev, ...json.data.summary }));
      setSelectedImportIds([]);
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      console.warn("Failed to load imported student approvals:", err);
      setImportFeedback({
        type: "error",
        message: err?.message || "Unable to load imported student approval queue.",
      });
    } finally {
      if (!controller.signal.aborted) {
        setLoadingImported(false);
      }
    }
  }, [importedStatusFilter, importedOperationFilter, selectedImportJobId, importedSearch]);

  useEffect(() => {
    fetchRequests();
    return () => {
      requestsAbortRef.current?.abort();
    };
  }, [fetchRequests]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchImportedApprovals();
    }, importedSearch.trim() ? 250 : 0);
    return () => {
      clearTimeout(timer);
      importedAbortRef.current?.abort();
    };
  }, [fetchImportedApprovals, importedSearch]);

  const handleBulkStudentDecision = async (
    decision: "APPROVE" | "REJECT",
    recordIds: string[],
    rejectionReason?: string
  ) => {
    if (recordIds.length === 0) return;
    setProcessingBulkImport(true);
    setImportFeedback(null);
    try {
      const res = await fetch("/api/admin/approvals/imported-students", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          decision === "APPROVE"
            ? { action: "APPROVE", recordIds }
            : { action: "REJECT", recordIds, rejectionReason: rejectionReason || "" }
        ),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setImportFeedback({ type: "error", message: json.error || "Bulk student decision failed." });
        return;
      }
      const d = json.data;
      const emailNote = d.emailDispatch?.attempted
        ? ` Emails: ${d.emailDispatch.sent} sent, ${d.emailDispatch.failed} failed/queued for retry.`
        : "";
      setImportFeedback({
        type: d.failedCount > 0 && d.approvedCount === 0 && d.rejectedCount === 0 ? "error" : "success",
        message:
          decision === "APPROVE"
            ? `Approved ${d.approvedCount} student(s) (skipped: ${d.skippedCount}, failed: ${d.failedCount}).${emailNote}`
            : `Rejected ${d.rejectedCount} student(s) (skipped: ${d.skippedCount}, failed: ${d.failedCount}).${emailNote}`,
      });
      setBulkRejectModal({ isOpen: false, recordIds: [], reason: "" });
      setBulkApproveConfirmModal({ isOpen: false, recordIds: [] });
      await fetchImportedApprovals();
    } catch (err: any) {
      setImportFeedback({ type: "error", message: err?.message || "Approval action failed." });
    } finally {
      setProcessingBulkImport(false);
    }
  };

  const handleRetryOutboxEmails = async (outboxJobIds?: string[]) => {
    setRetryingEmails(true);
    setImportFeedback(null);
    try {
      const res = await fetch("/api/admin/approvals/imported-students", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "RETRY_EMAILS", ...(outboxJobIds ? { outboxJobIds } : {}) }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setImportFeedback({ type: "error", message: json.error || "Email retry failed." });
        return;
      }
      const d = json.data;
      setImportFeedback({
        type: d.failed > 0 && d.sent === 0 ? "error" : "success",
        message: `Email retry finished: ${d.attempted} attempted, ${d.sent} sent, ${d.failed} failed.`,
      });
      await fetchImportedApprovals();
    } catch (err: any) {
      setImportFeedback({ type: "error", message: err?.message || "Email retry failed." });
    } finally {
      setRetryingEmails(false);
    }
  };


  // Handle approval decision
  const handleDecision = async (
    id: string,
    status: "APPROVED" | "REJECTED",
    remarks?: string,
    options?: { suppressAlert?: boolean },
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await fetch("/api/admin/approvals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id, status, adminRemarks: remarks }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setDecisionModal({ isOpen: false, id: "", status: "APPROVED", remarks: "", submitting: false, error: null });
        setProfileCorrectionModal({
          isOpen: false,
          request: null,
          remarks: "",
          submitting: false,
          error: null,
        });
        fetchRequests();
        return { ok: true };
      }
      const errorMsg = data?.error || "Decision processing failed.";
      if (!options?.suppressAlert) {
        setDecisionModal((prev) => ({ ...prev, submitting: false, error: errorMsg }));
      }
      return { ok: false, error: errorMsg };
    } catch (err: any) {
      const errorMsg = err?.message || "Decision processing failed.";
      if (!options?.suppressAlert) {
        setDecisionModal((prev) => ({ ...prev, submitting: false, error: errorMsg }));
      }
      return { ok: false, error: errorMsg };
    }
  };

  const handleProfileCorrectionDecision = async (status: "APPROVED" | "REJECTED") => {
    if (!profileCorrectionModal.request || profileCorrectionModal.submitting) return;
    setProfileCorrectionModal((prev) => ({ ...prev, submitting: true, error: null }));
    try {
      const result = await handleDecision(
        profileCorrectionModal.request.id,
        status,
        profileCorrectionModal.remarks.trim() || undefined,
        { suppressAlert: true },
      );
      if (!result.ok) {
        setProfileCorrectionModal((prev) => ({
          ...prev,
          submitting: false,
          error: result.error || "Decision processing failed.",
        }));
      }
    } catch (err: any) {
      setProfileCorrectionModal((prev) => ({
        ...prev,
        submitting: false,
        error: err?.message || "Decision processing failed.",
      }));
    }
  };


  const filteredRequests = requests.filter(
    (r) => statusFilter === "ALL" || r.status === statusFilter
  );

  const profileCorrectionRequests = requests.filter(
    (r) => r.requestType === "PROFILE_CORRECTION"
  );
  const filteredProfileCorrections = profileCorrectionRequests.filter(
    (r) => profileStatusFilter === "ALL" || r.status === profileStatusFilter
  );
  const pendingProfileCorrectionCount = profileCorrectionRequests.filter(
    (r) => r.status === "PENDING"
  ).length;

  const pendingApprovalCount = requests.filter((r) => r.status === "PENDING").length;
  const approvedApprovalCount = requests.filter((r) => r.status === "APPROVED").length;
  const rejectedApprovalCount = requests.filter((r) => r.status === "REJECTED").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Approvals"
        subtitle="Adjudicate official campus leave requests, student profile corrections, and bulk-imported students."
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              fetchRequests();
              fetchImportedApprovals();
            }}
            disabled={loadingApprovals || loadingImported}
            className="rounded-[6px] flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingApprovals || loadingImported ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        }
      />

      {approvalsError && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[6px] border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{approvalsError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={fetchRequests} className="rounded-[6px] shrink-0">
            Retry
          </Button>
        </div>
      )}

      {/* Section Navigation Tabs */}
      <Tabs
        value={activeTab}
        onValueChange={(val) =>
          setActiveTab(val as "APPROVALS" | "PROFILE_CORRECTIONS" | "IMPORTED_STUDENTS")
        }
        className="w-full"
      >
        <TabsList>
          <TabsTrigger
            value="APPROVALS"
            icon={<ShieldCheck />}
            count={pendingApprovalCount > 0 ? pendingApprovalCount : undefined}
            countLabel={pendingApprovalCount > 0 ? "pending" : undefined}
          >
            Administrative Approvals
          </TabsTrigger>
          <TabsTrigger
            value="PROFILE_CORRECTIONS"
            icon={<User />}
            count={pendingProfileCorrectionCount > 0 ? pendingProfileCorrectionCount : undefined}
            countLabel={pendingProfileCorrectionCount > 0 ? "pending" : undefined}
          >
            Student Profile Corrections
          </TabsTrigger>
          <TabsTrigger
            value="IMPORTED_STUDENTS"
            icon={<ShieldCheck />}
            count={importedSummary.pending > 0 ? importedSummary.pending : undefined}
            countLabel={importedSummary.pending > 0 ? "pending" : undefined}
          >
            Bulk Imported Students
          </TabsTrigger>
        </TabsList>
      </Tabs>


      {/* =========================================================================
          TAB 2: ADMINISTRATIVE APPROVALS (LEAVE, ELECTIVES, CORRECTIONS)
      ========================================================================= */}
      {activeTab === "APPROVALS" && (
        <div className="space-y-6">
          {/* Interactive Approvals KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <InteractiveSummaryCard
              label="Total Requests"
              value={loadingApprovals ? "—" : requests.length}
              description="Show all approval records"
              icon={<ShieldCheck className="h-5 w-5" />}
              accent="navy"
              selected={statusFilter === "ALL"}
              onClick={() => setStatusFilter("ALL")}
              ariaLabel="Show all approval requests"
              className="rounded-[6px]"
            />
            <InteractiveSummaryCard
              label="Pending Decisions"
              value={loadingApprovals ? "—" : pendingApprovalCount}
              description="Awaiting adjudication"
              icon={<Clock className="h-5 w-5" />}
              accent="amber"
              selected={statusFilter === "PENDING"}
              onClick={() =>
                setStatusFilter((prev) => (prev === "PENDING" ? "ALL" : "PENDING"))
              }
              ariaLabel="Filter approval queue to pending requests"
              className="rounded-[6px]"
            />
            <InteractiveSummaryCard
              label="Approved Requests"
              value={loadingApprovals ? "—" : approvedApprovalCount}
              description="Clearance granted"
              icon={<CheckCircle className="h-5 w-5" />}
              accent="green"
              selected={statusFilter === "APPROVED"}
              onClick={() =>
                setStatusFilter((prev) => (prev === "APPROVED" ? "ALL" : "APPROVED"))
              }
              ariaLabel="Filter approval queue to approved requests"
              className="rounded-[6px]"
            />
            <InteractiveSummaryCard
              label="Rejected Requests"
              value={loadingApprovals ? "—" : rejectedApprovalCount}
              description="Adjudicated &amp; declined"
              icon={<XCircle className="h-5 w-5" />}
              accent="red"
              selected={statusFilter === "REJECTED"}
              onClick={() =>
                setStatusFilter((prev) => (prev === "REJECTED" ? "ALL" : "REJECTED"))
              }
              ariaLabel="Filter approval queue to rejected requests"
              className="rounded-[6px]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-[#E2E8F0] bg-white p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-[#64748B] mr-1">Status Filter:</span>
              {["ALL", "PENDING", "APPROVED", "REJECTED"].map((st) => {
                const count =
                  st === "ALL"
                    ? requests.length
                    : requests.filter((r) => r.status === st).length;
                return (
                  <button
                    key={st}
                    type="button"
                    data-button-style="preserve"
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-[6px] transition cursor-pointer ${
                      statusFilter === st
                        ? "bg-[#123B5A] text-white"
                        : "bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
                    }`}
                  >
                    {st} ({count})
                  </button>
                );
              })}
            </div>
            {statusFilter !== "ALL" && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setStatusFilter("ALL")}
                className="rounded-[6px] text-xs"
              >
                Clear Filter
              </Button>
            )}
          </div>

          <Card className="rounded-[6px] border-[#E2E8F0]">
            <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                Approval Queue ({filteredRequests.length})
              </CardTitle>
              <span className="text-xs text-[#64748B]">
                Showing {filteredRequests.length} of {requests.length} request(s)
              </span>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#F8FAFC]">
                    <TableHead className="text-xs font-bold text-[#1E293B]">Applicant</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Request Type</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Details / Subject</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Submitted Date</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Status</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingApprovals ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-sm text-[#64748B]">
                        Loading requests from database...
                      </TableCell>
                    </TableRow>
                  ) : filteredRequests.length === 0 ? (
                    <TableEmpty colSpan={6} message="No pending or historical requests found in the approval queue." />
                  ) : (
                    filteredRequests.map((req) => (
                      <TableRow
                        key={req.id}
                        tabIndex={0}
                        onClick={() => {
                          if (req.requestType === "PROFILE_CORRECTION") {
                            setProfileCorrectionModal({
                              isOpen: true,
                              request: req,
                              remarks: req.adminRemarks || "",
                              submitting: false,
                              error: null,
                            });
                          } else {
                            setSelectedRequestDetail(req);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            if (req.requestType === "PROFILE_CORRECTION") {
                              setProfileCorrectionModal({
                                isOpen: true,
                                request: req,
                                remarks: req.adminRemarks || "",
                                submitting: false,
                                error: null,
                              });
                            } else {
                              setSelectedRequestDetail(req);
                            }
                          }
                        }}
                        className="cursor-pointer hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:bg-[#F1F5F9]"
                      >
                        <TableCell className="text-xs font-semibold text-[#1E293B]">
                          <div className="flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-[#F5A000]" />
                            <span>{req.user?.fullName || req.user?.name || req.user?.email}</span>
                          </div>
                          <span className="text-[10px] text-[#64748B] block uppercase">{req.user?.role}</span>
                        </TableCell>
                        <TableCell>
                          <Badge variant="navy">{req.requestType}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-[#64748B] max-w-xs">
                          <span className="font-semibold text-[#1E293B] block">{req.description || req.title}</span>
                          {req.adminRemarks && (
                            <span className="text-[11px] text-[#14B8A6] block mt-0.5">
                              Remarks: {req.adminRemarks}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-[#64748B]">
                          {new Date(req.createdAt).toLocaleString()}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              req.status === "APPROVED"
                                ? "success"
                                : req.status === "REJECTED"
                                ? "destructive"
                                : "warning"
                            }
                          >
                            {req.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          {req.status === "PENDING" ? (
                            <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                              <Button
                                variant="primary"
                                size="sm"
                                className="text-xs"
                                onClick={() =>
                                  setDecisionModal({
                                    isOpen: true,
                                    id: req.id,
                                    status: "APPROVED",
                                    remarks: "Approved by administration as per policy.",
                                  })
                                }
                              >
                                Approve
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="text-xs text-[#DC2626] border-[#DC2626]/30"
                                onClick={() =>
                                  setDecisionModal({
                                    isOpen: true,
                                    id: req.id,
                                    status: "REJECTED",
                                    remarks: "Documentation incomplete / criteria not met.",
                                  })
                                }
                              >
                                Reject
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-[#94A3B8]">Reviewed</span>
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

      {/* =========================================================================
          TAB: STUDENT PROFILE CORRECTION REQUESTS
      ========================================================================= */}
      {activeTab === "PROFILE_CORRECTIONS" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <InteractiveSummaryCard
              label="Total Profile Requests"
              value={loadingApprovals ? "—" : profileCorrectionRequests.length}
              description="All submitted profile updates"
              icon={<ShieldCheck className="h-5 w-5" />}
              accent="navy"
              selected={profileStatusFilter === "ALL"}
              onClick={() => setProfileStatusFilter("ALL")}
              ariaLabel="Show all student profile correction requests"
              className="rounded-[6px]"
            />
            <InteractiveSummaryCard
              label="Pending Review"
              value={loadingApprovals ? "—" : profileCorrectionRequests.filter((r) => r.status === "PENDING").length}
              description="Awaiting side-by-side comparison"
              icon={<Clock className="h-5 w-5" />}
              accent="amber"
              selected={profileStatusFilter === "PENDING"}
              onClick={() => setProfileStatusFilter((prev) => (prev === "PENDING" ? "ALL" : "PENDING"))}
              ariaLabel="Filter profile corrections to pending requests"
              className="rounded-[6px]"
            />
            <InteractiveSummaryCard
              label="Approved Corrections"
              value={loadingApprovals ? "—" : profileCorrectionRequests.filter((r) => r.status === "APPROVED").length}
              description="Applied to student profile"
              icon={<CheckCircle className="h-5 w-5" />}
              accent="green"
              selected={profileStatusFilter === "APPROVED"}
              onClick={() => setProfileStatusFilter((prev) => (prev === "APPROVED" ? "ALL" : "APPROVED"))}
              ariaLabel="Filter profile corrections to approved requests"
              className="rounded-[6px]"
            />
            <InteractiveSummaryCard
              label="Rejected Requests"
              value={loadingApprovals ? "—" : profileCorrectionRequests.filter((r) => r.status === "REJECTED").length}
              description="Declined correction entries"
              icon={<XCircle className="h-5 w-5" />}
              accent="red"
              selected={profileStatusFilter === "REJECTED"}
              onClick={() => setProfileStatusFilter((prev) => (prev === "REJECTED" ? "ALL" : "REJECTED"))}
              ariaLabel="Filter profile corrections to rejected requests"
              className="rounded-[6px]"
            />
          </div>
          <Card className="rounded-[6px] border-[#E2E8F0] shadow-xs">
            <CardHeader className="border-b border-[#F1F5F9] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base font-bold text-[#123B5A]">
                  Student Profile Correction Requests
                </CardTitle>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Compare current student/guardian records with requested corrections before approving.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {["ALL", "PENDING", "APPROVED", "REJECTED"].map((statusKey) => (
                  <Button
                    key={statusKey}
                    size="xs"
                    variant={profileStatusFilter === statusKey ? "primary" : "outline"}
                    onClick={() => setProfileStatusFilter(statusKey)}
                  >
                    {statusKey}
                  </Button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Requested Changes</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Submitted</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingApprovals ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-xs text-[#64748B]">
                        Loading profile correction requests...
                      </TableCell>
                    </TableRow>
                  ) : filteredProfileCorrections.length === 0 ? (
                    <TableEmpty
                      colSpan={6}
                      message="No student profile correction requests match the selected status filter."
                    />
                  ) : (
                    filteredProfileCorrections.map((req: any) => {
                      const summary = req.profileCorrectionSummary;
                      const changes = Array.isArray(summary?.changes) ? summary.changes : [];
                      return (
                        <TableRow key={req.id}>
                          <TableCell>
                            <p className="text-xs font-bold text-[#1E293B]">
                              {req.studentProfile?.fullName || req.user?.fullName || "Student"}
                            </p>
                            <p className="text-[11px] text-[#64748B]">
                              {req.studentProfile?.rollNumber || "—"}
                              {req.studentProfile?.admissionNumber
                                ? ` • ${req.studentProfile.admissionNumber}`
                                : ""}
                            </p>
                          </TableCell>
                          <TableCell>
                            <p className="text-xs font-semibold text-[#123B5A]">
                              {changes.length} field{changes.length === 1 ? "" : "s"}
                            </p>
                            <p className="text-[11px] text-[#64748B] truncate max-w-[240px]">
                              {changes.map((c: any) => c.label).join(", ") || "Profile Update"}
                            </p>
                          </TableCell>
                          <TableCell>
                            <p className="text-xs text-[#334155] truncate max-w-[220px]">
                              {summary?.reason || "—"}
                            </p>
                          </TableCell>
                          <TableCell className="text-xs text-[#64748B]">
                            {new Date(req.createdAt).toLocaleDateString("en-IN")}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                req.status === "APPROVED"
                                  ? "success"
                                  : req.status === "REJECTED"
                                    ? "error"
                                    : "warning"
                              }
                            >
                              {req.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              size="xs"
                              variant={req.status === "PENDING" ? "primary" : "outline"}
                              onClick={() =>
                                setProfileCorrectionModal({
                                  isOpen: true,
                                  request: req,
                                  remarks: req.adminRemarks || "",
                                  submitting: false,
                                  error: null,
                                })
                              }
                            >
                              {req.status === "PENDING" ? "Review & Compare" : "View Details"}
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
        </div>
      )}

      {/* =========================================================================
          TAB 3: BULK STUDENT IMPORT APPROVALS & EMAIL OUTBOX
      ========================================================================= */}
      {activeTab === "IMPORTED_STUDENTS" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <InteractiveSummaryCard
              label="Awaiting Approval"
              value={loadingImported ? "—" : importedSummary.pending}
              description="Submitted import rows"
              icon={<Clock className="h-5 w-5" />}
              accent="amber"
              selected={importedStatusFilter === "PENDING_APPROVAL"}
              onClick={() =>
                setImportedStatusFilter((prev) =>
                  prev === "PENDING_APPROVAL" ? "ALL" : "PENDING_APPROVAL"
                )
              }
              ariaLabel="Filter imported students to pending approval"
              className="rounded-[6px]"
            />
            <InteractiveSummaryCard
              label="Approved Students"
              value={loadingImported ? "—" : importedSummary.approved}
              description="Profiles & logins linked"
              icon={<CheckCircle className="h-5 w-5" />}
              accent="green"
              selected={importedStatusFilter === "APPROVED"}
              onClick={() =>
                setImportedStatusFilter((prev) => (prev === "APPROVED" ? "ALL" : "APPROVED"))
              }
              ariaLabel="Filter imported students to approved records"
              className="rounded-[6px]"
            />
            <InteractiveSummaryCard
              label="Rejected Records"
              value={loadingImported ? "—" : importedSummary.rejected}
              description="Declined import entries"
              icon={<XCircle className="h-5 w-5" />}
              accent="red"
              selected={importedStatusFilter === "REJECTED"}
              onClick={() =>
                setImportedStatusFilter((prev) => (prev === "REJECTED" ? "ALL" : "REJECTED"))
              }
              ariaLabel="Filter imported students to rejected records"
              className="rounded-[6px]"
            />
            <InteractiveSummaryCard
              label="Email Outbox Sent"
              value={loadingImported ? "—" : importedSummary.emailSentCount}
              description={`Pending: ${importedSummary.emailPendingCount} • Failed: ${importedSummary.emailFailedCount}`}
              icon={<Mail className="h-5 w-5" />}
              accent="navy"
              selected={importedStatusFilter === "APPROVED"}
              onClick={() =>
                setImportedStatusFilter((prev) => (prev === "APPROVED" ? "ALL" : "APPROVED"))
              }
              ariaLabel="Filter imported students to approved records with outbox email delivery"
              className="rounded-[6px]"
            />
          </div>

          {importFeedback && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                importFeedback.type === "error"
                  ? "bg-red-50 border-red-200 text-red-800"
                  : "bg-emerald-50 border-emerald-200 text-emerald-800"
              }`}
              role="status"
            >
              {importFeedback.type === "error" ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{importFeedback.message}</span>
            </div>
          )}

          {importedBatches.length > 0 && (
            <Card className="border-[#E2E8F0]">
              <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-2">
                <CardTitle className="text-sm font-bold text-[#1E293B]">
                  Submitted Import Batches ({importedBatches.length})
                </CardTitle>
                {selectedImportJobId && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedImportJobId("")}
                  >
                    Show All Batches
                  </Button>
                )}
              </CardHeader>
              <CardContent className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {importedBatches.slice(0, 6).map((batch) => {
                  const isActiveBatch = selectedImportJobId === batch.id;
                  return (
                    <button
                      data-button-style="preserve"
                      key={batch.id}
                      type="button"
                      onClick={() => setSelectedImportJobId(isActiveBatch ? "" : batch.id)}
                      className={`text-left p-3 rounded-lg border transition cursor-pointer ${
                        isActiveBatch
                          ? "border-[#123B5A] bg-[#123B5A]/5 ring-1 ring-[#123B5A]"
                          : "border-[#E2E8F0] bg-[#F8FAFC] hover:bg-white"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-xs text-[#0F2942] truncate" title={batch.fileName}>
                          {batch.fileName}
                        </div>
                        <Badge variant={batch.pendingCount > 0 ? "warning" : "success"}>
                          {batch.approvalSummaryStatus}
                        </Badge>
                      </div>
                      <div className="text-[11px] text-[#475569] mt-1">
                        {batch.institutionName} &bull;{" "}
                        {batch.submittedAt
                          ? `Submitted ${new Date(batch.submittedAt).toLocaleString()}`
                          : "Submitted"}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 mt-2 text-[10px] font-semibold">
                        <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          {batch.createCount} New
                        </span>
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                          {batch.updateCount} Updates
                        </span>
                        <span className="text-[#64748B] ml-auto">
                          Pending: {batch.pendingCount} &bull; Approved: {batch.approvedCount}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </CardContent>
            </Card>
          )}

          <Card className="rounded-[6px] border-[#E2E8F0] p-4">
            <div className="flex flex-col lg:flex-row gap-3 justify-between items-start lg:items-center">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(["PENDING_APPROVAL", "APPROVED", "REJECTED", "ALL"] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      data-button-style="preserve"
                      onClick={() => setImportedStatusFilter(st)}
                      className={`px-3 py-1.5 text-xs font-bold rounded-[6px] transition cursor-pointer ${
                        importedStatusFilter === st
                          ? "bg-[#123B5A] text-white"
                          : "bg-[#F1F5F9] text-[#64748B] hover:bg-[#E2E8F0]"
                      }`}
                    >
                      {st === "PENDING_APPROVAL" ? "Awaiting Approval" : st}
                    </button>
                  ))}
                </div>
                <div className="h-5 w-px bg-[#E2E8F0] hidden sm:block" />
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "ALL", label: "All Operations" },
                      { id: "CREATE", label: `New Registrations (${importedSummary.pendingCreateCount})` },
                      { id: "UPDATE", label: `Profile Updates (${importedSummary.pendingUpdateCount})` },
                    ] as const
                  ).map((op) => (
                    <button
                      key={op.id}
                      type="button"
                      data-button-style="preserve"
                      onClick={() => setImportedOperationFilter(op.id)}
                      className={`px-3 py-1.5 text-xs font-bold rounded-[6px] transition cursor-pointer ${
                        importedOperationFilter === op.id
                          ? "bg-[#0F2942] text-white"
                          : "bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9]"
                      }`}
                    >
                      {op.label}
                    </button>
                  ))}
                </div>
                {(importedStatusFilter !== "PENDING_APPROVAL" || importedOperationFilter !== "ALL" || importedSearch.trim() !== "") && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-[6px] text-xs"
                    onClick={() => {
                      setImportedStatusFilter("PENDING_APPROVAL");
                      setImportedOperationFilter("ALL");
                      setImportedSearch("");
                      setSelectedImportJobId("");
                    }}
                  >
                    Reset Filters
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
                <div className="relative flex-1 sm:w-64">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[#64748B]" />
                  <Input
                    value={importedSearch}
                    onChange={(e) => setImportedSearch(e.target.value)}
                    placeholder="Search name, roll no, email..."
                    className="pl-8 text-xs h-8"
                  />
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={fetchImportedApprovals}
                  disabled={loadingImported}
                >
                  <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loadingImported ? "animate-spin" : ""}`} />
                  Refresh
                </Button>
                {(importedSummary.emailFailedCount > 0 || importedSummary.emailPendingCount > 0) && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={retryingEmails}
                    onClick={() => handleRetryOutboxEmails()}
                  >
                    <Mail className="w-3.5 h-3.5 mr-1" />
                    {retryingEmails ? "Retrying Emails..." : "Retry Failed Emails"}
                  </Button>
                )}
              </div>
            </div>

            {selectedImportIds.length > 0 && (
              <div className="mt-3 pt-3 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#123B5A]">
                  {selectedImportIds.length} imported student record(s) selected
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={processingBulkImport}
                    onClick={() =>
                      setBulkApproveConfirmModal({
                        isOpen: true,
                        recordIds: selectedImportIds,
                      })
                    }
                  >
                    {processingBulkImport ? "Processing..." : `Approve Selected (${selectedImportIds.length})`}
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={processingBulkImport}
                    onClick={() =>
                      setBulkRejectModal({
                        isOpen: true,
                        recordIds: selectedImportIds,
                        reason: "",
                      })
                    }
                  >
                    Reject Selected ({selectedImportIds.length})
                  </Button>
                </div>
              </div>
            )}
          </Card>

          <Card className="border-[#E2E8F0]">
            <CardHeader className="p-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                Bulk Imported Student Approvals ({importedRecords.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-[#F8FAFC]">
                      <TableHead className="w-10">
                        <input
                          type="checkbox"
                          aria-label="Select all pending imported students"
                          checked={
                            importedRecords.some((r) => r.approvalStatus === "PENDING_APPROVAL") &&
                            importedRecords
                              .filter((r) => r.approvalStatus === "PENDING_APPROVAL")
                              .every((r) => selectedImportIds.includes(r.id))
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedImportIds(
                                importedRecords
                                  .filter((r) => r.approvalStatus === "PENDING_APPROVAL")
                                  .map((r) => r.id)
                              );
                            } else {
                              setSelectedImportIds([]);
                            }
                          }}
                        />
                      </TableHead>
                      <TableHead className="text-xs font-bold text-[#1E293B]">Student Details</TableHead>
                      <TableHead className="text-xs font-bold text-[#1E293B]">Import Batch &amp; Institution</TableHead>
                      <TableHead className="text-xs font-bold text-[#1E293B]">Academic Year &amp; Course</TableHead>
                      <TableHead className="text-xs font-bold text-[#1E293B]">Approval &amp; Audit</TableHead>
                      <TableHead className="text-xs font-bold text-[#1E293B]">Email Delivery</TableHead>
                      <TableHead className="text-xs font-bold text-[#1E293B] text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loadingImported ? (
                      <TableRow>
                        <TableCell colSpan={7} className="text-center py-8 text-sm text-[#64748B]">
                          Loading imported students queue...
                        </TableCell>
                      </TableRow>
                    ) : importedRecords.length === 0 ? (
                      <TableEmpty
                        colSpan={7}
                        message="No imported student records match the current filter."
                      />
                    ) : (
                      importedRecords.map((rec) => {
                        const isPending = rec.approvalStatus === "PENDING_APPROVAL";
                        const checked = selectedImportIds.includes(rec.id);
                        return (
                          <TableRow key={rec.id} className="hover:bg-[#F8FAFC]">
                            <TableCell>
                              {isPending && (
                                <input
                                  type="checkbox"
                                  aria-label={`Select ${rec.fullName} (${rec.rollNumber})`}
                                  checked={checked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedImportIds((prev) =>
                                        prev.includes(rec.id) ? prev : [...prev, rec.id]
                                      );
                                    } else {
                                      setSelectedImportIds((prev) => prev.filter((id) => id !== rec.id));
                                    }
                                  }}
                                />
                              )}
                            </TableCell>
                            <TableCell className="text-xs">
                              <div className="font-semibold text-[#0F2942]">{rec.fullName}</div>
                              <div className="text-[11px] text-[#475569]">
                                Roll: {rec.rollNumber} &bull; Adm: {rec.admissionNumber}
                              </div>
                              <div className="text-[11px] text-[#64748B]">
                                {rec.email || "No email provided"} {rec.batch ? `• Batch ${rec.batch}` : ""}
                              </div>
                            </TableCell>
                            <TableCell className="text-xs">
                              <div className="font-medium text-[#1E293B]">{rec.importBatchName}</div>
                              <div className="text-[11px] text-[#64748B]">
                                {rec.institutionName} &bull; Row #{rec.rowNumber}
                              </div>
                              {rec.submittedAt && (
                                <div className="text-[10px] text-[#64748B]">
                                  Submitted: {new Date(rec.submittedAt).toLocaleString()}
                                </div>
                              )}
                              <Badge
                                variant={rec.operation === "UPDATE" ? "warning" : "success"}
                                className="mt-1"
                              >
                                {rec.operation === "UPDATE" ? "Profile Update" : "New Student"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs">
                              <div className="font-medium text-[#1E293B]">
                                {rec.academicYearName || "Unassigned Year"}
                              </div>
                              <div className="text-[11px] text-[#475569]">
                                {rec.courseCode || "No Course"} {rec.departmentName ? `• ${rec.departmentName}` : ""}
                              </div>
                              <div className="text-[11px] text-[#64748B]">
                                Sem {rec.semester} &bull; Sec {rec.section}
                              </div>
                            </TableCell>
                            <TableCell className="text-xs">
                              <Badge
                                variant={
                                  rec.approvalStatus === "APPROVED"
                                    ? "success"
                                    : rec.approvalStatus === "REJECTED"
                                      ? "destructive"
                                      : "warning"
                                }
                              >
                                {rec.approvalStatus}
                              </Badge>
                              {rec.accountProvisionStatus && (
                                <div className="text-[10px] text-[#475569] mt-1">
                                  Account: {rec.accountProvisionStatus}
                                </div>
                              )}
                              {rec.reviewedByName && (
                                <div className="text-[10px] text-[#64748B] mt-0.5">
                                  By {rec.reviewedByName}{" "}
                                  {rec.reviewedAt ? `on ${new Date(rec.reviewedAt).toLocaleString()}` : ""}
                                </div>
                              )}
                              {rec.rejectionReason && (
                                <div className="text-[10px] text-red-700 mt-0.5">
                                  Reason: {rec.rejectionReason}
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="text-xs">
                              {rec.latestEmailJob ? (
                                <div className="space-y-0.5">
                                  <Badge
                                    variant={
                                      rec.latestEmailJob.status === "SENT"
                                        ? "success"
                                        : rec.latestEmailJob.status === "FAILED"
                                          ? "destructive"
                                          : "warning"
                                    }
                                  >
                                    {rec.latestEmailJob.status}
                                  </Badge>
                                  <div className="text-[10px] text-[#64748B]">
                                    Attempts: {rec.latestEmailJob.attempts}/{rec.latestEmailJob.maxAttempts}
                                  </div>
                                  {rec.latestEmailJob.lastError && (
                                    <div className="text-[10px] text-red-600 max-w-[180px] truncate" title={rec.latestEmailJob.lastError}>
                                      {rec.latestEmailJob.lastError}
                                    </div>
                                  )}
                                  {rec.latestEmailJob.status === "FAILED" && (
                                    <button
                                      type="button"
                                      data-button-style="preserve"
                                      disabled={retryingEmails}
                                      onClick={() => handleRetryOutboxEmails([rec.latestEmailJob!.id])}
                                      className="text-[10px] font-semibold text-[#123B5A] underline cursor-pointer"
                                    >
                                      Retry email
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[11px] text-[#94A3B8]">None</span>
                              )}
                            </TableCell>
                            <TableCell className="text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              {isPending ? (
                                <div className="flex items-center justify-end gap-1.5">
                                  <Button
                                    variant="primary"
                                    size="sm"
                                    disabled={processingBulkImport}
                                    onClick={() => handleBulkStudentDecision("APPROVE", [rec.id])}
                                  >
                                    Approve
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="text-[#DC2626] border-[#DC2626]/30"
                                    disabled={processingBulkImport}
                                    onClick={() =>
                                      setBulkRejectModal({
                                        isOpen: true,
                                        recordIds: [rec.id],
                                        reason: "",
                                      })
                                    }
                                  >
                                    Reject
                                  </Button>
                                </div>
                              ) : (
                                <span className="text-[11px] text-[#94A3B8]">Reviewed</span>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}


      {/* =========================================================================
          MODAL 2: APPROVAL DECISION REMARKS MODAL
      ========================================================================= */}
      <Modal
        isOpen={decisionModal.isOpen}
        onClose={() => setDecisionModal({ ...decisionModal, isOpen: false, submitting: false, error: null })}
        title={`${decisionModal.status === "APPROVED" ? "Approve" : "Reject"} Workflow Request`}
      >
        <div className="space-y-4">
          {decisionModal.error && (
            <div role="alert" className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {decisionModal.error}
            </div>
          )}
          <p className="text-xs text-[#64748B]">
            You are about to record a formal decision of{" "}
            <strong className={decisionModal.status === "APPROVED" ? "text-[#16A34A]" : "text-[#DC2626]"}>
              {decisionModal.status}
            </strong>{" "}
            for this request. Provide administrator remarks below:
          </p>

          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">
              Administrator Remarks / Decision Notes
            </label>
            <Input
              value={decisionModal.remarks}
              onChange={(e) => setDecisionModal({ ...decisionModal, remarks: e.target.value })}
              placeholder="e.g. Approved as per academic council guidelines."
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              disabled={Boolean(decisionModal.submitting)}
              onClick={() => setDecisionModal({ ...decisionModal, isOpen: false, submitting: false, error: null })}
            >
              Cancel
            </Button>
            <Button
              variant={decisionModal.status === "APPROVED" ? "primary" : "destructive"}
              disabled={Boolean(decisionModal.submitting)}
              onClick={async () => {
                if (decisionModal.submitting) return;
                setDecisionModal((prev) => ({ ...prev, submitting: true, error: null }));
                await handleDecision(decisionModal.id, decisionModal.status, decisionModal.remarks);
              }}
            >
              {decisionModal.submitting ? "Submitting..." : `Confirm ${decisionModal.status}`}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(selectedRequestDetail)}
        onClose={() => setSelectedRequestDetail(null)}
        title="Approval Request Details"
      >
        {selectedRequestDetail && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div>
                <span className="text-[#64748B] block">Requester</span>
                <span className="font-semibold text-[#1E293B]">
                  {selectedRequestDetail.user?.fullName ||
                    selectedRequestDetail.user?.name ||
                    selectedRequestDetail.user?.email ||
                    "—"}
                </span>
              </div>
              <div>
                <span className="text-[#64748B] block">Type &amp; Status</span>
                <span className="font-semibold text-[#123B5A]">
                  {selectedRequestDetail.requestType} • {selectedRequestDetail.status}
                </span>
              </div>
              <div className="sm:col-span-2">
                <span className="text-[#64748B] block">Submitted</span>
                <span className="font-mono text-[#1E293B]">
                  {selectedRequestDetail.createdAt ? new Date(selectedRequestDetail.createdAt).toLocaleString() : "—"}
                </span>
              </div>
            </div>
            <div>
              <span className="font-semibold text-[#1E293B] block mb-1">Description / Justification</span>
              <p className="rounded-[6px] border border-[#E2E8F0] bg-white p-3 text-[#475569] whitespace-pre-wrap">
                {selectedRequestDetail.description || selectedRequestDetail.title || "No additional details provided."}
              </p>
            </div>
            {selectedRequestDetail.adminRemarks && (
              <div>
                <span className="font-semibold text-[#1E293B] block mb-1">Administrator Remarks</span>
                <p className="rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[#123B5A]">
                  {selectedRequestDetail.adminRemarks}
                </p>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* =========================================================================
          MODAL: PROFILE CORRECTION COMPARISON & DECISION
      ========================================================================= */}
      <Modal
        isOpen={profileCorrectionModal.isOpen}
        onClose={() =>
          setProfileCorrectionModal({
            isOpen: false,
            request: null,
            remarks: "",
            submitting: false,
          })
        }
        title="Review Student Profile Correction"
      >
        {profileCorrectionModal.request && (() => {
          const req = profileCorrectionModal.request;
          const summary = req.profileCorrectionSummary;
          const changes = Array.isArray(summary?.changes) ? summary.changes : [];
          const isPending = req.status === "PENDING";

          return (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-[#1E293B]">
                    {req.studentProfile?.fullName || req.user?.fullName || "Student"}
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    Roll: {req.studentProfile?.rollNumber || "—"} • Adm:{" "}
                    {req.studentProfile?.admissionNumber || "—"}
                  </p>
                  <p className="text-[11px] text-[#64748B]">
                    Submitted: {new Date(req.createdAt).toLocaleString("en-IN")}
                  </p>
                </div>
                <Badge
                  variant={
                    req.status === "APPROVED"
                      ? "success"
                      : req.status === "REJECTED"
                        ? "error"
                        : "warning"
                  }
                >
                  {req.status}
                </Badge>
              </div>

              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[#475569]">
                    <tr>
                      <th className="text-left px-3 py-2 font-semibold">Field</th>
                      <th className="text-left px-3 py-2 font-semibold">Current Value</th>
                      <th className="text-left px-3 py-2 font-semibold">Requested Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {changes.map((item: any) => (
                      <tr key={item.key}>
                        <td className="px-3 py-2 font-semibold text-[#1E293B]">
                          {item.label}
                          <span className="block text-[10px] font-normal text-[#64748B]">
                            {item.section}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-[#64748B] break-words">
                          {item.currentValue || "—"}
                        </td>
                        <td className="px-3 py-2 font-semibold text-[#0284C7] break-words">
                          {item.requestedValue}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-xl border border-slate-200 p-3 bg-white space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                  Student Reason
                </p>
                <p className="text-xs text-[#1E293B]">{summary?.reason || "—"}</p>
                {summary?.supportingDocument?.fileUrl && (
                  <div className="pt-1">
                    <a
                      href={summary.supportingDocument.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      download={summary.supportingDocument.fileName}
                      className="text-xs font-semibold text-[#0284C7] hover:underline"
                    >
                      View Supporting Document ({summary.supportingDocument.fileName})
                    </a>
                  </div>
                )}
              </div>

              {isPending ? (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-semibold text-[#1E293B] block mb-1">
                      Admin Remarks
                    </label>
                    <Input
                      value={profileCorrectionModal.remarks}
                      onChange={(e) =>
                        setProfileCorrectionModal((prev) => ({
                          ...prev,
                          remarks: e.target.value,
                        }))
                      }
                      placeholder="Enter verification notes or rejection reason..."
                    />
                  </div>
                  {profileCorrectionModal.error && (
                    <div
                      role="alert"
                      className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
                    >
                      {profileCorrectionModal.error}
                    </div>
                  )}
                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                    <Button
                      variant="outline"
                      disabled={profileCorrectionModal.submitting}
                      onClick={() =>
                        setProfileCorrectionModal({
                          isOpen: false,
                          request: null,
                          remarks: "",
                          submitting: false,
                          error: null,
                        })
                      }
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="destructive"
                      disabled={profileCorrectionModal.submitting}
                      isLoading={profileCorrectionModal.submitting}
                      onClick={() => handleProfileCorrectionDecision("REJECTED")}
                    >
                      Reject Request
                    </Button>
                    <Button
                      variant="primary"
                      disabled={profileCorrectionModal.submitting}
                      isLoading={profileCorrectionModal.submitting}
                      onClick={() => handleProfileCorrectionDecision("APPROVED")}
                    >
                      Approve Request
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs space-y-1">
                  <p className="font-semibold text-[#1E293B]">
                    Reviewed By:{" "}
                    <span className="font-normal text-[#475569]">
                      {req.reviewedByUser?.fullName || "Administration"}
                    </span>
                  </p>
                  {req.reviewedAt && (
                    <p className="font-semibold text-[#1E293B]">
                      Reviewed At:{" "}
                      <span className="font-normal text-[#475569]">
                        {new Date(req.reviewedAt).toLocaleString("en-IN")}
                      </span>
                    </p>
                  )}
                  <p className="font-semibold text-[#1E293B]">
                    Admin Remarks:{" "}
                    <span className="font-normal text-[#475569]">
                      {req.adminRemarks || "—"}
                    </span>
                  </p>
                </div>
              )}
            </div>
          );
        })()}
      </Modal>

      {/* =========================================================================
          MODAL 3: BULK IMPORTED STUDENT REJECTION REASON MODAL
      ========================================================================= */}
      <Modal
        isOpen={bulkRejectModal.isOpen}
        onClose={() => setBulkRejectModal({ isOpen: false, recordIds: [], reason: "" })}
        title="Reject Imported Student Record(s)"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#64748B]">
            Provide a rejection reason for {bulkRejectModal.recordIds.length} imported student record(s). This reason will be saved to the audit log and used in status notifications.
          </p>
          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">
              Rejection Reason <span className="text-red-500">*</span>
            </label>
            <Input
              value={bulkRejectModal.reason}
              onChange={(e) => setBulkRejectModal({ ...bulkRejectModal, reason: e.target.value })}
              placeholder="e.g. Missing verification documents or incorrect course code."
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setBulkRejectModal({ isOpen: false, recordIds: [], reason: "" })}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!bulkRejectModal.reason.trim() || processingBulkImport}
              onClick={() =>
                handleBulkStudentDecision("REJECT", bulkRejectModal.recordIds, bulkRejectModal.reason)
              }
            >
              {processingBulkImport ? "Rejecting..." : "Confirm Reject"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* =========================================================================
          MODAL 4: BULK IMPORTED STUDENT APPROVAL CONFIRMATION MODAL
      ========================================================================= */}
      <Modal
        isOpen={bulkApproveConfirmModal.isOpen}
        onClose={() => setBulkApproveConfirmModal({ isOpen: false, recordIds: [] })}
        title="Confirm Bulk Student Approval"
      >
        {(() => {
          const selectedSet = new Set(bulkApproveConfirmModal.recordIds);
          const selectedItems = importedRecords.filter((r) => selectedSet.has(r.id));
          const createCount = selectedItems.filter((r) => r.operation === "CREATE").length;
          const updateCount = selectedItems.filter((r) => r.operation === "UPDATE").length;
          const missingEmailCount = selectedItems.filter((r) => !r.email).length;
          return (
            <div className="space-y-4">
              <p className="text-xs text-[#475569] leading-relaxed">
                You are about to approve <strong>{bulkApproveConfirmModal.recordIds.length}</strong> imported student record(s) for your institution. Student profiles and enrollments will be finalized, dormant portal accounts will be provisioned or linked where emails exist, and single-use password setup invitations will be queued.
              </p>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                  <div className="text-[10px] font-semibold uppercase text-emerald-700">New Profiles</div>
                  <div className="text-base font-bold text-emerald-900">{createCount}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                  <div className="text-[10px] font-semibold uppercase text-amber-700">Profile Updates</div>
                  <div className="text-base font-bold text-amber-900">{updateCount}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-semibold uppercase text-slate-600">Missing Email</div>
                  <div className="text-base font-bold text-slate-900">{missingEmailCount}</div>
                </div>
              </div>
              {missingEmailCount > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                  {missingEmailCount} selected student(s) have no email address; profiles will approve without inventing emails and remain flagged for manual email completion.
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  variant="outline"
                  onClick={() => setBulkApproveConfirmModal({ isOpen: false, recordIds: [] })}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  disabled={processingBulkImport || bulkApproveConfirmModal.recordIds.length === 0}
                  onClick={() => handleBulkStudentDecision("APPROVE", bulkApproveConfirmModal.recordIds)}
                >
                  {processingBulkImport
                    ? "Approving..."
                    : `Confirm & Approve (${bulkApproveConfirmModal.recordIds.length})`}
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}