"use client";

import React, { useState, useEffect } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  Clock,
  Calendar,
  User,
  Building2,
  Search,
  Download,
  Filter,
  ChevronLeft,
  ChevronRight,
  Loader2,
  CheckCircle,
  XCircle,
  AlertTriangle,
  FileText,
  Mail,
  Phone,
  MapPin,
  Eye,
  MoreVertical,
} from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { format, startOfDay, endOfDay, subDays, addDays } from "date-fns";

interface LeaveContentProps {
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
    type: "BOYS" | "GIRLS" | "COED";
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
      email: string;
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
    leaveType: "SHORT_LEAVE" | "LONG_LEAVE" | "MEDICAL" | "EMERGENCY" | "VACATION";
    startDate: Date | string;
    endDate: Date | string;
    totalDays: number;
    reason: string;
    destination?: string;
    contactAddress?: string;
    contactPhone?: string;
    status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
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
const STATUS_OPTIONS = ["PENDING", "APPROVED", "REJECTED", "CANCELLED"] as const;

export default function LeaveContent({ auth, blocks, leaveRequests: initialRequests }: LeaveContentProps) {
  const [requests, setRequests] = useState(initialRequests);
  const [statusFilter, setStatusFilter] = useState<string>("PENDING");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [blockFilter, setBlockFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState<typeof requests[0] | null>(null);
  const [reviewAction, setReviewAction] = useState<"approve" | "reject" | null>(null);
  const [reviewNotes, setReviewNotes] = useState("");

  const debouncedSearch = useDebounce(searchQuery, 300);

  // Load requests with filters
  useEffect(() => {
    loadRequests();
  }, [statusFilter, typeFilter, blockFilter, dateFrom, dateTo]);

  const loadRequests = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (typeFilter !== "all") params.set("leaveType", typeFilter);
      if (blockFilter !== "all") params.set("blockId", blockFilter);
      if (dateFrom) params.set("from", dateFrom);
      if (dateTo) params.set("to", dateTo);
      params.set("limit", "100");

      const response = await fetch(`/api/admin/hostel/leave-requests?${params}`);
      if (response.ok) {
        const data = await response.json();
        setRequests(data.leaveRequests);
      }
    } catch (error) {
      console.error("Failed to load leave requests:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleReview = async (requestId: string, action: "approve" | "reject", notes: string) => {
    try {
      const response = await fetch(`/api/admin/hostel/leave-requests/${requestId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, notes }),
      });
      if (response.ok) {
        const updated = await response.json();
        setRequests(prev => prev.map(r => r.id === requestId ? updated.leaveRequest : r));
        setSelectedRequest(null);
        setReviewAction(null);
        setReviewNotes("");
      }
    } catch (error) {
      console.error("Failed to review request:", error);
    }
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
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0] mb-6">
        <div>
          <Link
            href="/admin/hostel"
            className="text-sm text-[#64748B] hover:text-[#123B5A] transition-colors mb-2 inline-block flex items-center gap-1"
          >
            <Building2 className="w-4 h-4" />
            Back to Dashboard
          </Link>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight">
            Leave & Outpass Requests
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Review and manage student hostel leave requests and outpasses
          </p>
        </div>
        <Button variant="outline" leftIcon={<Download className="w-4 h-4" />}>
          Export
        </Button>
      </div>

      {/* Stats Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#64748B] uppercase">Total Requests</p>
              <h3 className="text-2xl font-black text-[#1E293B] mt-1">{stats.total}</h3>
            </div>
            <div className="w-12 h-12 rounded-lg bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A]">
              <FileText className="w-6 h-6" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#F5A000] uppercase flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> Pending
              </p>
              <h3 className="text-2xl font-black text-[#F5A000] mt-1">{stats.pending}</h3>
            </div>
            <div className="w-12 h-12 rounded-lg bg-[#F5A000]/10 flex items-center justify-center text-[#F5A000]">
              <Clock className="w-6 h-6" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#16A34A] uppercase flex items-center gap-1">
                <CheckCircle className="w-3.5 h-3.5" /> Approved
              </p>
              <h3 className="text-2xl font-black text-[#16A34A] mt-1">{stats.approved}</h3>
            </div>
            <div className="w-12 h-12 rounded-lg bg-[#16A34A]/10 flex items-center justify-center text-[#16A34A]">
              <CheckCircle className="w-6 h-6" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#DC2626] uppercase flex items-center gap-1">
                <XCircle className="w-3.5 h-3.5" /> Rejected
              </p>
              <h3 className="text-2xl font-black text-[#DC2626] mt-1">{stats.rejected}</h3>
            </div>
            <div className="w-12 h-12 rounded-lg bg-[#DC2626]/10 flex items-center justify-center text-[#DC2626]">
              <XCircle className="w-6 h-6" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card className="border-[#E2E8F0] mb-4">
        <CardContent className="p-3">
          <div className="flex flex-wrap items-center gap-3">
            <Tabs value={statusFilter} onValueChange={setStatusFilter} className="flex gap-1">
              <TabsList className="bg-transparent p-0">
                <TabsTrigger value="all" className="px-3 py-1.5 text-xs">All</TabsTrigger>
                <TabsTrigger value="PENDING" className="px-3 py-1.5 text-xs">Pending</TabsTrigger>
                <TabsTrigger value="APPROVED" className="px-3 py-1.5 text-xs">Approved</TabsTrigger>
                <TabsTrigger value="REJECTED" className="px-3 py-1.5 text-xs">Rejected</TabsTrigger>
              </TabsList>
            </Tabs>

            <Select value={typeFilter} onValueChange={setTypeFilter} className="w-40">
              <SelectTrigger className="h-8 text-sm">
                <SelectValue placeholder="All Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                {LEAVE_TYPES.map(type => (
                  <SelectItem key={type} value={type}>{getTypeLabel(type)}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={blockFilter} onValueChange={setBlockFilter} className="w-48">
              <SelectTrigger className="h-8 text-sm">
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
              <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="w-36 text-sm" />
              <Label className="text-xs text-[#64748B]">To:</Label>
              <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="w-36 text-sm" />
            </div>

            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
              <Input
                placeholder="Search student, reason..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 text-sm"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Requests Table */}
      <Card className="border-[#E2E8F0]">
        <CardContent className="p-0">
          {filteredRequests.length === 0 ? (
            <div className="p-12 text-center text-[#64748B]">
              <FileText className="w-12 h-12 mx-auto mb-4 text-[#CBD5E1]" />
              <p className="text-sm">{debouncedSearch ? "No requests match your search." : `No ${statusFilter !== "all" ? statusFilter.toLowerCase() : ""} leave requests found.`}</p>
              <Button variant="outline" className="mt-4" onClick={loadRequests} leftIcon={<Loader2 className="w-4 h-4" />}>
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
                    <div><span className="text-[#64748B]">Email:</span> <span className="font-medium ml-2">{selectedRequest.student.email}</span></div>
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
                        onClick={() => handleReview(selectedRequest.id, reviewAction, reviewNotes)}
                        disabled={reviewAction === "reject" && !reviewNotes.trim()}
                      >
                        {reviewAction === "approve" ? "Approve" : "Reject"} Request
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

// Need to import Link
import Link from "next/link";