"use client";

import React, { useState, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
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
  RefreshCw,
  MapPin,
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  XCircle,
} from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { format, startOfDay, endOfDay, subDays } from "date-fns";
import { LatestRequestTracker, readApiCollection, readApiError } from "@/lib/hostel/api-collections";
import { SummaryMetricCard } from "@/components/shared/InteractiveSummaryCard";

interface InOutContentProps {
  embedded?: boolean;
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

export default function InOutContent({ embedded = false, auth, blocks, logs: initialLogs }: InOutContentProps) {
  const router = useRouter();
  const [logs, setLogs] = useState(Array.isArray(initialLogs) ? initialLogs : []);
  const [dateRange, setDateRange] = useState<{ from: Date; to: Date }>(() => ({
    from: startOfDay(subDays(new Date(), 7)),
    to: endOfDay(new Date()),
  }));
  const [selectedBlockId, setSelectedBlockId] = useState<string>("all");
  const [selectedGateId, setSelectedGateId] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const requestTracker = useRef(new LatestRequestTracker());

  const debouncedSearch = useDebounce(searchQuery, 300);

  const [prevInitialLogs, setPrevInitialLogs] = useState(initialLogs);
  if (initialLogs !== prevInitialLogs) {
    setPrevInitialLogs(initialLogs);
    if (Array.isArray(initialLogs)) {
      setLogs(initialLogs);
    }
  }

  const loadLogs = useCallback(async () => {
    const requestId = requestTracker.current.begin();
    const roleUpper = (auth.role || "").trim().toUpperCase();
    if (roleUpper === "HOSTEL_WARDEN") {
      // Preserve Warden assigned-block SSR isolation rather than querying global security logs
      router.refresh();
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    try {
      const response = await fetch("/api/admin/gate-management?tab=campus_logs&take=100", {
        signal: controller.signal,
      });
      if (!response.ok) {
        throw await readApiError(response, "Unable to refresh campus in/out logs.");
      }
      const payload = await response.json();
      const rawLogs = readApiCollection<{
        id: string;
        studentId: string;
        logType?: string;
        gateName?: string | null;
        timestamp: Date | string;
        verifiedBy?: string | null;
        student?: { id?: string; fullName?: string | null; rollNumber?: string | null } | null;
      }>(payload, ["data", "logs"], "Campus in/out logs");
      if (!requestTracker.current.isCurrent(requestId)) return;
      setLogs(
        rawLogs.map((log) => ({
          id: log.id,
          studentId: log.studentId,
          student: {
            id: log.student?.id || log.studentId,
            fullName: log.student?.fullName || "Unknown Student",
            studentId: log.student?.rollNumber || log.studentId,
            hostelAllocation: null,
          },
          type: (log.logType === "ENTRY" ? "ENTRY" : "EXIT") as "ENTRY" | "EXIT",
          gateId: log.id,
          gate: { name: log.gateName || "Main Gate", location: "Campus Entrance" },
          timestamp: log.timestamp,
          verifiedBy: log.verifiedBy ? { fullName: log.verifiedBy } : undefined,
          status: "VERIFIED" as const,
        })),
      );
      setLoadError(null);
    } catch (error) {
      if (!requestTracker.current.isCurrent(requestId) || (error instanceof DOMException && error.name === "AbortError")) return;
      setLoadError(error instanceof Error ? error.message : "Unable to refresh campus in/out logs.");
    } finally {
      if (requestTracker.current.isCurrent(requestId)) setIsLoading(false);
    }
  }, [auth.role, router]);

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
  const gates: Array<{ id: string; name: string; location: string }> = Array.from(
    new Map(logs.map(l => [l.gateId, { id: l.gateId, name: l.gate.name, location: l.gate.location }])).values()
  );

  const filteredLogs = logs.filter(log => {
    const query = debouncedSearch.toLowerCase();
    const matchesSearch = !query ||
      log.student.fullName.toLowerCase().includes(query) ||
      log.student.studentId.toLowerCase().includes(query) ||
      log.purpose?.toLowerCase().includes(query);
    const matchesBlock = selectedBlockId === "all" || log.student.hostelAllocation?.room?.block?.name === blocks.find(b => b.id === selectedBlockId)?.name;
    const matchesGate = selectedGateId === "all" || log.gateId === selectedGateId;
    const matchesType = typeFilter === "all" || log.type === typeFilter;
    const matchesStatus = statusFilter === "all" || log.status === statusFilter;
    const logTime = new Date(log.timestamp).getTime();
    const fromTime = Number.isFinite(dateRange.from.getTime()) ? startOfDay(dateRange.from).getTime() : 0;
    const toTime = Number.isFinite(dateRange.to.getTime()) ? endOfDay(dateRange.to).getTime() : Number.MAX_SAFE_INTEGER;
    const matchesDate = Number.isNaN(logTime) || (logTime >= fromTime && logTime <= toTime);
    return matchesSearch && matchesBlock && matchesGate && matchesType && matchesStatus && matchesDate;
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

  const advancedFilters = showFilters ? (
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
      </CardContent>
    </Card>
  ) : null;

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
              In/Out Register
            </h1>
            <p className="text-sm text-[#64748B] mt-1">
              Monitor and verify student entry and exit movements for {auth.institutionName || "your institution"}.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3.5 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
              onClick={() => void loadLogs()}
              disabled={isLoading}
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
              <span>{isLoading ? "Refreshing…" : "Refresh"}</span>
            </Button>
            <Button variant="outline" size="sm" className="h-9 px-3.5 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5">
              <Download className="w-4 h-4" />
              <span>Export CSV</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3.5 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
              onClick={() => setShowFilters(!showFilters)}
            >
              <Filter className="w-4 h-4" />
              <span>Filters</span>
            </Button>
          </div>
        </div>
      )}

      {loadError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="flex-1">{loadError}</span>
          <button
            type="button"
            className="text-xs font-semibold underline underline-offset-2 cursor-pointer"
            onClick={() => void loadLogs()}
            disabled={isLoading}
          >
            Retry
          </button>
        </div>
      )}

      {/* Stats Summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:gap-4">
        <SummaryMetricCard
          label="Total Logs"
          value={stats.total}
          description="Loaded gate records"
          icon={<DoorOpen className="h-5 w-5" />}
          accent="navy"
        />
        <SummaryMetricCard
          label="Entries"
          value={stats.entries}
          description="Campus check-ins"
          icon={<LogIn className="h-5 w-5" />}
          accent="green"
        />
        <SummaryMetricCard
          label="Exits"
          value={stats.exits}
          description="Campus check-outs"
          icon={<LogOut className="h-5 w-5" />}
          accent="indigo"
        />
        <SummaryMetricCard
          label="Pending"
          value={stats.pending}
          description="Awaiting verification"
          icon={<Clock className="h-5 w-5" />}
          accent="amber"
        />
        <SummaryMetricCard
          label="Today"
          value={stats.today}
          description="Movements recorded today"
          icon={<Calendar className="h-5 w-5" />}
          accent="teal"
        />
      </div>

      {/* Quick Filters */}
      <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
        <CardContent className="p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Label className="text-xs font-medium text-[#64748B]">Date:</Label>
              <div className="flex items-center gap-1">
                <Input
                  type="date"
                  value={format(dateRange.from, "yyyy-MM-dd")}
                  onChange={(e) => {
                    const next = new Date(e.target.value);
                    if (!Number.isNaN(next.getTime())) setDateRange(prev => ({ ...prev, from: next }));
                  }}
                  className="h-9 w-36 text-xs"
                />
                <span className="text-[#94A3B8] text-xs">to</span>
                <Input
                  type="date"
                  value={format(dateRange.to, "yyyy-MM-dd")}
                  onChange={(e) => {
                    const next = new Date(e.target.value);
                    if (!Number.isNaN(next.getTime())) setDateRange(prev => ({ ...prev, to: next }));
                  }}
                  className="h-9 w-36 text-xs"
                />
              </div>
            </div>

            <Select value={selectedBlockId} onValueChange={setSelectedBlockId} className="w-44">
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

            <Select value={selectedGateId} onValueChange={setSelectedGateId} className="w-44">
              <SelectTrigger className="h-9 text-xs">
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
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="All Types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                <SelectItem value="ENTRY">Entry</SelectItem>
                <SelectItem value="EXIT">Exit</SelectItem>
              </SelectContent>
            </Select>

            <Select value={statusFilter} onValueChange={setStatusFilter} className="w-36">
              <SelectTrigger className="h-9 text-xs">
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
                className="h-9 pl-10 text-xs"
              />
            </div>

            {embedded && (
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" className="h-9 text-xs font-semibold gap-1.5" onClick={() => setShowFilters(!showFilters)}>
                  <Filter className="w-3.5 h-3.5" />
                  <span>Filters</span>
                </Button>
                <Button variant="outline" size="sm" className="h-9 text-xs font-semibold gap-1.5" onClick={() => void loadLogs()} disabled={isLoading}>
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
                  <span>Refresh</span>
                </Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Advanced Filters (Collapsible) */}
      {advancedFilters}

      {/* Logs Table */}
      <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
        <CardContent className="p-0">
          {filteredLogs.length === 0 ? (
            <div className="p-12 text-center text-[#64748B]">
              <DoorOpen className="w-10 h-10 mx-auto mb-3 text-[#CBD5E1]" />
              <p className="text-sm font-medium text-[#1E293B]">
                {debouncedSearch ? "No logs match your search" : "No in/out logs for the selected period"}
              </p>
              <p className="text-xs text-[#64748B] mt-1">
                {debouncedSearch ? "Try adjusting your search or filter selections." : "Campus entry and exit records will appear here as gate activity is recorded."}
              </p>
              <Button variant="outline" size="sm" className="mt-4" disabled={isLoading} onClick={() => void loadLogs()}>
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
                </TableBody>
              </Table>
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