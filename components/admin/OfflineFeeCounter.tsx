"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Banknote,
  CreditCard,
  QrCode,
  Search,
  CheckCircle2,
  AlertCircle,
  Printer,
  Settings,
  RefreshCw,
} from "lucide-react";

export interface CounterInvoice {
  id: string;
  invoiceNumber: string;
  title: string;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  dueDate: string;
  status: string;
  studentId: string;
  items?: Array<{ id?: string; description: string; amount: number }>;
  payments?: Array<{
    id: string;
    amount: number;
    paymentMethod: string;
    transactionRef: string;
    status: string;
    createdAt: string;
    receipt?: { receiptNumber: string } | null;
  }>;
  student?: {
    id: string;
    fullName?: string;
    rollNumber?: string;
    admissionNumber?: string;
    currentSemester?: number;
    currentSection?: string;
    currentCourse?: { name?: string; code?: string } | null;
    guardianLinks?: Array<{
      guardianAccount?: {
        fullName?: string | null;
        phone?: string | null;
        email?: string | null;
      } | null;
    }>;
  } | null;
}

export interface UpiConfigState {
  upiId: string | null;
  displayName: string | null;
  isEnabled: boolean;
}

export interface DailyCollectionSummary {
  date: string;
  totalCash: number;
  totalCard: number;
  totalUpi: number;
  totalOtherOnline: number;
  overallCollection: number;
  transactionCount: number;
  pendingOrFailedCount: number;
  cashierBreakdown: Array<{
    cashierId: string;
    cashierName: string;
    amount: number;
    count: number;
  }>;
}

interface OfflineFeeCounterProps {
  invoices: CounterInvoice[];
  institutionName?: string;
  upiConfig: UpiConfigState;
  dailyCollection: DailyCollectionSummary | null;
  onRefreshData: (date?: string) => Promise<void>;
  onReceiptReady: (receipt: {
    receiptNumber: string;
    studentName: string;
    admissionNo: string;
    classSection?: string;
    invoiceNumber: string;
    paymentDate: string;
    paymentMethod: string;
    amountPaid: number;
    previousPaid?: number;
    remainingBalance?: number;
    transactionRef: string;
    cashierName?: string;
  }) => void;
}

export function OfflineFeeCounter({
  invoices,
  institutionName = "Institution",
  upiConfig,
  dailyCollection,
  onRefreshData,
  onReceiptReady,
}: OfflineFeeCounterProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>("");
  const [paymentMode, setPaymentMode] = useState<"CASH" | "CARD" | "UPI">("CASH");
  const [amountToCollect, setAmountToCollect] = useState<string>("");
  // Stable per-attempt idempotency key: reused across retries of the same
  // collection attempt, cleared after success or when the invoice changes.
  const submissionKeyRef = useRef<string | null>(null);

  useEffect(() => {
    // Reusing the key keeps retries idempotent; a new student/invoice starts a
    // fresh attempt.
    submissionKeyRef.current = null;
  }, [selectedStudentId, selectedInvoiceId]);

  // Cash state
  const [cashRemarks, setCashRemarks] = useState("");
  const [cashConfirmed, setCashConfirmed] = useState(false);

  // Card POS state
  const [posRef, setPosRef] = useState("");
  const [posAuthCode, setPosAuthCode] = useState("");
  const [posTerminalId, setPosTerminalId] = useState("");
  const [cardNetwork, setCardNetwork] = useState("VISA");
  const [posConfirmed, setPosConfirmed] = useState(false);

  // UPI QR state
  const [qrPayload, setQrPayload] = useState<{
    qrDataUrl: string;
    upiUri: string;
    paymentRef: string;
    amount: number;
    invoiceNumber: string;
    studentName: string;
    merchantName: string;
    upiId: string;
  } | null>(null);
  const [upiUtr, setUpiUtr] = useState("");
  const [upiVerified, setUpiVerified] = useState(false);
  const [generatingQr, setGeneratingQr] = useState(false);

  // Inline UPI config
  const [showUpiConfig, setShowUpiConfig] = useState(false);
  const [cfgUpiId, setCfgUpiId] = useState(upiConfig.upiId || "");
  const [cfgDisplayName, setCfgDisplayName] = useState(upiConfig.displayName || institutionName);
  const [cfgEnabled, setCfgEnabled] = useState(upiConfig.isEnabled);
  const [savingUpiConfig, setSavingUpiConfig] = useState(false);

  // Daily collection date
  const [reportDate, setReportDate] = useState(
    dailyCollection?.date || new Date().toISOString().slice(0, 10)
  );

  // Submit feedback
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Group invoices by student
  const studentsList = useMemo(() => {
    const map = new Map<
      string,
      {
        studentId: string;
        fullName: string;
        admissionNumber: string;
        rollNumber: string;
        classSection: string;
        parentSearchText: string;
        invoices: CounterInvoice[];
        totalBilled: number;
        totalPaid: number;
        totalOutstanding: number;
      }
    >();

    for (const inv of invoices) {
      const sid = inv.studentId || inv.student?.id;
      if (!sid) continue;
      const existing = map.get(sid);
      const classLabel = [
        inv.student?.currentCourse?.name || inv.student?.currentCourse?.code,
        inv.student?.currentSemester ? `Sem ${inv.student.currentSemester}` : null,
        inv.student?.currentSection ? `Sec ${inv.student.currentSection}` : null,
      ]
        .filter(Boolean)
        .join(" • ");
      const parentText = (inv.student?.guardianLinks || [])
        .map((gl) =>
          [gl.guardianAccount?.fullName, gl.guardianAccount?.phone, gl.guardianAccount?.email]
            .filter(Boolean)
            .join(" ")
        )
        .join(" ");

      if (!existing) {
        map.set(sid, {
          studentId: sid,
          fullName: inv.student?.fullName || "Student",
          admissionNumber: inv.student?.admissionNumber || "N/A",
          rollNumber: inv.student?.rollNumber || "N/A",
          classSection: classLabel || "Standard",
          parentSearchText: parentText,
          invoices: [inv],
          totalBilled: Number(inv.totalAmount || 0),
          totalPaid: Number(inv.paidAmount || 0),
          totalOutstanding: Number(inv.outstandingAmount || 0),
        });
      } else {
        existing.invoices.push(inv);
        existing.totalBilled += Number(inv.totalAmount || 0);
        existing.totalPaid += Number(inv.paidAmount || 0);
        existing.totalOutstanding += Number(inv.outstandingAmount || 0);
      }
    }

    return Array.from(map.values());
  }, [invoices]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return studentsList.slice(0, 12);
    return studentsList
      .filter((s) => {
        return (
          s.fullName.toLowerCase().includes(q) ||
          s.admissionNumber.toLowerCase().includes(q) ||
          s.rollNumber.toLowerCase().includes(q) ||
          s.studentId.toLowerCase().includes(q) ||
          s.parentSearchText.toLowerCase().includes(q) ||
          s.invoices.some((inv) => inv.invoiceNumber.toLowerCase().includes(q))
        );
      })
      .slice(0, 20);
  }, [studentsList, searchQuery]);

  const activeStudent = useMemo(
    () => studentsList.find((s) => s.studentId === selectedStudentId) || null,
    [studentsList, selectedStudentId]
  );

  const activeInvoice = useMemo(
    () => activeStudent?.invoices.find((inv) => inv.id === selectedInvoiceId) || null,
    [activeStudent, selectedInvoiceId]
  );

  const selectStudent = (studentId: string) => {
    setSelectedStudentId(studentId);
    setErrorMsg(null);
    setSuccessMsg(null);
    setQrPayload(null);
    const st = studentsList.find((s) => s.studentId === studentId);
    const firstDue = st?.invoices.find((inv) => inv.outstandingAmount > 0) || st?.invoices[0];
    if (firstDue) {
      setSelectedInvoiceId(firstDue.id);
      setAmountToCollect(firstDue.outstandingAmount > 0 ? String(firstDue.outstandingAmount) : "");
    } else {
      setSelectedInvoiceId("");
      setAmountToCollect("");
    }
  };

  const selectInvoice = (inv: CounterInvoice) => {
    setSelectedInvoiceId(inv.id);
    setAmountToCollect(inv.outstandingAmount > 0 ? String(inv.outstandingAmount) : "");
    setQrPayload(null);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleGenerateQr = async () => {
    if (!activeInvoice) return;
    const amt = parseFloat(amountToCollect);
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg("Enter a valid positive amount before generating UPI QR.");
      return;
    }
    if (amt > activeInvoice.outstandingAmount) {
      setErrorMsg("Amount cannot exceed the invoice's outstanding balance.");
      return;
    }
    setGeneratingQr(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/fees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "GENERATE_UPI_QR",
          invoiceId: activeInvoice.id,
          amount: amt,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || "Unable to generate UPI QR code.");
        return;
      }
      setQrPayload(json.data);
      setUpiVerified(false);
    } catch {
      setErrorMsg("Network error while generating UPI QR code.");
    } finally {
      setGeneratingQr(false);
    }
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStudent || !activeInvoice) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const amt = parseFloat(amountToCollect);
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg("Payment amount must be greater than zero.");
      return;
    }
    if (amt > activeInvoice.outstandingAmount) {
      setErrorMsg(`Amount (₹${amt}) exceeds outstanding balance (₹${activeInvoice.outstandingAmount}).`);
      return;
    }

    let apiMethod = "CASH";
    const methodDetails: Record<string, string> = {};

    if (paymentMode === "CASH") {
      if (!cashConfirmed) {
        setErrorMsg("Please confirm cash has been received at the counter.");
        return;
      }
      apiMethod = "CASH";
      if (cashRemarks.trim()) methodDetails.counterReference = cashRemarks.trim();
    } else if (paymentMode === "CARD") {
      if (!posConfirmed) {
        setErrorMsg("Please confirm that the physical POS terminal approved the transaction.");
        return;
      }
      if (!posRef.trim()) {
        setErrorMsg("Please enter the POS transaction reference.");
        return;
      }
      apiMethod = "CARD_POS";
      methodDetails.reference = posRef.trim();
      if (posTerminalId.trim()) methodDetails.terminalId = posTerminalId.trim();
      if (cardNetwork.trim()) methodDetails.cardNetwork = cardNetwork.trim();
      if (posAuthCode.trim()) methodDetails.authCode = posAuthCode.trim();
    } else if (paymentMode === "UPI") {
      if (!upiVerified) {
        setErrorMsg("Please verify the UPI transaction in the bank/merchant app before confirming.");
        return;
      }
      if (!upiUtr.trim()) {
        setErrorMsg("Please enter the verified UTR / UPI transaction reference.");
        return;
      }
      apiMethod = "UPI";
      methodDetails.reference = upiUtr.trim();
    }

    setSubmitting(true);
    try {
      // Stable across retries: never use Date.now() here, otherwise a retried
      // submission would bypass duplicate protection.
      if (!submissionKeyRef.current) {
        submissionKeyRef.current = globalThis.crypto.randomUUID();
      }
      const idempotencyKey = submissionKeyRef.current;
      const isConfirmed =
        paymentMode === "CASH"
          ? cashConfirmed
          : paymentMode === "CARD"
            ? posConfirmed
            : upiVerified;
      const res = await fetch("/api/admin/fees/collection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: activeInvoice.id,
          studentId: activeStudent.studentId,
          amount: amt,
          paymentMethod: apiMethod,
          methodDetails,
          remarks: paymentMode === "CASH" ? cashRemarks.trim() || undefined : undefined,
          confirmed: isConfirmed,
          idempotencyKey,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setErrorMsg(json?.error || "Failed to record fee payment.");
        return;
      }

      const data = json.data;
      const isPending = data.status === "PENDING";
      if (isPending) {
        setSuccessMsg(
          "Payment recorded as PENDING verification. It will be counted only after an authorised cashier verifies the reference."
        );
      } else {
        setSuccessMsg(
          `Payment confirmed! Receipt ${data.receipt?.receiptNumber || ""} generated.`
        );
      }
      // Clear the attempt key only after a confirmed response so a failed
      // network retry reuses the same idempotency key.
      submissionKeyRef.current = null;
      setCashRemarks("");
      setCashConfirmed(false);
      setPosRef("");
      setPosAuthCode("");
      setPosConfirmed(false);
      setUpiUtr("");
      setUpiVerified(false);
      setQrPayload(null);

      await onRefreshData(reportDate);

      if (!isPending && data.receipt) {
        onReceiptReady({
          receiptNumber: data.receipt.receiptNumber,
          studentName: activeStudent.fullName,
          admissionNo: activeStudent.admissionNumber,
          classSection: activeStudent.classSection,
          invoiceNumber: data.invoiceNumber || activeInvoice.invoiceNumber,
          paymentDate: data.receipt.issuedDate || new Date().toISOString(),
          paymentMethod: data.payment?.paymentMethod || apiMethod,
          amountPaid: Number(data.receipt.amountPaid || amt),
          previousPaid: data.previousPaid ?? activeInvoice.paidAmount,
          remainingBalance:
            data.remainingBalance ?? Math.max(0, activeInvoice.outstandingAmount - amt),
          transactionRef: data.payment?.transactionRef || methodDetails.reference || "CASH",
          cashierName: data.collectorName || "Fee Counter Staff",
        });
      }
    } catch {
      setErrorMsg("Network error while recording payment.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveUpiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUpiConfig(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/settings/payment-gateways", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_UPI_CONFIG",
          upiId: cfgUpiId.trim(),
          displayName: cfgDisplayName.trim() || institutionName,
          isEnabled: cfgEnabled,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.error || "Failed to update UPI configuration.");
        return;
      }
      setShowUpiConfig(false);
      setSuccessMsg("Institution UPI configuration saved.");
      await onRefreshData(reportDate);
    } catch {
      setErrorMsg("Network error saving UPI configuration.");
    } finally {
      setSavingUpiConfig(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Daily Collection & Reconciliation Banner */}
      <Card>
        <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-sm font-bold text-[#1E293B]">
              Daily Fee Collection &amp; Counter Reconciliation
            </CardTitle>
            <p className="text-xs text-[#64748B] mt-0.5">
              Confirmed revenue only (pending and failed attempts excluded)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Input
              type="date"
              value={reportDate}
              onChange={(e) => {
                setReportDate(e.target.value);
                onRefreshData(e.target.value);
              }}
              className="h-8 text-xs w-36"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onRefreshData(reportDate)}
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1" /> Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
              <span className="text-[11px] font-semibold text-emerald-700 block">Cash Total</span>
              <span className="text-base font-bold text-emerald-950">
                ₹{Number(dailyCollection?.totalCash || 0).toLocaleString("en-IN")}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-blue-50 border border-blue-200">
              <span className="text-[11px] font-semibold text-blue-700 block">Card POS Total</span>
              <span className="text-base font-bold text-blue-950">
                ₹{Number(dailyCollection?.totalCard || 0).toLocaleString("en-IN")}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200">
              <span className="text-[11px] font-semibold text-indigo-700 block">UPI Total</span>
              <span className="text-base font-bold text-indigo-950">
                ₹{Number(dailyCollection?.totalUpi || 0).toLocaleString("en-IN")}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <span className="text-[11px] font-semibold text-slate-600 block">Overall Confirmed</span>
              <span className="text-base font-bold text-slate-900">
                ₹{Number(dailyCollection?.overallCollection || 0).toLocaleString("en-IN")}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
              <span className="text-[11px] font-semibold text-amber-700 block">Transactions</span>
              <span className="text-base font-bold text-amber-950">
                {dailyCollection?.transactionCount || 0}{" "}
                <span className="text-[11px] font-normal">
                  ({dailyCollection?.pendingOrFailedCount || 0} unverified/failed)
                </span>
              </span>
            </div>
          </div>

          {dailyCollection && dailyCollection.cashierBreakdown.length > 0 && (
            <div className="mt-3 pt-3 border-t border-[#E2E8F0] flex flex-wrap gap-2 items-center text-xs">
              <span className="font-semibold text-[#475569]">Cashier-wise:</span>
              {dailyCollection.cashierBreakdown.map((c) => (
                <Badge key={c.cashierId} variant="neutral" size="sm">
                  {c.cashierName}: ₹{c.amount.toLocaleString("en-IN")} ({c.count})
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Student Search & Invoice Selection */}
        <div className="lg:col-span-5 space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                1. Student Search
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name, admission #, student ID, parent..."
                  className="pl-9 text-xs"
                />
              </div>

              <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                {filteredStudents.length === 0 ? (
                  <p className="text-xs text-[#64748B] text-center py-4">
                    No matching students with fee invoices.
                  </p>
                ) : (
                  filteredStudents.map((st) => (
                    <button
                      data-button-style="preserve"
                      type="button"
                      key={st.studentId}
                      onClick={() => selectStudent(st.studentId)}
                      className={`w-full text-left p-3 rounded-lg border transition-all cursor-pointer ${
                        st.studentId === selectedStudentId
                          ? "border-[#123B5A] bg-blue-50/60"
                          : "border-[#E2E8F0] bg-white hover:border-[#94A3B8]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#1E293B] truncate">
                          {st.fullName}
                        </span>
                        <span className="text-xs font-bold text-[#DC2626] shrink-0">
                          Due ₹{st.totalOutstanding.toLocaleString("en-IN")}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#64748B] mt-0.5 truncate">
                        Adm: {st.admissionNumber} • {st.classSection}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </CardContent>
          </Card>

          {activeStudent && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-[#1E293B]">
                  2. Select Invoice ({activeStudent.fullName})
                </CardTitle>
                <p className="text-[11px] text-[#64748B]">
                  {institutionName} • Total Fee: ₹{activeStudent.totalBilled.toLocaleString("en-IN")} • Paid: ₹{activeStudent.totalPaid.toLocaleString("en-IN")}
                </p>
              </CardHeader>
              <CardContent className="space-y-2">
                {activeStudent.invoices.map((inv) => (
                  <button
                    data-button-style="preserve"
                    type="button"
                    key={inv.id}
                    onClick={() => selectInvoice(inv)}
                    className={`w-full text-left p-3 rounded-lg border transition-all cursor-pointer ${
                      inv.id === selectedInvoiceId
                        ? "border-[#F5A000] bg-amber-50/50"
                        : "border-[#E2E8F0] bg-white hover:border-[#94A3B8]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-[#123B5A]">
                        {inv.invoiceNumber}
                      </span>
                      <Badge
                        variant={
                          inv.status === "PAID"
                            ? "success"
                            : inv.status === "PARTIAL"
                            ? "warning"
                            : "error"
                        }
                        size="sm"
                      >
                        {inv.status}
                      </Badge>
                    </div>
                    <p className="text-xs font-medium text-[#1E293B] mt-1">{inv.title}</p>
                    <div className="flex justify-between text-[11px] text-[#64748B] mt-1">
                      <span>Total: ₹{inv.totalAmount.toLocaleString("en-IN")}</span>
                      <span>Paid: ₹{inv.paidAmount.toLocaleString("en-IN")}</span>
                      <span className="font-bold text-[#DC2626]">
                        Due: ₹{inv.outstandingAmount.toLocaleString("en-IN")}
                      </span>
                    </div>
                  </button>
                ))}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right: Offline Payment Counter */}
        <div className="lg:col-span-7">
          <Card>
            <CardHeader className="pb-3 flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold text-[#1E293B]">
                  3. Offline Fee Collection Counter
                </CardTitle>
                <p className="text-xs text-[#64748B]">
                  Cash, Physical Card POS (Manual Ref), and Dynamic Invoice UPI QR
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowUpiConfig(!showUpiConfig)}
              >
                <Settings className="w-3.5 h-3.5 mr-1" /> UPI Config
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              {showUpiConfig && (
                <form
                  onSubmit={handleSaveUpiConfig}
                  className="p-4 rounded-xl border border-[#CBD5E1] bg-slate-50 space-y-3"
                >
                  <p className="text-xs font-bold text-[#123B5A]">
                    Institution Offline UPI Configuration
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-semibold block mb-1">
                        Merchant UPI ID (VPA)
                      </label>
                      <Input
                        value={cfgUpiId}
                        onChange={(e) => setCfgUpiId(e.target.value)}
                        placeholder="e.g. institution@icici"
                        className="text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold block mb-1">
                        Merchant Display Name
                      </label>
                      <Input
                        value={cfgDisplayName}
                        onChange={(e) => setCfgDisplayName(e.target.value)}
                        placeholder={institutionName}
                        className="text-xs"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={cfgEnabled}
                      onChange={(e) => setCfgEnabled(e.target.checked)}
                    />
                    <span>Enable Dynamic UPI QR at Fee Collection Counter</span>
                  </label>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setShowUpiConfig(false)}
                    >
                      Close
                    </Button>
                    <Button type="submit" size="sm" variant="primary" disabled={savingUpiConfig}>
                      {savingUpiConfig ? "Saving..." : "Save UPI Settings"}
                    </Button>
                  </div>
                </form>
              )}

              {!activeInvoice ? (
                <div className="py-12 text-center border-2 border-dashed border-[#E2E8F0] rounded-xl text-xs text-[#64748B]">
                  Search and select a student and an outstanding invoice on the left to begin collection.
                </div>
              ) : activeInvoice.outstandingAmount <= 0 ? (
                <div className="py-10 text-center rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 space-y-2">
                  <p className="font-bold">Invoice {activeInvoice.invoiceNumber} is fully paid.</p>
                  {activeInvoice.payments && activeInvoice.payments.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-2 pt-2">
                      {activeInvoice.payments.map((p) => (
                        <Button
                          key={p.id}
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            onReceiptReady({
                              receiptNumber: p.receipt?.receiptNumber || p.transactionRef,
                              studentName: activeStudent?.fullName || "Student",
                              admissionNo: activeStudent?.admissionNumber || "N/A",
                              classSection: activeStudent?.classSection,
                              invoiceNumber: activeInvoice.invoiceNumber,
                              paymentDate: p.createdAt,
                              paymentMethod: p.paymentMethod,
                              amountPaid: p.amount,
                              transactionRef: p.transactionRef,
                            })
                          }
                        >
                          <Printer className="w-3.5 h-3.5 mr-1" />
                          {p.receipt?.receiptNumber || p.transactionRef}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleConfirmPayment} className="space-y-4">
                  {/* Amount to Collect */}
                  <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                    <div className="text-xs space-y-1">
                      <p className="font-bold text-[#1E293B]">
                        {activeInvoice.invoiceNumber} — {activeInvoice.title}
                      </p>
                      <p className="text-[#64748B]">
                        Outstanding Balance:{" "}
                        <span className="font-bold text-[#DC2626]">
                          ₹{activeInvoice.outstandingAmount.toLocaleString("en-IN")}
                        </span>
                      </p>
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[#1E293B] block mb-1">
                        Amount to Collect (₹) *
                      </label>
                      <Input
                        type="number"
                        step="0.01"
                        min="1"
                        max={activeInvoice.outstandingAmount}
                        value={amountToCollect}
                        onChange={(e) => {
                          setAmountToCollect(e.target.value);
                          setQrPayload(null);
                        }}
                        required
                      />
                    </div>
                  </div>

                  {/* Method Switcher */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMode("CASH");
                        setErrorMsg(null);
                      }}
                      className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                        paymentMode === "CASH"
                          ? "border-[#123B5A] bg-[#123B5A] text-white"
                          : "border-[#E2E8F0] bg-white text-[#1E293B]"
                      }`}
                    >
                      <Banknote className="w-4 h-4 shrink-0" /> <span>Cash</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMode("CARD");
                        setErrorMsg(null);
                      }}
                      className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                        paymentMode === "CARD"
                          ? "border-[#123B5A] bg-[#123B5A] text-white"
                          : "border-[#E2E8F0] bg-white text-[#1E293B]"
                      }`}
                    >
                      <CreditCard className="w-4 h-4 shrink-0" /> <span>Card POS</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMode("UPI");
                        setErrorMsg(null);
                      }}
                      className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap ${
                        paymentMode === "UPI"
                          ? "border-[#123B5A] bg-[#123B5A] text-white"
                          : "border-[#E2E8F0] bg-white text-[#1E293B]"
                      }`}
                    >
                      <QrCode className="w-4 h-4 shrink-0" /> <span>Dynamic UPI QR</span>
                    </button>
                  </div>

                  {/* Cash Panel */}
                  {paymentMode === "CASH" && (
                    <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-3">
                      <div>
                        <label className="text-xs font-semibold block mb-1">
                          Cashier Remarks (Optional)
                        </label>
                        <Input
                          value={cashRemarks}
                          onChange={(e) => setCashRemarks(e.target.value)}
                          placeholder="e.g. Received by counter cashier"
                          className="text-xs"
                        />
                      </div>
                      <label className="flex items-center gap-2 text-xs font-medium text-[#1E293B]">
                        <input
                          type="checkbox"
                          checked={cashConfirmed}
                          onChange={(e) => setCashConfirmed(e.target.checked)}
                        />
                        <span>
                          I confirm ₹{Number(amountToCollect || 0).toLocaleString("en-IN")} cash has
                          been counted and received.
                        </span>
                      </label>
                      <Button
                        type="submit"
                        variant="primary"
                        className="w-full"
                        disabled={submitting}
                      >
                        {submitting ? "Recording..." : "Confirm Cash Received & Generate Receipt"}
                      </Button>
                    </div>
                  )}

                  {/* Card POS Panel */}
                  {paymentMode === "CARD" && (
                    <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-3">
                      <p className="text-[11px] text-[#64748B]">
                        Process ₹{Number(amountToCollect || 0).toLocaleString("en-IN")} on the
                        physical POS terminal first, then enter the approved slip reference below.
                        Never enter full card numbers, CVV, or PIN.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs font-semibold block mb-1">
                            POS Transaction Reference *
                          </label>
                          <Input
                            value={posRef}
                            onChange={(e) => setPosRef(e.target.value)}
                            placeholder="e.g. POS-RRN-88492011"
                            className="text-xs"
                            required
                          />
                        </div>
                        <div>
                          <label className="text-xs font-semibold block mb-1">
                            Authorization Code (Optional)
                          </label>
                          <Input
                            value={posAuthCode}
                            onChange={(e) => setPosAuthCode(e.target.value)}
                            placeholder="e.g. AUTH4921"
                            className="text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-semibold block mb-1">
                            POS Terminal ID (Optional)
                          </label>
                          <Input
                            value={posTerminalId}
                            onChange={(e) => setPosTerminalId(e.target.value)}
                            placeholder="e.g. TID-COUNTER-01"
                            className="text-xs"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-semibold block mb-1">
                            Card Network (Optional)
                          </label>
                          <select
                            value={cardNetwork}
                            onChange={(e) => setCardNetwork(e.target.value)}
                            className="w-full text-xs p-2 border border-[#CBD5E1] rounded-lg bg-white"
                          >
                            <option value="VISA">VISA</option>
                            <option value="MASTERCARD">Mastercard</option>
                            <option value="RUPAY">RuPay</option>
                            <option value="OTHER">Other</option>
                          </select>
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-xs font-medium text-[#1E293B]">
                        <input
                          type="checkbox"
                          checked={posConfirmed}
                          onChange={(e) => setPosConfirmed(e.target.checked)}
                        />
                        <span>I confirm the physical POS terminal shows APPROVED.</span>
                      </label>
                      <Button
                        type="submit"
                        variant="primary"
                        className="w-full"
                        disabled={submitting}
                      >
                        {submitting ? "Recording..." : "Confirm Card POS Payment & Generate Receipt"}
                      </Button>
                    </div>
                  )}

                  {/* Dynamic UPI QR Panel */}
                  {paymentMode === "UPI" && (
                    <div className="p-4 rounded-xl border border-[#E2E8F0] space-y-4">
                      {!upiConfig.isEnabled || !upiConfig.upiId ? (
                        <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                          <p className="font-bold">Institution UPI ID Not Configured</p>
                          <p>
                            Configure your institution merchant UPI VPA using the{" "}
                            <strong>UPI Config</strong> button above before generating dynamic UPI
                            QR codes.
                          </p>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-xs">
                              <p className="font-semibold text-[#1E293B]">
                                Merchant VPA: <span className="font-mono">{upiConfig.upiId}</span>
                              </p>
                              <p className="text-[11px] text-[#64748B]">
                                QR generation alone does NOT mark the invoice paid.
                              </p>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={handleGenerateQr}
                              disabled={generatingQr}
                            >
                              <QrCode className="w-3.5 h-3.5 mr-1" />
                              {generatingQr ? "Generating..." : "Generate Invoice QR"}
                            </Button>
                          </div>

                          {qrPayload && (
                            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-center gap-4">
                              <img
                                src={qrPayload.qrDataUrl}
                                alt="Invoice UPI QR Code"
                                className="w-40 h-40 rounded-lg border bg-white p-1"
                              />
                              <div className="text-xs space-y-1.5 flex-1">
                                <p className="font-bold text-[#123B5A] text-sm">
                                  ₹{qrPayload.amount.toLocaleString("en-IN")}
                                </p>
                                <p>
                                  <strong>Student:</strong> {qrPayload.studentName}
                                </p>
                                <p>
                                  <strong>Invoice:</strong> {qrPayload.invoiceNumber}
                                </p>
                                <p>
                                  <strong>Payment Ref:</strong>{" "}
                                  <span className="font-mono">{qrPayload.paymentRef}</span>
                                </p>
                                <Badge variant="warning" size="sm">
                                  Awaiting Cashier Verification
                                </Badge>
                              </div>
                            </div>
                          )}

                          <div>
                            <label className="text-xs font-semibold block mb-1">
                              Verified UTR / UPI Transaction Reference *
                            </label>
                            <Input
                              value={upiUtr}
                              onChange={(e) => setUpiUtr(e.target.value)}
                              placeholder="Enter 12-digit UTR after verifying in bank/merchant app"
                              className="text-xs"
                              required
                            />
                          </div>
                          <label className="flex items-center gap-2 text-xs font-medium text-[#1E293B]">
                            <input
                              type="checkbox"
                              checked={upiVerified}
                              onChange={(e) => setUpiVerified(e.target.checked)}
                            />
                            <span>
                              I have verified this UTR as SUCCESS in the institution&apos;s bank /
                              merchant app.
                            </span>
                          </label>
                          <Button
                            type="submit"
                            variant="primary"
                            className="w-full"
                            disabled={submitting}
                          >
                            {submitting ? "Recording..." : "Confirm UPI Payment & Generate Receipt"}
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
