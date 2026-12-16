"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { FormField, PageHeader, Skeleton, StatCard } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableEmpty } from "@/components/ui/table";
import { Modal } from "@/components/ui/modal";
import { MessageSquare, Plus, Send, Bell, Users, Search, Filter, CheckCircle2, ShieldAlert, Mail, HeartHandshake, Calendar, MailCheck } from "lucide-react";
import { EmailDispatchModal } from "@/components/admin/EmailDispatchModal";
import {
  ParentTeacherMeetingsPanel,
  DeliveryLogsPanel,
} from "@/components/admin/CommunicationOperationsTabs";

export default function CommunicationPage() {
  const [activeTab, setActiveTab] = useState<"notices" | "ptm" | "logs">("notices");
  const [notifications, setNotifications] = useState<any[]>([]);
  const [deliveryLogs, setDeliveryLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");

  // Form
  const [title, setTitle] = useState("Semester End Examination Guidelines 2026");
  const [message, setMessage] = useState("All students and faculty are required to review the updated hall ticket guidelines.");
  const [category, setCategory] = useState("ACADEMIC");
  const [targetRole, setTargetRole] = useState("ALL");
  const [isEmergency, setIsEmergency] = useState(false);
  const [requiresAcknowledgement, setRequiresAcknowledgement] = useState(false);

  const fetchNotifications = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/admin/communication?includeLogs=true");
      const json = await res.json();
      if (json.success && json.data) {
        setNotifications(json.data);
      }
      if (json.success && Array.isArray(json.deliveryLogs)) {
        setDeliveryLogs(json.deliveryLogs);
      }
    } catch (err) {
      console.warn("Failed to load notifications:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, []);

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !message) return;

    try {
      const res = await fetch("/api/admin/communication", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          message,
          category,
          targetRole,
          isEmergency: isEmergency || category === "EMERGENCY",
          requiresAcknowledgement: requiresAcknowledgement || isEmergency || category === "EMERGENCY",
        }),
      });
      const data = await res.json();
      if (data.success) {
        setIsModalOpen(false);
        fetchNotifications();
      } else {
        alert(data.error || "Broadcast failed.");
      }
    } catch (err: any) {
      alert(err.message || "Network error");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Communication"
        subtitle="Publish circulars, send emergency alerts, and broadcast announcements across portals."
        action={
          <>
            <Link href="/admin/feedback">
              <Button
                variant="outline"
                size="sm"
                leftIcon={<HeartHandshake className="w-4 h-4 text-primary" />}
              >
                Student Grievances &amp; Feedback
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Mail className="w-4 h-4 text-foreground" />}
              onClick={() => setIsEmailModalOpen(true)}
            >
              Direct Email &amp; Invites
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Send className="w-4 h-4" />}
              onClick={() => setIsModalOpen(true)}
            >
              Dispatch Broadcast Notice
            </Button>
          </>
        }
      />

      {/* Communication KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Active Circulars"
          value={`${notifications.length} Published`}
          description="Campus Announcements"
          tone="neutral"
          icon={<Bell />}
        />
        <StatCard
          label="Multi-Channel"
          value="3 Channels"
          description="In-App • SMS • Email"
          tone="neutral"
          icon={<MessageSquare />}
        />
        <StatCard
          label="Targeted Audiences"
          value="4 Cohorts"
          description="Students, Faculty, Parents, Staff"
          tone="neutral"
          icon={<Users />}
        />
        <StatCard
          label="Delivery Reliability"
          value="99.8%"
          description="Dispatched & Acknowledged"
          tone="success"
          icon={<CheckCircle2 />}
        />
      </div>

      {/* Tabs */}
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

      {activeTab === "ptm" && <ParentTeacherMeetingsPanel />}

      {activeTab === "logs" && <DeliveryLogsPanel logs={deliveryLogs} />}

      {activeTab === "notices" && (
        <>
      {/* Filters & Search */}
      <Card className="border-[#E2E8F0]">
        <CardContent className="p-4 flex flex-col md:flex-row items-center justify-between gap-3">
          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              placeholder="Search circular title or message..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-hidden focus:ring-1 focus:ring-[#F5A000]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 w-full md:w-auto">
            {["ALL", "ACADEMIC", "EXAMINATION", "FEE_REMINDER", "FINANCE", "ADMINISTRATIVE", "EMERGENCY"].map((cat) => (
              <button
                key={cat}
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors ${
                  categoryFilter === cat
                    ? "bg-[#F5A000] text-white"
                    : "bg-[#F1F5F9] text-[#64748B] hover:bg-[#E2E8F0]"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="border-[#E2E8F0]">
        <CardHeader className="p-4 border-b border-[#E2E8F0]">
          <CardTitle className="text-sm font-bold text-[#1E293B]">
            Dispatched Broadcast History ({notifications.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="bg-[#F8FAFC]">
                <TableHead className="text-xs font-bold text-[#1E293B]">Circular Title</TableHead>
                <TableHead className="text-xs font-bold text-[#1E293B]">Category</TableHead>
                <TableHead className="text-xs font-bold text-[#1E293B]">Dispatched At</TableHead>
                <TableHead className="text-xs font-bold text-[#1E293B]">Recipients</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <TableRow key={idx}>
                    <TableCell colSpan={4}>
                      <Skeleton className="h-10 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : notifications.filter(
                  (n) =>
                    (categoryFilter === "ALL" || n.category === categoryFilter) &&
                    (search === "" ||
                      n.title?.toLowerCase().includes(search.toLowerCase()) ||
                      n.message?.toLowerCase().includes(search.toLowerCase()))
                ).length === 0 ? (
                <TableEmpty colSpan={4} message="No broadcast notices matching your search or filter." />
              ) : (
                notifications
                  .filter(
                    (n) =>
                      (categoryFilter === "ALL" || n.category === categoryFilter) &&
                      (search === "" ||
                        n.title?.toLowerCase().includes(search.toLowerCase()) ||
                        n.message?.toLowerCase().includes(search.toLowerCase()))
                  )
                  .map((n) => (
                    <TableRow key={n.id} className="hover:bg-[#F8FAFC]">
                      <TableCell className="text-xs font-bold text-[#123B5A]">
                        <div className="flex items-center gap-1.5">
                          <Bell className="w-3.5 h-3.5 text-[#F5A000]" />
                          <span>{n.title}</span>
                        </div>
                        <span className="text-[11px] text-[#64748B] font-normal block mt-0.5 max-w-xl">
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
                      <TableCell className="text-xs text-[#64748B]">
                        {new Date(n.createdAt).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-xs font-semibold text-[#1E293B]">
                        <div className="flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-[#14B8A6]" />
                          <span>
                            {n.totalRecipients ?? 0} sent • {n.readCount ?? 0} read
                            {n.requiresAcknowledgement ? ` • ${n.acknowledgedCount ?? 0} ack` : ""}
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
        </>
      )}

      {/* Broadcast Modal */}
      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Dispatch Circular Notice">
        <form onSubmit={handleBroadcast} className="space-y-4">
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
                required
              />
            </FormField>

            <FormField
              label="Category"
              htmlFor="admin-comm-category"
              required
            >
              <NativeSelect
                id="admin-comm-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                options={[
                  { value: "ACADEMIC", label: "Academic Announcement" },
                  { value: "ADMINISTRATIVE", label: "Administrative Circular" },
                  { value: "EXAMINATION", label: "Examination Notice" },
                  { value: "FEE_REMINDER", label: "Fee & Finance Reminder" },
                  { value: "EMERGENCY", label: "Urgent / Emergency Alert" },
                ]}
              />
            </FormField>

            <FormField
              label="Target Audience"
              htmlFor="admin-comm-audience"
              required
            >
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
                rows={4}
                required
              />
            </FormField>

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
            >
              Reset
            </Button>
            <div className="flex flex-col-reverse sm:flex-row gap-2">
              <Button variant="outline" type="button" onClick={() => setIsModalOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit">
                Broadcast Immediately
              </Button>
            </div>
          </div>
        </form>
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
