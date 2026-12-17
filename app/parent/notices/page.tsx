"use client";

import React, { useCallback, useEffect, useState } from "react";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { Bell, Calendar, CheckCircle2, ShieldAlert } from "lucide-react";

export default function ParentNoticesPtmPage() {
  const [selectedChildId, setSelectedChildId] = useState("");
  const [notices, setNotices] = useState<any[]>([]);
  const [meetings, setMeetings] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showBookForm, setShowBookForm] = useState(false);
  const [ptmTitle, setPtmTitle] = useState("Parent-Teacher Review");
  const [ptmDate, setPtmDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [ptmStart, setPtmStart] = useState("10:00");
  const [ptmEnd, setPtmEnd] = useState("10:30");
  const [ptmMode, setPtmMode] = useState<"IN_PERSON" | "ONLINE">("IN_PERSON");
  const [ptmNotes, setPtmNotes] = useState("");
  const [ptmMsg, setPtmMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const stored = localStorage.getItem("erp_active_child_id");
      if (stored) setSelectedChildId(stored);
    }
    const handleChildChanged = (e: any) => {
      if (e.detail?.childId) setSelectedChildId(e.detail.childId);
    };
    window.addEventListener("activeChildChanged", handleChildChanged);
    return () => window.removeEventListener("activeChildChanged", handleChildChanged);
  }, []);

  const loadData = useCallback(async (childId: string) => {
    try {
      setLoading(true);
      const q = childId ? `?studentId=${encodeURIComponent(childId)}` : "";
      const res = await fetch(`/api/parent/notices-ptm${q}`);
      const json = await res.json();
      if (json.success && json.data) {
        setNotices(json.data.notices || []);
        setMeetings(json.data.meetings || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(selectedChildId);
  }, [selectedChildId, loadData]);

  const handleAcknowledge = async (notificationRecipientId: string) => {
    try {
      setBusyId(notificationRecipientId);
      const res = await fetch("/api/parent/notices-ptm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ACKNOWLEDGE_NOTICE",
          notificationRecipientId,
        }),
      });
      const json = await res.json();
      if (json.success) {
        await loadData(selectedChildId);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmPtm = async (meetingId: string) => {
    try {
      setBusyId(meetingId);
      const res = await fetch("/api/parent/notices-ptm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CONFIRM_PTM",
          meetingId,
        }),
      });
      const json = await res.json();
      if (json.success) {
        await loadData(selectedChildId);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleRequestPtm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChildId) return;
    try {
      setBusyId("request-ptm");
      setPtmMsg(null);
      const res = await fetch("/api/parent/notices-ptm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REQUEST_PTM",
          studentId: selectedChildId,
          title: ptmTitle,
          meetingDate: ptmDate,
          startTime: ptmStart,
          endTime: ptmEnd,
          mode: ptmMode,
          notes: ptmNotes || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setPtmMsg({ type: "error", text: json.error || "Failed to book PTM slot." });
        return;
      }
      setPtmMsg({ type: "success", text: json.message || "PTM slot booked." });
      setPtmNotes("");
      setShowBookForm(false);
      await loadData(selectedChildId);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <PortalLayout
      portalType="PARENT"
      pageTitle="School Notices & Parent-Teacher Meetings"
      selectedChildId={selectedChildId}
      onSelectChild={(id) => setSelectedChildId(id)}
    >
      {loading ? (
        <div className="flex flex-col items-center justify-center py-16">
          <div className="w-8 h-8 border-3 border-[#123B5A] border-t-transparent rounded-full animate-spin mb-3" />
          <p className="text-xs font-semibold text-[#64748B]">Loading notices &amp; meetings...</p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* PTM Bookings */}
          <Card title={`Parent-Teacher Meetings (${meetings.length})`}>
            {selectedChildId && (
              <div className="mb-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-[#64748B]">
                    Confirm scheduled PTM invites or book a meeting slot for your child.
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowBookForm((v) => !v)}
                  >
                    {showBookForm ? "Close Form" : "+ Book PTM Slot"}
                  </Button>
                </div>
                {ptmMsg && (
                  <p className={`text-xs font-medium ${ptmMsg.type === "error" ? "text-red-600" : "text-emerald-700"}`}>
                    {ptmMsg.text}
                  </p>
                )}
                {showBookForm && (
                  <form onSubmit={handleRequestPtm} className="grid grid-cols-1 sm:grid-cols-5 gap-2 p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-xs">
                    <input
                      type="text"
                      required
                      value={ptmTitle}
                      onChange={(e) => setPtmTitle(e.target.value)}
                      placeholder="Meeting topic"
                      className="px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white"
                    />
                    <input
                      type="date"
                      required
                      value={ptmDate}
                      onChange={(e) => setPtmDate(e.target.value)}
                      className="px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white"
                    />
                    <input
                      type="time"
                      required
                      value={ptmStart}
                      onChange={(e) => setPtmStart(e.target.value)}
                      className="px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white"
                    />
                    <input
                      type="time"
                      required
                      value={ptmEnd}
                      onChange={(e) => setPtmEnd(e.target.value)}
                      className="px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white"
                    />
                    <Button type="submit" variant="primary" size="sm" disabled={busyId === "request-ptm"}>
                      {busyId === "request-ptm" ? "Booking..." : "Book Slot"}
                    </Button>
                  </form>
                )}
              </div>
            )}
            {!selectedChildId ? (
              <p className="text-xs text-[#64748B] py-4">
                Select a linked child above to view scheduled Parent-Teacher Meetings.
              </p>
            ) : meetings.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4">
                No Parent-Teacher Meetings scheduled for this child.
              </p>
            ) : (
              <div className="space-y-3">
                {meetings.map((m) => (
                  <div
                    key={m.id}
                    className="p-4 rounded-xl border border-[#E2E8F0] bg-[#EEF1F5]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-[#F5A000]" />
                        <h4 className="text-sm font-bold text-[#123B5A]">{m.title}</h4>
                        <Badge
                          variant={
                            m.status === "COMPLETED" || m.status === "CONFIRMED"
                              ? "success"
                              : m.status === "CANCELLED"
                              ? "error"
                              : "info"
                          }
                          size="sm"
                        >
                          {m.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-[#475569] mt-1">
                        {new Date(m.meetingDate).toLocaleDateString()} • {m.startTime}–{m.endTime} •{" "}
                        {m.mode.replace("_", " ")}
                        {m.locationOrLink ? ` • ${m.locationOrLink}` : ""}
                      </p>
                      <p className="text-[11px] text-[#64748B] mt-0.5">
                        Faculty: {m.teacher?.user?.name || "School Coordinator"}
                        {m.agenda ? ` • Agenda: ${m.agenda}` : ""}
                      </p>
                    </div>
                    {m.status === "SCHEDULED" && (
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busyId === m.id}
                        onClick={() => handleConfirmPtm(m.id)}
                        icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                      >
                        Confirm Attendance
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* School Notices & Emergency Acknowledgements */}
          <Card title={`School Notices & Circulars (${notices.length})`}>
            {notices.length === 0 ? (
              <p className="text-xs text-[#64748B] py-6 text-center">No notices received yet.</p>
            ) : (
              <div className="space-y-3">
                {notices.map((n) => (
                  <div
                    key={n.id}
                    className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      n.isEmergency
                        ? "border-red-200 bg-red-50/40"
                        : "border-[#E2E8F0] bg-white"
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        {n.isEmergency ? (
                          <ShieldAlert className="w-4 h-4 text-red-600" />
                        ) : (
                          <Bell className="w-4 h-4 text-[#F5A000]" />
                        )}
                        <h4 className="text-sm font-bold text-[#1E293B]">{n.title}</h4>
                        <Badge variant={n.isEmergency ? "error" : "neutral"} size="sm">
                          {n.category}
                        </Badge>
                        {n.acknowledgedAt && (
                          <Badge variant="success" size="sm">
                            Acknowledged
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-[#475569] mt-1">{n.message}</p>
                      <p className="text-[11px] text-[#94A3B8] mt-1">
                        {n.createdAt ? new Date(n.createdAt).toLocaleString() : ""}
                      </p>
                    </div>

                    {(n.requiresAcknowledgement || !n.isRead) && !n.acknowledgedAt && (
                      <Button
                        variant={n.isEmergency ? "primary" : "outline"}
                        size="sm"
                        disabled={busyId === n.id}
                        onClick={() => handleAcknowledge(n.id)}
                        icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                      >
                        {n.requiresAcknowledgement ? "Acknowledge Notice" : "Mark Read"}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </PortalLayout>
  );
}
