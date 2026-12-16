"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  Clock,
  User,
  Building2,
  Search,
  Download,
  RefreshCw,
  CheckCircle,
  XCircle,
  AlertCircle,
  AlertTriangle,
  FileText,
  Eye,
} from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { format } from "date-fns";
import { LatestRequestTracker, readApiCollection, readApiError, readApiRecord } from "@/lib/hostel/api-collections";
import { SummaryMetricCard } from "@/components/shared/InteractiveSummaryCard";
import { HostelUnavailableState } from "@/components/hostel/HostelUnavailableState";

interface LeaveContentProps {
  embedded?: boolean;
  initialError?: string | null;
  auth: {
    userId: string;
    role: string;
    institutionId: string;
    fullName: string;
    email: string;
    institutionName: string;
  };
  blocks: Array<{
    id: string;
    name: string;
    type: string;
  }>;
  leaveRequests: Array<{
    id: string;
    studentId: string;
    student: {
      id: string;
      fullName: string;
      studentId: string;
      batch?: { name: string };
      program?: { name: string };
      email?: string;
      phone?: string;
      parent?: {
        fullName: string;
        phone?: string;
        email?: string;
      };
      hostelAllocation?: {
        room: { roomNumber: string; block: { name: string; type: string } };
        bed: { bedNumber: string };
      } | null;
    };
    leaveType: string;
    startDate: Date | string;
    endDate: Date | string;
    totalDays: number;
    reason: string;
    destination?: string;
    contactAddress?: string;
    contactPhone?: string;
    status: string;
    submittedAt: Date | string;
    reviewedAt?: Date | string;
    reviewedBy?: { fullName: string };
    reviewNotes?: string;
    parentApprovalStatus?: "PENDING" | "APPROVED" | "REJECTED";
    parentApprovalAt?: Date | string;
    documents?: Array<{ id: string; name: string; url: string; type: string }>;
  }>;
}

const LEAVE_TYPES = ["SHORT_LEAVE", "LONG_LEAVE", "MEDICAL", "EMERGENCY", "VACATION"] as const;

export default function LeaveContent({ embedded = false, initialError = null, auth, blocks, leaveRequests: initialRequests }: LeaveContentProps) {
  const [requests, setRequests] = useState<LeaveContentProps["leaveRequests"]>(Array.isArray(initialRequests) ? initialRequests : []);
  const [statusFilter, setStatusFilter] = useState<string>("PENDING");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [blockFilter, setBlockFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(
    initialError ?? (Array.isArray(initialRequests) ? null : "Initial leave data was invalid. Retrying from the server."),
  );
  const [schemaUnavailable, setSchemaUnavailable] = useState<boolean>(
    Boolean(initialError && /not installed|migration/i.test(initialError)),
  );
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const requestTracker = useRef(new LatestRequestTracker());
  const loadedFilterKeyRef = useRef<string | null>(null);
  const hasMountedRef = useRef(false);
  const [selectedRequest, setSelectedRequest] = useState<typeof requests[0] | null>(null);
  const [reviewAction, setReviewAction] = useState<"approve" | "reject" | null>(null);
  const [reviewNotes, setReviewNotes] = useState("");

  const debouncedSearch = useDebounce(searchQuery, 300);

  const [prevInitialRequests, setPrevInitialRequests] = useState(initialRequests);
  if (initialRequests !== prevInitialRequests) {
    setPrevInitialRequests(initialRequests);
    if (Array.isArray(initialRequests) && statusFilter === "PENDING" && typeFilter === "all" && blockFilter === "all" && !dateFrom && !dateTo) {
      setRequests(initialRequests);
    }
  }

  const loadRequests = useCallback(async (signal?: AbortSignal) => {
    const requestId = requestTracker.current.begin();
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (typeFilter !== "all") params.set("leaveType", typeFilter);
      if (blockFilter !== "all") params.set("blockId", blockFilter);
      if (dateFrom) params.set("startDate", dateFrom);
      if (dateTo) params.set("endDate", dateTo);
      params.set("limit", "100");

      const response = await fetch(`/api/admin/hostel/leave-requests?${params}`, { signal });
      if (!response.ok) throw await readApiError(response, "Unable to load hostel leave requests.");
      const payload = await response.json();
      const records = readApiCollection<LeaveContentProps["leaveRequests"][number]>(payload, ["data", "leaveRequests"], "Hostel leave requests");
      if (!requestTracker.current.isCurrent(requestId)) return;
      setRequests(records.map((request) => ({
        ...request,
        student: {
          ...request?.student,
          id: request?.student?.id || request?.studentId || "",
          fullName: request?.student?.fullName || "Unknown Student",
          studentId: request?.student?.studentId || request?.studentId || "",
        },
        reason: request?.reason || "",
        documents: Array.isArray(request?.documents) ? request.documents : [],
      })));
      setSchemaUnavailable(false);
      setLoadError(null);
    } catch (error) {
      if (!requestTracker.current.isCurrent(requestId) || (error instanceof DOMException && error.name === "AbortError")) return;
      const errStatus = (error as { status?: number })?.status;
      if (errStatus === 503) {
        setSchemaUnavailable(true);
        setRequests([]);
      }
      const message = error instanceof Error ? error.message : "Unable to load hostel leave requests.";
      setLoadError(message);
      console.error("Failed to load leave requests:", error);
    } finally {
      if (requestTracker.current.isCurrent(requestId)) setIsLoading(false);
    }
  }, [statusFilter, typeFilter, blockFilter, dateFrom, dateTo]);

  // Load requests when filters change (skip redundant initial mount fetch when valid SSR data exists)
  useEffect(() => {
    const tracker = requestTracker.current;
    const filterKey = `${statusFilter}|${typeFilter}|${blockFilter}|${dateFrom}|${dateTo}`;
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      const onInitialDefaults =
        statusFilter === "PENDING" &&
        typeFilter === "all" &&
        blockFilter === "all" &&
        !dateFrom &&
        !dateTo;
      if (Array.isArray(initialRequests) && onInitialDefaults) {
        loadedFilterKeyRef.current = filterKey;
        return;
      }
    }
    if (loadedFilterKeyRef.current === filterKey) return;
    loadedFilterKeyRef.current = filterKey;
    const controller = new AbortController();
    void loadRequests(controller.signal);
    return () => {
      controller.abort();
      tracker.invalidate(tracker.begin());
    };
  }, [loadRequests, initialRequests, statusFilter, typeFilter, blockFilter, dateFrom, dateTo]);

  const handleReview = async (requestId: string, action: "approve" | "reject", notes: string) => {
    setIsSubmittingReview(true);
    try {
      const nextStatus = action === "approve" ? "APPROVED" : "REJECTED";
      const response = await fetch("/api/admin/hostel/leave-requests", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaveRequestId: requestId,
          status: nextStatus,
          adminRemarks: notes.trim() || undefined,
        }),
      });
      if (!response.ok) {
        throw await readApiError(response, "Unable to update the hostel leave request.");
      }
      const updated = await response.json();
      const updatedRequest = readApiRecord<Record<string, any>>(updated, ["data", "leaveRequest"], "Hostel leave request");
      setRequests((prev) =>
        prev.flatMap((r) => {
          if (r.id !== requestId) return [r];
          const updatedStatus = typeof updatedRequest.status === "string" ? updatedRequest.status : nextStatus;
          if (statusFilter !== "all" && updatedStatus !== statusFilter) return [];
          return [{
            ...r,
            status: updatedStatus,
            reviewedAt: updatedRequest.reviewedAt || new Date().toISOString(),
            reviewNotes: notes.trim() || r.reviewNotes,
          }];
        }),
      );
      setLoadError(null);
      setSelectedRequest(null);
      setReviewAction(null);
      setReviewNotes("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to update the hostel leave request.");
      console.error("Failed to review request:", error);
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const exportLeaveCsv = () => {
    const header = ["Student Name", "Student ID", "Leave Type", "Start Date", "End Date", "Days", "Status", "Reason"];
    const rows = filteredRequests.map((r) => [
      r.student.fullName,
      r.student.studentId,
      r.leaveType,
      String(r.startDate),
      String(r.endDate),
      String(r.totalDays),
      r.status,
      r.reason,
    ]);
    const csv = [header, ...rows]
      .map((cols) => cols.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hostel-leave-requests.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const openReviewDialog = (request: typeof requests[0], action: "approve" | "reject") => {
    setSelectedRequest(request);
    setReviewAction(action);
    setReviewNotes("");
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "PENDING": return "bg-amber-100 text-amber-800";
      case "APPROVED": return "bg-green-100 text-green-800";
      case "REJECTED": return "bg-red-100 text-red-800";
      case "CANCELLED": return "bg-gray-100 text-gray-800";
      default: return "bg-gray-100 text-gray-800";
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "PENDING": return <Clock className="w-3.5 h-3.5 text-amber-600" />;
      case "APPROVED": return <CheckCircle className="w-3.5 h-3.5 text-green-600" />;
      case "REJECTED": return <XCircle className="w-3.5 h-3.5 text-red-600" />;
      case "CANCELLED": return <AlertTriangle className="w-3.5 h-3.5 text-gray-600" />;
      default: return <AlertTriangle className="w-3.5 h-3.5 text-gray-600" />;
    }
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case "SHORT_LEAVE": return "bg-blue-100 text-blue-800";
      case "LONG_LEAVE": return "bg-purple-100 text-purple-800";
      case "MEDICAL": return "bg-red-100 text-red-800";
      case "EMERGENCY": return "bg-orange-100 text-orange-800";
      case "VACATION": return "bg-green-100 text-green-800";
      default: return "bg-gray-100 text-gray-800";
    }
  };

  const getTypeLabel = (type: string) => {
    return type.replace("_", " ");
  };

  const filteredRequests = requests.filter(req => {
    const matchesSearch = req.student.fullName.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      req.student.studentId.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      req.reason.toLowerCase().includes(debouncedSearch.toLowerCase());
    return matchesSearch;
  });

  // Stats
  const stats = {
    total: requests.length,
    pending: requests.filter(r => r.status === "PENDING").length,
    approved: requests.filter(r => r.status === "APPROVED").length,
    rejected: requests.filter(r => r.status === "REJECTED").length,
  };

  const formatDate = (date: Date | string) => {
    return format(new Date(date), "MMM dd, yyyy");
  };

  const formatDateTime = (date: Date | string) => {
    return format(new Date(date), "MMM dd, yyyy HH:mm");
  };

  return (
    <div className="space-y-6">
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
          <div>
            <Link
              href="/admin/hostel"
              className="text-xs font-semibold text-[#64748B] hover:text-[#123B5A] transition-colors mb-1.5 inline-flex items-center gap-1"
            >
              <Building2 className="w-3.5 h-3.5" />
              Back to Hostel Management
            </Link>
            <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight">
              Leave &amp; Outpass Requests
            </h1>
            <p className="text-sm text-[#64748B] mt-1">
              Review and manage student hostel leave requests and outpasses for {auth.institutionName || "your institution"}.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3.5 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
              onClick={() => void loadRequests()}
              disabled={isLoading}
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
              <span>{isLoading ? "Refreshing…" : "Refresh"}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3.5 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
              onClick={exportLeaveCsv}
              disabled={filteredRequests.length === 0}
            >
              <Download className="w-4 h-4" />
              <span>Export</span>
            </Button>
          </div>
        </div>
      )}

      {/* Stats Summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
        <SummaryMetricCard
          label="Total Requests"
          value={schemaUnavailable || (loadError && requests.length === 0) ? "—" : stats.total}
          description={schemaUnavailable ? "Leave table unavailable" : loadError && requests.length === 0 ? "Data unavailable" : "Matching current filters"}
          icon={<FileText className="h-5 w-5" />}
          accent="navy"
        />
        <SummaryMetricCard
          label="Pending"
          value={schemaUnavailable || (loadError && requests.length === 0) ? "—" : stats.pending}
          description={schemaUnavailable || (loadError && requests.length === 0) ? "Data unavailable" : "Awaiting decision"}
          icon={<Clock className="h-5 w-5" />}
          accent="amber"
        />
        <SummaryMetricCard
          label="Approved"
          value={schemaUnavailable || (loadError && requests.length === 0) ? "—" : stats.approved}
          description={schemaUnavailable || (loadError && requests.length === 0) ? "Data unavailable" : "Authorized leave"}
          icon={<CheckCircle className="h-5 w-5" />}
          accent="green"
        />
        <SummaryMetricCard
          label="Rejected"
          value={schemaUnavailable || (loadError && requests.length === 0) ? "—" : stats.rejected}
          description={schemaUnavailable || (loadError && requests.length === 0) ? "Data unavailable" : "Declined requests"}
          icon={<XCircle className="h-5 w-5" />}
          accent="red"
        />
      </div>

      {/* Filters */}
      <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
        <CardContent className="p-4">
          <div className="flex flex-wrap items-center gap-3">
            <Tabs value={statusFilter} onValueChange={setStatusFilter} className="flex gap-1">
              <TabsList className="bg-[#F1F5F9] border border-[#E2E8F0] p-1 rounded-lg">
                <TabsTrigger value="all" className="px-3 py-1.5 text-xs">All</TabsTrigger>
                <TabsTrigger value="PENDING" className="px-3 py-1.5 text-xs">Pending</TabsTrigger>
                <TabsTrigger value="APPROVED" className="px-3 py-1.5 text-xs">Approved</TabsTrigger>
                <TabsTrigger value="REJECTED" className="px-3 py-1.5 text-xs">Rejected</TabsTrigger>
              </TabsList>
            </Tabs>

            <Select value={typeFilter} onValueChange={setTypeFilter} className="w-40">
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="All Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                {LEAVE_TYPES.map(type => (
                  <SelectItem key={type} value={type}>{getTypeLabel(type)}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={blockFilter} onValueChange={setBlockFilter} className="w-44">
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="All Blocks" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Blocks</SelectItem>
                {blocks.map(block => (
                  <SelectItem key={block.id} value={block.id}>{block.name} ({block.type})</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="flex items-center gap-2">
              <Label className="text-xs text-[#64748B]">From:</Label>
              <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-9 w-36 text-xs" />
              <Label className="text-xs text-[#64748B]">To:</Label>
              <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-9 w-36 text-xs" />
            </div>

            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
              <Input
                placeholder="Search student, reason..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 pl-10 text-xs"
              />
            </div>

            {embedded && (
              <Button variant="outline" size="sm" className="h-9 text-xs font-semibold gap-1.5" onClick={() => void loadRequests()} disabled={isLoading}>
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {loadError && !schemaUnavailable && requests.length > 0 && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="flex-1">{loadError}</span>
          <button
            type="button"
            className="text-xs font-semibold underline underline-offset-2 cursor-pointer"
            onClick={() => void loadRequests()}
            disabled={isLoading}
          >
            Retry
          </button>
        </div>
      )}

      {/* Requests Table */}
      <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
        <CardContent className="p-0">
          {isLoading && filteredRequests.length === 0 ? (
            <div role="status" className="p-12 text-center text-sm text-[#64748B]"><RefreshCw className="mx-auto mb-3 h-6 w-6 animate-spin text-[#123B5A]" />Loading leave requests...</div>
          ) : schemaUnavailable || (loadError && filteredRequests.length === 0) ? (
            <HostelUnavailableState
              insideCard
              variant={schemaUnavailable ? "database" : "error"}
              title={schemaUnavailable ? "Hostel Leave Management Unavailable" : "Unable to Load Leave Requests"}
              description={loadError || "Hostel leave requests could not be retrieved right now."}
              onRetry={() => void loadRequests()}
              isRetrying={isLoading}
            />
          ) : filteredRequests.length === 0 ? (
            <div className="p-12 text-center text-[#64748B]">
              <FileText className="w-10 h-10 mx-auto mb-3 text-[#CBD5E1]" />
              <p className="text-sm font-medium text-[#1E293B]">{debouncedSearch ? "No requests match your search" : `No ${statusFilter !== "all" ? statusFilter.toLowerCase() : ""} leave requests found`}</p>
              <Button variant="outline" size="sm" className="mt-4" disabled={isLoading} onClick={() => void loadRequests()}>
                <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${isLoading ? "animate-spin" : ""}`} />
                Refresh
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#F8FAFC]">
                    <TableHead className="w-12">#</TableHead>
                    <TableHead className="w-48">Student</TableHead>
                    <TableHead className="w-32">Hostel</TableHead>
                    <TableHead className="w-32">Leave Type</TableHead>
                    <TableHead className="w-36">Dates</TableHead>
                    <TableHead className="w-24">Days</TableHead>
                    <TableHead className="w-32">Status</TableHead>
                    <TableHead className="w-32">Submitted</TableHead>
                    <TableHead className="w-48">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRequests.map((request, index) => (
                    <TableRow key={request.id} className="hover:bg-[#F8FAFC] border-t border-[#F1F5F9]">
                      <TableCell className="text-sm text-[#94A3B8] font-medium">{index + 1}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A]">
                            <User className="w-4 h-4" />
                          </div>
                          <div>
                            <p className="font-medium text-[#1E293B]">{request.student.fullName}</p>
                            <p className="text-xs text-[#64748B]">{request.student.studentId}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">
                        {request.student.hostelAllocation ? (
                          <>
                            <p className="font-medium text-[#1E293B]">{request.student.hostelAllocation.room.block.name}</p>
                            <p className="text-xs text-[#64748B]">Room {request.student.hostelAllocation.room.roomNumber} • Bed {request.student.hostelAllocation.bed.bedNumber}</p>
                          </>
                        ) : (
                          <span className="text-xs text-[#94A3B8]">Not allocated</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className={`${getTypeColor(request.leaveType)} font-medium`}>
                          {getTypeLabel(request.leaveType)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm">
                        <p className="font-medium text-[#1E293B]">{formatDate(request.startDate)}</p>
                        <p className="text-xs text-[#64748B]">to {formatDate(request.endDate)}</p>
                      </TableCell>
                      <TableCell className="text-center font-bold text-[#123B5A]">{request.totalDays}</TableCell>
                      <TableCell>
                        <Badge variant="secondary" className={`${getStatusColor(request.status)} font-medium`}>
                          <span className="flex items-center gap-1">
                            {getStatusIcon(request.status)}
                            {request.status}
                          </span>
                        </Badge>
                        {request.parentApprovalStatus && request.parentApprovalStatus !== "PENDING" && (
                          <Badge variant="secondary" className={`ml-1 text-[10px] ${request.parentApprovalStatus === "APPROVED" ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>
                            Parent: {request.parentApprovalStatus}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-[#64748B]">{formatDateTime(request.submittedAt)}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-[#64748B] hover:text-[#123B5A]"
                            onClick={() => setSelectedRequest(request)}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                          {request.status === "PENDING" && (
                            <>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-[#16A34A] hover:bg-[#16A34A]/10"
                                onClick={() => openReviewDialog(request, "approve")}
                              >
                                <CheckCircle className="w-3.5 h-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 text-[#DC2626] hover:bg-[#DC2626]/10"
                                onClick={() => openReviewDialog(request, "reject")}
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </Button>
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Request Detail Dialog */}
      <Dialog open={!!selectedRequest} onOpenChange={open => !open && setSelectedRequest(null)}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          {selectedRequest && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center justify-between">
                  <span>Leave Request Details</span>
                  <Badge variant="secondary" className={`${getStatusColor(selectedRequest.status)}`}>
                    {selectedRequest.status}
                  </Badge>
                </DialogTitle>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                {/* Student Info */}
                <div className="p-4 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0]">
                  <h4 className="font-semibold text-[#1E293B] mb-3 flex items-center gap-2">
                    <User className="w-4 h-4 text-[#123B5A]" />
                    Student Information
                  </h4>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div><span className="text-[#64748B]">Name:</span> <span className="font-medium ml-2">{selectedRequest.student.fullName}</span></div>
                    <div><span className="text-[#64748B]">Student ID:</span> <span className="font-medium ml-2">{selectedRequest.student.studentId}</span></div>
                    <div><span className="text-[#64748B]">Program:</span> <span className="font-medium ml-2">{selectedRequest.student.program?.name}</span></div>
                    <div><span className="text-[#64748B]">Batch:</span> <span className="font-medium ml-2">{selectedRequest.student.batch?.name}</span></div>
                    <div><span className="text-[#64748B]">Email:</span> <span className="font-medium ml-2">{selectedRequest.student.email || "-"}</span></div>
                    <div><span className="text-[#64748B]">Phone:</span> <span className="font-medium ml-2">{selectedRequest.student.phone || "-"}</span></div>
                  </div>
                  {selectedRequest.student.hostelAllocation && (
                    <div className="mt-3 p-3 bg-white rounded border border-[#E2E8F0]">
                      <p className="font-medium text-[#1E293B]">Hostel Allocation</p>
                      <div className="grid grid-cols-3 gap-2 mt-2 text-sm">
                        <div><span className="text-[#64748B]">Block:</span> <span className="font-medium ml-2">{selectedRequest.student.hostelAllocation.room.block.name}</span></div>
                        <div><span className="text-[#64748B]">Room:</span> <span className="font-medium ml-2">{selectedRequest.student.hostelAllocation.room.roomNumber}</span></div>
                        <div><span className="text-[#64748B]">Bed:</span> <span className="font-medium ml-2">{selectedRequest.student.hostelAllocation.bed.bedNumber}</span></div>
                      </div>
                    </div>
                  )}
                  {selectedRequest.student.parent && (
                    <div className="mt-3 p-3 bg-white rounded border border-[#E2E8F0]">
                      <p className="font-medium text-[#1E293B]">Parent/Guardian</p>
                      <div className="grid grid-cols-2 gap-2 mt-2 text-sm">
                        <div><span className="text-[#64748B]">Name:</span> <span className="font-medium ml-2">{selectedRequest.student.parent.fullName}</span></div>
                        <div><span className="text-[#64748B]">Phone:</span> <span className="font-medium ml-2">{selectedRequest.student.parent.phone || "-"}</span></div>
                        <div><span className="text-[#64748B]">Email:</span> <span className="font-medium ml-2">{selectedRequest.student.parent.email || "-"}</span></div>
                        <div>
                          <span className="text-[#64748B]">Approval:</span>
                          <Badge variant="secondary" className={`ml-2 ${selectedRequest.parentApprovalStatus === "APPROVED" ? "bg-green-100 text-green-800" : selectedRequest.parentApprovalStatus === "REJECTED" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>
                            {selectedRequest.parentApprovalStatus || "PENDING"}
                          </Badge>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Leave Details */}
                <div className="p-4 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0]">
                  <h4 className="font-semibold text-[#1E293B] mb-3 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#123B5A]" />
                    Leave Details
                  </h4>
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div><span className="text-[#64748B]">Leave Type:</span>
                      <Badge variant="secondary" className={`${getTypeColor(selectedRequest.leaveType)} ml-2`}>
                        {getTypeLabel(selectedRequest.leaveType)}
                      </Badge>
                    </div>
                    <div><span className="text-[#64748B]">Total Days:</span> <span className="font-medium ml-2">{selectedRequest.totalDays}</span></div>
                    <div><span className="text-[#64748B]">Start Date:</span> <span className="font-medium ml-2">{formatDate(selectedRequest.startDate)}</span></div>
                    <div><span className="text-[#64748B]">End Date:</span> <span className="font-medium ml-2">{formatDate(selectedRequest.endDate)}</span></div>
                    {selectedRequest.destination && (
                      <div className="col-span-2"><span className="text-[#64748B]">Destination:</span> <span className="font-medium ml-2">{selectedRequest.destination}</span></div>
                    )}
                    {selectedRequest.contactAddress && (
                      <div className="col-span-2"><span className="text-[#64748B]">Contact Address:</span> <span className="font-medium ml-2">{selectedRequest.contactAddress}</span></div>
                    )}
                    {selectedRequest.contactPhone && (
                      <div><span className="text-[#64748B]">Contact Phone:</span> <span className="font-medium ml-2">{selectedRequest.contactPhone}</span></div>
                    )}
                    <div className="col-span-2">
                      <span className="text-[#64748B]">Reason:</span>
                      <p className="mt-1 p-3 bg-white rounded border border-[#E2E8F0] text-sm">{selectedRequest.reason}</p>
                    </div>
                  </div>
                </div>

                {/* Documents */}
                {selectedRequest.documents && selectedRequest.documents.length > 0 && (
                  <div className="p-4 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0]">
                    <h4 className="font-semibold text-[#1E293B] mb-3 flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[#123B5A]" />
                      Supporting Documents
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {selectedRequest.documents.map(doc => (
                        <Link
                          key={doc.id}
                          href={doc.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-2 px-3 py-2 bg-white rounded border border-[#E2E8F0] text-sm hover:border-[#123B5A] transition-colors"
                        >
                          <FileText className="w-4 h-4 text-[#123B5A]" />
                          <span>{doc.name}</span>
                          <span className="text-xs text-[#94A3B8]">({doc.type})</span>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}

                {/* Review Section */}
                {selectedRequest.status === "PENDING" && reviewAction && (
                  <div className="p-4 bg-[#FEF3C7] rounded-lg border border-[#FCD34D]">
                    <h4 className="font-semibold text-[#1E293B] mb-3 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-[#F5A000]" />
                      {reviewAction === "approve" ? "Approve" : "Reject"} Request
                    </h4>
                    <Textarea
                      placeholder="Enter review notes (required for rejection)..."
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                      className="mb-3"
                      rows={3}
                    />
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" onClick={() => { setReviewAction(null); setReviewNotes(""); }}>
                        Cancel
                      </Button>
                      <Button
                        variant={reviewAction === "approve" ? "primary" : "destructive"}
                        onClick={() => void handleReview(selectedRequest.id, reviewAction, reviewNotes)}
                        disabled={isSubmittingReview || (reviewAction === "reject" && !reviewNotes.trim())}
                      >
                        {isSubmittingReview ? "Submitting…" : `${reviewAction === "approve" ? "Approve" : "Reject"} Request`}
                      </Button>
                    </div>
                  </div>
                )}

                {/* Review History */}
                {selectedRequest.reviewedAt && (
                  <div className="p-4 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0]">
                    <h4 className="font-semibold text-[#1E293B] mb-3">Review History</h4>
                    <div className="text-sm">
                      <p><span className="text-[#64748B]">Reviewed By:</span> <span className="font-medium ml-2">{selectedRequest.reviewedBy?.fullName}</span></p>
                      <p><span className="text-[#64748B]">Reviewed At:</span> <span className="font-medium ml-2">{formatDateTime(selectedRequest.reviewedAt)}</span></p>
                      {selectedRequest.reviewNotes && (
                        <p><span className="text-[#64748B]">Notes:</span> <span className="font-medium ml-2">{selectedRequest.reviewNotes}</span></p>
                      )}
                    </div>
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setSelectedRequest(null)}>Close</Button>
                {selectedRequest.status === "PENDING" && !reviewAction && (
                  <>
                    <Button variant="destructive" onClick={() => openReviewDialog(selectedRequest, "reject")}>
                      <XCircle className="w-3.5 h-3.5 mr-2" /> Reject
                    </Button>
                    <Button variant="primary" onClick={() => openReviewDialog(selectedRequest, "approve")}>
                      <CheckCircle className="w-3.5 h-3.5 mr-2" /> Approve
                    </Button>
                  </>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
