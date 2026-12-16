"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import {
  Calendar,
  CheckCircle2,
  MailCheck,
  Plus,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";

export function ParentTeacherMeetingsPanel() {
  const [meetings, setMeetings] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [title, setTitle] = useState("Term 1 Academic Progress Review");
  const [meetingDate, setMeetingDate] = useState(new Date().toISOString().slice(0, 10));
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("10:20");
  const [mode, setMode] = useState<"IN_PERSON" | "ONLINE" | "PHONE">("IN_PERSON");
  const [locationOrLink, setLocationOrLink] = useState("Staff Room / Conference Hall");
  const [teacherId, setTeacherId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [agenda, setAgenda] = useState("");

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/admin/communication/ptm?includeMeta=true");
      const json = await res.json();
      if (json.success) {
        setMeetings(json.data || []);
        if (Array.isArray(json.teachers)) setTeachers(json.teachers);
        if (Array.isArray(json.students)) setStudents(json.students);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId) return;
    try {
      setSaving(true);
      setBanner(null);
      const res = await fetch("/api/admin/communication/ptm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          meetingDate,
          startTime,
          endTime,
          mode,
          locationOrLink,
          teacherId: teacherId || undefined,
          studentId,
          agenda,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setBanner({ type: "error", text: json.error || "Failed to schedule PTM." });
        return;
      }
      setBanner({ type: "success", text: json.message || "PTM scheduled." });
      setAgenda("");
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  const handleStatus = async (id: string, status: string) => {
    const res = await fetch("/api/admin/communication/ptm", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    const json = await res.json();
    if (json.success) {
      setBanner({ type: "success", text: `PTM marked ${status.toLowerCase()}.` });
      await loadData();
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/admin/communication/ptm?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const json = await res.json();
    if (json.success) {
      await loadData();
    }
  };

  return (
    <div className="space-y-6">
      {banner && <Alert variant={banner.type}>{banner.text}</Alert>}

      <Card className="border-[#E2E8F0]">
        <CardHeader className="p-4 border-b border-[#E2E8F0]">
          <CardTitle className="text-sm font-bold text-[#123B5A] flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#F5A000]" />
            Schedule Parent-Teacher Meeting (PTM)
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4">
          <form onSubmit={handleSchedule} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <Input
              label="Meeting Title *"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />

            <div>
              <label className="block text-[11px] font-bold text-[#475569] uppercase mb-1">
                Student *
              </label>
              <select
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                required
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#CBD5E1] bg-white"
              >
                <option value="">Select student...</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.fullName || `${s.firstName} ${s.lastName}`} ({s.rollNumber || s.admissionNumber})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#475569] uppercase mb-1">
                Faculty / Class Teacher
              </label>
              <select
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#CBD5E1] bg-white"
              >
                <option value="">Any / Admin Coordinator</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.user?.name || t.employeeId} ({t.department})
                  </option>
                ))}
              </select>
            </div>

            <Input
              label="Date *"
              type="date"
              value={meetingDate}
              onChange={(e) => setMeetingDate(e.target.value)}
              required
            />
            <Input
              label="Start Time *"
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              required
            />
            <Input
              label="End Time *"
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              required
            />

            <div>
              <label className="block text-[11px] font-bold text-[#475569] uppercase mb-1">
                Mode
              </label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as any)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#CBD5E1] bg-white"
              >
                <option value="IN_PERSON">In-Person Campus Slot</option>
                <option value="ONLINE">Online Video Meeting</option>
                <option value="PHONE">Phone Consultation</option>
              </select>
            </div>

            <Input
              label="Room / Video Link"
              value={locationOrLink}
              onChange={(e) => setLocationOrLink(e.target.value)}
              placeholder="Room 104 or https://meet..."
            />

            <Input
              label="Agenda Notes"
              value={agenda}
              onChange={(e) => setAgenda(e.target.value)}
              placeholder="Attendance, mid-term progress..."
            />

            <div className="md:col-span-3 flex justify-end">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={saving}
                disabled={!studentId}
                leftIcon={<Plus className="w-3.5 h-3.5" />}
              >
                Schedule Slot &amp; Notify
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="border-[#E2E8F0]">
        <CardHeader className="p-4 border-b border-[#E2E8F0]">
          <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
            <Users className="w-4 h-4 text-[#14B8A6]" />
            Scheduled PTM Register ({meetings.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <p className="p-6 text-center text-xs text-[#64748B]">Loading PTMs...</p>
          ) : meetings.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#64748B]">
              No Parent-Teacher Meetings scheduled yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-[#475569] uppercase font-bold text-[11px] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="py-3 px-4">Date &amp; Slot</th>
                    <th className="py-3 px-4">Title &amp; Mode</th>
                    <th className="py-3 px-4">Student &amp; Guardian</th>
                    <th className="py-3 px-4">Faculty</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {meetings.map((m) => (
                    <tr key={m.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-4 font-mono">
                        <span className="font-bold text-[#1E293B] block">
                          {new Date(m.meetingDate).toISOString().slice(0, 10)}
                        </span>
                        <span className="text-[11px] text-[#64748B]">
                          {m.startTime}–{m.endTime}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-bold text-[#123B5A] block">{m.title}</span>
                        <span className="text-[11px] text-[#64748B]">
                          {m.mode.replace("_", " ")}
                          {m.locationOrLink ? ` • ${m.locationOrLink}` : ""}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-semibold text-[#1E293B] block">
                          {m.student?.fullName || `${m.student?.firstName || ""} ${m.student?.lastName || ""}`}
                        </span>
                        <span className="text-[11px] text-[#64748B]">
                          {m.guardian?.fullName || "Guardian on file"} {m.guardian?.phone ? `(${m.guardian.phone})` : ""}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[#475569]">
                        {m.teacher?.user?.name || "Admin Desk"}
                      </td>
                      <td className="py-3 px-4">
                        <Badge
                          variant={
                            m.status === "COMPLETED"
                              ? "success"
                              : m.status === "CANCELLED"
                              ? "error"
                              : "info"
                          }
                          size="sm"
                        >
                          {m.status}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-right space-x-1">
                        {m.status === "SCHEDULED" && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleStatus(m.id, "COMPLETED")}
                            leftIcon={<CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                          >
                            Complete
                          </Button>
                        )}
                        {m.status !== "CANCELLED" && m.status !== "COMPLETED" && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleStatus(m.id, "CANCELLED")}
                            leftIcon={<XCircle className="w-3.5 h-3.5 text-amber-600" />}
                          >
                            Cancel
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDelete(m.id)}
                          leftIcon={<Trash2 className="w-3.5 h-3.5 text-red-600" />}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function DeliveryLogsPanel({ logs }: { logs: any[] }) {
  return (
    <Card className="border-[#E2E8F0]">
      <CardHeader className="p-4 border-b border-[#E2E8F0]">
        <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
          <MailCheck className="w-4 h-4 text-[#14B8A6]" />
          Channel Delivery &amp; Dispatch Logs ({logs.length})
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {logs.length === 0 ? (
          <p className="p-8 text-center text-xs text-[#64748B]">
            No delivery logs recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] text-[#475569] uppercase font-bold text-[11px] border-b border-[#E2E8F0]">
                <tr>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Channel</th>
                  <th className="py-3 px-4">Purpose</th>
                  <th className="py-3 px-4">Recipient</th>
                  <th className="py-3 px-4">Provider</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-2.5 px-4 text-[#64748B]">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-bold text-[#123B5A]">{log.channel}</td>
                    <td className="py-2.5 px-4">{log.purpose}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px]">
                      {log.student?.fullName
                        ? `${log.student.fullName} (${log.recipientMasked || "-"})`
                        : log.recipientMasked || "Cohort"}
                    </td>
                    <td className="py-2.5 px-4 text-[#64748B]">{log.providerName || "PORTAL"}</td>
                    <td className="py-2.5 px-4">
                      <Badge
                        variant={
                          log.status === "SENT"
                            ? "success"
                            : log.status === "FAILED"
                            ? "error"
                            : "warning"
                        }
                        size="sm"
                      >
                        {log.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
