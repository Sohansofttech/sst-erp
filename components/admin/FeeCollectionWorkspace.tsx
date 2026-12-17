"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  LoaderCircle,
  MapPin,
  Phone,
  Printer,
  RefreshCw,
  Search,
  UserRound,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useInstitution } from "@/lib/store";
import { cn } from "@/lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type PaymentMethod = "CASH" | "UPI" | "CARD_POS" | "CHEQUE" | "BANK_TRANSFER";

interface CollectionStudent {
  id: string;
  fullName: string;
  studentId: string;
  admissionNumber: string;
  rollNumber: string;
  phone: string | null;
  status: string;
  academicYearName: string | null;
  className: string | null;
  sectionName: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
  feeStatus: string;
  outstandingAmount: number;
}

interface CollectionInvoice {
  id: string;
  invoiceNumber: string;
  title: string;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  dueDate: string;
  status: string;
  displayStatus: string;
  academicYearName: string | null;
  items: Array<{ id: string; description: string; amount: number }>;
  payments?: Array<{
    id: string;
    amount: number;
    paymentMethod: string;
    status: string;
    transactionRef: string;
    createdAt: string;
    receipt?: { receiptNumber: string } | null;
  }>;
}

interface StudentDetails {
  id: string;
  fullName: string;
  studentId: string;
  admissionNumber: string;
  rollNumber: string;
  phone: string | null;
  address: string;
  status: string;
  academicYear: { id: string; name: string } | null;
  class: { id: string; name: string } | null;
  section: { id: string; name: string } | null;
  guardians: Array<{
    name: string;
    relationship: string;
    phone: string;
    alternatePhone: string | null;
    email: string | null;
  }>;
  invoices: CollectionInvoice[];
}

interface CollectionOptions {
  academicYears: Array<{ id: string; name: string; isCurrent: boolean }>;
  classes: Array<{ id: string; name: string; academicYearId: string }>;
  sections: Array<{ id: string; name: string; classId: string }>;
}

interface PaymentResult {
  status: string;
  payment: { amount: number; paymentMethod: string; transactionRef: string; createdAt: string };
  receipt: { receiptNumber: string; issuedDate?: string } | null;
  invoiceNumber: string;
  invoiceTitle: string;
  remainingBalance: number | null;
  collectorName: string | null;
}

interface ReceiptContext {
  receiptNumber: string;
  invoiceNumber: string;
  invoiceTitle: string;
  studentName: string;
  admissionNumber: string;
  paymentMethod: string;
  transactionRef: string;
  createdAt: string;
  amount: number;
  collectorName: string | null;
}

const feeStatusLabels: Record<string, string> = {
  NO_DUES: "No dues",
  OUTSTANDING: "Outstanding",
  PARTIAL: "Partially paid",
  PAID: "Paid",
  OVERDUE: "Overdue",
};

const paymentMethodLabels: Record<PaymentMethod, string> = {
  CASH: "Cash",
  UPI: "UPI",
  CARD_POS: "Card / POS",
  CHEQUE: "Cheque",
  BANK_TRANSFER: "Bank Transfer",
};

function currency(value: number | null | undefined) {
  return `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function displayValue(value: string | null | undefined) {
  return value?.trim() || "Not available";
}

function isInvoiceCollectable(invoice: CollectionInvoice) {
  return (
    Number(invoice.outstandingAmount) > 0 &&
    !["PAID", "CANCELLED", "VOID"].includes(invoice.status.toUpperCase())
  );
}

async function readJson<T>(response: Response): Promise<T> {
  const json = (await response.json()) as T & { success?: boolean; error?: string };
  if (!response.ok || json.success === false) {
    throw new Error(json.error || "The request could not be completed.");
  }
  return json;
}

export function FeeCollectionWorkspace({
  onPaymentRecorded,
  onGenerateInvoice,
}: {
  onPaymentRecorded: () => void;
  onGenerateInvoice: (studentId: string) => void;
}) {
  const { profile, activeAcademicYear } = useInstitution();
  const [students, setStudents] = useState<CollectionStudent[]>([]);
  const [options, setOptions] = useState<CollectionOptions>({
    academicYears: [],
    classes: [],
    sections: [],
  });
  const [search, setSearch] = useState("");
  const [academicYearId, setAcademicYearId] = useState("");
  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [feeStatus, setFeeStatus] = useState("ALL");
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searchVersion, setSearchVersion] = useState(0);

  const [selectedStudent, setSelectedStudent] = useState<CollectionStudent | null>(null);
  const [studentDetails, setStudentDetails] = useState<StudentDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const [detailsVersion, setDetailsVersion] = useState(0);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState("");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH");
  const [methodReference, setMethodReference] = useState("");
  const [bankName, setBankName] = useState("");
  const [methodDate, setMethodDate] = useState("");
  const [cashCounterReference, setCashCounterReference] = useState("");
  const [remarks, setRemarks] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState("");
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [paymentResult, setPaymentResult] = useState<PaymentResult | null>(null);
  const [receiptContext, setReceiptContext] = useState<ReceiptContext | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const receiptPreviewRef = useRef<HTMLIFrameElement | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const selectedInvoiceIdRef = useRef("");
  const selectedStudentIdRef = useRef("");
  const didDefaultAcademicYear = useRef(false);

  const [activeTab, setActiveTab] = useState<"invoices" | "payments" | "ledger">("invoices");
  const [paymentHistory, setPaymentHistory] = useState<Array<{
    id: string; amount: number; paymentMethod: string; transactionRef: string;
    status: string; createdAt: string; invoiceNumber: string; invoiceTitle: string;
    receiptNumber: string | null;
  }>>([]);
  const [paymentHistoryLoading, setPaymentHistoryLoading] = useState(false);
  const [paymentHistoryError, setPaymentHistoryError] = useState("");
  const [verifyingPaymentId, setVerifyingPaymentId] = useState<string | null>(null);

  const [ledgerData, setLedgerData] = useState<{
    entries: Array<{
      id: string; date: string; type: "DEBIT" | "CREDIT"; reference: string;
      description: string; amount: number; balance: number; status: string;
      receiptNumber?: string | null;
    }>;
    summary: { totalInvoiced: number; totalPaid: number; totalRefunded?: number; totalOutstanding: number; currentBalance: number };
  } | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerError, setLedgerError] = useState("");

  const [dashboard, setDashboard] = useState<{
    todayCollection: number; paymentsToday: number; totalTransactions: number; outstandingDues: number;
  } | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState("");

  const selectedInvoice = useMemo(
    () => studentDetails?.invoices.find((invoice) => invoice.id === selectedInvoiceId) || null,
    [studentDetails, selectedInvoiceId],
  );
  const eligibleInvoices = useMemo(
    () => studentDetails?.invoices.filter(isInvoiceCollectable) || [],
    [studentDetails],
  );
  const currentOutstanding = Number(selectedInvoice?.outstandingAmount || 0);
  const parsedAmount = Number(paymentAmount);
  const amountValid =
    Number.isFinite(parsedAmount) &&
    parsedAmount > 0 &&
    Math.abs(parsedAmount * 100 - Math.round(parsedAmount * 100)) < 0.000001 &&
    parsedAmount <= currentOutstanding;
  const selectedStudentId = selectedStudent?.id;

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setSearchLoading(true);
      setSearchError("");
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (academicYearId) params.set("academicYearId", academicYearId);
      if (classId) params.set("classId", classId);
      if (sectionId) params.set("sectionId", sectionId);
      if (feeStatus !== "ALL") params.set("feeStatus", feeStatus);

      try {
        const response = await fetch(`/api/admin/fees/collection?${params.toString()}`, {
          signal: controller.signal,
        });
        const result = await readJson<{
          success: true; data: { students: CollectionStudent[]; options: CollectionOptions };
        }>(response);
        if (controller.signal.aborted) return;
        setStudents(result.data.students);
        setOptions(result.data.options);
        if (!didDefaultAcademicYear.current) {
          didDefaultAcademicYear.current = true;
          const currentYear = result.data.options.academicYears.find((year) => year.isCurrent);
          if (currentYear) setAcademicYearId(currentYear.id);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setSearchError(error instanceof Error ? error.message : "Unable to search students.");
        setStudents([]);
      } finally {
        if (!controller.signal.aborted) setSearchLoading(false);
      }
    }, search.trim() ? 320 : 0);

    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [search, academicYearId, classId, sectionId, feeStatus, searchVersion]);

  useEffect(() => {
    if (!activeAcademicYear?.id || !options.academicYears.length) return;
    if (options.academicYears.some((year) => year.id === activeAcademicYear.id)) {
      const timer = window.setTimeout(() => {
        didDefaultAcademicYear.current = true;
        setAcademicYearId(activeAcademicYear.id);
        setClassId("");
        setSectionId("");
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [activeAcademicYear?.id, options.academicYears]);

  useEffect(() => { fetchDashboard(); }, []);

  useEffect(() => {
    if (!selectedStudentId) return;
    const controller = new AbortController();
    fetch(`/api/admin/fees/collection?studentId=${encodeURIComponent(selectedStudentId)}`, { signal: controller.signal })
      .then((response) => readJson<{ success: true; data: StudentDetails }>(response))
      .then((result) => {
        if (controller.signal.aborted) return;
        setStudentDetails(result.data);
        setDetailsError(""); setSubmissionError(""); setNeedsRefresh(false);
        const currentInvoice = result.data.invoices.find(
          (inv) => inv.id === selectedInvoiceIdRef.current && isInvoiceCollectable(inv),
        );
        const nextInvoice = currentInvoice || result.data.invoices.find(isInvoiceCollectable) || null;
        selectedInvoiceIdRef.current = nextInvoice?.id || "";
        setSelectedInvoiceId(nextInvoice?.id || "");
        setPaymentAmount(nextInvoice ? Number(nextInvoice.outstandingAmount).toFixed(2) : "");
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setDetailsError(error instanceof Error ? error.message : "Unable to load student details.");
        setNeedsRefresh(true);
      })
      .finally(() => { if (!controller.signal.aborted) setDetailsLoading(false); });
    return () => controller.abort();
  }, [selectedStudentId, detailsVersion]);

  function selectStudent(student: CollectionStudent) {
    if (selectedStudent?.id === student.id) return;
    selectedStudentIdRef.current = student.id;
    setSelectedStudent(student);
    setStudentDetails(null); setDetailsLoading(true); setDetailsError("");
    selectedInvoiceIdRef.current = ""; setSelectedInvoiceId(""); setPaymentAmount("");
    setPaymentMethod("CASH"); setPaymentResult(null); setReceiptContext(null);
    setSubmissionError(""); setNeedsRefresh(false); setIdempotencyKey("");
    setRemarks(""); setMethodReference(""); setBankName(""); setMethodDate(""); setCashCounterReference("");
    setActiveTab("invoices");
    setPaymentHistory([]); setPaymentHistoryError("");
    setLedgerData(null); setLedgerError("");
  }

  function selectInvoice(invoice: CollectionInvoice) {
    if (!isInvoiceCollectable(invoice)) return;
    selectedInvoiceIdRef.current = invoice.id;
    setSelectedInvoiceId(invoice.id);
    setPaymentAmount(Number(invoice.outstandingAmount).toFixed(2));
    setPaymentResult(null); setReceiptContext(null); setSubmissionError("");
    setNeedsRefresh(false); setIdempotencyKey(""); setMethodReference("");
    setBankName(""); setMethodDate(""); setCashCounterReference("");
  }

  function refreshSearch() { setSearchVersion((v) => v + 1); }
  function refreshDetails() {
    setDetailsLoading(true); setDetailsError(""); setDetailsVersion((v) => v + 1);
    fetchDashboard();
    if (activeTab === "payments") fetchPaymentHistory();
    if (activeTab === "ledger") fetchLedger();
  }

  async function fetchPaymentHistory() {
    const targetStudentId = selectedStudentId;
    if (!targetStudentId) return;
    setPaymentHistoryLoading(true); setPaymentHistoryError("");
    try {
      const response = await fetch(`/api/admin/fees/payment-history?studentId=${encodeURIComponent(targetStudentId)}`);
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.error || "Unable to load payment history.");
      if (selectedStudentIdRef.current !== targetStudentId) return;
      setPaymentHistory(json.data.payments || []);
    } catch (error) {
      if (selectedStudentIdRef.current === targetStudentId) {
        setPaymentHistoryError(error instanceof Error ? error.message : "Unable to load payment history.");
      }
    }
    finally {
      if (selectedStudentIdRef.current === targetStudentId) setPaymentHistoryLoading(false);
    }
  }

  async function verifyPendingPayment(payment: { id: string; transactionRef: string; paymentMethod: string }) {
    const reference = window.prompt(
      "Enter the bank / UPI / POS verification reference for this payment:",
      payment.transactionRef,
    );
    if (!reference || !reference.trim()) return;
    setVerifyingPaymentId(payment.id);
    setPaymentHistoryError("");
    try {
      const response = await fetch("/api/admin/fees/collection/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentId: payment.id,
          verificationReference: reference.trim(),
        }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.error || "Unable to verify payment.");
      }
      onPaymentRecorded();
      refreshDetails();
    } catch (error) {
      setPaymentHistoryError(
        error instanceof Error ? error.message : "Unable to verify payment.",
      );
    } finally {
      setVerifyingPaymentId(null);
    }
  }

  async function fetchLedger() {    const targetStudentId = selectedStudentId;
    if (!targetStudentId) return;
    setLedgerLoading(true); setLedgerError("");
    try {
      const response = await fetch(`/api/admin/fees/ledger?studentId=${encodeURIComponent(targetStudentId)}`);
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.error || "Unable to load ledger.");
      if (selectedStudentIdRef.current !== targetStudentId) return;
      setLedgerData(json.data);
    } catch (error) {
      if (selectedStudentIdRef.current === targetStudentId) {
        setLedgerError(error instanceof Error ? error.message : "Unable to load ledger.");
      }
    }
    finally {
      if (selectedStudentIdRef.current === targetStudentId) setLedgerLoading(false);
    }
  }

  async function fetchDashboard() {
    setDashboardLoading(true); setDashboardError("");
    try {
      const response = await fetch("/api/admin/fees/dashboard");
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.error || "Unable to load dashboard.");
      setDashboard(json.data);
    } catch (error) { setDashboardError(error instanceof Error ? error.message : "Unable to load dashboard."); }
    finally { setDashboardLoading(false); }
  }

  async function downloadReceipt(receiptNumber: string) {
    try {
      await fetch("/api/admin/fees/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "LOG_RECEIPT_REPRINT", receiptNumber }),
      }).catch(() => {});
      const response = await fetch(`/api/admin/fees/receipts?download=1&receiptNumber=${encodeURIComponent(receiptNumber)}`);
      if (!response.ok) throw new Error("Unable to download receipt.");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = `receipt-${receiptNumber}.pdf`;
      document.body.appendChild(link); link.click(); document.body.removeChild(link); URL.revokeObjectURL(url);
    } catch (error) { setSubmissionError(error instanceof Error ? error.message : "Unable to download receipt."); }
  }

  function printReceipt(receiptNumber: string) {
    void fetch("/api/admin/fees/operations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "LOG_RECEIPT_REPRINT", receiptNumber }),
    }).catch(() => {});
    const frameWin = receiptPreviewRef.current?.contentWindow;
    if (receiptOpen && frameWin) {
      frameWin.focus();
      frameWin.print();
      return;
    }
    const url = `/api/admin/fees/receipts?print=1&receiptNumber=${encodeURIComponent(receiptNumber)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function methodLabel(status: string) { return paymentMethodLabels[status as PaymentMethod] || status.replaceAll("_", " "); }

  async function handleCollectPayment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedStudent || !selectedInvoice || !amountValid || submitting || needsRefresh) return;
    const requestKey = idempotencyKey || globalThis.crypto.randomUUID();
    setIdempotencyKey(requestKey); setSubmitting(true); setSubmissionError(""); setPaymentResult(null); setReceiptContext(null);
    const methodDetails: Record<string, string> = {};
    if (paymentMethod === "CASH") { if (cashCounterReference.trim()) methodDetails.counterReference = cashCounterReference.trim(); }
    else if (paymentMethod === "CHEQUE") { methodDetails.chequeNumber = methodReference.trim(); methodDetails.bankName = bankName.trim(); methodDetails.chequeDate = methodDate; }
    else { methodDetails.reference = methodReference.trim(); if (paymentMethod === "BANK_TRANSFER") { methodDetails.bankName = bankName.trim(); methodDetails.transferDate = methodDate; } }
    try {
      const response = await fetch("/api/admin/fees/collection", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ studentId: selectedStudent.id, invoiceId: selectedInvoice.id, amount: paymentAmount, paymentMethod, methodDetails, remarks: remarks.trim(), idempotencyKey: requestKey }) });
      const result = await readJson<{ success: true; data: PaymentResult }>(response);
      setPaymentResult(result.data); setIdempotencyKey(""); setDetailsVersion((v) => v + 1); setSearchVersion((v) => v + 1); onPaymentRecorded();
      setPaymentHistory([]); setLedgerData(null);
      fetchDashboard();
      if (activeTab === "payments") fetchPaymentHistory();
      if (activeTab === "ledger") fetchLedger();
      if (result.data.status === "SUCCESS" && result.data.receipt) {
        setReceiptContext({ receiptNumber: result.data.receipt.receiptNumber, invoiceNumber: result.data.invoiceNumber || selectedInvoice.invoiceNumber, invoiceTitle: result.data.invoiceTitle || selectedInvoice.title, studentName: studentDetails?.fullName || selectedStudent.fullName, admissionNumber: studentDetails?.admissionNumber || selectedStudent.admissionNumber, paymentMethod: result.data.payment.paymentMethod, transactionRef: result.data.payment.transactionRef, createdAt: result.data.payment.createdAt, amount: result.data.payment.amount, collectorName: result.data.collectorName });
        setReceiptOpen(true);
      }
    } catch (error) { setNeedsRefresh(true); setSubmissionError(error instanceof Error ? error.message : "The payment outcome could not be confirmed. Refresh the invoice before retrying."); }
    finally { setSubmitting(false); }
  }

  const referenceRequired = paymentMethod !== "CASH";
  const referenceLabel = paymentMethod === "UPI" ? "UPI transaction / reference ID" : paymentMethod === "CARD_POS" ? "POS / terminal reference" : paymentMethod === "CHEQUE" ? "Cheque number" : "Bank reference / UTR";

  // Helper function to render invoices tab content
  function renderInvoicesTab() {
    if (!studentDetails) return null;
    return (
      <>
        {!studentDetails.invoices.length ? (
          <div className="space-y-3 rounded-lg border border-dashed border-[#CBD5E1] px-4 py-8 text-center text-sm text-[#64748B]">
            <p>No outstanding invoices found for this student.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => onGenerateInvoice(studentDetails.id)}>Open authorised invoice generation</Button>
          </div>
        ) : (
          <>
            {!eligibleInvoices.length && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-[#64748B]">
                <span>No outstanding invoices found for this student.</span>
                <Button type="button" variant="outline" size="sm" onClick={() => onGenerateInvoice(studentDetails.id)}>Open invoice generation</Button>
              </div>
            )}
            <div className="space-y-2">
              {studentDetails.invoices.map((invoice) => {
                const collectable = isInvoiceCollectable(invoice);
                const active = invoice.id === selectedInvoiceId;
                return (
                  <button data-button-style="preserve" key={invoice.id} type="button" disabled={!collectable} onClick={() => selectInvoice(invoice)} className={`grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg border p-3 text-left transition-colors ${active ? "border-blue-400 bg-blue-50 ring-1 ring-blue-200" : collectable ? "border-[#E2E8F0] hover:border-blue-200 hover:bg-slate-50" : "cursor-not-allowed border-[#E2E8F0] bg-slate-50 opacity-70"}`}>
                    <input type="radio" checked={active} disabled={!collectable} readOnly aria-label={`Select invoice ${invoice.invoiceNumber}`} />
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-bold text-[#1E293B]">{invoice.invoiceNumber} · {invoice.title}</span>
                      <span className="block text-[10px] text-[#64748B]">{invoice.academicYearName || "Academic year not available"} · Due {new Date(invoice.dueDate).toLocaleDateString("en-IN")}</span>
                      <span className="mt-1 flex flex-wrap gap-x-3 text-[10px] text-[#475569]"><span>Total {currency(invoice.totalAmount)}</span><span>Paid {currency(invoice.paidAmount)}</span><span className="font-bold text-red-600">Due {currency(invoice.outstandingAmount)}</span></span>
                    </span>
                    <Badge variant={active ? "default" : collectable ? "warning" : "secondary"}>{invoice.displayStatus}</Badge>
                  </button>
                );
              })}
            </div>
            {selectedInvoice && (
              <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-[10px] font-bold uppercase tracking-wide text-blue-700">Selected invoice</p><p className="text-sm font-bold text-[#123B5A]">{selectedInvoice.invoiceNumber} · {selectedInvoice.title}</p></div><p className="text-sm font-extrabold text-red-600">Outstanding {currency(selectedInvoice.outstandingAmount)}</p></div>
                {selectedInvoice.items.length > 0 && <div className="mt-3 border-t border-blue-100 pt-2"><p className="mb-1 text-[10px] font-semibold uppercase text-[#64748B]">Invoice fee heads (read-only allocation)</p>{selectedInvoice.items.map((item) => <div key={item.id} className="flex justify-between gap-3 py-1 text-xs"><span className="min-w-0 break-words">{item.description}</span><span className="shrink-0 font-semibold">{currency(item.amount)}</span></div>)}</div>}
              </div>
            )}
            {selectedInvoice && isInvoiceCollectable(selectedInvoice) && (
              <form onSubmit={handleCollectPayment} className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs font-semibold text-[#334155]"><span>Amount to collect</span><Input type="number" inputMode="decimal" min="0.01" max={currentOutstanding} step="0.01" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} disabled={submitting || needsRefresh} required /><span className="block text-[10px] font-normal text-[#64748B]">Outstanding now {currency(currentOutstanding)}</span></label>
                  <label className="space-y-1 text-xs font-semibold text-[#334155]"><span>Payment method</span><select value={paymentMethod} onChange={(e) => { setPaymentMethod(e.target.value as PaymentMethod); setMethodReference(""); setBankName(""); setMethodDate(""); setPaymentResult(null); }} disabled={submitting || needsRefresh} className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs font-normal">{Object.entries(paymentMethodLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                </div>
                {paymentMethod === "CASH" ? (
                  <label className="block space-y-1 text-xs font-semibold text-[#334155]"><span>Cash counter / reference (optional)</span><Input value={cashCounterReference} onChange={(e) => setCashCounterReference(e.target.value)} maxLength={120} disabled={submitting || needsRefresh} placeholder="Optional counter slip/reference" /></label>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="space-y-1 text-xs font-semibold text-[#334155]"><span>{referenceLabel}</span><Input value={methodReference} onChange={(e) => setMethodReference(e.target.value)} maxLength={120} disabled={submitting || needsRefresh} required={referenceRequired} placeholder="Enter reference" /></label>
                    {(paymentMethod === "CHEQUE" || paymentMethod === "BANK_TRANSFER") && <label className="space-y-1 text-xs font-semibold text-[#334155]"><span>Bank name {paymentMethod === "CHEQUE" ? "(required)" : "(optional)"}</span><Input value={bankName} onChange={(e) => setBankName(e.target.value)} maxLength={100} disabled={submitting || needsRefresh} required={paymentMethod === "CHEQUE"} /></label>}
                    {paymentMethod === "CHEQUE" && <label className="space-y-1 text-xs font-semibold text-[#334155]"><span>Cheque date</span><Input type="date" value={methodDate} onChange={(e) => setMethodDate(e.target.value)} disabled={submitting || needsRefresh} required /></label>}
                    {paymentMethod === "BANK_TRANSFER" && <label className="space-y-1 text-xs font-semibold text-[#334155]"><span>Transfer date</span><Input type="date" value={methodDate} onChange={(e) => setMethodDate(e.target.value)} disabled={submitting || needsRefresh} required /></label>}
                  </div>
                )}
                <label className="block space-y-1 text-xs font-semibold text-[#334155]"><span>Payment remarks (optional)</span><textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} disabled={submitting || needsRefresh} maxLength={500} rows={2} className="w-full resize-y rounded-lg border border-[#CBD5E1] bg-white p-2.5 text-xs font-normal outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" placeholder="Add a note for the payment record" /></label>
                <div className="rounded-lg bg-[#F8FAFC] p-3 text-xs"><div className="flex justify-between gap-3"><span className="text-[#64748B]">Outstanding before payment</span><strong>{currency(currentOutstanding)}</strong></div><div className="mt-1 flex justify-between gap-3"><span className="text-[#64748B]">Amount being collected</span><strong>{currency(Number.isFinite(parsedAmount) ? parsedAmount : 0)}</strong></div><div className="mt-2 flex justify-between gap-3 border-t border-[#E2E8F0] pt-2"><span className="font-semibold text-[#334155]">Remaining after confirmation</span><strong className="text-[#123B5A]">{currency(Math.max(0, currentOutstanding - (Number.isFinite(parsedAmount) ? parsedAmount : 0)))}</strong></div></div>
                {paymentMethod !== "CASH" && <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800">The reference records a pending payment only. It does not confirm funds; the invoice balance and receipt will update only after verification.</p>}
                {submissionError && <div role="alert" className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"><p>{submissionError}</p>{needsRefresh && <Button type="button" variant="outline" size="sm" onClick={refreshDetails}><RefreshCw className="h-3.5 w-3.5" /> Check payment status</Button>}</div>}
                <div className="flex flex-wrap justify-end gap-2 border-t border-[#E2E8F0] pt-3"><Button type="submit" variant="navy" disabled={!amountValid || submitting || needsRefresh || detailsLoading} isLoading={submitting}>{submitting ? "Recording…" : "Collect Payment"}</Button></div>
              </form>
            )}
            {paymentResult && <div role="status" className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-xs ${paymentResult.status === "SUCCESS" ? "border-green-200 bg-green-50 text-green-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}><div><strong>{paymentResult.status === "SUCCESS" ? `Payment confirmed · Receipt ${paymentResult.receipt?.receiptNumber || "available"}` : "Payment recorded as pending verification"}</strong>{paymentResult.status !== "SUCCESS" && <span className="mt-1 block">No receipt has been issued and the invoice remains outstanding.</span>}</div>{paymentResult.status === "SUCCESS" && receiptContext && <Button type="button" variant="outline" size="sm" onClick={() => setReceiptOpen(true)}><FileText className="h-4 w-4" /> Generate Receipt</Button>}</div>}
            {studentDetails.invoices.some((invoice) => invoice.payments?.length) && (
              <div className="border-t border-[#E2E8F0] pt-3">
                <p className="mb-2 text-xs font-bold text-[#334155]">Recent payment activity</p>
                <div className="space-y-1">
                  {studentDetails.invoices.flatMap((invoice) =>
                    (invoice.payments || []).slice(0, 3).map((payment) => (
                      <div key={payment.id} className="flex flex-wrap justify-between gap-2 text-[11px] text-[#64748B]">
                        <span>{invoice.invoiceNumber} · {methodLabel(payment.paymentMethod)} · {payment.status}</span>
                        <span>{currency(payment.amount)} · {new Date(payment.createdAt).toLocaleDateString("en-IN")}</span>
                      </div>
                    )),
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </>
    );
  }

  function renderPaymentsTab() {
    if (!selectedStudentId) return null;
    if (paymentHistoryLoading) return <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-[#CBD5E1] py-10 text-sm text-[#64748B]"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading payment history…</div>;
    if (paymentHistoryError) return <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"><AlertCircle className="mr-1 inline h-4 w-4" />{paymentHistoryError}</div>;
    if (paymentHistory.length === 0) return <div className="rounded-lg border border-dashed border-[#CBD5E1] px-4 py-10 text-center text-sm text-[#64748B]"><p>No payment history found for this student.</p></div>;
    return (
      <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
        <Table className="min-w-full"><TableHeader><TableRow><TableHead className="text-[10px]">Date</TableHead><TableHead className="text-[10px]">Invoice</TableHead><TableHead className="text-[10px]">Method</TableHead><TableHead className="text-[10px]">Reference</TableHead><TableHead className="text-[10px] text-right">Amount</TableHead><TableHead className="text-[10px]">Status</TableHead><TableHead className="text-[10px]">Receipt</TableHead><TableHead className="text-[10px] text-right">Action</TableHead></TableRow></TableHeader><TableBody>{paymentHistory.map((p) => {
          const canVerify = p.status === "PENDING" && p.paymentMethod !== "CASH";
          return (
            <TableRow key={p.id} className="text-xs">
              <TableCell>{new Date(p.createdAt).toLocaleDateString("en-IN")}</TableCell>
              <TableCell className="font-mono">{p.invoiceNumber}</TableCell>
              <TableCell>{methodLabel(p.paymentMethod)}</TableCell>
              <TableCell className="font-mono break-all">{p.transactionRef}</TableCell>
              <TableCell className="text-right font-semibold">{currency(p.amount)}</TableCell>
              <TableCell><Badge variant={p.status === "SUCCESS" ? "success" : p.status === "PENDING" ? "warning" : "secondary"}>{p.status}</Badge></TableCell>
              <TableCell>{p.receiptNumber ? <Button type="button" variant="outline" size="sm" onClick={() => p.receiptNumber && downloadReceipt(p.receiptNumber)}><Download className="h-3 w-3" /> Download</Button> : <span className="text-[10px] text-[#94A3B8]">—</span>}</TableCell>
              <TableCell className="text-right">
                {canVerify ? (
                  <Button type="button" variant="outline" size="sm" className="whitespace-nowrap" disabled={verifyingPaymentId === p.id} onClick={() => verifyPendingPayment(p)}>
                    {verifyingPaymentId === p.id ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />} Verify
                  </Button>
                ) : (
                  <span className="text-[10px] text-[#94A3B8]">—</span>
                )}
              </TableCell>
            </TableRow>
          );
        })}</TableBody></Table></div>
    );
  }

  function renderLedgerTab() {
    if (!selectedStudentId) return null;
    if (ledgerLoading) return <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-[#CBD5E1] py-10 text-sm text-[#64748B]"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading student ledger…</div>;
    if (ledgerError) return <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"><AlertCircle className="mr-1 inline h-4 w-4" />{ledgerError}</div>;
    if (!ledgerData) return null;
    return (
      <div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-4">
          <div className="rounded-lg border border-[#E2E8F0] p-3"><p className="text-[10px] font-semibold text-[#64748B] uppercase">Total Invoiced</p><p className="text-sm font-bold text-[#1E293B]">{currency(ledgerData.summary.totalInvoiced)}</p></div>
          <div className="rounded-lg border border-[#E2E8F0] p-3"><p className="text-[10px] font-semibold text-[#64748B] uppercase">Total Paid</p><p className="text-sm font-bold text-[#1E293B]">{currency(ledgerData.summary.totalPaid)}</p></div>
          <div className="rounded-lg border border-[#E2E8F0] p-3"><p className="text-[10px] font-semibold text-[#64748B] uppercase">Total Refunded</p><p className="text-sm font-bold text-amber-700">{currency(ledgerData.summary.totalRefunded || 0)}</p></div>
          <div className="rounded-lg border border-[#E2E8F0] p-3"><p className="text-[10px] font-semibold text-[#64748B] uppercase">Outstanding</p><p className="text-sm font-bold text-red-600">{currency(ledgerData.summary.totalOutstanding)}</p></div>
          <div className="rounded-lg border border-[#E2E8F0] p-3"><p className="text-[10px] font-semibold text-[#64748B] uppercase">Current Balance</p><p className="text-sm font-bold text-[#123B5A]">{currency(ledgerData.summary.currentBalance)}</p></div>
        </div>
        <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
          <Table className="min-w-full"><TableHeader><TableRow><TableHead className="text-[10px]">Date</TableHead><TableHead className="text-[10px]">Type</TableHead><TableHead className="text-[10px]">Reference</TableHead><TableHead className="text-[10px]">Description</TableHead><TableHead className="text-[10px] text-right">Amount</TableHead><TableHead className="text-[10px] text-right">Balance</TableHead><TableHead className="text-[10px]">Status</TableHead><TableHead className="text-[10px]">Receipt</TableHead></TableRow></TableHeader><TableBody>{ledgerData.entries.map((entry) => <TableRow key={entry.id} className="text-xs"><TableCell>{new Date(entry.date).toLocaleDateString("en-IN")}</TableCell><TableCell><Badge variant={entry.type === "DEBIT" ? "secondary" : "success"}>{entry.type}</Badge></TableCell><TableCell className="font-mono">{entry.reference}</TableCell><TableCell className="text-xs">{entry.description}</TableCell><TableCell className="text-right font-semibold">{entry.type === "DEBIT" ? `+${currency(entry.amount)}` : `-${currency(entry.amount)}`}</TableCell><TableCell className="text-right font-semibold">{currency(entry.balance)}</TableCell><TableCell><Badge variant={entry.status === "PAID" ? "success" : entry.status === "PARTIAL" ? "warning" : "secondary"}>{entry.status}</Badge></TableCell><TableCell>{entry.receiptNumber ? <Button type="button" variant="outline" size="sm" onClick={() => entry.receiptNumber && downloadReceipt(entry.receiptNumber)}><Download className="h-3 w-3" /></Button> : <span className="text-[10px] text-[#94A3B8]">—</span>}</TableCell></TableRow>)}</TableBody></Table></div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(350px,0.88fr)_minmax(0,1.42fr)]">
        <Card className="min-w-0 border-[#E2E8F0] shadow-none">
          <CardHeader className="px-4 py-3"><CardTitle className="flex items-center gap-2 text-base text-[#123B5A]"><Search className="h-4 w-4" /> Search students</CardTitle></CardHeader>
          <CardContent className="space-y-3 p-4">
            <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search student name, admission no., student ID, parent name or phone" aria-label="Search student name, admission number, student ID, parent name or phone" className="h-10 pl-9 pr-10 text-xs" />{search && <button type="button" aria-label="Clear student search" onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-[#64748B] hover:text-[#123B5A]">×</button>}</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-[11px] font-semibold text-[#475569]"><span>Academic Year</span><select value={academicYearId} onChange={(e) => { setAcademicYearId(e.target.value); setClassId(""); setSectionId(""); }} className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2 text-xs font-normal text-[#1E293B]"><option value="">All academic years</option>{options.academicYears.map((y) => <option key={y.id} value={y.id}>{y.name}{y.isCurrent ? " (Current)" : ""}</option>)}</select></label>
              <label className="space-y-1 text-[11px] font-semibold text-[#475569]"><span>Class</span><select value={classId} onChange={(e) => { setClassId(e.target.value); setSectionId(""); }} className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2 text-xs font-normal text-[#1E293B]"><option value="">All classes</option>{options.classes.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
              <label className="space-y-1 text-[11px] font-semibold text-[#475569]"><span>Section</span><select value={sectionId} onChange={(e) => setSectionId(e.target.value)} disabled={!classId} className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2 text-xs font-normal text-[#1E293B] disabled:bg-[#F1F5F9]"><option value="">All sections</option>{options.sections.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
              <label className="space-y-1 text-[11px] font-semibold text-[#475569]"><span>Fee Status</span><select value={feeStatus} onChange={(e) => setFeeStatus(e.target.value)} className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2 text-xs font-normal text-[#1E293B]"><option value="ALL">All statuses</option><option value="OUTSTANDING">Outstanding</option><option value="PARTIAL">Partially paid</option><option value="PAID">Paid</option><option value="OVERDUE">Overdue</option></select></label>
            </div>
            <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-3"><p className="text-xs font-semibold text-[#334155]">Search results {search ? `(${students.length})` : ""}</p><Button type="button" variant="ghost" size="sm" onClick={refreshSearch} aria-label="Refresh student search"><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button></div>
            <div className="min-w-0">{searchLoading ? <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-[#CBD5E1] py-10 text-sm text-[#64748B]"><LoaderCircle className="h-4 w-4 animate-spin" /> Searching students…</div> : searchError ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"><AlertCircle className="mr-1 inline h-4 w-4" />{searchError}</div> : !search.trim() ? <div className="rounded-lg border border-dashed border-[#CBD5E1] px-4 py-10 text-center text-sm text-[#64748B]">Search by student name, admission number, student ID, parent name or phone.</div> : students.length === 0 ? <div className="rounded-lg border border-dashed border-[#CBD5E1] px-4 py-10 text-center text-sm text-[#64748B]">No students found. Check the name, admission number or phone number.</div> : <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]"><Table className="min-w-[670px]"><TableHeader><TableRow><TableHead>Name / admission no.</TableHead><TableHead>Class</TableHead><TableHead>Section</TableHead><TableHead>Phone</TableHead><TableHead>Fee status</TableHead></TableRow></TableHeader><TableBody>{students.map((student) => { const selected = student.id === selectedStudent?.id; return <TableRow key={student.id} aria-selected={selected} onClick={() => selectStudent(student)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectStudent(student); } }} tabIndex={0} className={`cursor-pointer ${selected ? "bg-blue-50 ring-1 ring-inset ring-blue-300 hover:bg-blue-50" : ""}`}><TableCell className="max-w-[210px]"><span className="block truncate font-semibold text-[#1E293B]">{student.fullName}</span><span className="block truncate font-mono text-[10px] text-[#64748B]">{student.admissionNumber || student.studentId || "Not available"}</span>{selected && <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-blue-700"><CheckCircle2 className="h-3 w-3" /> Selected student</span>}</TableCell><TableCell>{displayValue(student.className)}</TableCell><TableCell>{displayValue(student.sectionName)}</TableCell><TableCell>{displayValue(student.phone)}</TableCell><TableCell><span className="block whitespace-nowrap text-[11px] font-semibold">{feeStatusLabels[student.feeStatus] || student.feeStatus}</span>{student.outstandingAmount > 0 && <span className="whitespace-nowrap text-[10px] text-red-600">{currency(student.outstandingAmount)}</span>}</TableCell></TableRow>; })}</TableBody></Table></div>}</div></CardContent></Card>

        <div className="min-w-0 space-y-4">
          {!selectedStudent ? (
            <>
              {dashboardLoading ? <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-[#CBD5E1] py-10 text-sm text-[#64748B]"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading dashboard…</div> : dashboardError ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"><AlertCircle className="mr-1 inline h-4 w-4" />{dashboardError}</div> : dashboard ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><div className="rounded-lg border border-[#E2E8F0] p-4"><p className="text-[10px] font-semibold text-[#64748B] uppercase">Today&apos;s Collection</p><p className="text-sm font-bold text-[#123B5A]">{currency(dashboard.todayCollection)}</p></div><div className="rounded-lg border border-[#E2E8F0] p-4"><p className="text-[10px] font-semibold text-[#64748B] uppercase">Payments Today</p><p className="text-sm font-bold text-[#123B5A]">{dashboard.paymentsToday}</p></div><div className="rounded-lg border border-[#E2E8F0] p-4"><p className="text-[10px] font-semibold text-[#64748B] uppercase">Total Transactions</p><p className="text-sm font-bold text-[#123B5A]">{dashboard.totalTransactions}</p></div><div className="rounded-lg border border-[#E2E8F0] p-4"><p className="text-[10px] font-semibold text-[#64748B] uppercase">Outstanding Dues</p><p className="text-sm font-bold text-red-600">{currency(dashboard.outstandingDues)}</p></div></div> : null}
              <Card className="border-dashed border-[#CBD5E1] shadow-none"><CardContent className="flex min-h-56 flex-col items-center justify-center gap-2 p-6 text-center"><UserRound className="h-9 w-9 text-[#94A3B8]" /><h3 className="font-bold text-[#123B5A]">Select a student to collect fees</h3><p className="max-w-md text-sm text-[#64748B]">Student details and institution-scoped outstanding invoices will appear here.</p></CardContent></Card>
            </>
          ) : detailsLoading && !studentDetails ? <Card className="border-[#E2E8F0] shadow-none"><CardContent className="flex min-h-56 items-center justify-center gap-2 text-sm text-[#64748B]"><LoaderCircle className="h-4 w-4 animate-spin" /> Loading selected student…</CardContent></Card> : detailsError && !studentDetails ? <Card className="border-red-200 shadow-none"><CardContent className="space-y-3 p-5 text-sm text-red-700" role="alert"><p>{detailsError}</p><Button type="button" variant="outline" size="sm" onClick={refreshDetails}><RefreshCw className="h-3.5 w-3.5" /> Retry loading student</Button></CardContent></Card> : studentDetails ? (
            <>
              <Card className="border-blue-200 bg-gradient-to-br from-blue-50 to-white shadow-none"><CardContent className="space-y-4 p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#123B5A] text-sm font-bold text-white">{studentDetails.fullName.split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase()}</div><div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wider text-blue-700">Selected student</p><h2 className="truncate text-lg font-extrabold text-[#123B5A]">{studentDetails.fullName}</h2><p className="text-xs text-[#64748B]">Adm. No. {displayValue(studentDetails.admissionNumber)} · Student ID {displayValue(studentDetails.studentId)}</p></div></div><Badge variant={studentDetails.status === "ACTIVE" ? "success" : "secondary"}>{studentDetails.status || "Status not available"}</Badge></div><div className="grid grid-cols-2 gap-3 border-t border-blue-100 pt-3 text-xs sm:grid-cols-3"><div className="flex gap-2"><Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB]" /><span><strong className="block text-[#334155]">Class / Section</strong>{displayValue(studentDetails.class?.name)} / {displayValue(studentDetails.section?.name)}</span></div><div className="flex gap-2"><Phone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB]" /><span><strong className="block text-[#334155]">Student phone</strong>{displayValue(studentDetails.phone)}</span></div><div className="flex gap-2"><FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB]" /><span><strong className="block text-[#334155]">Academic year</strong>{displayValue(studentDetails.academicYear?.name)}</span></div><div className="col-span-2 flex gap-2 sm:col-span-1"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB]" /><span className="min-w-0"><strong className="block text-[#334155]">Address</strong><span className="break-words">{displayValue(studentDetails.address)}</span></span></div><div className="col-span-2 flex gap-2 sm:col-span-2"><Users className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2563EB]" /><span className="min-w-0"><strong className="block text-[#334155]">Parent / Guardian</strong>{studentDetails.guardians.length ? studentDetails.guardians.map((g, i) => <span key={`${g.name}-${i}`} className="block break-words">{g.name} · {g.relationship} · {g.phone}{g.alternatePhone ? ` / ${g.alternatePhone}` : ""}</span>) : <span>Not available</span>}</span></div></div></CardContent></Card>
              {detailsError && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">{detailsError}</div>}
              <Card className="border-[#E2E8F0] shadow-none">
                <CardHeader className="px-4 py-3">
                  <CardTitle className="flex items-center justify-between gap-2 text-base text-[#123B5A]">
                    <span>Invoices &amp; collection</span>
                    <Button type="button" variant="ghost" size="sm" onClick={refreshDetails}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      Refresh
                    </Button>
                  </CardTitle>
                </CardHeader>
                <div className="flex flex-wrap gap-1 border-b border-[#E2E8F0] pb-2 px-4">
                  <button type="button" onClick={() => setActiveTab("invoices")} className={cn("flex shrink-0 items-center gap-2 whitespace-nowrap px-3 py-2 text-xs font-medium border-b-2 transition-colors", activeTab === "invoices" ? "border-blue-600 text-blue-600 bg-blue-50" : "text-[#64748B] hover:text-[#1E293B] hover:bg-[#F8FAFC]")}><FileText className="h-3.5 w-3.5 shrink-0" /> <span>Outstanding Invoices</span></button>
                  <button type="button" onClick={() => { setActiveTab("payments"); fetchPaymentHistory(); }} className={cn("flex shrink-0 items-center gap-2 whitespace-nowrap px-3 py-2 text-xs font-medium border-b-2 transition-colors", activeTab === "payments" ? "border-blue-600 text-blue-600 bg-blue-50" : "text-[#64748B] hover:text-[#1E293B] hover:bg-[#F8FAFC]")}><CreditCard className="h-3.5 w-3.5 shrink-0" /> <span>Payment History</span></button>
                  <button type="button" onClick={() => { setActiveTab("ledger"); fetchLedger(); }} className={cn("flex shrink-0 items-center gap-2 whitespace-nowrap px-3 py-2 text-xs font-medium border-b-2 transition-colors", activeTab === "ledger" ? "border-blue-600 text-blue-600 bg-blue-50" : "text-[#64748B] hover:text-[#1E293B] hover:bg-[#F8FAFC]")}><BookOpen className="h-3.5 w-3.5 shrink-0" /> <span>Student Ledger</span></button>
                </div>
                <CardContent className="space-y-4 p-4">
                  {activeTab === "invoices" ? renderInvoicesTab() : activeTab === "payments" ? renderPaymentsTab() : renderLedgerTab()}
                </CardContent>
              </Card>
            </>
          ) : null}
        </div>
      </div>
      <Modal
        isOpen={receiptOpen}
        onClose={() => setReceiptOpen(false)}
        title="Official fee payment receipt"
        description={
          receiptContext
            ? `Receipt ${receiptContext.receiptNumber} — A4 Portrait Print & PDF Preview`
            : undefined
        }
        maxWidth="4xl"
        fitViewport
      >
        {receiptContext && (
          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-2 sm:p-3 overflow-hidden">
              <iframe
                ref={receiptPreviewRef}
                src={`/api/admin/fees/receipts?html=1&receiptNumber=${encodeURIComponent(
                  receiptContext.receiptNumber
                )}`}
                title={`Official Fee Receipt ${receiptContext.receiptNumber}`}
                className="w-full h-[68vh] min-h-[560px] max-h-[820px] rounded-lg bg-white border border-[#E2E8F0]"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
              <span className="text-xs text-[#64748B]">
                {receiptContext.studentName} • {receiptContext.invoiceNumber} •{" "}
                {currency(receiptContext.amount)}
              </span>
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setReceiptOpen(false)}>
                  Close
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => receiptContext && downloadReceipt(receiptContext.receiptNumber)}
                >
                  <Download className="h-3.5 w-3.5" /> Download PDF
                </Button>
                <Button
                  type="button"
                  variant="navy"
                  onClick={() => receiptContext && printReceipt(receiptContext.receiptNumber)}
                >
                  <Printer className="h-4 w-4" /> Print Receipt
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
