"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import {
  Bell,
  CheckCircle2,
  FileCheck,
  History,
  Plus,
  Printer,
  Trash2,
  UserCheck,
} from "lucide-react";
import { getDayOfWeekFromDate } from "@/lib/academics/timetable-conflicts";
import { TimetableSlot } from "@/types/institution";
import { formatTimeRange12h } from "@/lib/time-utils";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function openPrintableTimetableWindow(params: {
  title: string;
  subtitle: string;
  slots: TimetableSlot[];
}) {
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const rowsHtml = days
    .map((day) => {
      const daySlots = params.slots
        .filter((s) => s.dayOfWeek === day)
        .sort((a, b) => a.startTime.localeCompare(b.startTime));
      const cells =
        daySlots.length === 0
          ? `<td style="color:#94a3b8;padding:10px;border:1px solid #cbd5e1;">No scheduled classes</td>`
          : daySlots
              .map(
                (s) =>
                  `<div style="display:inline-block;margin:3px;padding:6px 10px;border:1px solid #cbd5e1;border-radius:6px;background:#f8fafc;min-width:150px;vertical-align:top;">
                    <div style="font-size:11px;font-weight:700;color:#123B5A;">${escapeHtml(formatTimeRange12h(s.startTime, s.endTime))}</div>
                    <div style="font-size:12px;font-weight:700;color:#0f172a;">${escapeHtml(s.subjectName)} (${escapeHtml(s.subjectCode)})</div>
                    <div style="font-size:11px;color:#475569;">${escapeHtml(s.teacherName || "Faculty")} • ${escapeHtml(s.roomNumber || "Room")}</div>
                  </div>`
              )
              .join("");
      return `<tr>
        <th style="width:120px;text-align:left;padding:10px;border:1px solid #cbd5e1;background:#f1f5f9;font-size:12px;color:#0f172a;">${day}</th>
        <td style="padding:8px;border:1px solid #cbd5e1;">${cells}</td>
      </tr>`;
    })
    .join("");

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(params.title)}</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 24px; color: #0f172a; }
    h1 { margin: 0 0 4px 0; font-size: 20px; color: #123B5A; }
    p { margin: 0 0 16px 0; font-size: 13px; color: #475569; }
    table { width: 100%; border-collapse: collapse; }
    @media print { body { padding: 8px; } button { display: none; } }
  </style>
</head>
<body>
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
    <div>
      <h1>${escapeHtml(params.title)}</h1>
      <p>${escapeHtml(params.subtitle)}</p>
    </div>
    <button onclick="window.print()" style="padding:8px 14px;background:#123B5A;color:#fff;border:none;border-radius:6px;cursor:pointer;font-weight:bold;">Print / Save PDF</button>
  </div>
  <table>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;

  const w = window.open("", "_blank", "width=1024,height=760");
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
  }
}

export function TimetableSubstitutionsPanel({
  onNotice,
}: {
  onNotice?: (type: "success" | "error" | "info", text: string) => void;
}) {
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [substitutions, setSubstitutions] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [slots, setSlots] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [slotId, setSlotId] = useState("");
  const [substituteTeacherId, setSubstituteTeacherId] = useState("");
  const [reason, setReason] = useState("Teacher on approved leave");
  const [notifySubstitute, setNotifySubstitute] = useState(true);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      const res = await fetch(
        `/api/admin/timetable/substitutions?date=${encodeURIComponent(selectedDate)}&includeMeta=true`
      );
      const json = await res.json();
      if (!json.success) {
        setErrorMsg(json.error || "Failed to load substitutions.");
        return;
      }
      setSubstitutions(json.data || []);
      if (Array.isArray(json.teachers)) setTeachers(json.teachers);
      if (Array.isArray(json.slots)) setSlots(json.slots);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to fetch substitution data.");
    } finally {
      setLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const targetDay = useMemo(() => getDayOfWeekFromDate(selectedDate), [selectedDate]);
  const dayMatchingSlots = useMemo(
    () => slots.filter((s) => String(s.dayOfWeek).toUpperCase() === targetDay),
    [slots, targetDay]
  );

  useEffect(() => {
    if (dayMatchingSlots.length > 0 && !dayMatchingSlots.some((s) => s.id === slotId)) {
      setSlotId(dayMatchingSlots[0].id);
    }
  }, [dayMatchingSlots, slotId]);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slotId || !substituteTeacherId) return;
    try {
      setSaving(true);
      setErrorMsg(null);
      const res = await fetch("/api/admin/timetable/substitutions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: selectedDate,
          timetableSlotId: slotId,
          substituteTeacherId,
          reason,
          notifySubstitute,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setErrorMsg(json.error || "Could not assign substitution.");
        onNotice?.("error", json.error || "Could not assign substitution.");
        return;
      }
      onNotice?.("success", json.message || "Substitution assigned.");
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message || "Network error.");
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id: string, status: string) => {
    const res = await fetch("/api/admin/timetable/substitutions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    const json = await res.json();
    if (json.success) {
      onNotice?.("success", "Substitution status updated.");
      void loadData();
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/admin/timetable/substitutions?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const json = await res.json();
    if (json.success) {
      onNotice?.("info", "Substitution removed.");
      void loadData();
    }
  };

  return (
    <div className="space-y-4">
      <Card className="border-slate-200 shadow-sm bg-white">
        <CardHeader className="pb-3 border-b border-slate-100">
          <CardTitle className="text-sm font-bold text-[#123B5A] flex items-center justify-between">
            <span className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#F5A000]" />
              Daily Substitution Desk ({targetDay})
            </span>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-600">Date:</span>
              <Input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-40 text-xs"
              />
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 space-y-4">
          {errorMsg && <Alert variant="error">{errorMsg}</Alert>}

          <form onSubmit={handleAssign} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end bg-slate-50 p-3 rounded-xl border border-slate-200">
            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Scheduled Period ({targetDay})
              </label>
              <select
                value={slotId}
                onChange={(e) => setSlotId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white"
              >
                {dayMatchingSlots.length === 0 ? (
                  <option value="">No scheduled slots for {targetDay}</option>
                ) : (
                  dayMatchingSlots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {formatTimeRange12h(s.startTime, s.endTime)} • {s.subject?.name || "Subject"} ({s.course?.name || "Class"} {s.sectionRel?.name || s.section || "A"}) — {s.teacher?.user?.name || "Unassigned"}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Substitute Faculty *
              </label>
              <select
                value={substituteTeacherId}
                onChange={(e) => setSubstituteTeacherId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="">Select faculty...</option>
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.user?.name || t.employeeId} ({t.department})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                className="w-full"
                isLoading={saving}
                disabled={dayMatchingSlots.length === 0 || !substituteTeacherId}
                leftIcon={<Plus className="w-3.5 h-3.5" />}
              >
                Assign &amp; Notify
              </Button>
            </div>

            <div className="md:col-span-3">
              <Input
                label="Reason / Remarks"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Teacher on medical leave / workshop duty"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pb-2">
              <input
                type="checkbox"
                checked={notifySubstitute}
                onChange={(e) => setNotifySubstitute(e.target.checked)}
                className="rounded border-slate-300"
              />
              <Bell className="w-3.5 h-3.5 text-[#F5A000]" />
              Send notification to faculty
            </label>
          </form>

          {loading ? (
            <p className="text-xs text-slate-500 py-4 text-center">Loading substitutions...</p>
          ) : substitutions.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No substitutions recorded for {selectedDate}.
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-700 uppercase text-[11px] font-bold">
                  <tr>
                    <th className="py-2.5 px-3">Time</th>
                    <th className="py-2.5 px-3">Class &amp; Subject</th>
                    <th className="py-2.5 px-3">Original Teacher</th>
                    <th className="py-2.5 px-3">Substitute Assigned</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {substitutions.map((sub) => (
                    <tr key={sub.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-800">
                        {formatTimeRange12h(sub.timetableSlot?.startTime, sub.timetableSlot?.endTime)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-bold text-slate-900 block">
                          {sub.timetableSlot?.subject?.name || "Subject"}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {sub.timetableSlot?.course?.name || ""} {sub.timetableSlot?.sectionRel?.name || sub.timetableSlot?.section || ""} • Room {sub.timetableSlot?.roomNumber || "Hall"}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">
                        {sub.originalTeacher?.user?.name || "Unassigned"}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-bold text-[#123B5A] block">
                          {sub.substituteTeacher?.user?.name || "Faculty"}
                        </span>
                        {sub.reason && (
                          <span className="text-[11px] text-slate-500">{sub.reason}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge
                          variant={
                            sub.status === "COMPLETED"
                              ? "success"
                              : sub.status === "CANCELLED"
                              ? "error"
                              : "info"
                          }
                          size="sm"
                        >
                          {sub.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-1">
                        {sub.status !== "COMPLETED" && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleStatusChange(sub.id, "COMPLETED")}
                            leftIcon={<CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                          >
                            Done
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDelete(sub.id)}
                          leftIcon={<Trash2 className="w-3 h-3 text-red-600" />}
                        >
                          Remove
                        </Button>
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

export function TimetableRevisionsPanel({
  sectionId,
  academicYearId,
  academicTermId,
  slots,
  title,
  subtitle,
  onNotice,
}: {
  sectionId?: string;
  academicYearId?: string;
  academicTermId?: string;
  slots: TimetableSlot[];
  title: string;
  subtitle: string;
  onNotice?: (type: "success" | "error" | "info", text: string) => void;
}) {
  const [revisions, setRevisions] = useState<any[]>([]);
  const [summary, setSummary] = useState("");
  const [saving, setSaving] = useState(false);

  const loadRevisions = useCallback(async () => {
    const q = sectionId ? `?sectionId=${encodeURIComponent(sectionId)}` : "";
    const res = await fetch(`/api/admin/timetable/revisions${q}`);
    const json = await res.json();
    if (json.success && Array.isArray(json.data)) {
      setRevisions(json.data);
    }
  }, [sectionId]);

  useEffect(() => {
    void loadRevisions();
  }, [loadRevisions]);

  const handleSaveSnapshot = async (publish: boolean) => {
    try {
      setSaving(true);
      const res = await fetch("/api/admin/timetable/revisions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sectionId: sectionId || undefined,
          academicYearId,
          academicTermId,
          publish,
          changeSummary: summary || undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setSummary("");
        onNotice?.("success", json.message || "Timetable snapshot saved.");
        await loadRevisions();
      } else {
        onNotice?.("error", json.error || "Failed to save revision.");
      }
    } catch (err: any) {
      onNotice?.("error", err?.message || "Failed to save revision.");
    } finally {
      setSaving(false);
    }
  };

  const handlePublishDraft = async (id: string) => {
    try {
      const res = await fetch("/api/admin/timetable/revisions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        onNotice?.("success", json.message || "Revision published.");
        await loadRevisions();
      } else {
        onNotice?.("error", json.error || "Failed to publish revision.");
      }
    } catch (err: any) {
      onNotice?.("error", err?.message || "Failed to publish revision.");
    }
  };

  return (
    <Card className="border-slate-200 shadow-sm bg-white">
      <CardHeader className="pb-3 border-b border-slate-100">
        <CardTitle className="text-sm font-bold text-[#123B5A] flex items-center justify-between flex-wrap gap-2">
          <span className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#F5A000]" />
            Timetable Publishing &amp; Revision History
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => openPrintableTimetableWindow({ title, subtitle, slots })}
            leftIcon={<Printer className="w-3.5 h-3.5" />}
          >
            Printable / PDF View
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-4 space-y-4">
        <div className="flex flex-col sm:flex-row gap-2 items-end bg-slate-50 p-3 rounded-xl border border-slate-200">
          <div className="flex-1 w-full">
            <Input
              label="Revision Notes / Change Summary"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="e.g., Adjusted Math & Science lab periods for Term 1"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            isLoading={saving}
            onClick={() => handleSaveSnapshot(false)}
          >
            Save Draft
          </Button>
          <Button
            variant="primary"
            size="sm"
            isLoading={saving}
            onClick={() => handleSaveSnapshot(true)}
            leftIcon={<FileCheck className="w-3.5 h-3.5" />}
          >
            Publish Timetable
          </Button>
        </div>

        {revisions.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-6">
            No revisions published yet. Save a Draft or Publish the current timetable snapshot.
          </p>
        ) : (
          <div className="space-y-2">
            {revisions.map((rev) => {
              let slotCount = 0;
              try {
                const parsed = JSON.parse(rev.snapshotJson || "[]");
                slotCount = Array.isArray(parsed) ? parsed.length : 0;
              } catch {}
              return (
                <div
                  key={rev.id}
                  className="p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">Version v{rev.versionNumber}</span>
                      <Badge
                        variant={
                          rev.status === "PUBLISHED"
                            ? "success"
                            : rev.status === "DRAFT"
                            ? "warning"
                            : "neutral"
                        }
                        size="sm"
                      >
                        {rev.status}
                      </Badge>
                      <span className="text-slate-500">• {slotCount} periods</span>
                    </div>
                    <p className="text-slate-600 mt-0.5">{rev.changeSummary || "Snapshot"}</p>
                    <p className="text-[11px] text-slate-400">
                      Created {new Date(rev.createdAt).toLocaleString()}
                      {rev.publishedAt ? ` • Published ${new Date(rev.publishedAt).toLocaleString()}` : ""}
                    </p>
                  </div>
                  {rev.status === "DRAFT" && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handlePublishDraft(rev.id)}
                    >
                      Publish Live
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
