"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from "@/components/ui/table";
import {
  History,
  ShieldCheck,
  User,
  Database,
  Search,
  Lock,
  Receipt,
  RefreshCw,
  AlertTriangle,
} from "lucide-react";

type AuditFilterTag = "ALL" | "FEES" | "APPROVALS" | "HOSTEL" | "EVENTS" | "SECURITY";

function matchesAuditTag(log: any, tag: AuditFilterTag): boolean {
  if (tag === "ALL") return true;
  const tableStr = String(log.tableName || log.entity || "").toLowerCase();
  const actionStr = String(log.action || "").toLowerCase();
  if (tag === "FEES") return tableStr.includes("fee") || actionStr.includes("fee") || actionStr.includes("receipt");
  if (tag === "APPROVALS") return tableStr.includes("approval") || actionStr.includes("approval");
  if (tag === "HOSTEL") return tableStr.includes("hostel") || actionStr.includes("room");
  if (tag === "EVENTS") return tableStr.includes("event") || actionStr.includes("event");
  if (tag === "SECURITY") {
    return (
      tableStr.includes("gate") ||
      tableStr.includes("campus") ||
      actionStr.includes("gate") ||
      actionStr.includes("pass")
    );
  }
  return true;
}

export default function AuditLogsPage() {
  const [logs, setLogs] = useState<any[]>([]);
  const [totalStored, setTotalStored] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 50;
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filterTag, setFilterTag] = useState<AuditFilterTag>("ALL");
  const [selectedLog, setSelectedLog] = useState<any | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetchLogs = useCallback(async (targetPage = page) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      setLoading(true);
      setFetchError(null);
      const res = await fetch(`/api/admin/audit-logs?take=${pageSize}&page=${targetPage}`, {
        credentials: "include",
        signal: controller.signal,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !Array.isArray(json.data)) {
        throw new Error(json?.error || `Failed to load audit logs (HTTP ${res.status}).`);
      }
      setLogs(json.data);
      setTotalStored(typeof json.pagination?.total === "number" ? json.pagination.total : null);
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      console.warn("Failed to load audit logs:", err);
      setFetchError(err?.message || "Unable to load audit log records.");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [page]);

  useEffect(() => {
    fetchLogs(page);
    return () => {
      abortRef.current?.abort();
    };
  }, [fetchLogs, page]);

  const tagCounts = useMemo(
    () => ({
      ALL: logs.length,
      FEES: logs.filter((l) => matchesAuditTag(l, "FEES")).length,
      APPROVALS: logs.filter((l) => matchesAuditTag(l, "APPROVALS")).length,
      HOSTEL: logs.filter((l) => matchesAuditTag(l, "HOSTEL")).length,
      EVENTS: logs.filter((l) => matchesAuditTag(l, "EVENTS")).length,
      SECURITY: logs.filter((l) => matchesAuditTag(l, "SECURITY")).length,
    }),
    [logs],
  );

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (!matchesAuditTag(l, filterTag)) return false;
      if (!q) return true;
      const tableStr = String(l.tableName || l.entity || "").toLowerCase();
      const actionStr = String(l.action || "").toLowerCase();
      const userStr = String(l.user?.fullName || l.user?.name || l.user?.email || l.userId || "").toLowerCase();
      const recStr = String(l.recordId || l.entityId || "").toLowerCase();
      return (
        tableStr.includes(q) ||
        actionStr.includes(q) ||
        userStr.includes(q) ||
        recStr.includes(q)
      );
    });
  }, [logs, filterTag, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight">
            Audit Logs
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Recorded administrative actions, entity modifications, and security events from the audit log.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchLogs(page)}
            disabled={loading}
            className="rounded-[6px] flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {fetchError && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[6px] border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{fetchError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => fetchLogs(page)} className="rounded-[6px] shrink-0">
            Retry
          </Button>
        </div>
      )}

      {/* Interactive Audit KPI Summary Cards (derived from loaded audit records) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <InteractiveSummaryCard
          label="Loaded Audit Events"
          value={loading ? "—" : tagCounts.ALL}
          description={totalStored !== null ? `${totalStored} total recorded in DB` : "Latest 100 events"}
          icon={<History className="h-5 w-5" />}
          accent="navy"
          selected={filterTag === "ALL"}
          onClick={() => setFilterTag("ALL")}
          ariaLabel="Show all loaded audit events"
          className="rounded-[6px]"
        />
        <InteractiveSummaryCard
          label="Fee & Receipt Events"
          value={loading ? "—" : tagCounts.FEES}
          description="Filter fee & receipt logs"
          icon={<Receipt className="h-5 w-5" />}
          accent="amber"
          selected={filterTag === "FEES"}
          onClick={() => setFilterTag((prev) => (prev === "FEES" ? "ALL" : "FEES"))}
          ariaLabel="Filter audit logs to fee and receipt events"
          className="rounded-[6px]"
        />
        <InteractiveSummaryCard
          label="Approval Events"
          value={loading ? "—" : tagCounts.APPROVALS}
          description="Filter approval decision logs"
          icon={<ShieldCheck className="h-5 w-5" />}
          accent="green"
          selected={filterTag === "APPROVALS"}
          onClick={() => setFilterTag((prev) => (prev === "APPROVALS" ? "ALL" : "APPROVALS"))}
          ariaLabel="Filter audit logs to approval events"
          className="rounded-[6px]"
        />
        <InteractiveSummaryCard
          label="Security & Gate Events"
          value={loading ? "—" : tagCounts.SECURITY}
          description="Filter gate & visitor pass logs"
          icon={<Lock className="h-5 w-5" />}
          accent="indigo"
          selected={filterTag === "SECURITY"}
          onClick={() => setFilterTag((prev) => (prev === "SECURITY" ? "ALL" : "SECURITY"))}
          ariaLabel="Filter audit logs to security and gate events"
          className="rounded-[6px]"
        />
      </div>

      {/* Filter & Search Bar */}
      <Card className="rounded-[6px] border-[#E2E8F0]">
        <CardContent className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative w-full lg:w-80">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
            <input
              type="text"
              placeholder="Search action, table, record ID, or actor..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9 pl-9 pr-3 text-xs bg-white border border-[#CBD5E1] rounded-[6px] focus:outline-hidden focus:ring-1 focus:ring-[#123B5A]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(["ALL", "FEES", "APPROVALS", "HOSTEL", "EVENTS", "SECURITY"] as const).map((tag) => (
              <button
                key={tag}
                type="button"
                data-button-style="preserve"
                onClick={() => setFilterTag(tag)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-[6px] transition-colors cursor-pointer ${
                  filterTag === tag
                    ? "bg-[#123B5A] text-white"
                    : "bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
                }`}
              >
                {tag} ({tagCounts[tag]})
              </button>
            ))}
            {(filterTag !== "ALL" || search.trim() !== "") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFilterTag("ALL");
                  setSearch("");
                }}
                className="rounded-[6px] text-xs"
              >
                Clear Filters
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="rounded-[6px] border-[#E2E8F0]">
        <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-row items-center justify-between gap-2">
          <CardTitle className="text-sm font-bold text-[#1E293B]">
            Audit Event Records ({filteredLogs.length})
          </CardTitle>
          <span className="text-xs text-[#64748B]">
            Showing {filteredLogs.length} of {logs.length} loaded events
          </span>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow className="bg-[#F8FAFC]">
                <TableHead className="text-xs font-bold text-[#1E293B]">Timestamp</TableHead>
                <TableHead className="text-xs font-bold text-[#1E293B]">Action</TableHead>
                <TableHead className="text-xs font-bold text-[#1E293B]">Table / Target</TableHead>
                <TableHead className="text-xs font-bold text-[#1E293B]">Record ID</TableHead>
                <TableHead className="text-xs font-bold text-[#1E293B]">Actor / User ID</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center py-8 text-sm text-[#64748B]">
                    Loading audit log records...
                  </TableCell>
                </TableRow>
              ) : fetchError ? (
                <TableEmpty colSpan={5} message="Unable to display audit events until connection is restored." />
              ) : filteredLogs.length === 0 ? (
                <TableEmpty colSpan={5} message="No audit events match your current search or filter." />
              ) : (
                filteredLogs.map((log) => {
                  const rawDate = log.createdAt || log.timestamp;
                  const parsedDate = rawDate ? new Date(rawDate) : null;
                  const formattedDate =
                    parsedDate && !isNaN(parsedDate.getTime()) ? parsedDate.toLocaleString() : "—";
                  const tableName = log.tableName || log.entity || "—";
                  const recordId = log.recordId || log.entityId || "—";
                  const actorLabel =
                    log.user?.fullName ||
                    log.user?.name ||
                    log.user?.email ||
                    log.userId ||
                    "—";
                  const actorRole = log.user?.role || (log.ipAddress ? `IP: ${log.ipAddress}` : null);

                  return (
                    <TableRow
                      key={log.id}
                      tabIndex={0}
                      onClick={() => setSelectedLog(log)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSelectedLog(log);
                        }
                      }}
                      className="cursor-pointer hover:bg-[#F8FAFC] focus-visible:outline-none focus-visible:bg-[#F1F5F9]"
                      title="Click to inspect full audit record and change payload"
                    >
                      <TableCell className="text-xs text-[#64748B] font-mono whitespace-nowrap">
                        {formattedDate}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            log.action?.includes("CREATE") ||
                            log.action?.includes("INSERT") ||
                            log.action?.includes("ALLOCATED") ||
                            log.action?.includes("ISSUED")
                              ? "success"
                              : log.action?.includes("DELETE") || log.action?.includes("REJECT")
                              ? "destructive"
                              : "navy"
                          }
                        >
                          {log.action || "—"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs font-mono font-semibold text-[#123B5A]">
                        <div className="flex items-center gap-1.5">
                          <Database className="w-3.5 h-3.5 text-[#F5A000] shrink-0" />
                          <span>{tableName}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs font-mono text-[#64748B] max-w-xs truncate">
                        {recordId}
                      </TableCell>
                      <TableCell className="text-xs font-semibold text-[#1E293B]">
                        <div className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" />
                          <span className="truncate max-w-[200px]">{actorLabel}</span>
                        </div>
                        {actorRole && (
                          <span className="text-[10px] text-[#64748B] block">{actorRole}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
        {totalStored !== null && totalStored > pageSize && (
          <div className="flex items-center justify-between border-t border-[#E2E8F0] px-4 py-3 text-xs text-[#64748B]">
            <span>
              Page {page} of {Math.max(1, Math.ceil(totalStored / pageSize))} ({totalStored} total records)
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="rounded-[6px] text-xs"
                disabled={loading || page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="rounded-[6px] text-xs"
                disabled={loading || page >= Math.ceil(totalStored / pageSize)}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      <Modal
        isOpen={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title="Audit Event Details"
        maxWidth="2xl"
      >
        {selectedLog && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div>
                <span className="text-[#64748B] block">Action</span>
                <span className="font-semibold text-[#123B5A]">{selectedLog.action || "—"}</span>
              </div>
              <div>
                <span className="text-[#64748B] block">Timestamp</span>
                <span className="font-mono text-[#1E293B]">
                  {selectedLog.createdAt ? new Date(selectedLog.createdAt).toLocaleString() : "—"}
                </span>
              </div>
              <div>
                <span className="text-[#64748B] block">Target Entity / Table</span>
                <span className="font-mono font-semibold text-[#1E293B]">
                  {selectedLog.tableName || selectedLog.entity || "—"}
                </span>
              </div>
              <div>
                <span className="text-[#64748B] block">Full Record ID</span>
                <span className="font-mono text-[#1E293B] break-all">
                  {selectedLog.recordId || selectedLog.entityId || "—"}
                </span>
              </div>
              <div>
                <span className="text-[#64748B] block">Actor</span>
                <span className="font-semibold text-[#1E293B]">
                  {selectedLog.user?.fullName || selectedLog.userId || "System"}{" "}
                  {selectedLog.user?.role ? `(${selectedLog.user.role})` : ""}
                </span>
              </div>
              <div>
                <span className="text-[#64748B] block">IP Address</span>
                <span className="font-mono text-[#1E293B]">{selectedLog.ipAddress || "—"}</span>
              </div>
            </div>

            {selectedLog.oldValuesJson && (
              <div>
                <span className="font-semibold text-[#1E293B] block mb-1">Previous Values</span>
                <pre className="rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[11px] font-mono overflow-x-auto whitespace-pre-wrap break-words max-h-48">
                  {selectedLog.oldValuesJson}
                </pre>
              </div>
            )}

            {selectedLog.newValuesJson && (
              <div>
                <span className="font-semibold text-[#1E293B] block mb-1">Updated Values</span>
                <pre className="rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[11px] font-mono overflow-x-auto whitespace-pre-wrap break-words max-h-48">
                  {selectedLog.newValuesJson}
                </pre>
              </div>
            )}

            {!selectedLog.oldValuesJson && !selectedLog.newValuesJson && (
              <div className="rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[#64748B]">
                No JSON diff payload was recorded for this audit entry.
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
