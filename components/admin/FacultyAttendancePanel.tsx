"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { CheckCircle2, Clock, LogIn, LogOut, UserCheck, XCircle } from "lucide-react";

const STATUS_OPTIONS = ["PRESENT", "LATE", "HALF_DAY", "ON_DUTY", "ON_LEAVE", "ABSENT"] as const;

export function FacultyAttendancePanel() {
  const [date, setDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [staff, setStaff] = useState<any[]>([]);
  const [records, setRecords] = useState<any[]>([]);
  const [regularisations, setRegularisations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/admin/attendance/faculty?date=${encodeURIComponent(date)}`);
      const json = await res.json();
      if (json.success && json.data) {
        setStaff(json.data.staff || []);
        setRecords(json.data.records || []);
        setRegularisations(json.data.regularisations || []);
      }
    } catch (err: any) {
      setBanner({ type: "error", text: err?.message || "Failed to load faculty attendance." });
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const recordByStaffId = new Map<string, any>();
  for (const r of records) {
    recordByStaffId.set(r.staffId, r);
  }

  const handleAction = async (
    staffId: string,
    payload: { action?: "MARK" | "CHECK_IN" | "CHECK_OUT"; status?: string }
  ) => {
    try {
      setSavingId(staffId);
      setBanner(null);
      const res = await fetch("/api/admin/attendance/faculty", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          staffId,
          date,
          ...payload,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        setBanner({ type: "error", text: json.error || "Update failed." });
        return;
      }
      setBanner({ type: "success", text: json.message || "Attendance saved." });
      await loadData();
    } finally {
      setSavingId(null);
    }
  };

  const handleRegularisationDecision = async (
    requestId: string,
    decision: "APPROVED" | "REJECTED"
  ) => {
    try {
      setSavingId(requestId);
      const res = await fetch("/api/admin/attendance/faculty", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, decision }),
      });
      const json = await res.json();
      if (!json.success) {
        setBanner({ type: "error", text: json.error || "Decision failed." });
        return;
      }
      setBanner({ type: "success", text: json.message || "Request updated." });
      await loadData();
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {banner && <Alert variant={banner.type}>{banner.text}</Alert>}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-[#E2E8F0]">
          <div>
            <CardTitle className="flex items-center gap-2 text-[#123B5A]">
              <UserCheck className="w-5 h-5 text-[#F5A000]" />
              Staff &amp; Teacher Check-In / Attendance Register
            </CardTitle>
            <p className="text-xs text-[#64748B] mt-0.5">
              Record daily staff check-in/check-out times, duty statuses, and verified attendance.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[#475569]">Date:</span>
            <Input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-40 text-xs"
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-8 text-center text-xs text-[#64748B]">Loading staff roster...</div>
          ) : staff.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B]">No active staff members found.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-[#475569] uppercase font-bold text-[11px] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="py-3 px-4">Staff Member</th>
                    <th className="py-3 px-4">Department / Role</th>
                    <th className="py-3 px-4">Check-In</th>
                    <th className="py-3 px-4">Check-Out</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Quick Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {staff.map((st) => {
                    const rec = recordByStaffId.get(st.id);
                    const name =
                      st.fullName || `${st.firstName || ""} ${st.lastName || ""}`.trim() || st.staffEmployeeId;
                    return (
                      <tr key={st.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3 px-4">
                          <span className="font-bold text-[#1E293B] block">{name}</span>
                          <span className="text-[11px] text-[#64748B] font-mono">{st.staffEmployeeId}</span>
                        </td>
                        <td className="py-3 px-4 text-[#475569]">
                          {st.designation}
                          {st.department?.name ? ` • ${st.department.name}` : ""}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px]">
                          {rec?.checkInTime ? new Date(rec.checkInTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px]">
                          {rec?.checkOutTime ? (
                            <span>
                              {new Date(rec.checkOutTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                              {rec.workingMinutes ? ` (${Math.floor(rec.workingMinutes / 60)}h ${rec.workingMinutes % 60}m)` : ""}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={rec?.status || ""}
                            disabled={savingId === st.id}
                            onChange={(e) => {
                              if (e.target.value) {
                                void handleAction(st.id, { action: "MARK", status: e.target.value });
                              }
                            }}
                            className="px-2.5 py-1.5 text-xs rounded-lg border border-[#CBD5E1] bg-white font-semibold"
                          >
                            <option value="">Unmarked</option>
                            {STATUS_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt.replace("_", " ")}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-4 text-right space-x-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={savingId === st.id}
                            onClick={() => handleAction(st.id, { action: "CHECK_IN", status: rec?.status || "PRESENT" })}
                            leftIcon={<LogIn className="w-3.5 h-3.5 text-emerald-600" />}
                          >
                            Check In
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={savingId === st.id}
                            onClick={() => handleAction(st.id, { action: "CHECK_OUT", status: rec?.status || "PRESENT" })}
                            leftIcon={<LogOut className="w-3.5 h-3.5 text-[#123B5A]" />}
                          >
                            Check Out
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Regularisation Approvals */}
      <Card>
        <CardHeader className="pb-3 border-b border-[#E2E8F0]">
          <CardTitle className="flex items-center gap-2 text-[#123B5A] text-base">
            <Clock className="w-4 h-4 text-[#F5A000]" />
            Teacher Attendance Regularisation &amp; Correction Requests ({regularisations.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {regularisations.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B]">
              No teacher regularisation requests on record.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-[#475569] uppercase font-bold text-[11px] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="py-3 px-4">Teacher / Staff</th>
                    <th className="py-3 px-4">Request Details</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Approval</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {regularisations.map((reqRow) => {
                    let parsed: any = {};
                    try {
                      parsed = JSON.parse(reqRow.requestedDataJson || "{}");
                    } catch {}
                    return (
                      <tr key={reqRow.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3 px-4">
                          <span className="font-bold text-[#1E293B] block">
                            {reqRow.user?.name || "Faculty Member"}
                          </span>
                          <span className="text-[11px] text-[#64748B]">
                            {reqRow.user?.email}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-semibold text-[#1E293B] block">{reqRow.title}</span>
                          <span className="text-[11px] text-[#64748B]">
                            {parsed.date ? `Date: ${parsed.date} • ` : ""}
                            {parsed.status ? `Status: ${parsed.status} • ` : ""}
                            {parsed.reason || reqRow.adminRemarks || ""}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <Badge
                            variant={
                              reqRow.status === "APPROVED"
                                ? "success"
                                : reqRow.status === "REJECTED"
                                ? "error"
                                : "warning"
                            }
                            size="sm"
                          >
                            {reqRow.status}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 text-right space-x-1.5">
                          {reqRow.status === "PENDING" ? (
                            <>
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={savingId === reqRow.id}
                                onClick={() => handleRegularisationDecision(reqRow.id, "APPROVED")}
                                leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                              >
                                Approve
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={savingId === reqRow.id}
                                onClick={() => handleRegularisationDecision(reqRow.id, "REJECTED")}
                                leftIcon={<XCircle className="w-3.5 h-3.5 text-red-600" />}
                              >
                                Reject
                              </Button>
                            </>
                          ) : (
                            <span className="text-[11px] text-[#64748B]">
                              Reviewed by {reqRow.reviewedByUser?.name || "Admin"}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
