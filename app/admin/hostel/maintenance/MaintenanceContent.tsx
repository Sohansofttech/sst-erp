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
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  Wrench,
  Building2,
  Search,
  Download,
  Filter,
  Loader2,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Clock,
  Hammer,
  User,
  MapPin,
  Image,
  Plus,
  Edit,
  Eye,
  MoreVertical,
  Star,
  AlertCircle,
} from "lucide-react";
import { useDebounce } from "@/hooks/useDebounce";
import { format } from "date-fns";

interface MaintenanceContentProps {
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
}

const CATEGORIES = ["PLUMBING", "ELECTRICAL", "CARPENTRY", "HVAC", "CLEANING", "SECURITY", "OTHER"] as const;
const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
const STATUSES = ["OPEN", "ASSIGNED", "IN_PROGRESS", "ON_HOLD", "RESOLVED", "CLOSED"] as const;

export default function MaintenanceContent({ auth, blocks, tickets: initialTickets }: MaintenanceContentProps) {
  const [tickets, setTickets] = useState(initialTickets);
  const [statusFilter, setStatusFilter] = useState<string>("OPEN");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [blockFilter, setBlockFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<typeof tickets[0] | null>(null);
  const [action, setAction] = useState<"assign" | "updateStatus" | "addNotes" | null>(null);
  const [actionData, setActionData] = useState({ assignedToId: "", status: "", notes: "" });

  const debouncedSearch = useDebounce(searchQuery, 300);

  const loadTickets = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (categoryFilter !== "all") params.set("category", categoryFilter);
      if (priorityFilter !== "all") params.set("priority", priorityFilter);
      if (blockFilter !== "all") params.set("blockId", blockFilter);
      params.set("limit", "100");

      const response = await fetch(`/api/admin/hostel/maintenance?${params}`);
      if (response.ok) {
        const data = await response.json();
        setTickets(data.tickets);
      }
    } catch (error) {
      console.error("Failed to load tickets:", error);
    } finally {
      setIsLoading(false);
    }
  };

  // Load tickets with filters
  useEffect(() => {
    loadTickets();
  }, [statusFilter, categoryFilter, priorityFilter, blockFilter, loadTickets]);

  const handleAction = async (ticketId: string) => {
    try {
      let url = "";
      let body = {};

      if (action === "assign") {
        url = `/api/admin/hostel/maintenance/${ticketId}/assign`;
        body = { assignedToId: actionData.assignedToId };
      } else if (action === "updateStatus") {
        url = `/api/admin/hostel/maintenance/${ticketId}/status`;
        body = { status: actionData.status };
      } else if (action === "addNotes") {
        url = `/api/admin/hostel/maintenance/${ticketId}/notes`;
        body = { notes: actionData.notes };
      }

      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (response.ok) {
        const updated = await response.json();
        setTickets(prev => prev.map(t => t.id === ticketId ? updated.ticket : t));
        setSelectedTicket(null);
        setAction(null);
        setActionData({ assignedToId: "", status: "", notes: "" });
      }
    } catch (error) {
      console.error("Failed to perform action:", error);
    }
  };

  const openActionDialog = (ticket: typeof tickets[0], actionType: "assign" | "updateStatus" | "addNotes") => {
    setSelectedTicket(ticket);
    setAction(actionType);
    if (actionType === "updateStatus") {
      setActionData(prev => ({ ...prev, status: ticket.status }));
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
            Maintenance Tickets
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Track and manage hostel maintenance requests and repairs
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" leftIcon={<Download className="w-4 h-4" />}>
            Export
          </Button>
          <Button variant="primary" leftIcon={<Plus className="w-4 h-4" />}>
            Create Ticket
          </Button>
        </div>
      </div>

      {/* Stats Summary */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#64748B] uppercase">Total Tickets</p>
              <h3 className="text-2xl font-black text-[#1E293B] mt-1">{stats.total}</h3>
            </div>
            <div className="w-12 h-12 rounded-lg bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A]">
              <Wrench className="w-6 h-6" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#DC2626] uppercase flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" /> Open
              </p>
              <h3 className="text-2xl font-black text-[#DC2626] mt-1">{stats.open}</h3>
            </div>
            <div className="w-12 h-12 rounded-lg bg-[#DC2626]/10 flex items-center justify-center text-[#DC2626]">
              <AlertCircle className="w-6 h-6" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#F5A000] uppercase flex items-center gap-1">
                <Hammer className="w-3.5 h-3.5" /> In Progress
              </p>
              <h3 className="text-2xl font-black text-[#F5A000] mt-1">{stats.inProgress}</h3>
            </div>
            <div className="w-12 h-12 rounded-lg bg-[#F5A000]/10 flex items-center justify-center text-[#F5A000]">
              <Hammer className="w-6 h-6" />
            </div>
          </CardContent>
        </Card>
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#16A34A] uppercase flex items-center gap-1">
                <CheckCircle className="w-3.5 h-3.5" /> Resolved
              </p>
              <h3 className="text-2xl font-black text-[#16A34A] mt-1">{stats.resolved}</h3>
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
                <AlertTriangle className="w-3.5 h-3.5" /> Urgent
              </p>
              <h3 className="text-2xl font-black text-[#DC2626] mt-1">{stats.urgent}</h3>
            </div>
            <div className="w-12 h-12 rounded-lg bg-[#DC2626]/10 flex items-center justify-center text-[#DC2626]">
              <AlertTriangle className="w-6 h-6" />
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
                <TabsTrigger value="OPEN" className="px-3 py-1.5 text-xs">Open</TabsTrigger>
                <TabsTrigger value="ASSIGNED" className="px-3 py-1.5 text-xs">Assigned</TabsTrigger>
                <TabsTrigger value="IN_PROGRESS" className="px-3 py-1.5 text-xs">In Progress</TabsTrigger>
                <TabsTrigger value="RESOLVED" className="px-3 py-1.5 text-xs">Resolved</TabsTrigger>
                <TabsTrigger value="CLOSED" className="px-3 py-1.5 text-xs">Closed</TabsTrigger>
              </TabsList>
            </Tabs>

            <Select value={categoryFilter} onValueChange={setCategoryFilter} className="w-40">
              <SelectTrigger className="h-8 text-sm">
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
              <SelectTrigger className="h-8 text-sm">
                <SelectValue placeholder="Priority" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                {PRIORITIES.map(p => (
                  <SelectItem key={p} value={p}>{p}</SelectItem>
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

            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8]" />
              <Input
                placeholder="Search ticket #, title, reporter..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 text-sm"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tickets Table */}
      <Card className="border-[#E2E8F0]">
        <CardContent className="p-0">
          {filteredTickets.length === 0 ? (
            <div className="p-12 text-center text-[#64748B]">
              <Wrench className="w-12 h-12 mx-auto mb-4 text-[#CBD5E1]" />
              <p className="text-sm">{debouncedSearch ? "No tickets match your search." : `No ${statusFilter !== "all" ? statusFilter.toLowerCase().replace("_", " ") : ""} maintenance tickets found.`}</p>
              <Button variant="outline" className="mt-4" onClick={loadTickets} leftIcon={<Loader2 className="w-4 h-4" />}>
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
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-[#64748B] hover:text-[#123B5A]"
                            onClick={() => openActionDialog(ticket, "addNotes")}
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
                      <Image className="w-4 h-4 text-[#123B5A]" />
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
                            {/* Would populate with maintenance staff */}
                            <SelectItem value="tech1">John Doe (Plumbing)</SelectItem>
                            <SelectItem value="tech2">Jane Smith (Electrical)</SelectItem>
                            <SelectItem value="tech3">Mike Johnson (General)</SelectItem>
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
                    {action === "addNotes" && (
                      <Textarea
                        placeholder="Add notes..."
                        value={actionData.notes}
                        onChange={e => setActionData(prev => ({ ...prev, notes: e.target.value }))}
                        className="mb-3"
                        rows={3}
                      />
                    )}
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" onClick={() => { setAction(null); setActionData({ assignedToId: "", status: "", notes: "" }); }}>
                        Cancel
                      </Button>
                      <Button variant="primary" onClick={() => handleAction(selectedTicket.id)} disabled={action === "addNotes" && !actionData.notes.trim()}>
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
                {(selectedTicket.status === "ASSIGNED" || selectedTicket.status === "OPEN") && !action && (
                  <Button variant="primary" onClick={() => openActionDialog(selectedTicket, "updateStatus")}>
                    <Hammer className="w-3.5 h-3.5 mr-2" /> Update Status
                  </Button>
                )}
                {!action && (
                  <Button variant="outline" onClick={() => openActionDialog(selectedTicket, "addNotes")}>
                    <Edit className="w-3.5 h-3.5 mr-2" /> Add Notes
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}