"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  CalendarCheck,
  Clock,
  Users,
  Building2,
  Search,
  Download,
  Edit,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  AlertCircle,
  CheckCircle,
  XCircle,
} from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { format, addDays, subDays } from "date-fns";
import { LatestRequestTracker, readApiCollection, readApiError } from "@/lib/hostel/api-collections";
import { SummaryMetricCard } from "@/components/shared/InteractiveSummaryCard";
import { HostelUnavailableState } from "@/components/hostel/HostelUnavailableState";

interface AttendanceContentProps {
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
    _count?: { rooms: number };
  }>;
  attendance: Array<{
    id: string;
    studentId: string;
    student: {
      id: string;
      fullName: string | null;
      studentId: string;
      batch?: { name: string };
      program?: { name: string };
    };
    blockId?: string | null;
    block?: { name: string; type?: string } | null;
    roomId?: string | null;
    room?: { roomNumber: string; floor?: number | null } | null;
    bedId?: string | null;
    bed?: { bedNumber: string } | null;
    status: string;
    checkInTime?: Date | string;
    checkOutTime?: Date | string;
    markedBy?: { fullName: string } | null;
    markedAt?: Date | string;
    notes?: string | null;
  }>;
}

const STATUS_OPTIONS = ["PRESENT", "ABSENT", "ON_LEAVE", "LATE"] as const;

export default function AttendanceContent({ embedded = false, initialError = null, auth, blocks, attendance: initialAttendance }: AttendanceContentProps) {
  const [attendance, setAttendance] = useState(Array.isArray(initialAttendance) ? initialAttendance : []);
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [selectedBlockId, setSelectedBlockId] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(initialError ?? null);
  const [schemaUnavailable, setSchemaUnavailable] = useState<boolean>(
    Boolean(initialError && /not installed|migration/i.test(initialError)),
  );
  const [editingRecord, setEditingRecord] = useState<AttendanceContentProps["attendance"][number] | null>(null);
  const [editStatus, setEditStatus] = useState<string>("PRESENT");
  const [editNotes, setEditNotes] = useState<string>("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const requestTracker = useRef(new LatestRequestTracker());
  const initialFilterKeyRef = useRef(`${format(selectedDate, "yyyy-MM-dd")}:all`);
  const loadedFilterKeyRef = useRef<string | null>(null);
  const hasMountedRef = useRef(false);

  const debouncedSearch = useDebounce(searchQuery, 300);

  const [prevInitialAttendance, setPrevInitialAttendance] = useState(initialAttendance);
  if (initialAttendance !== prevInitialAttendance) {
    setPrevInitialAttendance(initialAttendance);
    if (Array.isArray(initialAttendance)) {
      setAttendance(initialAttendance);
    }
  }

  const loadAttendance = useCallback(async (signal?: AbortSignal) => {
    const requestId = requestTracker.current.begin();
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("date", format(selectedDate, "yyyy-MM-dd"));
      if (selectedBlockId !== "all") params.set("blockId", selectedBlockId);

      const response = await fetch(`/api/admin/hostel/attendance?${params}`, { signal });
      if (!response.ok) {
        throw await readApiError(response, "Hostel attendance endpoint is unavailable for live filter reload.");
      }
      const payload = await response.json();
      const records = readApiCollection<AttendanceContentProps["attendance"][number]>(
        payload,
        ["data", "attendance"],
        "Hostel attendance",
      );
      if (!requestTracker.current.isCurrent(requestId)) return;
      setAttendance(records);
      setSchemaUnavailable(false);
      setLoadError(null);
    } catch (error) {
      if (!requestTracker.current.isCurrent(requestId) || (error instanceof DOMException && error.name === "AbortError")) return;
      const errStatus = (error as { status?: number })?.status;
      if (errStatus === 503) {
        setSchemaUnavailable(true);
        setAttendance([]);
      }
      setLoadError(error instanceof Error ? error.message : "Failed to load hostel attendance.");
    } finally {
      if (requestTracker.current.isCurrent(requestId)) setIsLoading(false);
    }
  }, [selectedDate, selectedBlockId]);

  useEffect(() => {
    const tracker = requestTracker.current;
    const filterKey = `${format(selectedDate, "yyyy-MM-dd")}:${selectedBlockId}`;
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      if (Array.isArray(initialAttendance) && filterKey === initialFilterKeyRef.current) {
        loadedFilterKeyRef.current = filterKey;
        return;
      }
    }
    if (loadedFilterKeyRef.current === filterKey) return;
    loadedFilterKeyRef.current = filterKey;
    const controller = new AbortController();
    void loadAttendance(controller.signal);
    return () => {
      controller.abort();
      tracker.invalidate(tracker.begin());
    };
  }, [selectedDate, selectedBlockId, loadAttendance, initialAttendance]);

  const handleMarkAttendance = async (recordId: string, status: typeof STATUS_OPTIONS[number]) => {
    try {
      const response = await fetch(`/api/admin/hostel/attendance/${recordId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) {
        throw await readApiError(response, "Unable to update attendance record.");
      }
      setAttendance(prev => prev.map(r => r.id === recordId ? { ...r, status } : r));
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to update attendance record.");
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord) return;
    setIsSavingEdit(true);
    try {
      const response = await fetch(`/api/admin/hostel/attendance/${editingRecord.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: editStatus, notes: editNotes }),
      });
      if (!response.ok) {
        throw await readApiError(response, "Unable to update attendance record.");
      }
      setAttendance((prev) =>
        prev.map((r) => (r.id === editingRecord.id ? { ...r, status: editStatus, notes: editNotes.trim() || null } : r)),
      );
      setLoadError(null);
      setEditingRecord(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to update attendance record.");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const exportAttendanceCsv = () => {
    const header = ["Student Name", "Student ID", "Block", "Room", "Bed", "Status", "Notes"];
    const rows = filteredAttendance.map((r) => [
      r.student.fullName || "",
      r.student.studentId || "",
      r.block?.name || "",
      r.room?.roomNumber || "",
      r.bed?.bedNumber || "",
      r.status,
      r.notes || "",
    ]);
    const csv = [header, ...rows]
      .map((cols) => cols.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hostel-attendance-${format(selectedDate, "yyyy-MM-dd")}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleBulkMark = async (status: typeof STATUS_OPTIONS[number]) => {
    const filteredIds = filteredAttendance.map(r => r.id);
    if (filteredIds.length === 0) return;

    try {
      const response = await fetch("/api/admin/hostel/attendance/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordIds: filteredIds, status, date: format(selectedDate, "yyyy-MM-dd") }),
      });
      if (!response.ok) {
        throw await readApiError(response, "Unable to apply bulk attendance update.");
      }
      await loadAttendance();
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to apply bulk attendance update.");
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "PRESENT": return "bg-green-100 text-green-800";
      case "ABSENT": return "bg-red-100 text-red-800";
      case "ON_LEAVE": return "bg-amber-100 text-amber-800";
      case "LATE": return "bg-orange-100 text-orange-800";
      default: return "bg-gray-100 text-gray-800";
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "PRESENT": return <CheckCircle className="w-4 h-4 text-green-600" />;
      case "ABSENT": return <XCircle className="w-4 h-4 text-red-600" />;
      case "ON_LEAVE": return <Clock className="w-4 h-4 text-amber-600" />;
      case "LATE": return <AlertCircle className="w-4 h-4 text-orange-600" />;
      default: return <AlertCircle className="w-4 h-4 text-gray-600" />;
    }
  };

  const filteredAttendance = attendance.filter(record => {
    const query = debouncedSearch.toLowerCase();
    const matchesSearch = (record.student.fullName || "").toLowerCase().includes(query) ||
      (record.student.studentId || "").toLowerCase().includes(query) ||
      (record.room?.roomNumber || "").toLowerCase().includes(query);
    const matchesStatus = statusFilter === "all" || record.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  // Summary stats
  const stats = {
    total: attendance.length,
    present: attendance.filter(r => r.status === "PRESENT").length,
    absent: attendance.filter(r => r.status === "ABSENT").length,
    onLeave: attendance.filter(r => r.status === "ON_LEAVE").length,
    late: attendance.filter(r => r.status === "LATE").length,
  };

  const formatTime = (date?: Date | string) => {
    if (!date) return "-";
    return format(new Date(date), "HH:mm");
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
              Hostel Attendance
            </h1>
            <p className="text-sm text-[#64748B] mt-1">
              Mark and track daily hostel attendance for residents across {auth.institutionName || "your institution"}.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3.5 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
              onClick={() => void loadAttendance()}
              disabled={isLoading}
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
              <span>{isLoading ? "Refreshing…" : "Refresh"}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3.5 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
              onClick={exportAttendanceCsv}
              disabled={filteredAttendance.length === 0}
            >
              <Download className="w-4 h-4" />
              <span>Export</span>
            </Button>
          </div>
        </div>
      )}

      {/* Date & Filter Controls */}
      <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
        <CardContent className="p-4">
          <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center">
            <div className="flex items-center gap-2">
              <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => setSelectedDate(subDays(selectedDate, 1))} aria-label="Previous day">
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <div className="px-4 py-1.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg min-w-[164px] text-center">
                <p className="font-bold text-xs text-[#1E293B]">{format(selectedDate, "MMM dd, yyyy")}</p>
                <p className="text-[11px] text-[#64748B]">{format(selectedDate, "EEEE")}</p>
              </div>
              <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => setSelectedDate(addDays(selectedDate, 1))} aria-label="Next day">
                <ChevronRight className="w-4 h-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-9 rounded-lg text-xs font-semibold"
                onClick={() => setSelectedDate(new Date())}
              >
                Today
              </Button>
            </div>

            <div className="flex-1 flex flex-col sm:flex-row gap-3">
              <Select value={selectedBlockId} onValueChange={setSelectedBlockId} className="w-full sm:w-52">
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="All Blocks" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Blocks</SelectItem>
                  {blocks.map(block => (
                    <SelectItem key={block.id} value={block.id}>
                      {block.name} ({block.type})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={statusFilter} onValueChange={setStatusFilter} className="w-full sm:w-40">
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="PRESENT">Present</SelectItem>
                  <SelectItem value="ABSENT">Absent</SelectItem>
                  <SelectItem value="ON_LEAVE">On Leave</SelectItem>
                  <SelectItem value="LATE">Late</SelectItem>
                </SelectContent>
              </Select>

              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
                <Input
                  placeholder="Search student name, ID, room..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-9 pl-10 text-xs"
                />
              </div>

              {embedded && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 px-3 rounded-lg text-xs font-semibold gap-1.5 shrink-0"
                  onClick={() => void loadAttendance()}
                  disabled={isLoading}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
                  <span>Refresh</span>
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {loadError && !schemaUnavailable && attendance.length > 0 && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="flex-1">{loadError}</span>
          <button
            type="button"
            className="text-xs font-semibold underline underline-offset-2 cursor-pointer"
            onClick={() => void loadAttendance()}
            disabled={isLoading}
          >
            Retry
          </button>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:gap-4">
        <SummaryMetricCard
          label="Total Residents"
          value={schemaUnavailable || (loadError && attendance.length === 0) ? "—" : stats.total}
          description={schemaUnavailable ? "Attendance table unavailable" : loadError && attendance.length === 0 ? "Data unavailable" : "Daily roster count"}
          icon={<Users className="h-5 w-5" />}
          accent="navy"
        />
        <SummaryMetricCard
          label="Present"
          value={schemaUnavailable || (loadError && attendance.length === 0) ? "—" : stats.present}
          description={schemaUnavailable || (loadError && attendance.length === 0) ? "Data unavailable" : `${stats.total > 0 ? Math.round((stats.present / stats.total) * 100) : 0}% attendance`}
          icon={<CheckCircle className="h-5 w-5" />}
          accent="green"
        />
        <SummaryMetricCard
          label="Absent"
          value={schemaUnavailable || (loadError && attendance.length === 0) ? "—" : stats.absent}
          description={schemaUnavailable || (loadError && attendance.length === 0) ? "Data unavailable" : `${stats.total > 0 ? Math.round((stats.absent / stats.total) * 100) : 0}% of roster`}
          icon={<XCircle className="h-5 w-5" />}
          accent="red"
        />
        <SummaryMetricCard
          label="On Leave"
          value={schemaUnavailable || (loadError && attendance.length === 0) ? "—" : stats.onLeave}
          description={schemaUnavailable || (loadError && attendance.length === 0) ? "Data unavailable" : `${stats.total > 0 ? Math.round((stats.onLeave / stats.total) * 100) : 0}% approved leave`}
          icon={<Clock className="h-5 w-5" />}
          accent="amber"
        />
        <SummaryMetricCard
          label="Late"
          value={schemaUnavailable || (loadError && attendance.length === 0) ? "—" : stats.late}
          description={schemaUnavailable || (loadError && attendance.length === 0) ? "Data unavailable" : `${stats.total > 0 ? Math.round((stats.late / stats.total) * 100) : 0}% late check-in`}
          icon={<AlertCircle className="h-5 w-5" />}
          accent="purple"
        />
      </div>

      {/* Bulk Actions */}
      {filteredAttendance.length > 0 && !schemaUnavailable && (
        <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-[#F8FAFC]">
          <CardContent className="p-3 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-semibold text-[#1E293B]">
              {filteredAttendance.length} student(s) filtered
            </span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#64748B]">Bulk mark as:</span>
              {STATUS_OPTIONS.map(status => (
                <Button
                  key={status}
                  variant="outline"
                  size="sm"
                  className={`gap-1 ${getStatusColor(status).replace("bg-", "border-").replace("text-", "text-")}`}
                  onClick={() => void handleBulkMark(status)}
                  disabled={isLoading}
                >
                  {getStatusIcon(status)}
                  <span className="hidden sm:inline">{status}</span>
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Attendance Table */}
      <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
        <CardContent className="p-0">
          {schemaUnavailable || (loadError && filteredAttendance.length === 0) ? (
            <HostelUnavailableState
              insideCard
              variant={schemaUnavailable ? "database" : "error"}
              title={schemaUnavailable ? "Hostel Attendance Unavailable" : "Unable to Load Attendance"}
              description={loadError || "Hostel attendance records could not be retrieved right now."}
              onRetry={() => void loadAttendance()}
              isRetrying={isLoading}
            />
          ) : filteredAttendance.length === 0 ? (
            <div className="p-12 text-center text-[#64748B]">
              <CalendarCheck className="w-10 h-10 mx-auto mb-3 text-[#CBD5E1]" />
              <p className="text-sm font-medium text-[#1E293B]">
                {debouncedSearch || statusFilter !== "all" ? "No students match your filters" : "No attendance records for this date"}
              </p>
              <p className="text-xs text-[#64748B] mt-1">
                {debouncedSearch || statusFilter !== "all" ? "Adjust your search or status filter to view residents." : "Attendance entries will appear once hostel attendance is marked for the selected date."}
              </p>
              <Button variant="outline" size="sm" className="mt-4" disabled={isLoading} onClick={() => void loadAttendance()}>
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
                    <TableHead className="w-32">Block / Room / Bed</TableHead>
                    <TableHead className="w-40">Program / Batch</TableHead>
                    <TableHead className="w-40">Status</TableHead>
                    <TableHead className="w-32">Check-In</TableHead>
                    <TableHead className="w-32">Check-Out</TableHead>
                    <TableHead className="w-32">Marked By</TableHead>
                    <TableHead className="w-48">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredAttendance.map((record, index) => (
                    <TableRow key={record.id} className="hover:bg-[#F8FAFC] border-t border-[#F1F5F9]">
                      <TableCell className="text-sm text-[#94A3B8] font-medium">{index + 1}</TableCell>
                      <TableCell>
                        <div>
                          <p className="font-medium text-[#1E293B]">{record.student.fullName}</p>
                          <p className="text-xs text-[#64748B]">{record.student.studentId}</p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm">
                          <p className="font-medium text-[#1E293B]">{record.block?.name || "-"}</p>
                          <p className="text-xs text-[#64748B]">
                            {record.room ? `Room ${record.room.roomNumber}${record.room.floor != null ? ` • Floor ${record.room.floor}` : ""}` : "-"}
                          </p>
                          {record.bed && <p className="text-xs text-[#94A3B8]">Bed {record.bed.bedNumber}</p>}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm text-[#64748B]">
                        {record.student.program?.name || record.student.batch?.name
                          ? `${record.student.program?.name || "—"} / ${record.student.batch?.name || "—"}`
                          : "—"}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className={`${getStatusColor(record.status)} font-medium`}>
                          <span className="flex items-center gap-1">
                            {getStatusIcon(record.status)}
                            {record.status}
                          </span>
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm text-[#64748B] font-mono">{formatTime(record.checkInTime)}</TableCell>
                      <TableCell className="text-sm text-[#64748B] font-mono">{formatTime(record.checkOutTime)}</TableCell>
                      <TableCell className="text-xs text-[#94A3B8]">
                        {record.markedBy?.fullName || "Auto"}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          {STATUS_OPTIONS.filter(s => s !== record.status).map(status => (
                            <Button
                              key={status}
                              variant="ghost"
                              size="icon"
                              className={`h-7 w-7 ${getStatusColor(status).replace("bg-", "text-")} hover:bg-transparent`}
                              onClick={() => handleMarkAttendance(record.id, status)}
                              disabled={isLoading}
                              title={`Mark as ${status}`}
                            >
                              {getStatusIcon(status)}
                            </Button>
                          ))}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-[#64748B] hover:text-[#123B5A]"
                            title="Edit attendance notes and status"
                            aria-label={`Edit attendance for ${record.student.fullName || "student"}`}
                            onClick={() => {
                              setEditingRecord(record);
                              setEditStatus(record.status);
                              setEditNotes(record.notes || "");
                            }}
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </Button>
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

      <Dialog open={Boolean(editingRecord)} onOpenChange={(open) => { if (!open) setEditingRecord(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Update Hostel Attendance</DialogTitle>
          </DialogHeader>
          {editingRecord && (
            <form onSubmit={handleSaveEdit} className="space-y-4 py-2">
              <div>
                <p className="text-sm font-semibold text-[#1E293B]">{editingRecord.student.fullName}</p>
                <p className="text-xs text-[#64748B]">{editingRecord.student.studentId}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="attendance-status">Status</Label>
                <Select value={editStatus} onValueChange={setEditStatus}>
                  <SelectTrigger id="attendance-status">
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_OPTIONS.map((status) => (
                      <SelectItem key={status} value={status}>{status.replace("_", " ")}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="attendance-notes">Notes</Label>
                <Input
                  id="attendance-notes"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Optional remark"
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditingRecord(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isSavingEdit}>
                  {isSavingEdit ? "Saving…" : "Save Changes"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}