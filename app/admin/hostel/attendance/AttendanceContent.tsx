"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  CalendarCheck,
  CalendarX,
  Clock,
  Users,
  Building2,
  Search,
  Download,
  Upload,
  Plus,
  Edit,
  ChevronLeft,
  ChevronRight,
  Loader2,
  AlertCircle,
  CheckCircle,
  XCircle,
} from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { format, startOfWeek, endOfWeek, addDays, subDays } from "date-fns";

interface AttendanceContentProps {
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

export default function AttendanceContent({ auth, blocks, attendance: initialAttendance }: AttendanceContentProps) {
  const [attendance, setAttendance] = useState(initialAttendance);
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [selectedBlockId, setSelectedBlockId] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [isLoading, setIsLoading] = useState(false);
  const [editingRecord, setEditingRecord] = useState<typeof attendance[0] | null>(null);
  const [editStatus, setEditStatus] = useState<typeof STATUS_OPTIONS[number]>("PRESENT");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  const debouncedSearch = useDebounce(searchQuery, 300);

  const loadAttendance = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("date", format(selectedDate, "yyyy-MM-dd"));
      if (selectedBlockId !== "all") params.set("blockId", selectedBlockId);

      const response = await fetch(`/api/admin/hostel/attendance?${params}`);
      if (response.ok) {
        const data = await response.json();
        setAttendance(data.attendance);
      }
    } catch (error) {
      console.error("Failed to load attendance:", error);
    } finally {
      setIsLoading(false);
    }
  };

  // Load attendance for selected date/block
  useEffect(() => {
    loadAttendance();
  }, [selectedDate, selectedBlockId, loadAttendance]);

  const handleMarkAttendance = async (recordId: string, status: typeof STATUS_OPTIONS[number]) => {
    try {
      const response = await fetch(`/api/admin/hostel/attendance/${recordId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (response.ok) {
        setAttendance(prev => prev.map(r => r.id === recordId ? { ...r, status } : r));
      }
    } catch (error) {
      console.error("Failed to update attendance:", error);
    }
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
      if (response.ok) {
        loadAttendance();
      }
    } catch (error) {
      console.error("Failed to bulk mark attendance:", error);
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
            Hostel Attendance
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Mark and track daily hostel attendance for residents
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" leftIcon={<Download className="w-4 h-4" />}>
            Export
          </Button>
          <Button variant="outline" leftIcon={<Upload className="w-4 h-4" />}>
            Import
          </Button>
        </div>
      </div>

      {/* Date & Filter Controls */}
      <Card className="border-[#E2E8F0] mb-6">
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center">
            <div className="flex items-center gap-3">
              <Button variant="outline" size="icon" onClick={() => setSelectedDate(subDays(selectedDate, 1))}>
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <div className="px-4 py-2 bg-white border border-[#E2E8F0] rounded-lg min-w-[180px] text-center">
                <p className="text-xs text-[#64748B] uppercase">Date</p>
                <p className="font-bold text-[#1E293B]">{format(selectedDate, "MMM dd, yyyy")}</p>
                <p className="text-xs text-[#64748B]">{format(selectedDate, "EEEE")}</p>
              </div>
              <Button variant="outline" size="icon" onClick={() => setSelectedDate(addDays(selectedDate, 1))}>
                <ChevronRight className="w-4 h-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedDate(new Date())}
                className="ml-2"
              >
                Today
              </Button>
            </div>

            <div className="flex-1 flex flex-col sm:flex-row gap-3">
              <Select value={selectedBlockId} onValueChange={setSelectedBlockId} className="w-full sm:w-56">
                <SelectTrigger>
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
                <SelectTrigger>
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
                  className="pl-10"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-[#64748B] uppercase">Total Residents</p>
            <h3 className="text-2xl font-black text-[#1E293B] mt-1">{stats.total}</h3>
          </CardContent>
        </Card>
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-[#16A34A] uppercase flex items-center gap-1">
              <CheckCircle className="w-3.5 h-3.5" /> Present
            </p>
            <h3 className="text-2xl font-black text-[#16A34A] mt-1">{stats.present}</h3>
            <p className="text-xs text-[#64748B]">{stats.total > 0 ? Math.round((stats.present / stats.total) * 100) : 0}%</p>
          </CardContent>
        </Card>
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-[#DC2626] uppercase flex items-center gap-1">
              <XCircle className="w-3.5 h-3.5" /> Absent
            </p>
            <h3 className="text-2xl font-black text-[#DC2626] mt-1">{stats.absent}</h3>
            <p className="text-xs text-[#64748B]">{stats.total > 0 ? Math.round((stats.absent / stats.total) * 100) : 0}%</p>
          </CardContent>
        </Card>
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-[#F5A000] uppercase flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" /> On Leave
            </p>
            <h3 className="text-2xl font-black text-[#F5A000] mt-1">{stats.onLeave}</h3>
            <p className="text-xs text-[#64748B]">{stats.total > 0 ? Math.round((stats.onLeave / stats.total) * 100) : 0}%</p>
          </CardContent>
        </Card>
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-[#EA580C] uppercase flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5" /> Late
            </p>
            <h3 className="text-2xl font-black text-[#EA580C] mt-1">{stats.late}</h3>
            <p className="text-xs text-[#64748B]">{stats.total > 0 ? Math.round((stats.late / stats.total) * 100) : 0}%</p>
          </CardContent>
        </Card>
      </div>

      {/* Bulk Actions */}
      {filteredAttendance.length > 0 && (
        <Card className="border-[#E2E8F0] mb-4 bg-[#F8FAFC]">
          <CardContent className="p-3 flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-medium text-[#1E293B]">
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
                  onClick={() => handleBulkMark(status)}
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
      <Card className="border-[#E2E8F0]">
        <CardContent className="p-0">
          {filteredAttendance.length === 0 ? (
            <div className="p-12 text-center text-[#64748B]">
              <CalendarCheck className="w-12 h-12 mx-auto mb-4 text-[#CBD5E1]" />
              <p className="text-sm">{debouncedSearch || statusFilter !== "all" ? "No students match your filters." : "No attendance records for this date."}</p>
              <Button variant="outline" className="mt-4" onClick={loadAttendance} leftIcon={<Loader2 className="w-4 h-4" />}>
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
                        {record.student.program?.name} / {record.student.batch?.name}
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
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-[#64748B] hover:text-[#123B5A]">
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
    </div>
  );
}