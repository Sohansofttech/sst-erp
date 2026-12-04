"use client";

import React, { useState, useEffect } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { PageHeader, Tabs, TabsList, TabsTrigger } from "@/components/shared";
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
  MessageSquare,
  Search,
  Filter,
  Send,
  UserCheck,
  AlertCircle,
  ChevronRight,
  Layers,
  Upload,
  Mail,
  RefreshCw,
} from "lucide-react";

export interface QueryRecord {
  id: string;
  institutionId: string;
  userId: string;
  userFullName: string;
  userEmail: string;
  role: "STUDENT" | "FACULTY" | "PARENT";
  requestType: string;
  subject: string;
  category: string;
  description: string;
  status: "PENDING" | "IN_PROGRESS" | "RESOLVED" | "REJECTED";
  priority: string;
  studentId?: string;
  studentName?: string;
  adminRemarks?: string;
  reviewedByUserId?: string;
  reviewedByName?: string;
  assignedToUserId?: string;
  assignedToName?: string;
  history: Array<{
    action: string;
    actor: string;
    status?: string;
    remarks?: string;
    assignedToName?: string;
    timestamp: string;
  }>;
  createdAt: string;
  reviewedAt?: string;
}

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
  const [activeTab, setActiveTab] = useState<"QUERIES" | "APPROVALS" | "IMPORTED_STUDENTS">("QUERIES");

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
      if (tabParam === "IMPORTED_STUDENTS" || tabParam === "APPROVALS" || tabParam === "QUERIES") {
        setActiveTab(tabParam);
      }
    }
  }, []);

  // --- Administrative Approvals State ---
  const [requests, setRequests] = useState<any[]>([]);
  const [loadingApprovals, setLoadingApprovals] = useState(true);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [decisionModal, setDecisionModal] = useState<{
    isOpen: boolean;
    id: string;
    status: "APPROVED" | "REJECTED";
    remarks: string;
  }>({
    isOpen: false,
    id: "",
    status: "APPROVED",
    remarks: "",
  });

  // --- Campus Queries State ---
  const [queries, setQueries] = useState<QueryRecord[]>([]);
  const [loadingQueries, setLoadingQueries] = useState(true);
  const [queryRoleFilter, setQueryRoleFilter] = useState<string>("ALL");
  const [queryStatusFilter, setQueryStatusFilter] = useState<string>("ALL");
  const [queryCategoryFilter, setQueryCategoryFilter] = useState<string>("ALL");
  const [querySearch, setQuerySearch] = useState<string>("");

  // Staff members for query assignment
  const [staffList, setStaffList] = useState<Array<{ id: string; name: string; email: string }>>([]);

  // Query Response Modal State
  const [selectedQuery, setSelectedQuery] = useState<QueryRecord | null>(null);
  const [queryResponseModalOpen, setQueryResponseModalOpen] = useState(false);
  const [responseStatus, setResponseStatus] = useState<"PENDING" | "IN_PROGRESS" | "RESOLVED" | "REJECTED">("RESOLVED");
  const [responseRemarks, setResponseRemarks] = useState("");
  const [assignedStaffId, setAssignedStaffId] = useState("");
  const [submittingResponse, setSubmittingResponse] = useState(false);
  const [actionSuccessMsg, setActionSuccessMsg] = useState<string | null>(null);

  // Fetch approvals
  const fetchRequests = async () => {
    try {
      setLoadingApprovals(true);
      const res = await fetch("/api/admin/approvals");
      const json = await res.json();
      if (json.success && json.data) {
        setRequests(json.data);
      }
    } catch (err) {
      console.warn("Failed to load approval requests:", err);
    } finally {
      setLoadingApprovals(false);
    }
  };

  // Fetch queries
  const fetchQueries = async () => {
    try {
      setLoadingQueries(true);
      const params = new URLSearchParams();
      if (queryRoleFilter !== "ALL") params.append("role", queryRoleFilter);
      if (queryStatusFilter !== "ALL") params.append("status", queryStatusFilter);
      if (queryCategoryFilter !== "ALL") params.append("category", queryCategoryFilter);
      if (querySearch.trim()) params.append("q", querySearch.trim());

      const res = await fetch(`/api/admin/queries?${params.toString()}`);
      const json = await res.json();
      if (json.success && json.data) {
        setQueries(json.data);
      }
    } catch (err) {
      console.warn("Failed to load queries:", err);
    } finally {
      setLoadingQueries(false);
    }
  };

  // Fetch staff list for assignment
  const fetchStaff = async () => {
    try {
      const res = await fetch("/api/admin/email?action=recipients&role=TEACHER");
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setStaffList(json.data.map((r: any) => ({ id: r.id, name: r.name, email: r.email })));
      }
    } catch (err) {
      console.warn("Failed to load staff list:", err);
    }
  };

  const fetchImportedApprovals = async () => {
    try {
      setLoadingImported(true);
      const params = new URLSearchParams();
      if (importedStatusFilter) params.append("status", importedStatusFilter);
      if (importedOperationFilter !== "ALL") params.append("operation", importedOperationFilter);
      if (selectedImportJobId) params.append("importJobId", selectedImportJobId);
      if (importedSearch.trim()) params.append("q", importedSearch.trim());
      const res = await fetch(`/api/admin/approvals/imported-students?${params.toString()}`, {
        credentials: "include",
      });
      const json = await res.json();
      if (json.success && json.data) {
        setImportedRecords(json.data.records || []);
        setImportedBatches(json.data.batches || []);
        if (json.data.summary) setImportedSummary((prev) => ({ ...prev, ...json.data.summary }));
        setSelectedImportIds([]);
      }
    } catch (err) {
      console.warn("Failed to load imported student approvals:", err);
    } finally {
      setLoadingImported(false);
    }
  };

  useEffect(() => {
    fetchRequests();
    fetchStaff();
  }, []);

  useEffect(() => {
    fetchImportedApprovals();
  }, [importedStatusFilter, importedOperationFilter, selectedImportJobId, importedSearch]);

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

  useEffect(() => {
    fetchQueries();
  }, [queryRoleFilter, queryStatusFilter, queryCategoryFilter, querySearch]);

  // Handle approval decision
  const handleDecision = async (id: string, status: "APPROVED" | "REJECTED", remarks?: string) => {
    try {
      const res = await fetch("/api/admin/approvals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status, adminRemarks: remarks }),
      });
      const data = await res.json();
      if (data.success) {
        setDecisionModal({ isOpen: false, id: "", status: "APPROVED", remarks: "" });
        fetchRequests();
      } else {
        alert(data.error || "Decision processing failed.");
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  // Open Query Response Modal
  const openQueryResponse = (query: QueryRecord) => {
    setSelectedQuery(query);
    setResponseStatus(query.status === "PENDING" ? "RESOLVED" : query.status);
    setResponseRemarks(query.adminRemarks || "");
    setAssignedStaffId(query.assignedToUserId || "");
    setActionSuccessMsg(null);
    setQueryResponseModalOpen(true);
  };

  // Submit Query Response
  const handleSubmitQueryResponse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedQuery) return;
    if (!responseRemarks.trim()) {
      alert("Please provide response remarks.");
      return;
    }

    try {
      setSubmittingResponse(true);
      const selectedStaff = staffList.find((s) => s.id === assignedStaffId);

      const res = await fetch("/api/admin/queries", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedQuery.id,
          status: responseStatus,
          adminRemarks: responseRemarks.trim(),
          assignedToUserId: assignedStaffId || undefined,
          assignedToName: selectedStaff?.name || undefined,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setActionSuccessMsg(`Status updated to ${responseStatus} and in-app notification delivered.`);
        setTimeout(() => {
          setQueryResponseModalOpen(false);
          setSelectedQuery(null);
          fetchQueries();
        }, 1200);
      } else {
        alert(json.error || "Failed to update query.");
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSubmittingResponse(false);
    }
  };

  const filteredRequests = requests.filter(
    (r) => statusFilter === "ALL" || r.status === statusFilter
  );

  const pendingQueryCount = queries.filter((q) => q.status === "PENDING").length;
  const inProgressQueryCount = queries.filter((q) => q.status === "IN_PROGRESS").length;
  const resolvedQueryCount = queries.filter((q) => q.status === "RESOLVED").length;
  const pendingApprovalCount = requests.filter((r) => r.status === "PENDING").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Approvals & Campus Queries"
        subtitle="Resolve student, faculty, and parent inquiries, assign departmental staff, and adjudicate official campus leave requests."
      />

      {/* Section Navigation Tabs */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as "QUERIES" | "APPROVALS" | "IMPORTED_STUDENTS")}
        className="w-full"
      >
        <TabsList>
          <TabsTrigger
            value="QUERIES"
            icon={<MessageSquare />}
            count={pendingQueryCount > 0 ? pendingQueryCount : undefined}
            countLabel={pendingQueryCount > 0 ? "pending" : undefined}
          >
            Campus Queries &amp; Inquiries
          </TabsTrigger>
          <TabsTrigger
            value="APPROVALS"
            icon={<ShieldCheck />}
            count={pendingApprovalCount > 0 ? pendingApprovalCount : undefined}
            countLabel={pendingApprovalCount > 0 ? "pending" : undefined}
          >
            Administrative Approvals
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
          TAB 1: CAMPUS QUERIES & INQUIRIES (STUDENT / FACULTY / PARENT)
      ========================================================================= */}
      {activeTab === "QUERIES" && (
        <div className="space-y-6">
          {/* Query KPI Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Pending Review</p>
                  <h3 className="text-2xl font-bold text-[#F5A000] mt-1">
                    {pendingQueryCount} Pending
                  </h3>
                  <p className="text-[11px] text-[#F5A000] mt-0.5 font-medium">Awaiting Institution Action</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-[#FEF3C7] flex items-center justify-center text-[#F5A000]">
                  <Clock className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">In Progress</p>
                  <h3 className="text-2xl font-bold text-[#2563EB] mt-1">
                    {inProgressQueryCount} Assigned
                  </h3>
                  <p className="text-[11px] text-[#2563EB] mt-0.5 font-medium">Assigned to Staff</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-[#EFF6FF] flex items-center justify-center text-[#2563EB]">
                  <UserCheck className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Resolved / Closed</p>
                  <h3 className="text-2xl font-bold text-[#16A34A] mt-1">
                    {resolvedQueryCount} Resolved
                  </h3>
                  <p className="text-[11px] text-[#16A34A] mt-0.5 font-medium">Response Dispatched</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-[#16A34A]/10 flex items-center justify-center text-[#16A34A]">
                  <CheckCircle className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Total Campus Queries</p>
                  <h3 className="text-2xl font-bold text-[#123B5A] mt-1">{queries.length}</h3>
                  <p className="text-[11px] text-[#123B5A] mt-0.5 font-medium">All User Roles</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A]">
                  <Layers className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Filtering Bar */}
          <Card className="border-[#E2E8F0] p-4">
            <div className="flex flex-col lg:flex-row gap-4 justify-between items-start lg:items-center">
              {/* Role Filters */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-[#475569] uppercase mr-1">Role:</span>
                {["ALL", "STUDENT", "FACULTY", "PARENT"].map((role) => (
                  <button
                    key={role}
                    onClick={() => setQueryRoleFilter(role)}
                    className={`px-3 py-1 text-xs font-bold rounded-lg transition cursor-pointer ${
                      queryRoleFilter === role
                        ? "bg-[#123B5A] text-white shadow-xs"
                        : "bg-[#F1F5F9] text-[#64748B] hover:bg-[#E2E8F0]"
                    }`}
                  >
                    {role === "ALL"
                      ? "All Roles"
                      : role === "STUDENT"
                      ? "Students"
                      : role === "FACULTY"
                      ? "Faculty"
                      : "Guardians"}
                  </button>
                ))}
              </div>

              {/* Status Filters */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-[#475569] uppercase mr-1">Status:</span>
                {["ALL", "PENDING", "IN_PROGRESS", "RESOLVED", "REJECTED"].map((st) => (
                  <button
                    key={st}
                    onClick={() => setQueryStatusFilter(st)}
                    className={`px-2.5 py-1 text-xs font-bold rounded-lg transition cursor-pointer ${
                      queryStatusFilter === st
                        ? "bg-[#F5A000] text-white shadow-xs"
                        : "bg-[#F1F5F9] text-[#64748B] hover:bg-[#E2E8F0]"
                    }`}
                  >
                    {st === "ALL" ? "All Status" : st.replace("_", " ")}
                  </button>
                ))}
              </div>

              {/* Search & Category Filter */}
              <div className="flex items-center gap-2 w-full lg:w-auto">
                <div className="relative flex-1 sm:w-56">
                  <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search query, name, email..."
                    value={querySearch}
                    onChange={(e) => setQuerySearch(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#CBD5E1] focus:outline-none focus:ring-1 focus:ring-[#123B5A]"
                  />
                </div>
                <select
                  value={queryCategoryFilter}
                  onChange={(e) => setQueryCategoryFilter(e.target.value)}
                  className="text-xs px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-white text-[#334155] cursor-pointer"
                >
                  <option value="ALL">All Categories</option>
                  <option value="ACADEMIC">Academic</option>
                  <option value="EXAMINATION">Examination</option>
                  <option value="FEE">Fee Query</option>
                  <option value="HOSTEL">Hostel & Facilities</option>
                  <option value="GENERAL">General</option>
                </select>
              </div>
            </div>
          </Card>

          {/* Queries Table */}
          <Card className="border-[#E2E8F0]">
            <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between">
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                Campus Inquiries & Query Queue ({queries.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#F8FAFC]">
                    <TableHead className="text-xs font-bold text-[#1E293B]">Requester</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Category & Subject</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Linked Student</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Assigned Staff</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Status</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Submitted</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B] text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingQueries ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-sm text-[#64748B]">
                        Loading institutional queries...
                      </TableCell>
                    </TableRow>
                  ) : queries.length === 0 ? (
                    <TableEmpty colSpan={7} message="No queries found matching the selected filters." />
                  ) : (
                    queries.map((q) => (
                      <TableRow key={q.id} className="hover:bg-[#F8FAFC]">
                        <TableCell className="text-xs font-semibold text-[#1E293B]">
                          <div className="flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-[#123B5A]" />
                            <span>{q.userFullName}</span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span
                              className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.2 rounded ${
                                q.role === "STUDENT"
                                  ? "bg-[#DBEAFE] text-[#1E40AF]"
                                  : q.role === "FACULTY"
                                  ? "bg-[#FEF3C7] text-[#B45309]"
                                  : "bg-[#DCFCE7] text-[#15803D]"
                              }`}
                            >
                              {q.role}
                            </span>
                            <span className="text-[10px] text-[#64748B] font-mono truncate max-w-[140px]">
                              {q.userEmail}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs max-w-xs">
                          <span className="font-bold text-[#1E293B] block truncate">{q.subject}</span>
                          <span className="text-[11px] text-[#64748B] line-clamp-1">{q.description}</span>
                          <span className="text-[10px] font-medium text-[#123B5A] uppercase tracking-wider block mt-0.5">
                            {q.category}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-[#475569]">
                          {q.studentName ? (
                            <div>
                              <span className="font-semibold text-[#1E293B] block">{q.studentName}</span>
                              <span className="text-[10px] text-[#64748B]">Linked Ward</span>
                            </div>
                          ) : (
                            <span className="text-[#94A3B8] text-[11px]">N/A (Self)</span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-[#475569]">
                          {q.assignedToName ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#1E293B]">
                              <UserCheck className="w-3 h-3 text-[#2563EB]" />
                              {q.assignedToName}
                            </span>
                          ) : (
                            <span className="text-[#94A3B8] text-[11px] italic">Unassigned</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                              q.status === "RESOLVED"
                                ? "bg-[#DCFCE7] text-[#15803D]"
                                : q.status === "IN_PROGRESS"
                                ? "bg-[#DBEAFE] text-[#1E40AF]"
                                : q.status === "REJECTED"
                                ? "bg-[#FEE2E2] text-[#B91C1C]"
                                : "bg-[#FEF3C7] text-[#B45309]"
                            }`}
                          >
                            {q.status.replace("_", " ")}
                          </span>
                        </TableCell>
                        <TableCell className="text-xs text-[#64748B]">
                          {new Date(q.createdAt).toLocaleDateString()}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <div className="flex items-center justify-end whitespace-nowrap">
                            <Button
                              variant="primary"
                              size="sm"
                              className="text-xs"
                              onClick={() => openQueryResponse(q)}
                            >
                              Review & Respond
                            </Button>
                          </div>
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
          TAB 2: ADMINISTRATIVE APPROVALS (LEAVE, ELECTIVES, CORRECTIONS)
      ========================================================================= */}
      {activeTab === "APPROVALS" && (
        <div className="space-y-6">
          {/* Approvals KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Pending Decisions</p>
                  <h3 className="text-2xl font-bold text-[#F5A000] mt-1">
                    {requests.filter((r) => r.status === "PENDING").length} Pending
                  </h3>
                  <p className="text-[11px] text-[#F5A000] mt-0.5 font-medium">Awaiting Adjudication</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-[#FEF3C7] flex items-center justify-center text-[#F5A000]">
                  <Clock className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Approved Requests</p>
                  <h3 className="text-2xl font-bold text-[#16A34A] mt-1">
                    {requests.filter((r) => r.status === "APPROVED").length} Granted
                  </h3>
                  <p className="text-[11px] text-[#16A34A] mt-0.5 font-medium">Clearance Granted</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-[#16A34A]/10 flex items-center justify-center text-[#16A34A]">
                  <CheckCircle className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Rejected Requests</p>
                  <h3 className="text-2xl font-bold text-[#DC2626] mt-1">
                    {requests.filter((r) => r.status === "REJECTED").length} Denied
                  </h3>
                  <p className="text-[11px] text-[#DC2626] mt-0.5 font-medium">Adjudicated & Closed</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-[#DC2626]/10 flex items-center justify-center text-[#DC2626]">
                  <XCircle className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>

            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">SLA Compliance</p>
                  <h3 className="text-2xl font-bold text-[#123B5A] mt-1">100%</h3>
                  <p className="text-[11px] text-[#123B5A] mt-0.5 font-medium">Timely Processing</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A]">
                  <ShieldCheck className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="flex justify-end gap-2">
            {["ALL", "PENDING", "APPROVED", "REJECTED"].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                  statusFilter === st
                    ? "bg-[#F5A000] text-white"
                    : "bg-[#F1F5F9] text-[#64748B] hover:bg-[#E2E8F0]"
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <Card className="border-[#E2E8F0]">
            <CardHeader className="p-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                Approval Queue ({filteredRequests.length})
              </CardTitle>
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
                      <TableRow key={req.id} className="hover:bg-[#F8FAFC]">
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
                        <TableCell className="text-right whitespace-nowrap">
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
          TAB 3: BULK STUDENT IMPORT APPROVALS & EMAIL OUTBOX
      ========================================================================= */}
      {activeTab === "IMPORTED_STUDENTS" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Awaiting Approval</p>
                  <h3 className="text-2xl font-bold text-[#F5A000] mt-1">{importedSummary.pending}</h3>
                  <p className="text-[11px] text-[#64748B] mt-0.5">Submitted Import Batches</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-[#FEF3C7] flex items-center justify-center text-[#F5A000]">
                  <Clock className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Approved Students</p>
                  <h3 className="text-2xl font-bold text-[#16A34A] mt-1">{importedSummary.approved}</h3>
                  <p className="text-[11px] text-[#16A34A] mt-0.5">Profiles &amp; Logins Linked</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-[#16A34A]/10 flex items-center justify-center text-[#16A34A]">
                  <CheckCircle className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Rejected Records</p>
                  <h3 className="text-2xl font-bold text-[#DC2626] mt-1">{importedSummary.rejected}</h3>
                  <p className="text-[11px] text-[#64748B] mt-0.5">Audit Trail Retained</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-[#FEE2E2] flex items-center justify-center text-[#DC2626]">
                  <XCircle className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#64748B] uppercase">Email Outbox</p>
                  <h3 className="text-2xl font-bold text-[#123B5A] mt-1">
                    {importedSummary.emailSentCount} Sent
                  </h3>
                  <p className="text-[11px] text-[#64748B] mt-0.5">
                    Pending: {importedSummary.emailPendingCount} &bull; Failed: {importedSummary.emailFailedCount}
                  </p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A]">
                  <Mail className="w-5 h-5" />
                </div>
              </CardContent>
            </Card>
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

          <Card className="border-[#E2E8F0] p-4">
            <div className="flex flex-col lg:flex-row gap-3 justify-between items-start lg:items-center">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(["PENDING_APPROVAL", "APPROVED", "REJECTED", "ALL"] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setImportedStatusFilter(st)}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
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
                      onClick={() => setImportedOperationFilter(op.id)}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer ${
                        importedOperationFilter === op.id
                          ? "bg-[#0F2942] text-white"
                          : "bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9]"
                      }`}
                    >
                      {op.label}
                    </button>
                  ))}
                </div>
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
                            <TableCell className="text-right whitespace-nowrap">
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
          MODAL 1: QUERY REVIEW, ASSIGNMENT & RESPONSE MODAL
      ========================================================================= */}
      {selectedQuery && (
        <Modal
          isOpen={queryResponseModalOpen}
          onClose={() => {
            setQueryResponseModalOpen(false);
            setSelectedQuery(null);
          }}
          title="Review & Respond to Campus Query"
        >
          <form onSubmit={handleSubmitQueryResponse} className="space-y-4">
            {actionSuccessMsg && (
              <div className="p-3 bg-[#DCFCE7] border border-[#86EFAC] rounded-xl text-xs text-[#15803D] flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0" />
                <span>{actionSuccessMsg}</span>
              </div>
            )}

            {/* Query Summary Box */}
            <div className="p-4 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] space-y-2.5">
              <div className="flex items-center justify-between pb-2 border-b border-[#E2E8F0]">
                <span className="text-xs font-bold uppercase tracking-wider text-[#123B5A] flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5" />
                  {selectedQuery.category} &bull; {selectedQuery.role} QUERY
                </span>
                <span className="text-[11px] text-[#64748B]">
                  {new Date(selectedQuery.createdAt).toLocaleString()}
                </span>
              </div>

              <div>
                <h4 className="text-sm font-bold text-[#0F172A]">{selectedQuery.subject}</h4>
                <p className="text-xs text-[#475569] mt-1 whitespace-pre-wrap leading-relaxed">
                  {selectedQuery.description}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[#E2E8F0]">
                <div>
                  <span className="text-[#64748B] block text-[10px]">Submitted By:</span>
                  <span className="font-semibold text-[#1E293B]">{selectedQuery.userFullName}</span>
                  <span className="text-[10px] text-[#64748B] font-mono block">{selectedQuery.userEmail}</span>
                </div>
                {selectedQuery.studentName && (
                  <div>
                    <span className="text-[#64748B] block text-[10px]">Linked Student (Ward):</span>
                    <span className="font-semibold text-[#1E293B]">{selectedQuery.studentName}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Resolution History Log */}
            {selectedQuery.history && selectedQuery.history.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#334155] uppercase tracking-wider block">
                  Activity & Resolution History
                </label>
                <div className="max-h-28 overflow-y-auto space-y-1.5 p-2 bg-[#F1F5F9] rounded-xl text-xs border border-[#E2E8F0]">
                  {selectedQuery.history.map((h, i) => (
                    <div key={i} className="flex items-start justify-between text-[11px] text-[#475569] pb-1 border-b border-[#E2E8F0] last:border-0 last:pb-0">
                      <div>
                        <strong className="text-[#1E293B]">{h.actor}</strong> &bull; {h.remarks || h.action}
                        {h.assignedToName && <span className="text-[#2563EB]"> (Assigned: {h.assignedToName})</span>}
                      </div>
                      <span className="text-[10px] text-[#94A3B8] shrink-0 ml-2">
                        {new Date(h.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Status & Assignment Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[#1E293B] block mb-1">
                  Query Status
                </label>
                <select
                  value={responseStatus}
                  onChange={(e) => setResponseStatus(e.target.value as any)}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white text-[#1E293B] font-medium"
                >
                  <option value="PENDING">Pending Review</option>
                  <option value="IN_PROGRESS">In Progress (Staff Assigned)</option>
                  <option value="RESOLVED">Resolved / Solution Provided</option>
                  <option value="REJECTED">Rejected / Closed</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-[#1E293B] block mb-1">
                  Assign to Department Faculty / Staff
                </label>
                <select
                  value={assignedStaffId}
                  onChange={(e) => {
                    setAssignedStaffId(e.target.value);
                    if (e.target.value && responseStatus === "PENDING") {
                      setResponseStatus("IN_PROGRESS");
                    }
                  }}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-[#CBD5E1] bg-white text-[#1E293B]"
                >
                  <option value="">Leave Unassigned (Admin Owned)</option>
                  {staffList.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name} ({st.email})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Official Administrator Response Remarks */}
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">
                Official Administration Remarks / Response to Requester
              </label>
              <textarea
                required
                rows={3}
                value={responseRemarks}
                onChange={(e) => setResponseRemarks(e.target.value)}
                placeholder="Detail the resolution, institutional directive, or instructions for the student/faculty/guardian..."
                className="w-full text-xs px-3 py-2 rounded-lg border border-[#CBD5E1] focus:outline-none focus:ring-1 focus:ring-[#123B5A] leading-relaxed"
              />
              <p className="text-[11px] text-[#64748B] mt-1">
                This response will be recorded permanently in the query log and will dispatch an instant in-app notification to the user.
              </p>
            </div>

            {/* Modal Actions */}
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setQueryResponseModalOpen(false);
                  setSelectedQuery(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={submittingResponse || !responseRemarks.trim()}
              >
                {submittingResponse ? "Saving Response..." : "Save Response & Notify"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* =========================================================================
          MODAL 2: APPROVAL DECISION REMARKS MODAL
      ========================================================================= */}
      <Modal
        isOpen={decisionModal.isOpen}
        onClose={() => setDecisionModal({ ...decisionModal, isOpen: false })}
        title={`${decisionModal.status === "APPROVED" ? "Approve" : "Reject"} Workflow Request`}
      >
        <div className="space-y-4">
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
              onClick={() => setDecisionModal({ ...decisionModal, isOpen: false })}
            >
              Cancel
            </Button>
            <Button
              variant={decisionModal.status === "APPROVED" ? "primary" : "destructive"}
              onClick={() =>
                handleDecision(decisionModal.id, decisionModal.status, decisionModal.remarks)
              }
            >
              Confirm {decisionModal.status}
            </Button>
          </div>
        </div>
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