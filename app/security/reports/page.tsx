"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardList, DoorOpen, DoorClosed, Users, Clock, Download } from "lucide-react";

interface VisitorRecord {
  id: string;
  visitorName: string;
  phoneNumber: string;
  purpose: string;
  hostName: string;
  gateName?: string | null;
  status: string;
  checkInTime: string;
  checkOutTime?: string | null;
}

function localDay(iso?: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-CA");
}

function csvEscape(v: string): string {
  let s = String(v ?? "");
  const stripped = s.replace(/^[\s\u0000-\u001F\u007F]+/, "");
  if (/^[=+\-@]/.test(stripped)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export default function SecurityReportsPage() {
  const [visitors, setVisitors] = useState<VisitorRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [limited, setLimited] = useState(false);

  const [selectedDate, setSelectedDate] = useState(() => new Date().toLocaleDateString("en-CA"));
  const [gateFilter, setGateFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");

  const fetchVisitors = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/security/gate-management?tab=visitors&page=1&take=100", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load visitor records.");
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "Failed to load visitor records.");
      const rows = (Array.isArray(json.data) ? json.data : json.data?.visitors || []) as VisitorRecord[];
      setVisitors(rows);
      const total = json.pagination?.total ?? rows.length;
      setLimited(total > rows.length);
    } catch (e: any) {
      setError(e.message || "Failed to load visitor records.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchVisitors(); }, [fetchVisitors]);

  const gates = useMemo(() => Array.from(new Set(visitors.map((v) => v.gateName || "Main Gate"))).sort(), [visitors]);

  const dateVisitors = visitors.filter((v) => localDay(v.checkInTime) === selectedDate || localDay(v.checkOutTime) === selectedDate);
  const totalEntries = visitors.filter((v) => localDay(v.checkInTime) === selectedDate).length;
  const totalExits = visitors.filter((v) => localDay(v.checkOutTime) === selectedDate).length;
  const currentlyInside = visitors.filter((v) => v.status === "CHECKED_IN").length;
  const pendingCheckouts = visitors.filter((v) => v.status === "CHECKED_IN" && !v.checkOutTime).length;

  const gateWise = useMemo(() => {
    const map = new Map<string, { gate: string; entries: number; exits: number }>();
    for (const v of visitors) {
      const gate = v.gateName || "Main Gate";
      if (!map.has(gate)) map.set(gate, { gate, entries: 0, exits: 0 });
      const row = map.get(gate)!;
      if (localDay(v.checkInTime) === selectedDate) row.entries += 1;
      if (localDay(v.checkOutTime) === selectedDate) row.exits += 1;
    }
    return Array.from(map.values()).sort((a, b) => a.gate.localeCompare(b.gate));
  }, [visitors, selectedDate]);

  const filteredVisitors = dateVisitors.filter((v) => {
    if (gateFilter !== "ALL" && (v.gateName || "Main Gate") !== gateFilter) return false;
    if (statusFilter !== "ALL" && v.status !== statusFilter) return false;
    return true;
  });

  const maxCompare = Math.max(totalEntries, totalExits, 1);
  const maxGate = Math.max(...gateWise.map((g) => Math.max(g.entries, g.exits)), 1);

  const exportCsv = () => {
    if (filteredVisitors.length === 0) return;
    const header = ["Visitor Name", "Phone Number", "Purpose", "Host", "Gate", "Check-in", "Check-out", "Status"];
    const lines = filteredVisitors.map((v) => [v.visitorName, v.phoneNumber, v.purpose, v.hostName, v.gateName || "Main Gate", v.checkInTime, v.checkOutTime || "", v.status].map(csvEscape).join(","));
    const csv = [header.map(csvEscape).join(","), ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `security-visitors-${selectedDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const cards = [
    { label: "Total Entries", value: totalEntries, hint: "Check-ins on selected date", icon: DoorOpen },
    { label: "Total Exits", value: totalExits, hint: "Check-outs on selected date", icon: DoorClosed },
    { label: "Currently Inside", value: currentlyInside, hint: "Current CHECKED_IN visitors", icon: Users },
    { label: "Pending Check-outs", value: pendingCheckouts, hint: "Checked in, not yet out", icon: Clock },
  ];

  return (
    <div className="min-h-screen bg-[#EEF1F5] text-[#202936] font-sans p-4 md:p-6 lg:p-8">
      <div className="max-w-7xl w-full mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#202936]">Security Reports</h1>
            <p className="text-sm text-[#64748B]">Visitor gate activity analytics and reports.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="text-xs h-9 px-2.5 rounded-lg border border-[#E5E9EF] bg-white" />
            <select value={gateFilter} onChange={(e) => setGateFilter(e.target.value)} className="text-xs h-9 px-2.5 rounded-lg border border-[#E5E9EF] bg-white">
              <option value="ALL">All Gates</option>
              {gates.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="text-xs h-9 px-2.5 rounded-lg border border-[#E5E9EF] bg-white">
              <option value="ALL">All Status</option>
              <option value="CHECKED_IN">Checked In</option>
              <option value="CHECKED_OUT">Checked Out</option>
            </select>
            <button onClick={exportCsv} disabled={filteredVisitors.length === 0} className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold h-9 px-3.5 rounded-lg bg-[var(--portal-primary-button,#123B5A)] text-[var(--portal-primary-button-text,#FFFFFF)] hover:opacity-90 disabled:opacity-40 w-full sm:w-auto"><Download size={14} /> Export CSV</button>
          </div>
        </div>

        {error && <div className="bg-[#FEE2E2] border border-[#FECACA] rounded-xl p-4 text-xs text-[#DC2626]">{error}</div>}
        {limited && <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-3 text-xs text-[#92400E]">Showing the most recent returned records (limit 100). Totals reflect returned records only and may not be complete historical totals.</div>}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {cards.map((c) => (
            <div key={c.label} className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5 flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#EFF6FF] text-[#123B5A] flex items-center justify-center shrink-0"><c.icon size={18} /></div>
              <div>
                <p className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">{c.label}</p>
                <h3 className="text-2xl font-black text-[#1E293B] leading-tight">{loading ? "—" : c.value}</h3>
                <p className="text-[10px] text-[#64748B]">{c.hint}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
            <h2 className="text-sm font-bold text-[#1E293B] mb-1">Visitor Entry vs Exit</h2>
            <p className="text-[11px] text-[#64748B] mb-4">Entries and exits for {selectedDate}</p>
            {loading ? <p className="text-xs text-[#64748B]">Loading...</p> : totalEntries === 0 && totalExits === 0 ? (
              <p className="text-xs text-[#64748B] py-8 text-center">No visitor activity on the selected date.</p>
            ) : (
              <div className="space-y-3">
                <div><div className="flex justify-between text-xs mb-1"><span>Entries</span><span className="font-bold">{totalEntries}</span></div><div className="h-3 rounded bg-[#F1F5F9] overflow-hidden"><div className="h-full bg-[#123B5A] rounded" style={{ width: `${(totalEntries / maxCompare) * 100}%` }} /></div></div>
                <div><div className="flex justify-between text-xs mb-1"><span>Exits</span><span className="font-bold">{totalExits}</span></div><div className="h-3 rounded bg-[#F1F5F9] overflow-hidden"><div className="h-full bg-[#F5A000] rounded" style={{ width: `${(totalExits / maxCompare) * 100}%` }} /></div></div>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
            <h2 className="text-sm font-bold text-[#1E293B] mb-1">Gate-wise Activity</h2>
            <p className="text-[11px] text-[#64748B] mb-4">Entries and exits by gate for {selectedDate}</p>
            {loading ? <p className="text-xs text-[#64748B]">Loading...</p> : gateWise.length === 0 || gateWise.every((g) => g.entries === 0 && g.exits === 0) ? (
              <p className="text-xs text-[#64748B] py-8 text-center">No gate activity on the selected date.</p>
            ) : (
              <div className="space-y-3">
                {gateWise.map((g) => (
                  <div key={g.gate}>
                    <div className="flex justify-between text-xs mb-1"><span className="font-semibold">{g.gate}</span><span>{g.entries} in · {g.exits} out</span></div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="h-2.5 rounded bg-[#F1F5F9] overflow-hidden"><div className="h-full bg-[#123B5A]" style={{ width: `${(g.entries / maxGate) * 100}%` }} /></div>
                      <div className="h-2.5 rounded bg-[#F1F5F9] overflow-hidden"><div className="h-full bg-[#F5A000]" style={{ width: `${(g.exits / maxGate) * 100}%` }} /></div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-[#E5E9EF] p-5">
          <div className="flex items-center gap-2 mb-4"><ClipboardList size={16} className="text-[#123B5A]" /><h2 className="text-sm font-bold text-[#1E293B]">Visitor Reports — {selectedDate}</h2></div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead><tr className="text-[#64748B] border-b border-[#E5E9EF]"><th className="text-left px-4 py-3 font-semibold">Visitor</th><th className="text-left px-4 py-3 font-semibold">Phone</th><th className="text-left px-4 py-3 font-semibold">Purpose</th><th className="text-left px-4 py-3 font-semibold">Host</th><th className="text-left px-4 py-3 font-semibold">Gate</th><th className="text-left px-4 py-3 font-semibold">Check-in</th><th className="text-left px-4 py-3 font-semibold">Check-out</th><th className="text-left px-4 py-3 font-semibold">Status</th></tr></thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-[#64748B]">Loading...</td></tr>
                ) : filteredVisitors.length === 0 ? (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-[#64748B]">No visitor records for the selected date and filters.</td></tr>
                ) : filteredVisitors.map((v) => (
                  <tr key={v.id} className="border-b border-[#E5E9EF] hover:bg-[#F8FAFC]">
                    <td className="px-4 py-3 font-semibold text-[#1E293B]">{v.visitorName}</td>
                    <td className="px-4 py-3">{v.phoneNumber}</td>
                    <td className="px-4 py-3">{v.purpose}</td>
                    <td className="px-4 py-3">{v.hostName}</td>
                    <td className="px-4 py-3">{v.gateName || "Main Gate"}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{new Date(v.checkInTime).toLocaleString()}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{v.checkOutTime ? new Date(v.checkOutTime).toLocaleString() : "—"}</td>
                    <td className="px-4 py-3"><span className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${v.status === "CHECKED_IN" ? "bg-[#EFF6FF] text-[#123B5A]" : "bg-[#F1F5F9] text-[#64748B]"}`}>{v.status === "CHECKED_IN" ? "Checked In" : "Checked Out"}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
