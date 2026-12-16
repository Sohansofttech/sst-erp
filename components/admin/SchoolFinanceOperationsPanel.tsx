"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Modal } from "@/components/ui/modal";
import {
  AlertTriangle,
  Ban,
  Bell,
  Bus,
  CheckCircle2,
  Clock,
  History,
  Home,
  Printer,
} from "lucide-react";

export function SchoolFinanceOperationsPanel({
  onRefresh,
}: {
  onRefresh?: () => void;
}) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);

  // Late fine parameters
  const [graceDays, setGraceDays] = useState("7");
  const [lateFeePerDay, setLateFeePerDay] = useState("50");
  const [lateFeeMaxAmount, setLateFeeMaxAmount] = useState("");

  // Transport/Hostel sync parameters
  const [cycleLabel, setCycleLabel] = useState(
    `Transport & Hostel Fee (${new Date().toLocaleString("en-US", { month: "short", year: "numeric" })})`
  );
  const [transportAmount, setTransportAmount] = useState("1500");
  const [hostelAmount, setHostelAmount] = useState("4500");

  // Receipt cancellation modal
  const [cancelTarget, setCancelTarget] = useState<any | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const loadOpsData = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/admin/fees/operations");
      const json = await res.json();
      if (json.success && json.data) {
        setData(json.data);
        if (json.data.policy) {
          setGraceDays(String(json.data.policy.feeGraceDays ?? 7));
          if (Number(json.data.policy.lateFeePerDay || 0) > 0) {
            setLateFeePerDay(String(json.data.policy.lateFeePerDay));
          }
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOpsData();
  }, [loadOpsData]);

  const runAction = async (payload: Record<string, unknown>) => {
    try {
      setBusy(true);
      setBanner(null);
      const res = await fetch("/api/admin/fees/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setBanner({ type: "error", text: json.error || "Operation failed." });
        return null;
      }
      setBanner({ type: "success", text: json.message || "Operation completed." });
      await loadOpsData();
      onRefresh?.();
      return json;
    } finally {
      setBusy(false);
    }
  };

  const handleLoggedReprint = async (receiptNumber: string) => {
    const res = await runAction({
      action: "LOG_RECEIPT_REPRINT",
      receiptNumber,
      reason: "Admin register reprint",
    });
    if (res?.success) {
      window.open(
        `/api/admin/fees/receipts?print=1&receiptNumber=${encodeURIComponent(receiptNumber)}`,
        "_blank"
      );
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget || !cancelReason.trim()) return;
    const res = await runAction({
      action: "CANCEL_RECEIPT",
      receiptId: cancelTarget.id,
      reason: cancelReason.trim(),
    });
    if (res?.success) {
      setCancelTarget(null);
      setCancelReason("");
    }
  };

  const overdueInvoices = data?.overdueInvoices || [];
  const receipts = data?.receiptControls || [];
  const audits = data?.recentAudits || [];
  const allocs = data?.allocations || { transportActiveCount: 0, hostelActiveCount: 0 };

  return (
    <div className="space-y-6">
      {banner && <Alert variant={banner.type}>{banner.text}</Alert>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Late Fee Rules & Overdue Reminders */}
        <Card className="border-[#E2E8F0]">
          <CardHeader className="p-4 border-b border-[#E2E8F0]">
            <CardTitle className="text-sm font-bold text-[#123B5A] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#F5A000]" />
              Overdue Late Fine Assessment &amp; Parent Reminders
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-4">
            <div className="grid grid-cols-3 gap-2.5">
              <Input
                label="Grace Days"
                type="number"
                min="0"
                value={graceDays}
                onChange={(e) => setGraceDays(e.target.value)}
              />
              <Input
                label="Fine / Day (₹)"
                type="number"
                min="0"
                value={lateFeePerDay}
                onChange={(e) => setLateFeePerDay(e.target.value)}
              />
              <Input
                label="Max Cap (₹)"
                type="number"
                min="0"
                placeholder="No cap"
                value={lateFeeMaxAmount}
                onChange={(e) => setLateFeeMaxAmount(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-xs text-[#64748B]">
                Overdue Invoices Detected:{" "}
                <strong className="text-[#DC2626]">{overdueInvoices.length}</strong>
              </span>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  isLoading={busy}
                  onClick={() =>
                    runAction({
                      action: "APPLY_LATE_FEES",
                      graceDays: Number(graceDays),
                      lateFeePerDay: Number(lateFeePerDay),
                      lateFeeMaxAmount: lateFeeMaxAmount ? Number(lateFeeMaxAmount) : undefined,
                    })
                  }
                  leftIcon={<AlertTriangle className="w-3.5 h-3.5 text-amber-600" />}
                >
                  Apply Late Fines
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  isLoading={busy}
                  onClick={() => runAction({ action: "SEND_OVERDUE_REMINDERS", sendEmail: true })}
                  leftIcon={<Bell className="w-3.5 h-3.5" />}
                >
                  Notify Defaulter Parents
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 2. Transport & Hostel Operational Fee Linking */}
        <Card className="border-[#E2E8F0]">
          <CardHeader className="p-4 border-b border-[#E2E8F0]">
            <CardTitle className="text-sm font-bold text-[#123B5A] flex items-center gap-2">
              <Bus className="w-4 h-4 text-[#14B8A6]" />
              Transport &amp; Hostel Fee Billing Sync
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-4">
            <div className="flex flex-wrap gap-3 text-xs">
              <Badge variant="info" size="sm">
                <Bus className="w-3 h-3 mr-1 inline" />
                {allocs.transportActiveCount} Transport Student(s)
              </Badge>
              <Badge variant="navy" size="sm">
                <Home className="w-3 h-3 mr-1 inline" />
                {allocs.hostelActiveCount} Active Hostel Student(s)
              </Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-3">
                <Input
                  label="Billing Cycle / Invoice Title"
                  value={cycleLabel}
                  onChange={(e) => setCycleLabel(e.target.value)}
                />
              </div>
              <Input
                label="Transport Fee (₹)"
                type="number"
                min="0"
                value={transportAmount}
                onChange={(e) => setTransportAmount(e.target.value)}
              />
              <Input
                label="Hostel Fee (₹)"
                type="number"
                min="0"
                value={hostelAmount}
                onChange={(e) => setHostelAmount(e.target.value)}
              />
              <div className="flex items-end">
                <Button
                  size="sm"
                  variant="primary"
                  className="w-full"
                  isLoading={busy}
                  onClick={() =>
                    runAction({
                      action: "SYNC_OPERATIONAL_FEES",
                      cycleLabel,
                      transportAmount: Number(transportAmount),
                      hostelAmount: Number(hostelAmount),
                    })
                  }
                  leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                >
                  Generate Invoices
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 3. Receipt Cancellation & Reprint Audit Register */}
      <Card className="border-[#E2E8F0]">
        <CardHeader className="p-4 border-b border-[#E2E8F0]">
          <CardTitle className="text-sm font-bold text-[#1E293B]">
            Receipt Governance (Cancellation &amp; Audited Reprints)
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <p className="p-6 text-center text-xs text-[#64748B]">Loading finance operations...</p>
          ) : receipts.length === 0 ? (
            <p className="p-6 text-center text-xs text-[#64748B]">No receipts recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAFC] text-[#475569] uppercase font-bold text-[11px] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="py-2.5 px-4">Receipt #</th>
                    <th className="py-2.5 px-4">Amount (₹)</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Reprints</th>
                    <th className="py-2.5 px-4">Cancellation / Notes</th>
                    <th className="py-2.5 px-4 text-right">Governance Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {receipts.map((rec: any) => (
                    <tr key={rec.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-mono font-bold text-[#123B5A]">
                        {rec.receiptNumber}
                      </td>
                      <td className="py-2.5 px-4 font-semibold">
                        ₹{Number(rec.amountPaid || 0).toLocaleString("en-IN")}
                      </td>
                      <td className="py-2.5 px-4">
                        <Badge variant={rec.status === "CANCELLED" ? "error" : "success"} size="sm">
                          {rec.status || "ISSUED"}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-4">
                        {rec.reprintCount || 0} time(s)
                      </td>
                      <td className="py-2.5 px-4 text-[#64748B]">
                        {rec.cancellationReason || "Active receipt"}
                      </td>
                      <td className="py-2.5 px-4 text-right space-x-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy || rec.status === "CANCELLED"}
                          onClick={() => handleLoggedReprint(rec.receiptNumber)}
                          leftIcon={<Printer className="w-3.5 h-3.5" />}
                        >
                          Audited Reprint
                        </Button>
                        {rec.status !== "CANCELLED" && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                              setCancelTarget(rec);
                              setCancelReason("");
                            }}
                            leftIcon={<Ban className="w-3.5 h-3.5 text-red-600" />}
                          >
                            Cancel
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 4. Operational Audit Trail */}
      {audits.length > 0 && (
        <Card className="border-[#E2E8F0]">
          <CardHeader className="p-4 border-b border-[#E2E8F0]">
            <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
              <History className="w-4 h-4 text-[#123B5A]" />
              Recent Finance Governance Audit Logs
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-[#F1F5F9]">
              {audits.slice(0, 15).map((a: any) => (
                <div key={a.id} className="p-3 text-xs flex items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-[#123B5A]">{a.action}</span>
                    <span className="text-[#64748B] ml-2">
                      by {a.user?.name || a.user?.email || "Admin"}
                    </span>
                  </div>
                  <span className="text-[11px] text-[#94A3B8]">
                    {new Date(a.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Cancel Receipt Modal */}
      {cancelTarget && (
        <Modal
          isOpen={true}
          onClose={() => setCancelTarget(null)}
          title={`Cancel Receipt ${cancelTarget.receiptNumber}`}
          maxWidth="md"
        >
          <form onSubmit={handleConfirmCancel} className="space-y-4">
            <p className="text-xs text-[#475569]">
              Cancelling this receipt reverses ₹{Number(cancelTarget.amountPaid || 0).toLocaleString("en-IN")} on the linked invoice and marks the payment void. This action requires <code>fees:refund</code> permission and is permanently audited.
            </p>
            <Input
              label="Cancellation Reason *"
              required
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g., Cheque dishonored / Wrong student entry"
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCancelTarget(null)}>
                Close
              </Button>
              <Button type="submit" variant="primary" size="sm" isLoading={busy}>
                Confirm Cancellation
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
