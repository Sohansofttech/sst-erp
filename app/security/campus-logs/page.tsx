"use client";

import React, { useCallback, useEffect, useState } from "react";

interface Log {
  id: string;
  timestamp: string;
  logType: "ENTRY" | "EXIT";
  gateName: string;
  verifiedBy?: string | null;
  student?: { id: string; fullName: string; rollNumber?: string | null } | null;
}

interface VisitorLog {
  id: string;
  visitorName: string;
  phoneNumber: string;
  purpose: string;
  hostName: string;
  checkInTime: string;
  checkOutTime?: string | null;
  gateName?: string | null;
  status: string;
}

export default function CampusLogsPage() {
  const [logs, setLogs] = useState<Log[]>([]);
  const [visitors, setVisitors] = useState<VisitorLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [visitorLoading, setVisitorLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [visitorError, setVisitorError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"students" | "visitors">("visitors");
  const [page, setPage] = useState(1);
  const [take] = useState(50);
  const [total, setTotal] = useState(0);
  const [gateFilter, setGateFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [dateFilter, setDateFilter] = useState("");

  const fetchVisitors = useCallback(async () => {
    setVisitorLoading(true);
    setVisitorError(null);
    try {
      const params = new URLSearchParams();
      params.set("tab", "visitors");
      params.set("page", "1");
      params.set("take", "50");
      const res = await fetch(`/api/security/gate-management?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load visitor movement records.");
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Failed to load visitor movement records.");
      const rows = Array.isArray(json.data) ? json.data : (json.data?.visitors || []);
      setVisitors(rows as VisitorLog[]);
    } catch (e: any) {
      setVisitorError(e.message || "Failed to load visitor movement records.");
    } finally {
      setVisitorLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchVisitors();
  }, [fetchVisitors]);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("tab", "campus_logs");
      params.set("page", String(page));
      params.set("take", String(take));
      const res = await fetch(`/api/security/gate-management?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load campus logs.");
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Failed to load campus logs.");
      setLogs(json.data || []);
      setTotal(json.pagination?.total ?? (json.data || []).length);
    } catch (e: any) {
      setError(e.message || "Failed to load campus logs.");
    } finally {
      setLoading(false);
    }
  }, [page, take]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const filtered = logs.filter((l) => {
    if (gateFilter !== "ALL" && l.gateName !== gateFilter) return false;
    if (typeFilter !== "ALL" && l.logType !== typeFilter) return false;
    if (dateFilter) {
      const d = new Date(l.timestamp).toISOString().slice(0, 10);
      if (d !== dateFilter) return false;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(total / take));

  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div>
          <h1 className="text-xl font-bold text-[#202936]">Campus Gate Logs</h1>
          <p className="text-sm text-[#64748B]">Student entry/exit transit records.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setActiveTab("visitors")} className={`text-xs h-9 px-4 rounded-lg border ${activeTab === "visitors" ? "bg-[#123B5A] text-white border-[#123B5A]" : "bg-white text-[#64748B] border-[#E5E9EF]"}`}>Visitor Movement</button>
        </div>
        {activeTab === "visitors" ? (
          <>
            {visitorError && <div className="bg-[#FEE2E2] border border-[#FECACA] rounded-xl p-4 text-xs text-[#DC2626]">{visitorError}</div>}
            <p className="text-[11px] text-[#64748B]">Showing up to 50 visitor records. Older records may not appear here.</p>
            <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="text-[#64748B] border-b border-[#E5E9EF]">
                    <th className="text-left px-6 py-3 font-semibold">Visitor Name</th>
                    <th className="text-left px-6 py-3 font-semibold">Phone</th>
                    <th className="text-left px-6 py-3 font-semibold">Purpose</th>
                    <th className="text-left px-6 py-3 font-semibold">Person Being Visited</th>
                    <th className="text-left px-6 py-3 font-semibold">Check-in</th>
                    <th className="text-left px-6 py-3 font-semibold">Check-out</th>
                    <th className="text-left px-6 py-3 font-semibold">Gate</th>
                    <th className="text-left px-6 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visitorLoading ? (
                    <tr><td colSpan={8} className="text-center py-8 text-xs text-[#64748B]">Loading...</td></tr>
                  ) : visitors.length === 0 ? (
                    <tr><td colSpan={8} className="text-center py-8 text-xs text-[#64748B]">No visitor records.</td></tr>
                  ) : (
                    visitors.map((v) => (
                      <tr key={v.id} className="border-b border-[#E5E9EF]">
                        <td className="px-6 py-3 font-semibold text-[#1E293B]">{v.visitorName}</td>
                        <td className="px-6 py-3 text-[#1E293B]">{v.phoneNumber}</td>
                        <td className="px-6 py-3 text-[#1E293B]">{v.purpose}</td>
                        <td className="px-6 py-3 text-[#1E293B]">{v.hostName}</td>
                        <td className="px-6 py-3 text-[#1E293B]">{new Date(v.checkInTime).toLocaleString()}</td>
                        <td className="px-6 py-3 text-[#1E293B]">{v.checkOutTime ? new Date(v.checkOutTime).toLocaleString() : "—"}</td>
                        <td className="px-6 py-3 text-[#1E293B]">{v.gateName || "Main Gate"}</td>
                        <td className="px-6 py-3">{v.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <>
        {error && <div className="bg-[#FEE2E2] border border-[#FECACA] rounded-xl p-4 text-xs text-[#DC2626]">{error}</div>}
        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-4 flex flex-wrap gap-3">
          <select value={gateFilter} onChange={(e) => setGateFilter(e.target.value)} className="text-xs h-9 px-2.5 rounded-lg border border-[#E5E9EF] bg-[#F8FAFC]">
            <option value="ALL">All Gates</option>
            <option value="Main Gate">Main Gate</option>
            <option value="Hostel Gate">Hostel Gate</option>
            <option value="Library Gate">Library Gate</option>
          </select>
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="text-xs h-9 px-2.5 rounded-lg border border-[#E5E9EF] bg-[#F8FAFC]">
            <option value="ALL">All Types</option>
            <option value="ENTRY">ENTRY</option>
            <option value="EXIT">EXIT</option>
          </select>
          <input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className="text-xs h-9 px-2.5 rounded-lg border border-[#E5E9EF] bg-[#F8FAFC]" />
        </div>
        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="text-[#64748B] border-b border-[#E5E9EF]">
                <th className="text-left px-6 py-3 font-semibold">Timestamp</th>
                <th className="text-left px-6 py-3 font-semibold">Student</th>
                <th className="text-left px-6 py-3 font-semibold">Roll No</th>
                <th className="text-left px-6 py-3 font-semibold">Type</th>
                <th className="text-left px-6 py-3 font-semibold">Gate</th>
                <th className="text-left px-6 py-3 font-semibold">Verified By</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="text-center py-8 text-xs text-[#64748B]">Loading...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={6} className="text-center py-8 text-xs text-[#64748B]">No records.</td></tr>
              ) : (
                filtered.map((l) => (
                  <tr key={l.id} className="border-b border-[#E5E9EF]">
                    <td className="px-6 py-3 text-[#1E293B]">{new Date(l.timestamp).toLocaleString()}</td>
                    <td className="px-6 py-3 font-semibold text-[#1E293B]">{l.student?.fullName || "Student"}</td>
                    <td className="px-6 py-3 font-mono text-[#64748B]">{l.student?.rollNumber || "N/A"}</td>
                    <td className="px-6 py-3">{l.logType}</td>
                    <td className="px-6 py-3 text-[#1E293B]">{l.gateName}</td>
                    <td className="px-6 py-3 text-[#64748B]">{l.verifiedBy || "Security Desk"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span>Page {page} of {totalPages} ({total} total)</span>
          <div className="flex gap-2">
            <button disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="px-3 py-1 border rounded disabled:opacity-50">Prev</button>
            <button disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="px-3 py-1 border rounded disabled:opacity-50">Next</button>
          </div>
        </div>
          </>
        )}
      </div>
    </div>
  );
}