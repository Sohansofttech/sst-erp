"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableHeader, TableBody, TableRow, TableCell, TableHead } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Wrench,
  Building2,
  Search,
  Download,
  RefreshCw,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Clock,
  Hammer,
  User,
  Plus,
  Eye,
  Star,
  AlertCircle,
  MapPin,
  Image as ImageIcon,
} from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { format } from "date-fns";
import { LatestRequestTracker, loadMaintenanceTicketCollections, readApiError, readApiRecord } from "@/lib/hostel/api-collections";
import { SummaryMetricCard } from "@/components/shared/InteractiveSummaryCard";
import { HostelUnavailableState } from "@/components/hostel/HostelUnavailableState";

interface MaintenanceContentProps {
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
  tickets: Array<{
    id: string;
    ticketNumber: string;
    title: string;
    description: string;
    category: string;
    priority: string;
    status: string;
    blockId?: string | null;
    block?: { name: string; type?: string } | null;
    roomId?: string | null;
    room?: { roomNumber: string; floor?: number | null } | null;
    bedId?: string | null;
    bed?: { bedNumber: string } | null;
    reportedById: string;
    reportedBy: { fullName: string; studentId?: string; email?: string };
    assignedToId?: string | null;
    assignedTo?: { fullName: string; email?: string } | null;
    estimatedCost?: number | null;
    actualCost?: number | null;
    images?: Array<{ id: string; url: string; caption?: string }>;
    createdAt: Date | string;
    updatedAt: Date | string;
    resolvedAt?: Date | string | null;
    closedAt?: Date | string | null;
    resolutionNotes?: string | null;
  }>;
  initialStatusFilter?: string;
}

const CATEGORIES = ["PLUMBING", "ELECTRICAL", "CARPENTRY", "HVAC", "CLEANING", "OTHER"] as const;
const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
const STATUSES = ["OPEN", "ASSIGNED", "IN_PROGRESS", "ON_HOLD", "RESOLVED", "CLOSED"] as const;

function filterInitialTickets(
  initialTickets: MaintenanceContentProps["tickets"],
  initialStatusFilter: string,
) {
  if (initialStatusFilter === "OPEN") {
    return initialTickets.filter((ticket) => ticket.status === "OPEN");
  }
  if (initialStatusFilter === "PENDING") {
    return initialTickets.filter((ticket) => ["OPEN", "ASSIGNED", "IN_PROGRESS"].includes(ticket.status));
  }
  return initialTickets;
}

export default function MaintenanceContent({ embedded = false, initialError = null, auth, blocks, tickets: initialTickets, initialStatusFilter = "OPEN" }: MaintenanceContentProps) {
  const [tickets, setTickets] = useState<MaintenanceContentProps["tickets"]>(() =>
    Array.isArray(initialTickets) ? filterInitialTickets(initialTickets, initialStatusFilter) : [],
  );
  const [statusFilter, setStatusFilter] = useState<string>(initialStatusFilter);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [blockFilter, setBlockFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(
    initialError ?? (Array.isArray(initialTickets) ? null : "Initial maintenance data was invalid. Retrying from the server."),
  );
  const [schemaUnavailable, setSchemaUnavailable] = useState<boolean>(
    Boolean(initialError && /not installed|migration/i.test(initialError)),
  );
  const requestTracker = useRef(new LatestRequestTracker());
  const hasMountedRef = useRef(false);
  const [selectedTicket, setSelectedTicket] = useState<typeof tickets[0] | null>(null);
  const [action, setAction] = useState<"assign" | "updateStatus" | null>(null);
  const [actionData, setActionData] = useState({ assignedToId: "", status: "" });
  const [technicians, setTechnicians] = useState<Array<{ id: string; fullName: string; role?: string }>>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [creatingTicket, setCreatingTicket] = useState(false);
  const [newTicket, setNewTicket] = useState({
    blockId: "none",
    title: "",
    description: "",
    category: "PLUMBING" as (typeof CATEGORIES)[number],
    priority: "MEDIUM" as (typeof PRIORITIES)[number],
  });
  const [techniciansLoading, setTechniciansLoading] = useState(false);
  const [techniciansError, setTechniciansError] = useState<string | null>(null);

  const debouncedSearch = useDebounce(searchQuery, 300);

  const loadTickets = useCallback(async (signal?: AbortSignal) => {
    const requestId = requestTracker.current.begin();
    setIsLoading(true);
    try {
      const records = await loadMaintenanceTicketCollections<MaintenanceContentProps["tickets"][number]>(fetch, {
        status: statusFilter,
        category: categoryFilter,
        priority: priorityFilter,
        blockId: blockFilter,
      }, signal);
      if (!requestTracker.current.isCurrent(requestId)) return;
      setTickets(records.map((ticket) => ({
          ...ticket,
          ticketNumber: ticket?.ticketNumber || `MT-${String(ticket?.id || "unknown").slice(0, 6).toUpperCase()}`,
          title: ticket?.title || "Untitled maintenance request",
          description: ticket?.description || "",
          status: ticket?.status || "OPEN",
          priority: ticket?.priority || "MEDIUM",
          reportedBy: { ...ticket?.reportedBy, fullName: ticket?.reportedBy?.fullName || "Staff" },
          images: Array.isArray(ticket?.images) ? ticket.images : [],
        })));
      setSchemaUnavailable(false);
      setLoadError(null);
    } catch (error) {
      if (!requestTracker.current.isCurrent(requestId) || (error instanceof DOMException && error.name === "AbortError")) return;
      const errStatus = (error as { status?: number })?.status;
      if (errStatus === 503) {
        setSchemaUnavailable(true);
        setTickets([]);
      }
      const message = error instanceof Error ? error.message : "Unable to load maintenance tickets.";
      setLoadError(message);
      console.error("Failed to load tickets:", error);
    } finally {
      if (requestTracker.current.isCurrent(requestId)) setIsLoading(false);
    }
  }, [statusFilter, categoryFilter, priorityFilter, blockFilter]);

  const [prevInitialTickets, setPrevInitialTickets] = useState(initialTickets);
  if (initialTickets !== prevInitialTickets) {
    setPrevInitialTickets(initialTickets);
    if (
      Array.isArray(initialTickets) &&
      statusFilter === initialStatusFilter &&
      categoryFilter === "all" &&
      priorityFilter === "all" &&
      blockFilter === "all"
    ) {
      setTickets(filterInitialTickets(initialTickets, initialStatusFilter));
    }
  }

  const loadedFilterKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const tracker = requestTracker.current;
    const filterKey = `${statusFilter}|${categoryFilter}|${priorityFilter}|${blockFilter}`;
    const onInitialDefaults =
      statusFilter === initialStatusFilter &&
      categoryFilter === "all" &&
      priorityFilter === "all" &&
      blockFilter === "all";
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      if (Array.isArray(initialTickets) && onInitialDefaults) {
        loadedFilterKeyRef.current = filterKey;
        return;
      }
    }
    if (loadedFilterKeyRef.current === filterKey) return;
    loadedFilterKeyRef.current = filterKey;
    const controller = new AbortController();
    void loadTickets(controller.signal);
    return () => {
      controller.abort();
      tracker.invalidate(tracker.begin());
    };
  }, [loadTickets, initialTickets, initialStatusFilter, statusFilter, categoryFilter, priorityFilter, blockFilter]);

  const handleAction = async (ticketId: string) => {
    if (!action) return;
    try {
      const body = action === "assign"
        ? { ticketId, assignedToId: actionData.assignedToId }
        : { ticketId, status: actionData.status };

      const response = await fetch("/api/admin/hostel/maintenance", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!response.ok) throw await readApiError(response, "Unable to update the maintenance ticket.");
      {
        const updatedTicket = readApiRecord<Record<string, any>>(await response.json(), ["data", "ticket"], "Maintenance ticket");
        setTickets((current) => current.flatMap((ticket) => {
          if (ticket.id !== ticketId) return [ticket];
          if (statusFilter === "PENDING" && !["OPEN", "ASSIGNED", "IN_PROGRESS"].includes(updatedTicket.status)) return [];
          return [{
            ...ticket,
            ...updatedTicket,
            ticketNumber: updatedTicket.ticketNumber || ticket.ticketNumber,
            reportedBy: { ...ticket.reportedBy, ...updatedTicket.reportedBy, fullName: updatedTicket.reportedBy?.fullName || ticket.reportedBy.fullName || "Staff" },
          }];
        }));
        setSelectedTicket(null);
        setAction(null);
        setActionData({ assignedToId: "", status: "" });
      }
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to update the maintenance ticket.");
      console.error("Failed to perform action:", error);
    }
  };

  const loadTechnicians = async () => {
    setTechniciansLoading(true);
    setTechniciansError(null);
    try {
      const response = await fetch("/api/admin/hostel/maintenance?resource=assignees");
      if (!response.ok) throw await readApiError(response, "Unable to load assignable staff.");
      const payload = await response.json();
      const eligible = Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload?.eligibleStaff)
          ? payload.eligibleStaff
          : [];
      setTechnicians(
        eligible
          .filter((person: any) => person && typeof person.id === "string")
          .map((person: any) => ({
            id: person.id,
            fullName: person.fullName || person.email || "Staff member",
            role: typeof person.role === "string" ? person.role : undefined,
          })),
      );
    } catch (error) {
      setTechnicians([]);
      setTechniciansError(error instanceof Error ? error.message : "Unable to load assignable staff.");
    } finally {
      setTechniciansLoading(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTicket.title.trim() || !newTicket.description.trim()) return;
    setCreatingTicket(true);
    try {
      const response = await fetch("/api/admin/hostel/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          blockId: newTicket.blockId !== "none" ? newTicket.blockId : undefined,
          title: newTicket.title.trim(),
          description: newTicket.description.trim(),
          category: newTicket.category,
          priority: newTicket.priority,
        }),
      });
      if (!response.ok) {
        throw await readApiError(response, "Unable to create maintenance ticket.");
      }
      const created = readApiRecord<Record<string, any>>(await response.json(), ["data", "ticket"], "Maintenance ticket");
      const hydratedTicket: MaintenanceContentProps["tickets"][number] = {
        ...(created as any),
        ticketNumber: created.ticketNumber || `MT-${String(created.id).slice(0, 6).toUpperCase()}`,
        reportedBy: created.reportedBy?.fullName ? created.reportedBy : { fullName: auth.fullName || "Staff" },
        assignedTo: created.assignedTo || null,
        images: Array.isArray(created.images) ? created.images : [],
      };
      setTickets((current) => [hydratedTicket, ...current]);
      setLoadError(null);
      setCreateOpen(false);
      setNewTicket({ blockId: "none", title: "", description: "", category: "PLUMBING", priority: "MEDIUM" });
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to create maintenance ticket.");
    } finally {
      setCreatingTicket(false);
    }
  };

  const exportMaintenanceCsv = () => {
    const header = ["Ticket #", "Title", "Category", "Priority", "Status", "Block", "Reported By", "Assigned To"];
    const rows = filteredTickets.map((t) => [
      t.ticketNumber,
      t.title,
      t.category,
      t.priority,
      t.status,
      t.block?.name || "",
      t.reportedBy.fullName,
      t.assignedTo?.fullName || "",
    ]);
    const csv = [header, ...rows]
      .map((cols) => cols.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hostel-maintenance-tickets.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const openActionDialog = (ticket: typeof tickets[0], actionType: "assign" | "updateStatus") => {
    setSelectedTicket(ticket);
    setAction(actionType);
    if (actionType === "updateStatus") {
      setActionData(prev => ({ ...prev, status: ticket.status }));
    }
    if (actionType === "assign") {
      void loadTechnicians();
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "OPEN": return "bg-red-100 text-red-800";
      case "ASSIGNED": return "bg-blue-100 text-blue-800";
      case "IN_PROGRESS": return "bg-amber-100 text-amber-800";
      case "ON_HOLD": return "bg-gray-100 text-gray-800";
      case "RESOLVED": return "bg-green-100 text-green-800";
      case "CLOSED": return "bg-slate-100 text-slate-800";
      default: return "bg-gray-100 text-gray-800";
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "OPEN": return <AlertCircle className="w-3.5 h-3.5 text-red-600" />;
      case "ASSIGNED": return <User className="w-3.5 h-3.5 text-blue-600" />;
      case "IN_PROGRESS": return <Hammer className="w-3.5 h-3.5 text-amber-600" />;
      case "ON_HOLD": return <Clock className="w-3.5 h-3.5 text-gray-600" />;
      case "RESOLVED": return <CheckCircle className="w-3.5 h-3.5 text-green-600" />;
      case "CLOSED": return <XCircle className="w-3.5 h-3.5 text-slate-600" />;
      default: return <AlertCircle className="w-3.5 h-3.5 text-gray-600" />;
    }
  };

  const getPriorityColor = (priority: string) => {
    switch (priority) {
      case "LOW": return "bg-gray-100 text-gray-800";
      case "MEDIUM": return "bg-blue-100 text-blue-800";
      case "HIGH": return "bg-amber-100 text-amber-800";
      case "URGENT": return "bg-red-100 text-red-800";
      default: return "bg-gray-100 text-gray-800";
    }
  };

  const getPriorityIcon = (priority: string) => {
    switch (priority) {
      case "LOW": return <Star className="w-3.5 h-3.5 text-gray-600" />;
      case "MEDIUM": return <Star className="w-3.5 h-3.5 text-blue-600" />;
      case "HIGH": return <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />;
      case "URGENT": return <AlertTriangle className="w-3.5 h-3.5 text-red-600" />;
      default: return <Star className="w-3.5 h-3.5 text-gray-600" />;
    }
  };

  const getCategoryLabel = (category: string) => {
    return category.replace("_", " ");
  };

  const filteredTickets = tickets.filter(ticket => {
    const matchesSearch = ticket.title.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      ticket.description.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      ticket.ticketNumber.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      ticket.reportedBy.fullName.toLowerCase().includes(debouncedSearch.toLowerCase());
    return matchesSearch;
  });

  // Stats
  const stats = {
    total: tickets.length,
    open: tickets.filter(t => t.status === "OPEN").length,
    inProgress: tickets.filter(t => t.status === "IN_PROGRESS").length,
    resolved: tickets.filter(t => t.status === "RESOLVED").length,
    urgent: tickets.filter(t => t.priority === "URGENT").length,
  };

  const formatDate = (date: Date | string) => {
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
              Maintenance Tickets
            </h1>
            <p className="text-sm text-[#64748B] mt-1">
              Track and manage hostel maintenance requests and repairs across {auth.institutionName || "your institution"}.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3.5 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
              onClick={() => void loadTickets()}
              disabled={isLoading}
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? "animate-spin" : ""}`} />
              <span>{isLoading ? "Refreshing…" : "Refresh"}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-3.5 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
              onClick={exportMaintenanceCsv}
              disabled={filteredTickets.length === 0}
            >
              <Download className="w-4 h-4" />
              <span>Export</span>
            </Button>
            {!schemaUnavailable && !(loadError && tickets.length === 0) && (
              <Button
                variant="primary"
                size="sm"
                className="h-9 px-3.5 rounded-lg text-xs font-semibold gap-1.5"
                leftIcon={<Plus className="w-4 h-4" />}
                onClick={() => setCreateOpen(true)}
              >
                Create Ticket
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Stats Summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:gap-4">
        <SummaryMetricCard
          label="Total Tickets"
          value={schemaUnavailable || (loadError && tickets.length === 0) ? "—" : stats.total}
          description={schemaUnavailable ? "Maintenance table unavailable" : loadError && tickets.length === 0 ? "Data unavailable" : "Matching filters"}
          icon={<Wrench className="h-5 w-5" />}
          accent="navy"
        />
        <SummaryMetricCard
          label="Open"
          value={schemaUnavailable || (loadError && tickets.length === 0) ? "—" : stats.open}
          description={schemaUnavailable || (loadError && tickets.length === 0) ? "Data unavailable" : "Unassigned tickets"}
          icon={<AlertCircle className="h-5 w-5" />}
          accent="red"
        />
        <SummaryMetricCard
          label="In Progress"
          value={schemaUnavailable || (loadError && tickets.length === 0) ? "—" : stats.inProgress}
          description={schemaUnavailable || (loadError && tickets.length === 0) ? "Data unavailable" : "Active repairs"}
          icon={<Hammer className="h-5 w-5" />}
          accent="amber"
        />
        <SummaryMetricCard
          label="Resolved"
          value={schemaUnavailable || (loadError && tickets.length === 0) ? "—" : stats.resolved}
          description={schemaUnavailable || (loadError && tickets.length === 0) ? "Data unavailable" : "Completed repairs"}
          icon={<CheckCircle className="h-5 w-5" />}
          accent="green"
        />
        <SummaryMetricCard
          label="Urgent"
          value={schemaUnavailable || (loadError && tickets.length === 0) ? "—" : stats.urgent}
          description={schemaUnavailable || (loadError && tickets.length === 0) ? "Data unavailable" : "High priority attention"}
          icon={<AlertTriangle className="h-5 w-5" />}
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
                <TabsTrigger value="OPEN" className="px-3 py-1.5 text-xs">Open</TabsTrigger>
                <TabsTrigger value="ASSIGNED" className="px-3 py-1.5 text-xs">Assigned</TabsTrigger>
                <TabsTrigger value="IN_PROGRESS" className="px-3 py-1.5 text-xs">In Progress</TabsTrigger>
                <TabsTrigger value="RESOLVED" className="px-3 py-1.5 text-xs">Resolved</TabsTrigger>
                <TabsTrigger value="CLOSED" className="px-3 py-1.5 text-xs">Closed</TabsTrigger>
              </TabsList>
            </Tabs>

            <Select value={categoryFilter} onValueChange={setCategoryFilter} className="w-40">
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="All Categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {CATEGORIES.map(cat => (
                  <SelectItem key={cat} value={cat}>{getCategoryLabel(cat)}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={priorityFilter} onValueChange={setPriorityFilter} className="w-36">
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Priority" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                {PRIORITIES.map(p => (
                  <SelectItem key={p} value={p}>{p}</SelectItem>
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

            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
              <Input
                placeholder="Search ticket #, title, reporter..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 pl-10 text-xs"
              />
            </div>

            {embedded && (
              <>
                <Button variant="outline" size="sm" className="h-9 text-xs font-semibold gap-1.5" onClick={() => void loadTickets()} disabled={isLoading}>
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
                  <span>Refresh</span>
                </Button>
                {!schemaUnavailable && !(loadError && tickets.length === 0) && (
                  <Button variant="primary" size="sm" className="h-9 px-3 rounded-lg text-xs font-semibold gap-1.5" leftIcon={<Plus className="w-3.5 h-3.5" />} onClick={() => setCreateOpen(true)}>
                    Create Ticket
                  </Button>
                )}
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {loadError && !schemaUnavailable && tickets.length > 0 && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="flex-1">{loadError}</span>
          <button
            type="button"
            className="text-xs font-semibold underline underline-offset-2 cursor-pointer"
            onClick={() => void loadTickets()}
            disabled={isLoading}
          >
            Retry
          </button>
        </div>
      )}

      {/* Tickets Table */}
      <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
        <CardContent className="p-0">
          {isLoading && filteredTickets.length === 0 ? (
            <div role="status" className="p-12 text-center text-sm text-[#64748B]"><RefreshCw className="mx-auto mb-3 h-6 w-6 animate-spin text-[#123B5A]" />Loading maintenance tickets...</div>
          ) : schemaUnavailable || (loadError && filteredTickets.length === 0) ? (
            <HostelUnavailableState
              insideCard
              variant={schemaUnavailable ? "database" : "error"}
              title={schemaUnavailable ? "Hostel Maintenance Unavailable" : "Unable to Load Maintenance Tickets"}
              description={loadError || "Hostel maintenance tickets could not be retrieved right now."}
              onRetry={() => void loadTickets()}
              isRetrying={isLoading}
            />
          ) : filteredTickets.length === 0 ? (
            <div className="p-12 text-center text-[#64748B]">
              <Wrench className="w-10 h-10 mx-auto mb-3 text-[#CBD5E1]" />
              <p className="text-sm font-medium text-[#1E293B]">{debouncedSearch ? "No tickets match your search" : `No ${statusFilter !== "all" ? statusFilter.toLowerCase().replace("_", " ") : ""} maintenance tickets found`}</p>
              <Button variant="outline" size="sm" className="mt-4" disabled={isLoading} onClick={() => void loadTickets()}>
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
                    <TableHead className="w-32">Ticket #</TableHead>
                    <TableHead className="w-48">Title</TableHead>
                    <TableHead className="w-32">Category</TableHead>
                    <TableHead className="w-28">Priority</TableHead>
                    <TableHead className="w-32">Status</TableHead>
                    <TableHead className="w-32">Block / Room</TableHead>
                    <TableHead className="w-32">Reported By</TableHead>
                    <TableHead className="w-36">Created</TableHead>
                    <TableHead className="w-48">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredTickets.map((ticket, index) => (
                    <TableRow key={ticket.id} className="hover:bg-[#F8FAFC] border-t border-[#F1F5F9]">
                      <TableCell className="text-sm text-[#94A3B8] font-medium">{index + 1}</TableCell>
                      <TableCell className="font-mono text-sm font-medium text-[#123B5A]">{ticket.ticketNumber}</TableCell>
                      <TableCell className="font-medium text-[#1E293B] max-w-[200px] truncate">{ticket.title}</TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-xs">{getCategoryLabel(ticket.category)}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className={`${getPriorityColor(ticket.priority)} font-medium`}>
                          <span className="flex items-center gap-1">
                            {getPriorityIcon(ticket.priority)}
                            {ticket.priority}
                          </span>
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className={`${getStatusColor(ticket.status)} font-medium`}>
                          <span className="flex items-center gap-1">
                            {getStatusIcon(ticket.status)}
                            {ticket.status.replace("_", " ")}
                          </span>
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm">
                        <p className="font-medium text-[#1E293B]">{ticket.block?.name || "Unassigned"}</p>
                        {ticket.room && <p className="text-xs text-[#64748B]">Room {ticket.room.roomNumber}</p>}
                        {ticket.bed && <p className="text-xs text-[#94A3B8]">Bed {ticket.bed.bedNumber}</p>}
                      </TableCell>
                      <TableCell className="text-sm">
                        <p className="font-medium text-[#1E293B]">{ticket.reportedBy.fullName}</p>
                        {ticket.reportedBy.studentId && (
                          <p className="text-xs text-[#64748B]">{ticket.reportedBy.studentId}</p>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-[#64748B]">{formatDate(ticket.createdAt)}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-[#64748B] hover:text-[#123B5A]"
                            onClick={() => setSelectedTicket(ticket)}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                          {ticket.status === "OPEN" && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-[#3B82F6] hover:bg-[#3B82F6]/10"
                              onClick={() => openActionDialog(ticket, "assign")}
                            >
                              <User className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {(ticket.status === "ASSIGNED" || ticket.status === "OPEN") && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-[#F5A000] hover:bg-[#F5A000]/10"
                              onClick={() => openActionDialog(ticket, "updateStatus")}
                            >
                              <Hammer className="w-3.5 h-3.5" />
                            </Button>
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

      {/* Ticket Detail Dialog */}
      <Dialog open={!!selectedTicket} onOpenChange={open => !open && setSelectedTicket(null)}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          {selectedTicket && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-[#64748B]">{selectedTicket.ticketNumber}</p>
                    <p className="font-bold text-[#1E293B]">{selectedTicket.title}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary" className={`${getStatusColor(selectedTicket.status)}`}>
                      <span className="flex items-center gap-1">
                        {getStatusIcon(selectedTicket.status)}
                        {selectedTicket.status.replace("_", " ")}
                      </span>
                    </Badge>
                    <Badge variant="secondary" className={`${getPriorityColor(selectedTicket.priority)}`}>
                      <span className="flex items-center gap-1">
                        {getPriorityIcon(selectedTicket.priority)}
                        {selectedTicket.priority}
                      </span>
                    </Badge>
                  </div>
                </DialogTitle>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                {/* Description */}
                <div className="p-4 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0]">
                  <h4 className="font-semibold text-[#1E293B] mb-3">Description</h4>
                  <p className="text-sm text-[#64748B] whitespace-pre-wrap">{selectedTicket.description}</p>
                </div>

                {/* Details Grid */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-4 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0]">
                    <h4 className="font-semibold text-[#1E293B] mb-3 flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-[#123B5A]" />
                      Location
                    </h4>
                    <div className="space-y-2 text-sm">
                      <div><span className="text-[#64748B]">Block:</span> <span className="font-medium ml-2">{selectedTicket.block ? `${selectedTicket.block.name}${selectedTicket.block.type ? ` (${selectedTicket.block.type})` : ""}` : "Unassigned"}</span></div>
                      {selectedTicket.room && (
                        <div><span className="text-[#64748B]">Room:</span> <span className="font-medium ml-2">{selectedTicket.room.roomNumber}{selectedTicket.room.floor != null ? ` (Floor ${selectedTicket.room.floor})` : ""}</span></div>
                      )}
                      {selectedTicket.bed && (
                        <div><span className="text-[#64748B]">Bed:</span> <span className="font-medium ml-2">{selectedTicket.bed.bedNumber}</span></div>
                      )}
                    </div>
                  </div>

                  <div className="p-4 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0]">
                    <h4 className="font-semibold text-[#1E293B] mb-3 flex items-center gap-2">
                      <User className="w-4 h-4 text-[#123B5A]" />
                      Reporter
                    </h4>
                    <div className="space-y-2 text-sm">
                      <div><span className="text-[#64748B]">Name:</span> <span className="font-medium ml-2">{selectedTicket.reportedBy.fullName}</span></div>
                      {selectedTicket.reportedBy.studentId && (
                        <div><span className="text-[#64748B]">Student ID:</span> <span className="font-medium ml-2">{selectedTicket.reportedBy.studentId}</span></div>
                      )}
                      <div><span className="text-[#64748B]">Email:</span> <span className="font-medium ml-2">{selectedTicket.reportedBy.email || "-"}</span></div>
                    </div>
                  </div>

                  <div className="p-4 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0]">
                    <h4 className="font-semibold text-[#1E293B] mb-3 flex items-center gap-2">
                      <Wrench className="w-4 h-4 text-[#123B5A]" />
                      Assignment
                    </h4>
                    <div className="space-y-2 text-sm">
                      {selectedTicket.assignedTo ? (
                        <>
                          <div><span className="text-[#64748B]">Assigned To:</span> <span className="font-medium ml-2">{selectedTicket.assignedTo.fullName}</span></div>
                          <div><span className="text-[#64748B]">Email:</span> <span className="font-medium ml-2">{selectedTicket.assignedTo.email}</span></div>
                        </>
                      ) : (
                        <div className="text-[#94A3B8]">Not assigned</div>
                      )}
                    </div>
                  </div>

                  <div className="p-4 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0]">
                    <h4 className="font-semibold text-[#1E293B] mb-3 flex items-center gap-2">
                      <Clock className="w-4 h-4 text-[#123B5A]" />
                      Timeline
                    </h4>
                    <div className="space-y-2 text-sm">
                      <div><span className="text-[#64748B]">Created:</span> <span className="font-medium ml-2">{formatDate(selectedTicket.createdAt)}</span></div>
                      <div><span className="text-[#64748B]">Updated:</span> <span className="font-medium ml-2">{formatDate(selectedTicket.updatedAt)}</span></div>
                      {selectedTicket.resolvedAt && (
                        <div><span className="text-[#64748B]">Resolved:</span> <span className="font-medium ml-2">{formatDate(selectedTicket.resolvedAt)}</span></div>
                      )}
                      {selectedTicket.closedAt && (
                        <div><span className="text-[#64748B]">Closed:</span> <span className="font-medium ml-2">{formatDate(selectedTicket.closedAt)}</span></div>
                      )}
                    </div>
                  </div>

                  <div className="p-4 bg-[#F8FAFC] rounded-lg border border-[#E2E8F0] col-span-2">
                    <h4 className="font-semibold text-[#1E293B] mb-3 flex items-center gap-2">
                      <ImageIcon className="w-4 h-4 text-[#123B5A]" aria-hidden="true" />
                      Images
                    </h4>
                    {selectedTicket.images && selectedTicket.images.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {selectedTicket.images.map(img => (
                          <Link
                            key={img.id}
                            href={img.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="relative group"
                          >
                            <img
                              src={img.url}
                              alt={img.caption || "Ticket image"}
                              className="w-24 h-24 object-cover rounded border border-[#E2E8F0] group-hover:opacity-80 transition-opacity"
                            />
                            {img.caption && (
                              <div className="absolute bottom-0 left-0 right-0 bg-black/70 text-white text-xs p-1 truncate">{img.caption}</div>
                            )}
                          </Link>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-[#94A3B8]">No images attached</p>
                    )}
                  </div>

                  {selectedTicket.resolutionNotes && (
                    <div className="p-4 bg-[#F0FDF4] rounded-lg border border-[#BBF7D0] col-span-2">
                      <h4 className="font-semibold text-[#16A34A] mb-2 flex items-center gap-2">
                        <CheckCircle className="w-4 h-4" />
                        Resolution Notes
                      </h4>
                      <p className="text-sm text-[#166534] whitespace-pre-wrap">{selectedTicket.resolutionNotes}</p>
                    </div>
                  )}
                </div>

                {/* Action Forms */}
                {action && selectedTicket && (
                  <div className="p-4 bg-[#FEF3C7] rounded-lg border border-[#FCD34D]">
                    <h4 className="font-semibold text-[#1E293B] mb-3 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-[#F5A000]" />
                      {action === "assign" ? "Assign Technician" : action === "updateStatus" ? "Update Status" : "Add Notes"}
                    </h4>
                    {action === "assign" && (
                      <div className="flex gap-2 mb-3">
                        <Select value={actionData.assignedToId} onValueChange={v => setActionData(prev => ({ ...prev, assignedToId: v }))} className="flex-1">
                          <SelectTrigger>
                            <SelectValue placeholder="Select technician" />
                          </SelectTrigger>
                          <SelectContent>
                            {techniciansLoading && <SelectItem value="__loading" disabled>Loading staff…</SelectItem>}
                            {!techniciansLoading && technicians.length === 0 && <SelectItem value="__empty" disabled>{techniciansError || "No eligible staff available"}</SelectItem>}
                            {technicians.map((person) => (
                              <SelectItem key={person.id} value={person.id}>
                                {person.fullName}{person.role ? ` (${person.role})` : ""}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    {action === "updateStatus" && (
                      <Select value={actionData.status} onValueChange={v => setActionData(prev => ({ ...prev, status: v }))} className="w-64 mb-3">
                        <SelectTrigger>
                          <SelectValue placeholder="Select status" />
                        </SelectTrigger>
                        <SelectContent>
                          {STATUSES.filter(s => s !== selectedTicket.status).map(s => (
                            <SelectItem key={s} value={s}>{s.replace("_", " ")}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" onClick={() => { setAction(null); setActionData({ assignedToId: "", status: "" }); }}>
                        Cancel
                      </Button>
                      <Button variant="primary" onClick={() => handleAction(selectedTicket.id)} disabled={action === "assign" ? !actionData.assignedToId.trim() : !actionData.status.trim()}>
                        {action === "assign" ? "Assign" : action === "updateStatus" ? "Update" : "Add Notes"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setSelectedTicket(null)}>Close</Button>
                {selectedTicket.status === "OPEN" && !action && (
                  <Button variant="primary" onClick={() => openActionDialog(selectedTicket, "assign")}>
                    <User className="w-3.5 h-3.5 mr-2" /> Assign
                  </Button>
                )}
                {!action && (
                  <Button variant="primary" onClick={() => openActionDialog(selectedTicket, "updateStatus")}>
                    <Hammer className="w-3.5 h-3.5 mr-2" /> Update Status
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Create Maintenance Ticket Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create Maintenance Ticket</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateTicket} className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="ticket-title">Title *</Label>
              <Input
                id="ticket-title"
                value={newTicket.title}
                onChange={(e) => setNewTicket((prev) => ({ ...prev, title: e.target.value }))}
                placeholder="e.g., Water tap leaking in Room 102"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="ticket-category">Category *</Label>
                <Select value={newTicket.category} onValueChange={(v) => setNewTicket((prev) => ({ ...prev, category: v as (typeof CATEGORIES)[number] }))}>
                  <SelectTrigger id="ticket-category">
                    <SelectValue placeholder="Category" />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>{getCategoryLabel(cat)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="ticket-priority">Priority</Label>
                <Select value={newTicket.priority} onValueChange={(v) => setNewTicket((prev) => ({ ...prev, priority: v as (typeof PRIORITIES)[number] }))}>
                  <SelectTrigger id="ticket-priority">
                    <SelectValue placeholder="Priority" />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>{p}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {blocks.length > 0 && (
              <div className="space-y-2">
                <Label htmlFor="ticket-block">Building / Block (Optional)</Label>
                <Select value={newTicket.blockId} onValueChange={(v) => setNewTicket((prev) => ({ ...prev, blockId: v }))}>
                  <SelectTrigger id="ticket-block">
                    <SelectValue placeholder="Select block" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Institution General / Unspecified</SelectItem>
                    {blocks.map((block) => (
                      <SelectItem key={block.id} value={block.id}>{block.name} ({block.type})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="ticket-desc">Description *</Label>
              <Textarea
                id="ticket-desc"
                value={newTicket.description}
                onChange={(e) => setNewTicket((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="Describe the maintenance issue..."
                rows={3}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={creatingTicket || !newTicket.title.trim() || !newTicket.description.trim()}>
                {creatingTicket ? "Creating…" : "Create Ticket"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
