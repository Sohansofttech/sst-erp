"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { FormField, PageHeader, Skeleton } from "@/components/shared";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from "@/components/ui/table";
import { Modal } from "@/components/ui/modal";
import {
  Bell,
  Calendar,
  MailCheck,
  MessageSquare,
  Plus,
  Send,
  Users,
  Search,
  CheckCircle2,
  ShieldAlert,
  Mail,
  HeartHandshake,
  RefreshCw,
  AlertTriangle,
  Trash2,
} from "lucide-react";
import { EmailDispatchModal } from "@/components/admin/EmailDispatchModal";
import { useInstitution } from "@/lib/store";
import {
  ParentTeacherMeetingsPanel,
  DeliveryLogsPanel,
} from "@/components/admin/CommunicationOperationsTabs";

const CATEGORIES = [
  "ALL",
  "ACADEMIC",
  "FINANCE",
  "PLACEMENT",
  "ADMINISTRATIVE",
  "EMERGENCY",
] as const;

export default function CommunicationPage() {
  const { institutionKind } = useInstitution();
  const isSchool = institutionKind === "SCHOOL";
  const [activeTab, setActiveTab] = useState<"notices" | "ptm" | "logs">("notices");

  useEffect(() => {
    if (!isSchool && activeTab !== "notices") {
      setActiveTab("notices");
    }
  }, [isSchool, activeTab]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [deliveryLogs, setDeliveryLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [deliveryFilter, setDeliveryFilter] = useState<"ALL" | "HAS_DELIVERIES" | "HAS_READS">("ALL");

  // Broadcast form
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [category, setCategory] = useState("ACADEMIC");
  const [targetRole, setTargetRole] = useState("ALL");
  const [isEmergency, setIsEmergency] = useState(false);
  const [requiresAcknowledgement, setRequiresAcknowledgement] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [selectedNotice, setSelectedNotice] = useState<any | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editMessage, setEditMessage] = useState("");
  const [editCategory, setEditCategory] = useState("ANNOUNCEMENT");
  const [isUpdatingNotice, setIsUpdatingNotice] = useState(false);
  const [isDeletingNotice, setIsDeletingNotice] = useState(false);
  const [confirmDeleteNotice, setConfirmDeleteNotice] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetchNotifications = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      setLoading(true);
      setFetchError(null);
      const res = await fetch(
        isSchool ? "/api/admin/communication?includeLogs=true" : "/api/admin/communication",
        {
          credentials: "include",
          signal: controller.signal,
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !Array.isArray(json.data)) {
        throw new Error(json?.error || `Failed to load communication records (HTTP ${res.status}).`);
      }
      setNotifications(json.data);
      if (Array.isArray(json.deliveryLogs)) {
        setDeliveryLogs(json.deliveryLogs);
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      console.warn("Failed to load notifications:", err);
      setFetchError(err?.message || "Unable to load broadcast circulars.");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    fetchNotifications();
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSending) return;
    if (!title.trim() || !message.trim()) {
      setModalError("Circular title and message body cannot be blank.");
      return;
    }

    try {
      setIsSending(true);
      setModalError(null);
      setActionFeedback(null);
      const res = await fetch("/api/admin/communication", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: title.trim(),
          message: message.trim(),
          category,
          targetRole,
          ...(isSchool
            ? {
                isEmergency: isEmergency || category === "EMERGENCY",
                requiresAcknowledgement: requiresAcknowledgement || isEmergency || category === "EMERGENCY",
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setIsModalOpen(false);
        setTitle("");
        setMessage("");
        setCategory("ACADEMIC");
        setTargetRole("ALL");
        setActionFeedback({ type: "success", message: "Circular notice dispatched successfully." });
        await fetchNotifications();
      } else {
        setModalError(data?.error || "Broadcast dispatch failed.");
      }
    } catch (err: any) {
      setModalError(err?.message || "Network error while dispatching broadcast.");
    } finally {
      setIsSending(false);
    }
  };

  const openNoticeDetail = (n: any) => {
    setSelectedNotice(n);
    setEditTitle(n.title || "");
    setEditMessage(n.message || "");
    setEditCategory(n.category || "ANNOUNCEMENT");
    setDetailError(null);
    setConfirmDeleteNotice(false);
  };

  const handleUpdateNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNotice || isUpdatingNotice) return;
    if (!editTitle.trim() || !editMessage.trim()) {
      setDetailError("Title and message cannot be blank.");
      return;
    }
    try {
      setIsUpdatingNotice(true);
      setDetailError(null);
      const res = await fetch("/api/admin/communication", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          id: selectedNotice.id,
          title: editTitle.trim(),
          message: editMessage.trim(),
          category: editCategory,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setDetailError(data?.error || "Unable to update circular.");
        return;
      }
      setSelectedNotice(null);
      setActionFeedback({ type: "success", message: "Circular updated successfully." });
      await fetchNotifications();
    } catch (err: any) {
      setDetailError(err?.message || "Network error while updating circular.");
    } finally {
      setIsUpdatingNotice(false);
    }
  };

  const handleDeleteNotice = async () => {
    if (!selectedNotice || isDeletingNotice) return;
    try {
      setIsDeletingNotice(true);
      setDetailError(null);
      const res = await fetch(`/api/admin/communication?id=${encodeURIComponent(selectedNotice.id)}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setDetailError(data?.error || "Unable to delete circular.");
        return;
      }
      setSelectedNotice(null);
      setActionFeedback({ type: "success", message: "Circular deactivated and removed." });
      await fetchNotifications();
    } catch (err: any) {
      setDetailError(err?.message || "Network error while deleting circular.");
    } finally {
      setIsDeletingNotice(false);
    }
  };

  const metrics = useMemo(() => {
    let emergencyCount = 0;
    let totalRecipients = 0;
    let totalReads = 0;
    let withDeliveriesCount = 0;
    let withReadsCount = 0;
    for (const n of notifications) {
      if (n.category === "EMERGENCY") emergencyCount += 1;
      const rec =
        typeof n.totalRecipients === "number"
          ? n.totalRecipients
          : Array.isArray(n.recipients)
            ? n.recipients.length
            : 0;
      const read = typeof n.readCount === "number" ? n.readCount : 0;
      if (rec > 0) withDeliveriesCount += 1;
      if (read > 0) withReadsCount += 1;
      totalRecipients += rec;
      totalReads += read;
    }
    const readRate = totalRecipients > 0 ? Math.round((totalReads / totalRecipients) * 100) : null;
    return {
      emergencyCount,
      totalRecipients,
      totalReads,
      withDeliveriesCount,
      withReadsCount,
      readRate,
    };
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notifications.filter((n) => {
      const catMatch =
        categoryFilter === "ALL" ||
        (categoryFilter === "FINANCE"
          ? n.category === "FINANCE" || n.category === "FEE_REMINDER"
          : n.category === categoryFilter);
      if (!catMatch) return false;

      const rec =
        typeof n.totalRecipients === "number"
          ? n.totalRecipients
          : Array.isArray(n.recipients)
            ? n.recipients.length
            : 0;
      const read = typeof n.readCount === "number" ? n.readCount : 0;
      if (deliveryFilter === "HAS_DELIVERIES" && rec <= 0) return false;
      if (deliveryFilter === "HAS_READS" && read <= 0) return false;

      if (!q) return true;
      return (
        String(n.title || "").toLowerCase().includes(q) ||
        String(n.message || "").toLowerCase().includes(q) ||
        String(n.audienceRole || "").toLowerCase().includes(q)
      );
    });
  }, [notifications, categoryFilter, deliveryFilter, search]);

  const clearAllFilters = () => {
    setCategoryFilter("ALL");
    setDeliveryFilter("ALL");
    setSearch("");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Communication"
        subtitle="Publish circulars, dispatch alerts, and review actual recipient delivery counts across portals."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={fetchNotifications}
              disabled={loading}
              className="rounded-[6px] flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Link href="/admin/feedback">
              <Button
                variant="outline"
                size="sm"
                leftIcon={<HeartHandshake className="w-4 h-4 text-[#123B5A]" />}
                className="rounded-[6px]"
              >
                Student Grievances &amp; Feedback
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Mail className="w-4 h-4" />}
              onClick={() => setIsEmailModalOpen(true)}
              className="rounded-[6px]"
            >
              Direct Email &amp; Invites
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Send className="w-4 h-4" />}
              onClick={() => setIsModalOpen(true)}
              className="rounded-[6px]"
            >
              Dispatch Broadcast Notice
            </Button>
          </div>
        }
      />

      {fetchError && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[6px] border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{fetchError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={fetchNotifications} className="rounded-[6px] shrink-0">
            Retry
          </Button>
        </div>
      )}

      {actionFeedback && (
        <div
          role="status"
          className={`rounded-[6px] border px-4 py-2.5 text-xs font-medium ${
            actionFeedback.type === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {actionFeedback.message}
        </div>
      )}

      {/* Communication KPI Summary Cards (all four interactive & backed strictly by actual circular/recipient data) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <InteractiveSummaryCard
          label="Published Circulars"
          value={loading ? "—" : notifications.length}
          description="Show all circular notices"
          icon={<Bell className="h-5 w-5" />}
          accent="navy"
          selected={categoryFilter === "ALL" && deliveryFilter === "ALL"}
          onClick={() => {
            setCategoryFilter("ALL");
            setDeliveryFilter("ALL");
          }}
          ariaLabel="Show all published circulars"
          className="rounded-[6px]"
        />
        <InteractiveSummaryCard
          label="Emergency Alerts"
          value={loading ? "—" : metrics.emergencyCount}
          description="High-priority urgent notices"
          icon={<ShieldAlert className="h-5 w-5" />}
          accent="red"
          selected={categoryFilter === "EMERGENCY"}
          onClick={() =>
            setCategoryFilter((prev) => (prev === "EMERGENCY" ? "ALL" : "EMERGENCY"))
          }
          ariaLabel="Filter broadcast history to emergency notices"
          className="rounded-[6px]"
        />
        <InteractiveSummaryCard
          label="Recipient Deliveries"
          value={loading ? "—" : metrics.totalRecipients}
          description={`${metrics.withDeliveriesCount} circular(s) with recipients`}
          icon={<Users className="h-5 w-5" />}
          accent="teal"
          selected={deliveryFilter === "HAS_DELIVERIES"}
          onClick={() =>
            setDeliveryFilter((prev) =>
              prev === "HAS_DELIVERIES" ? "ALL" : "HAS_DELIVERIES"
            )
          }
          ariaLabel="Filter circulars with logged recipient deliveries"
          className="rounded-[6px]"
        />
        <InteractiveSummaryCard
          label="Read Receipts"
          value={loading ? "—" : metrics.totalReads}
          description={
            loading
              ? "Loading delivery telemetry"
              : metrics.readRate !== null
                ? `${metrics.readRate}% across ${metrics.withReadsCount} circular(s)`
                : "No recipient reads logged yet"
          }
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="green"
          selected={deliveryFilter === "HAS_READS"}
          onClick={() =>
            setDeliveryFilter((prev) => (prev === "HAS_READS" ? "ALL" : "HAS_READS"))
          }
          ariaLabel="Filter circulars with actual read receipts"
          className="rounded-[6px]"
        />
      </div>

      {/* Tabs */}
      {isSchool && (
        <div className="flex border-b border-[#CBD5E1] gap-1 overflow-x-auto pb-px">
          <button
            onClick={() => setActiveTab("notices")}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-t-lg transition-colors cursor-pointer shrink-0 ${
              activeTab === "notices"
                ? "bg-white border-t-2 border-t-[#F5A000] border-x border-[#CBD5E1] text-[#F5A000] shadow-xs"
                : "text-[#64748B] hover:text-[#1E293B] hover:bg-[#F1F5F9]"
            }`}
          >
            <Bell className="w-4 h-4" />
            <span>Circulars &amp; Emergency Alerts</span>
          </button>
          <button
            onClick={() => setActiveTab("ptm")}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-t-lg transition-colors cursor-pointer shrink-0 ${
              activeTab === "ptm"
                ? "bg-white border-t-2 border-t-[#F5A000] border-x border-[#CBD5E1] text-[#F5A000] shadow-xs"
                : "text-[#64748B] hover:text-[#1E293B] hover:bg-[#F1F5F9]"
            }`}
          >
            <Calendar className="w-4 h-4" />
            <span>Parent-Teacher Meetings (PTM)</span>
          </button>
          <button
            onClick={() => setActiveTab("logs")}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold rounded-t-lg transition-colors cursor-pointer shrink-0 ${
              activeTab === "logs"
                ? "bg-white border-t-2 border-t-[#F5A000] border-x border-[#CBD5E1] text-[#F5A000] shadow-xs"
                : "text-[#64748B] hover:text-[#1E293B] hover:bg-[#F1F5F9]"
            }`}
          >
            <MailCheck className="w-4 h-4" />
            <span>Delivery &amp; Read Tracking ({deliveryLogs.length})</span>
          </button>
        </div>
      )}

      {isSchool && activeTab === "ptm" && <ParentTeacherMeetingsPanel />}

      {isSchool && activeTab === "logs" && <DeliveryLogsPanel logs={deliveryLogs} />}

      {(!isSchool || activeTab === "notices") && (
        <>
      {/* Filters & Search */}
      <Card className="rounded-[6px] border-[#E2E8F0]">
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative w-full lg:w-80">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
              <input
                type="text"
                placeholder="Search circular title, body, or audience..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full h-9 pl-9 pr-3 text-xs bg-white border border-[#CBD5E1] rounded-[6px] focus:outline-hidden focus:ring-1 focus:ring-[#123B5A]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 w-full lg:w-auto">
              {CATEGORIES.map((cat) => {
                const count =
                  cat === "ALL"
                    ? notifications.length
                    : cat === "FINANCE"
                      ? notifications.filter((n) => n.category === "FINANCE" || n.category === "FEE_REMINDER").length
                      : notifications.filter((n) => n.category === cat).length;
                return (
                  <button
                    key={cat}
                    type="button"
                    data-button-style="preserve"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-[6px] transition-colors cursor-pointer ${
                      categoryFilter === cat
                        ? "bg-[#123B5A] text-white"
                        : "bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
                    }`}
                  >
                    {cat} ({count})
                  </button>
                );
              })}
              {(categoryFilter !== "ALL" || deliveryFilter !== "ALL" || search.trim() !== "") && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={clearAllFilters}
                  className="rounded-[6px] text-xs"
                >
                  Clear Filters
                </Button>
              )}
            </div>
          </div>

          {deliveryFilter !== "ALL" && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F1F5F9] text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#123B5A]">
                Active Card Filter:{" "}
                <Badge variant="navy">
                  {deliveryFilter === "HAS_DELIVERIES"
                    ? "With Recipient Deliveries (> 0 sent)"
                    : "With Read Receipts (> 0 read)"}
                </Badge>
              </span>
              <button
                type="button"
                data-button-style="preserve"
                onClick={() => setDeliveryFilter("ALL")}
                className="text-xs font-semibold text-[#64748B] hover:text-[#123B5A] underline cursor-pointer"
              >
                Clear card filter
              </button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="rounded-[6px] border-[#E2E8F0]">
        <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-sm font-bold text-[#1E293B]">
            Dispatched Broadcast History ({filteredNotifications.length})
          </CardTitle>
          <span className="text-xs text-[#64748B]">
            Showing {filteredNotifications.length} of {notifications.length} circular(s)
          </span>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="bg-[#F8FAFC]">
                <TableHead className="text-xs font-bold text-[#1E293B]">Circular Title</TableHead>
                <TableHead className="text-xs font-bold text-[#1E293B]">Category</TableHead>
                <TableHead className="text-xs font-bold text-[#1E293B]">Audience</TableHead>
                <TableHead className="text-xs font-bold text-[#1E293B]">Dispatched At</TableHead>
                <TableHead className="text-xs font-bold text-[#1E293B]">Delivery &amp; Reads</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <TableRow key={idx}>
                    <TableCell colSpan={5}>
                      <Skeleton className="h-10 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : fetchError ? (
                <TableEmpty colSpan={5} message="Unable to display broadcast notices until connection is restored." />
              ) : filteredNotifications.length === 0 ? (
                <TableEmpty colSpan={5} message="No broadcast notices match your current search or filter." />
              ) : (
                filteredNotifications.map((n) => {
                  const totalRec = typeof n.totalRecipients === "number" ? n.totalRecipients : 0;
                  const readCnt = typeof n.readCount === "number" ? n.readCount : 0;
                  const dt = n.createdAt ? new Date(n.createdAt) : null;
                  const formattedDate = dt && !isNaN(dt.getTime()) ? dt.toLocaleString() : "—";

                  return (
                    <TableRow
                      key={n.id}
                      tabIndex={0}
                      onClick={() => openNoticeDetail(n)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openNoticeDetail(n);
                        }
                      }}
                      className="cursor-pointer hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:bg-[#F1F5F9]"
                    >
                      <TableCell className="text-xs font-bold text-[#123B5A]">
                        <div className="flex items-center gap-1.5">
                          <Bell className="w-3.5 h-3.5 text-[#F5A000] shrink-0" />
                          <span>{n.title}</span>
                        </div>
                        <span className="text-[11px] text-[#64748B] font-normal block mt-0.5 max-w-xl line-clamp-2">
                          {n.message}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant={n.category === "EMERGENCY" || n.isEmergency ? "destructive" : "navy"}>
                            {n.category}
                          </Badge>
                          {(n.isEmergency || n.requiresAcknowledgement) && (
                            <Badge variant="warning" size="sm">Ack Req</Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-[#475569] font-medium">
                        {n.audienceRole || "ALL"}
                      </TableCell>
                      <TableCell className="text-xs text-[#64748B] whitespace-nowrap">
                        {formattedDate}
                      </TableCell>
                      <TableCell className="text-xs font-semibold text-[#1E293B] whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" />
                          <span className="tabular-nums">
                            {totalRec} sent ({readCnt} read
                            {n.requiresAcknowledgement ? `, ${n.acknowledgedCount ?? 0} ack` : ""})
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
        </>
      )}

      {/* Broadcast Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => {
          setModalError(null);
          setIsModalOpen(false);
        }}
        title="Dispatch Circular Notice"
      >
        <form onSubmit={handleBroadcast} className="space-y-4">
          {modalError && (
            <div role="alert" className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {modalError}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <FormField
              label="Circular Title"
              htmlFor="admin-comm-title"
              required
              className="md:col-span-2"
            >
              <Input
                id="admin-comm-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Semester End Examination Guidelines"
                required
              />
            </FormField>

            <FormField label="Category" htmlFor="admin-comm-category" required>
              <NativeSelect
                id="admin-comm-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                options={[
                  { value: "ACADEMIC", label: "Academic Announcement" },
                  { value: "ADMINISTRATIVE", label: "Administrative Circular" },
                  { value: "FINANCE", label: "Finance & Fee Reminder" },
                  { value: "PLACEMENT", label: "Placement & Career Notice" },
                  { value: "EMERGENCY", label: "Urgent / Emergency Alert" },
                ]}
              />
            </FormField>

            <FormField label="Target Audience" htmlFor="admin-comm-audience" required>
              <NativeSelect
                id="admin-comm-audience"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                options={[
                  { value: "ALL", label: "Entire Campus (Students, Parents, Faculty)" },
                  { value: "STUDENT", label: "Students" },
                  { value: "PARENT", label: "Parents / Guardians" },
                  { value: "TEACHER", label: "Faculty Members" },
                ]}
              />
            </FormField>

            <FormField
              label="Notice Body / Message"
              htmlFor="admin-comm-message"
              required
              className="md:col-span-2"
            >
              <Textarea
                id="admin-comm-message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write the official notice message..."
                rows={4}
                required
              />
            </FormField>

            {isSchool && (
              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex items-center gap-2 text-xs font-medium text-[#1E293B] border border-[#E2E8F0] rounded-lg p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isEmergency}
                    onChange={(e) => {
                      setIsEmergency(e.target.checked);
                      if (e.target.checked) setRequiresAcknowledgement(true);
                    }}
                  />
                  <ShieldAlert className="w-4 h-4 text-red-600" />
                  Mark as Emergency Alert
                </label>
                <label className="flex items-center gap-2 text-xs font-medium text-[#1E293B] border border-[#E2E8F0] rounded-lg p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requiresAcknowledgement}
                    onChange={(e) => setRequiresAcknowledgement(e.target.checked)}
                  />
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Require Recipient Acknowledgement
                </label>
              </div>
            )}
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-2 border-t border-border pt-4">
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                setTitle("");
                setMessage("");
                setCategory("ACADEMIC");
                setTargetRole("ALL");
              }}
              className="rounded-[6px]"
            >
              Reset
            </Button>
            <div className="flex flex-col-reverse sm:flex-row gap-2">
              <Button variant="outline" type="button" onClick={() => setIsModalOpen(false)} className="rounded-[6px]">
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={isSending} className="rounded-[6px]">
                {isSending ? "Dispatching..." : "Broadcast Immediately"}
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Notice Detail / Edit / Delete Modal */}
      <Modal
        isOpen={Boolean(selectedNotice)}
        onClose={() => setSelectedNotice(null)}
        title="Circular Details &amp; Management"
      >
        {selectedNotice && (
          <form onSubmit={handleUpdateNotice} className="space-y-4">
            {detailError && (
              <div role="alert" className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {detailError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
              <div>
                <span className="text-[#64748B] block">Audience</span>
                <span className="font-semibold text-[#123B5A]">{selectedNotice.audienceRole || "ALL"}</span>
              </div>
              <div>
                <span className="text-[#64748B] block">Delivery &amp; Reads</span>
                <span className="font-semibold text-[#1E293B] tabular-nums">
                  {typeof selectedNotice.totalRecipients === "number" ? selectedNotice.totalRecipients : 0} sent (
                  {typeof selectedNotice.readCount === "number" ? selectedNotice.readCount : 0} read)
                </span>
              </div>
            </div>

            <FormField label="Circular Title" htmlFor="edit-comm-title" required>
              <Input
                id="edit-comm-title"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                required
              />
            </FormField>

            <FormField label="Category" htmlFor="edit-comm-category" required>
              <NativeSelect
                id="edit-comm-category"
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
                options={[
                  { value: "ACADEMIC", label: "Academic Announcement" },
                  { value: "ANNOUNCEMENT", label: "General Announcement" },
                  { value: "GENERAL", label: "General Circular" },
                  { value: "FEE_REMINDER", label: "Finance & Fee Reminder" },
                  { value: "EVENT", label: "Event Circular" },
                  { value: "EMERGENCY", label: "Urgent / Emergency Alert" },
                ]}
              />
            </FormField>

            <FormField label="Notice Body" htmlFor="edit-comm-message" required>
              <Textarea
                id="edit-comm-message"
                value={editMessage}
                onChange={(e) => setEditMessage(e.target.value)}
                rows={4}
                required
              />
            </FormField>

            {confirmDeleteNotice && (
              <div className="rounded-[6px] border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex flex-wrap items-center justify-between gap-2">
                <span>Deactivate and remove this circular?</span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-[6px]"
                    onClick={() => setConfirmDeleteNotice(false)}
                  >
                    Keep
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    className="rounded-[6px]"
                    disabled={isDeletingNotice}
                    onClick={handleDeleteNotice}
                  >
                    {isDeletingNotice ? "Removing..." : "Confirm Delete"}
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
              {!confirmDeleteNotice ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-[6px] text-[#DC2626]"
                  onClick={() => setConfirmDeleteNotice(true)}
                >
                  <Trash2 className="w-3.5 h-3.5 mr-1" />
                  Delete Circular
                </Button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" className="rounded-[6px]" onClick={() => setSelectedNotice(null)}>
                  Close
                </Button>
                <Button type="submit" variant="primary" className="rounded-[6px]" disabled={isUpdatingNotice}>
                  {isUpdatingNotice ? "Saving..." : "Save Changes"}
                </Button>
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* Email Dispatcher Modal */}
      <EmailDispatchModal
        isOpen={isEmailModalOpen}
        onClose={() => setIsEmailModalOpen(false)}
        initialRole="ALL"
        allowedRoles={["ALL", "STUDENT", "TEACHER", "PARENT"]}
        onSuccess={fetchNotifications}
      />
    </div>
  );
}
