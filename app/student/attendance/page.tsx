"use client";

import React, { useEffect, useState } from "react";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { Card } from "@/components/shared/Card";
import { StatCard } from "@/components/shared/StatCard";
import { LoadingState, Tabs, TabsList, TabsTrigger } from "@/components/shared";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { Table } from "@/components/shared/Table";
import { CheckCircle2, XCircle, Clock, AlertTriangle, LogIn, LogOut, ShieldCheck, RefreshCw, BookOpen, CalendarDays, Send } from "lucide-react";

/**
 * Format raw biometric verifier identifiers into user-friendly labels.
 * Examples:
 * - "BIO:RFID:sst-c69c65691062b1aa:d81f..." -> "RFID Scanner"
 * - "BIO:FINGERPRINT:sst-..." -> "Fingerprint Scanner"
 * - "Security Desk" -> "Security Desk"
 * - null / undefined -> "Automated Turnstile"
 */
function formatVerifier(verifiedBy?: string | null): string {
  if (!verifiedBy) return "Automated Turnstile";
  if (typeof verifiedBy !== "string") return String(verifiedBy);

  const trimmed = verifiedBy.trim();
  if (trimmed.startsWith("BIO:")) {
    const parts = trimmed.split(":");
    const method = (parts[1] || "").toUpperCase();
    if (method === "RFID") {
      return "RFID Scanner";
    }
    if (method === "FINGERPRINT") {
      return "Fingerprint Scanner";
    }
    return `Biometric Scanner (${parts[1] || "Automated"})`;
  }

  return trimmed || "Automated Turnstile";
}

export default function AttendancePage() {
  const [data, setData] = useState<any>(null);
  const [inOutLogs, setInOutLogs] = useState<any[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"SUBJECT_WISE" | "MONTHLY" | "DAILY_HISTORY" | "IN_OUT" | "LEAVE">("SUBJECT_WISE");
  const [refreshingInOut, setRefreshingInOut] = useState(false);
  const [inOutError, setInOutError] = useState<string | null>(null);

  // Leave request form state
  const [leaveType, setLeaveType] = useState("Medical");
  const [leaveFromDate, setLeaveFromDate] = useState("");
  const [leaveToDate, setLeaveToDate] = useState("");
  const [leaveReason, setLeaveReason] = useState("");
  const [submittingLeave, setSubmittingLeave] = useState(false);
  const [leaveFeedback, setLeaveFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const fetchData = async () => {
    try {
      setLoading(true);
      const [attRes, inOutRes, leaveRes] = await Promise.all([
        fetch("/api/student/attendance", { credentials: "include" }).then((r) => r.json()),
        fetch("/api/student/in-out", { credentials: "include" }).then((r) => r.json()),
        fetch("/api/student/leave", { credentials: "include" }).then((r) => r.json()).catch(() => ({ success: false })),
      ]);

      if (attRes.success) setData(attRes.data);
      if (inOutRes.success) setInOutLogs(inOutRes.data);
      if (leaveRes.success && Array.isArray(leaveRes.data)) setLeaveRequests(leaveRes.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleLeaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeaveFeedback(null);
    if (!leaveFromDate || !leaveToDate || !leaveReason.trim()) {
      setLeaveFeedback({ type: "error", text: "Please provide start date, end date, and leave reason." });
      return;
    }
    setSubmittingLeave(true);
    try {
      const res = await fetch("/api/student/leave", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          leaveType,
          fromDate: leaveFromDate,
          toDate: leaveToDate,
          reason: leaveReason.trim(),
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setLeaveFeedback({ type: "success", text: json.message || "Leave application submitted for Class Teacher approval." });
        setLeaveFromDate("");
        setLeaveToDate("");
        setLeaveReason("");
        fetchData();
      } else {
        setLeaveFeedback({ type: "error", text: json.error || "Unable to submit leave request." });
      }
    } catch {
      setLeaveFeedback({ type: "error", text: "Network error submitting leave request." });
    } finally {
      setSubmittingLeave(false);
    }
  };

  const handleRefreshInOut = async () => {
    if (refreshingInOut) return;
    try {
      setRefreshingInOut(true);
      setInOutError(null);
      const res = await fetch("/api/student/in-out", { credentials: "include" });
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setInOutLogs(json.data);
      } else {
        setInOutError(json.error || "Unable to refresh in/out logs. Please try again.");
      }
    } catch (err: any) {
      setInOutError("Network error while updating in/out logs. Please check your connection.");
    } finally {
      setRefreshingInOut(false);
    }
  };

  useEffect(() => {
    fetchData();
    const handleChildChanged = () => {
      fetchData();
    };
    window.addEventListener("activeChildChanged", handleChildChanged);
    return () => {
      window.removeEventListener("activeChildChanged", handleChildChanged);
    };
  }, []);

  if (loading) {
    return (
      <PortalLayout portalType="STUDENT" pageTitle="Attendance & In/Out Register">
        <LoadingState
          title="Loading attendance records"
          description="Fetching your subject-wise, monthly, and gate attendance logs..."
        />
      </PortalLayout>
    );
  }

  const { summary, subjectWise, monthlyAttendance, dailyHistory, absenceHistory } = data || {};

  return (
    <PortalLayout portalType="STUDENT" pageTitle="Attendance & Campus In/Out Register">
      {/* 4 Summary Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          title="Overall Attendance"
          value={
            summary?.overallPercentage !== null && summary?.overallPercentage !== undefined
              ? `${summary.overallPercentage}%`
              : "N/A"
          }
          subtitle={summary?.hasData ? "Minimum 75% required" : "No attendance data"}
          badgeText={
            !summary?.hasData
              ? "Pending"
              : summary?.overallPercentage >= 75
              ? "Eligible"
              : "Attendance Shortage"
          }
          badgeVariant={
            !summary?.hasData
              ? "neutral"
              : summary?.overallPercentage >= 75
              ? "success"
              : "error"
          }
          tone={
            !summary?.hasData
              ? "neutral"
              : summary?.overallPercentage >= 75
              ? "success"
              : "error"
          }
          icon={<CheckCircle2 />}
        />
        <StatCard
          title="Total Sessions"
          value={summary?.totalClasses ?? 0}
          subtitle="Conducted this semester"
          tone="neutral"
          icon={<Clock />}
        />
        <StatCard
          title="Classes Attended"
          value={summary?.attendedClasses ?? 0}
          subtitle="Present or excused"
          badgeText="Verified"
          badgeVariant="success"
          tone="success"
          icon={<CheckCircle2 />}
        />
        <StatCard
          title="Total Absences"
          value={summary?.absentClasses ?? 0}
          subtitle={`${summary?.lateClasses ?? 0} late marks`}
          badgeText={summary?.absentClasses > 3 ? "Action Req" : "Normal"}
          badgeVariant={summary?.absentClasses > 3 ? "warning" : "neutral"}
          tone={summary?.absentClasses > 3 ? "warning" : "neutral"}
          icon={<XCircle />}
        />
      </div>

      {/* Navigation Tabs */}
      <Tabs
        value={tab}
        onValueChange={(val) =>
          setTab(val as "SUBJECT_WISE" | "MONTHLY" | "DAILY_HISTORY" | "IN_OUT" | "LEAVE")
        }
        className="mb-6"
      >
        <TabsList>
          <TabsTrigger value="SUBJECT_WISE" icon={<BookOpen />}>
            Subject-Wise Attendance
          </TabsTrigger>
          <TabsTrigger value="MONTHLY" icon={<CalendarDays />}>
            Monthly Attendance
          </TabsTrigger>
          <TabsTrigger value="DAILY_HISTORY" icon={<AlertTriangle />}>
            Absence History &amp; Logs
          </TabsTrigger>
          <TabsTrigger value="IN_OUT" icon={<ShieldCheck />} count={inOutLogs.length}>
            Campus In/Out Gate Register
          </TabsTrigger>
          <TabsTrigger value="LEAVE" icon={<Send />} count={leaveRequests.length}>
            Leave Applications
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === "SUBJECT_WISE" && (
        <Card title="Subject-Wise Attendance Breakdown">
          <div className="space-y-4">
            {subjectWise?.map((sub: any) => {
              const hasSubData = sub.percentage !== null && sub.percentage !== undefined;
              const isEligible = hasSubData && sub.percentage >= 75;
              const barWidth = hasSubData ? Math.min(100, Math.max(0, sub.percentage)) : 0;
              return (
                <div
                  key={sub.subjectId}
                  className="p-4 rounded-xl border border-[#E2E8F0] bg-[#EEF1F5]/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-bold px-2 py-0.5 rounded bg-[#FEF3C7] text-[#D97706]">
                        {sub.subjectCode}
                      </span>
                      <h4 className="text-sm font-semibold text-[#1E293B]">
                        {sub.subjectName}
                      </h4>
                    </div>
                    <p className="text-xs text-[#64748B]">
                      {hasSubData
                        ? `Attended ${sub.attendedClasses} out of ${sub.totalClasses} total lectures`
                        : "No instructional sessions logged for this subject"}
                    </p>

                    {/* Progress Bar */}
                    <div className="mt-2 w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          !hasSubData ? "bg-slate-300" : isEligible ? "bg-[#16A34A]" : "bg-[#DC2626]"
                        }`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-4 self-end sm:self-center">
                    <div className="text-right">
                      <span className="text-xl font-bold text-[#1E293B] block">
                        {hasSubData ? `${sub.percentage}%` : "N/A"}
                      </span>
                      <span className="text-[11px] text-[#64748B]">Attendance</span>
                    </div>
                    <Badge variant={!hasSubData ? "neutral" : isEligible ? "success" : "error"}>
                      {!hasSubData ? "Pending" : isEligible ? "Exam Eligible" : "Low %"}
                    </Badge>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {tab === "MONTHLY" && (
        <Card
          title="Monthly Attendance Summary"
          subtitle="Monthly session attendance tracking and academic percentage"
          action={
            <Button variant="outline" size="sm" onClick={fetchData} isLoading={loading} icon={<RefreshCw className="w-3.5 h-3.5" />}>
              Refresh
            </Button>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            {monthlyAttendance?.map((m: any) => {
              const isGood = m.percentage >= 75;
              return (
                <div
                  key={m.monthYear}
                  className="p-4 rounded-xl border border-[#E2E8F0] bg-[#EEF1F5]/50"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[#123B5A]">{m.monthYear}</span>
                    <Badge variant={isGood ? "success" : "error"} size="sm">
                      {isGood ? "Eligible" : "Shortage"}
                    </Badge>
                  </div>
                  <div className="text-2xl font-extrabold text-[#1E293B] mb-1">
                    {m.percentage}%
                  </div>
                  <p className="text-xs text-[#64748B]">
                    {m.attendedClasses} attended / {m.totalClasses} total
                  </p>
                  <div className="mt-3 w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        isGood ? "bg-[#16A34A]" : "bg-[#DC2626]"
                      }`}
                      style={{ width: `${Math.min(100, m.percentage)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <Table
            columns={[
              { header: "Academic Month", accessorKey: "monthYear" },
              { header: "Total Classes", accessorKey: "totalClasses" },
              { header: "Attended", accessorKey: "attendedClasses" },
              { header: "Absences", accessorKey: "absentClasses" },
              {
                header: "Monthly Percentage",
                cell: (item: any) => (
                  <span
                    className={`font-bold ${
                      item.percentage >= 75 ? "text-[#16A34A]" : "text-[#DC2626]"
                    }`}
                  >
                    {item.percentage}%
                  </span>
                ),
              },
              {
                header: "Standing",
                cell: (item: any) => (
                  <Badge variant={item.percentage >= 75 ? "success" : "error"} size="sm">
                    {item.percentage >= 75 ? "Satisfactory" : "Attendance Warning"}
                  </Badge>
                ),
              },
            ]}
            data={monthlyAttendance || []}
          />
        </Card>
      )}

      {tab === "DAILY_HISTORY" && (
        <div className="space-y-6">
          <Card title="Absence History & Remark Log" action={
            <Button variant="outline" size="sm" onClick={fetchData} isLoading={loading} icon={<RefreshCw className="w-3.5 h-3.5" />}>
              Refresh
            </Button>
          }>
            <Table
              columns={[
                {
                  header: "Date",
                  cell: (item: any) => new Date(item.date).toLocaleDateString(),
                },
                {
                  header: "Subject Code",
                  accessorKey: "subjectCode",
                },
                {
                  header: "Subject Name",
                  accessorKey: "subjectName",
                },
                {
                  header: "Status",
                  cell: (item: any) => (
                    <Badge variant={item.status === "LATE" ? "warning" : "error"} size="sm">
                      {item.status}
                    </Badge>
                  ),
                },
                {
                  header: "Faculty / Institution Remarks",
                  accessorKey: "remarks",
                },
              ]}
              data={absenceHistory || []}
              emptyMessage={
                summary?.hasData
                  ? "No absences recorded in the selected period."
                  : "No attendance sessions recorded yet."
              }
            />
          </Card>
        </div>
      )}

      {tab === "IN_OUT" && (
        <Card
          title="Recorded Campus Entry & Exit Logs"
          subtitle="Automated gate RFID readers and physical security logs"
          action={
            <button
              onClick={handleRefreshInOut}
              disabled={refreshingInOut}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#E2E8F0] transition-colors ${
                refreshingInOut
                  ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                  : "bg-white text-[#1E293B] hover:bg-[#F8FAFC] hover:border-[#CBD5E1] shadow-2xs cursor-pointer active:scale-95"
              }`}
              title="Refresh In/Out Register"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingInOut ? "animate-spin text-[#123B5A]" : "text-[#64748B]"}`} />
              <span>{refreshingInOut ? "Refreshing..." : "Refresh"}</span>
            </button>
          }
        >
          {inOutError && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center justify-between">
              <span>{inOutError}</span>
              <button
                onClick={() => setInOutError(null)}
                className="text-red-500 hover:text-red-700 font-bold ml-2 cursor-pointer"
                title="Dismiss error"
              >
                ✕
              </button>
            </div>
          )}

          <Table
            columns={[
              {
                header: "Timestamp",
                cell: (item: any) =>
                  new Date(item.timestamp).toLocaleString("en-US", {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
              },
              {
                header: "Movement",
                cell: (item: any) => (
                  <div className="flex items-center gap-1.5 font-semibold text-xs">
                    {item.logType === "ENTRY" ? (
                      <>
                        <LogIn className="w-4 h-4 text-[#16A34A]" />
                        <span className="text-[#16A34A]">CAMPUS ENTRY</span>
                      </>
                    ) : (
                      <>
                        <LogOut className="w-4 h-4 text-[#DC2626]" />
                        <span className="text-[#DC2626]">CAMPUS EXIT</span>
                      </>
                    )}
                  </div>
                ),
              },
              {
                header: "Gate / Checkpoint",
                accessorKey: "gateName",
              },
              {
                header: "Verified By",
                cell: (item: any) => (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#334155] font-medium">
                    {formatVerifier(item.verifiedBy)}
                  </span>
                ),
              },
            ]}
            data={inOutLogs}
            emptyMessage="No campus movements logged."
          />
        </Card>
      )}

      {tab === "LEAVE" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5">
            <Card title="Apply for Leave / On-Duty" subtitle="Routed to your Class Teacher for attendance approval">
              <form onSubmit={handleLeaveSubmit} className="space-y-4 text-xs">
                {leaveFeedback && (
                  <div
                    className={`p-3 rounded-lg border ${
                      leaveFeedback.type === "success"
                        ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                        : "bg-rose-50 border-rose-200 text-rose-700"
                    }`}
                  >
                    {leaveFeedback.text}
                  </div>
                )}

                <div>
                  <label className="block font-semibold text-[#1E293B] mb-1">Leave Category</label>
                  <select
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-[#E2E8F0] rounded-lg focus:border-[#F5A000] focus:outline-none"
                  >
                    <option value="Medical">Medical Leave</option>
                    <option value="Personal">Personal / Family Reason</option>
                    <option value="On-Duty">Academic / Sports On-Duty (OD)</option>
                    <option value="Emergency">Emergency Leave</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[#1E293B] mb-1">From Date</label>
                    <input
                      type="date"
                      value={leaveFromDate}
                      onChange={(e) => setLeaveFromDate(e.target.value)}
                      required
                      className="w-full px-3 py-2 bg-white border border-[#E2E8F0] rounded-lg focus:border-[#F5A000] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#1E293B] mb-1">To Date</label>
                    <input
                      type="date"
                      value={leaveToDate}
                      onChange={(e) => setLeaveToDate(e.target.value)}
                      required
                      className="w-full px-3 py-2 bg-white border border-[#E2E8F0] rounded-lg focus:border-[#F5A000] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-[#1E293B] mb-1">Reason &amp; Supporting Context</label>
                  <textarea
                    rows={3}
                    value={leaveReason}
                    onChange={(e) => setLeaveReason(e.target.value)}
                    placeholder="Briefly describe the reason for absence or on-duty activity..."
                    required
                    className="w-full px-3 py-2 bg-white border border-[#E2E8F0] rounded-lg focus:border-[#F5A000] focus:outline-none"
                  />
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  isLoading={submittingLeave}
                  className="w-full bg-[#123B5A] text-white hover:bg-[#1B4D70]"
                  icon={<Send className="w-3.5 h-3.5" />}
                >
                  Submit Leave Request
                </Button>
              </form>
            </Card>
          </div>

          <div className="lg:col-span-7">
            <Card title="Leave Application History" subtitle="Live approval decisions & Class Teacher remarks">
              <Table
                columns={[
                  {
                    header: "Dates",
                    cell: (lr: any) => (
                      <div className="text-xs">
                        <span className="font-semibold text-[#1E293B]">{lr.fromDate} → {lr.toDate}</span>
                        <span className="block text-[11px] text-[#64748B]">{lr.daysCount} day(s) · {lr.leaveType}</span>
                      </div>
                    ),
                  },
                  {
                    header: "Reason",
                    cell: (lr: any) => (
                      <span className="text-xs text-[#475569] line-clamp-2 max-w-[220px]">{lr.reason}</span>
                    ),
                  },
                  {
                    header: "Status",
                    cell: (lr: any) => (
                      <Badge
                        variant={
                          lr.status === "approved"
                            ? "success"
                            : lr.status === "rejected"
                              ? "error"
                              : "warning"
                        }
                        size="sm"
                      >
                        {String(lr.status || "pending").toUpperCase()}
                      </Badge>
                    ),
                  },
                  {
                    header: "Reviewer Remarks",
                    cell: (lr: any) => (
                      <span className="text-xs text-[#64748B]">{lr.adminRemarks || "—"}</span>
                    ),
                  },
                ]}
                data={leaveRequests}
                emptyMessage="No leave applications submitted yet."
              />
            </Card>
          </div>
        </div>
      )}
    </PortalLayout>
  );
}
