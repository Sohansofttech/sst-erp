"use client";

import React, { useState, useEffect } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from "@/components/ui/table";
import {
  DoorOpen,
  LogIn,
  LogOut,
  User,
  Building2,
  Search,
  Calendar,
  Clock,
  Download,
  Filter,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MapPin,
  Shield,
  AlertTriangle,
  CheckCircle,
  XCircle,
} from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { format, startOfDay, endOfDay, subDays, addDays } from "date-fns";

interface InOutContentProps {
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
  logs: Array<{
    id: string;
    studentId: string;
    student: {
      id: string;
      fullName: string;
      studentId: string;
      batch?: { name: string };
      program?: { name: string };
      hostelAllocation?: {
        room: { roomNumber: string; block: { name: string; type: string } };
        bed: { bedNumber: string };
      } | null;
    };
    type: "ENTRY" | "EXIT";
    gateId: string;
    gate: { name: string; location: string };
    timestamp: Date | string;
    verifiedBy?: { fullName: string };
    purpose?: string;
    status: "VERIFIED" | "PENDING" | "REJECTED";
    notes?: string;
  }>;
}

export default function InOutContent({ auth, blocks, logs: initialLogs }: InOutContentProps) {
  const [logs, setLogs] = useState(initialLogs);
  const [dateRange, setDateRange] = useState<{ from: Date; to: Date }>({
    from: startOfDay(subDays(new Date(), 7)),
    to: endOfDay(new Date()),
  });
  const [selectedBlockId, setSelectedBlockId] = useState<string>("all");
  const [selectedGateId, setSelectedGateId] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  const debouncedSearch = useDebounce(searchQuery, 300);

  // Load logs with filters
  useEffect(() => {
    loadLogs();
  }, [dateRange, selectedBlockId, selectedGateId, typeFilter, statusFilter]);

  const loadLogs = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("from", format(dateRange.from, "yyyy-MM-dd"));
      params.set("to", format(dateRange.to, "yyyy-MM-dd"));
      if (selectedBlockId !== "all") params.set("blockId", selectedBlockId);
      if (selectedGateId !== "all") params.set("gateId", selectedGateId);
      if (typeFilter !== "all") params.set("type", typeFilter);
      if (statusFilter !== "all") params.set("status", statusFilter);
      params.set("limit", "200");

      const response = await fetch(`/api/admin/security/campus-inout?${params}`);
      if (response.ok) {
        const data = await response.json();
        setLogs(data.logs);
      }
    } catch (error) {
      console.error("Failed to load logs:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const getTypeColor = (type: string) => {
    return type === "ENTRY" ? "bg-green-100 text-green-800" : "bg-blue-100 text-blue-800";
  };

  const getTypeIcon = (type: string) => {
    return type === "ENTRY" ? <LogIn className="w-4 h-4 text-green-600" /> : <LogOut className="w-4 h-4 text-blue-600" />;
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "VERIFIED": return "bg-green-100 text-green-800";
      case "PENDING": return "bg-amber-100 text-amber-800";
      case "REJECTED": return "bg-red-100 text-red-800";
      default: return "bg-gray-100 text-gray-800";
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "VERIFIED": return <CheckCircle className="w-3.5 h-3.5 text-green-600" />;
      case "PENDING": return <Clock className="w-3.5 h-3.5 text-amber-600" />;
      case "REJECTED": return <XCircle className="w-3.5 h-3.5 text-red-600" />;
      default: return <AlertTriangle className="w-3.5 h-3.5 text-gray-600" />;
    }
  };

  // Get unique gates from logs
  const gates = Array.from(new Map(logs.map(l => [l.gateId, l.gate])).values());

  const filteredLogs = logs.filter(log => {
    const matchesSearch = log.student.fullName.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      log.student.studentId.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      log.purpose?.toLowerCase().includes(debouncedSearch.toLowerCase());
    return matchesSearch;
  });

  // Stats
  const stats = {
    total: logs.length,
    entries: logs.filter(l => l.type === "ENTRY").length,
    exits: logs.filter(l => l.type === "EXIT").length,
    pending: logs.filter(l => l.status === "PENDING").length,
    today: logs.filter(l => {
      const logDate = new Date(l.timestamp);
      const today = new Date();
      return logDate.toDateString() === today.toDateString();
    }).length,
  };

  const formatDateTime = (date: Date | string) => {
    return format(new Date(date), "MMM dd, yyyy HH:mm");
  };

  const formatTime = (date: Date | string) => {
    return format(new Date(date), "HH:mm:ss");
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
            Student In/Out Logs
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Monitor and verify student entry/exit movements at hostel gates
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" leftIcon={<Download className="w-4 h-4" />}>
            Export CSV
          </Button>
          <Button variant="outline" leftIcon={<Filter className="w-4 h-4" />} onClick={() => setShowFilters(!showFilters)}>
            Filters
          </Button>
        </div>
      </div>

      {/* Stats Summary */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#64748B] uppercase">Total Logs</p>
              <h3 className="text-2xl font-black text-[#1E293B] mt-1">{stats.total}</h3>
            </div>
            <div className="w-12 h-12 rounded-lg bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A]">
              <DoorOpen className="w-6 h-6" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#16A34A] uppercase flex items-center gap-1">
                <LogIn className="w-3.5 h-3.5" /> Entries
              </p>
              <h3 className="text-2xl font-black text-[#16A34A] mt-1">{stats.entries}</h3>
            </div>
            <div className="w-12 h-12 rounded-lg bg-[#16A34A]/10 flex items-center justify-center text-[#16A34A]">
              <LogIn className="w-6 h-6" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#3B82F6] uppercase flex items-center gap-1">
                <LogOut className="w-3.5 h-3.5" /> Exits
              </p>
              <h3 className="text-2xl font-black text-[#3B82F6] mt-1">{stats.exits}</h3>
            </div>
            <div className="w-12 h-12 rounded-lg bg-[#3B82F6]/10 flex items-center justify-center text-[#3B82F6]">
              <LogOut className="w-6 h-6" />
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
              <p className="text-xs font-semibold text-[#123B5A] uppercase flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" /> Today
              </p>
              <h3 className="text-2xl font-black text-[#123B5A] mt-1">{stats.today}</h3>
            </div>
            <div className="w-12 h-12 rounded-lg bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A]">
              <Calendar className="w-6 h-6" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Quick Filters */}
      <Card className="border-[#E2E8F0] mb-4">
        <CardContent className="p-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Label className="text-xs font-medium text-[#64748B]">Date:</Label>
              <div className="flex items-center gap-1">
                <Input
                  type="date"
                  value={format(dateRange.from, "yyyy-MM-dd")}
                  onChange={(e) => setDateRange(prev => ({ ...prev, from: new Date(e.target.value) }))}
                  className="w-36 text-sm"
                />
                <span className="text-[#94A3B8]">to</span>
                <Input
                  type="date"
                  value={format(dateRange.to, "yyyy-MM-dd")}
                  onChange={(e) => setDateRange(prev => ({ ...prev, to: new Date(e.target.value) }))}
                  className="w-36 text-sm"
                />
              </div>
            </div>

            <Select value={selectedBlockId} onValueChange={setSelectedBlockId} className="w-48">
              <SelectTrigger className="h-8 text-sm">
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

            <Select value={selectedGateId} onValueChange={setSelectedGateId} className="w-48">
              <SelectTrigger className="h-8 text-sm">
                <SelectValue placeholder="All Gates" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Gates</SelectItem>
                {gates.map(gate => (
                  <SelectItem key={gate.id} value={gate.id}>
                    {gate.name} ({gate.location})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={typeFilter} onValueChange={setTypeFilter} className="w-36">
              <SelectTrigger className="h-8 text-sm">
                <SelectValue placeholder="All Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                <SelectItem value="ENTRY">Entry</SelectItem>
                <SelectItem value="EXIT">Exit</SelectItem>
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter} className="w-36">
              <SelectTrigger className="h-8 text-sm">
                <SelectValue placeholder="All Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="VERIFIED">Verified</SelectItem>
                <SelectItem value="PENDING">Pending</SelectItem>
                <SelectItem value="REJECTED">Rejected</SelectItem>
              </SelectContent>
            </Select>

            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
              <Input
                placeholder="Search student, purpose..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 text-sm"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Advanced Filters (Collapsible) */}
      {showFilters && (
        <Card className="border-[#E2E8F0] mb-4 bg-[#F8FAFC]">
          <CardContent className="p-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <Label className="text-xs font-medium text-[#64748B]">Quick Date Presets</Label>
                <div className="flex flex-wrap gap-2 mt-2">
                  <Button variant="outline" size="sm" onClick={() => setDateRange({ from: startOfDay(new Date()), to: endOfDay(new Date()) })}>
                    Today
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setDateRange({ from: startOfDay(subDays(new Date(), 1)), to: endOfDay(subDays(new Date(), 1)) })}>
                    Yesterday
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setDateRange({ from: startOfDay(subDays(new Date(), 7)), to: endOfDay(new Date()) })}>
                    Last 7 Days
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setDateRange({ from: startOfDay(subDays(new Date(), 30)), to: endOfDay(new Date()) })}>
                    Last 30 Days
                  </Button>
                </div>
              </div>
              <div>
                <Label className="text-xs font-medium text-[#64748B]">Current Filters</Label>
                <div className="flex flex-wrap gap-2 mt-2">
                  {selectedBlockId !== "all" && (
                    <Badge variant="secondary" className="gap-1">
                      Block: {blocks.find(b => b.id === selectedBlockId)?.name}
                      <Button variant="ghost" size="icon" className="h-5 w-5 p-0" onClick={() => setSelectedBlockId("all")}>
                        <XCircle className="w-3 h-3" />
                      </Button>
                    </Badge>
                  )}
                  {selectedGateId !== "all" && (
                    <Badge variant="secondary" className="gap-1">
                      Gate: {gates.find(g => g.id === selectedGateId)?.name}
                      <Button variant="ghost" size="icon" className="h-5 w-5 p-0" onClick={() => setSelectedGateId("all")}>
                        <XCircle className="w-3 h-3" />
                      </Button>
                    </Badge>
                  )}
                  {typeFilter !== "all" && (
                    <Badge variant="secondary" className={typeFilter === "ENTRY" ? "bg-green-100 text-green-800" : "bg-blue-100 text-blue-800"} gap-1>
                      {typeFilter}
                      <Button variant="ghost" size="icon" className="h-5 w-5 p-0" onClick={() => setTypeFilter("all")}>
                        <XCircle className="w-3 h-3" />
                      </Button>
                    </Badge>
                  )}
                  {statusFilter !== "all" && (
                    <Badge variant="secondary" className={getStatusColor(statusFilter)} gap-1>
                      {statusFilter}
                      <Button variant="ghost" size="icon" className="h-5 w-5 p-0" onClick={() => setStatusFilter("all")}>
                        <XCircle className="w-3 h-3" />
                      </Button>
                    </Badge>
                  )}
                </div>
              </div>
              <div className="flex items-end">
                <Button variant="outline" size="sm" onClick={() => {
                  setSelectedBlockId("all");
                  setSelectedGateId("all");
                  setTypeFilter("all");
                  setStatusFilter("all");
                }}>
                  Clear All Filters
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      )}

      {/* Logs Table */}
      <Card className="border-[#E2E8F0]">
        <CardContent className="p-0">
          {filteredLogs.length === 0 ? (
            <div className="p-12 text-center text-[#64748B]">
              <DoorOpen className="w-12 h-12 mx-auto mb-4 text-[#CBD5E1]" />
              <p className="text-sm">{debouncedSearch ? "No logs match your search." : "No in/out logs for the selected period."}</p>
              <Button variant="outline" className="mt-4" onClick={loadLogs} leftIcon={<Loader2 className="w-4 h-4" />}>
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
                    <TableHead className="w-32">Type</TableHead>
                    <TableHead className="w-40">Gate</TableHead>
                    <TableHead className="w-40">Date & Time</TableHead>
                    <TableHead className="w-32">Status</TableHead>
                    <TableHead className="w-32">Verified By</TableHead>
                    <TableHead className="w-48">Purpose / Notes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredLogs.map((log, index) => (
                    <TableRow key={log.id} className="hover:bg-[#F8FAFC] border-t border-[#F1F5F9]">
                      <TableCell className="text-sm text-[#94A3B8] font-medium">{index + 1}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A]">
                            <User className="w-4 h-4" />
                          </div>
                          <div>
                            <p className="font-medium text-[#1E293B]">{log.student.fullName}</p>
                            <p className="text-xs text-[#64748B]">{log.student.studentId}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">
                        {log.student.hostelAllocation ? (
                          <>
                            <p className="font-medium text-[#1E293B]">{log.student.hostelAllocation.room.block.name}</p>
                            <p className="text-xs text-[#64748B]">Room {log.student.hostelAllocation.room.roomNumber} • Bed {log.student.hostelAllocation.bed.bedNumber}</p>
                          </>
                        ) : (
                          <span className="text-xs text-[#94A3B8]">Not allocated</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className={`${getTypeColor(log.type)} font-medium`}>
                          <span className="flex items-center gap-1">
                            {getTypeIcon(log.type)}
                            {log.type}
                          </span>
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm">
                        <div className="flex items-center gap-1 text-[#64748B]">
                          <MapPin className="w-3.5 h-3.5" />
                          <span>{log.gate.name}</span>
                        </div>
                        <div className="text-xs text-[#94A3B8]">{log.gate.location}</div>
                      </TableCell>
                      <TableCell className="text-sm font-mono text-[#1E293B]">
                        {formatDateTime(log.timestamp)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className={`${getStatusColor(log.status)} font-medium`}>
                          <span className="flex items-center gap-1">
                            {getStatusIcon(log.status)}
                            {log.status}
                          </span>
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-[#64748B]">
                        {log.verifiedBy?.fullName || (log.status === "PENDING" ? "Pending" : "Auto")}
                      </TableCell>
                      <TableCell className="text-sm text-[#64748B] max-w-[200px] truncate">
                        {log.purpose || log.notes || "-"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pagination placeholder */}
      {filteredLogs.length > 0 && (
        <div className="flex items-center justify-between mt-4 text-sm text-[#64748B]">
          <span>Showing {filteredLogs.length} of {logs.length} logs</span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled>Previous</Button>
            <Button variant="outline" size="sm" disabled>Next</Button>
          </div>
        </div>
      )}
    </div>
  );
}

// Need to import Link
import Link from "next/link";