"use client";

import React, { useState, useEffect, useCallback, useRef, Suspense, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableEmpty } from "@/components/ui/table";
import { Modal } from "@/components/ui/modal";
import {
  CreditCard,
  Plus,
  Search,
  CheckCircle,
  AlertCircle,
  FileText,
  DollarSign,
  TrendingUp,
  Receipt,
  Layers,
  Printer,
  Download,
  ListChecks,
} from "lucide-react";
import { useInstitution } from "@/lib/store";
import { useDivision, ALL_DIVISIONS_ID } from "@/lib/division-store";
import { DepartmentStaffPanel } from "@/components/admin/DepartmentStaffPanel";
import {
  OfflineFeeCounter,
  type DailyCollectionSummary,
  type UpiConfigState,
} from "@/components/admin/OfflineFeeCounter";
import { FeeCollectionWorkspace } from "@/components/admin/FeeCollectionWorkspace";
import { SchoolFinanceOperationsPanel } from "@/components/admin/SchoolFinanceOperationsPanel";
import { TabParamSync } from "@/components/shared/TabParamSync";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import {
  getFeeSummaryCardDestination,
  isCollectedPaymentForInvoice,
  matchesFeeInvoiceStatusFilter,
  type FeeInvoiceStatusFilter,
  type FeeSummaryCardFilter,
} from "@/lib/fees/summary-card-filters";

const FEES_TABS = ["overview", "invoices", "structures", "collection", "receipts", "operations", "concessions", "refunds", "team"] as const;
const INVOICE_STATUS_FILTERS: FeeInvoiceStatusFilter[] = ["ALL", "OUTSTANDING", "UNPAID", "PARTIAL", "PAID"];

function FeeViewParamSyncInner({
  onTabReset,
  onViewChange,
}: {
  onTabReset: () => void;
  onViewChange: (view: "workspace" | "counter") => void;
}) {
  const searchParams = useSearchParams();
  const tab = searchParams.get("tab");
  const view = searchParams.get("view");

  useEffect(() => {
    if (!tab) {
      onTabReset();
    }
    onViewChange(view === "counter" ? "counter" : "workspace");
  }, [tab, view, onTabReset, onViewChange]);

  return null;
}

export default function FeesFinancePage() {
  const router = useRouter();
  const { students, academicYears, institutionKind } = useInstitution();
  const isSchool = institutionKind === "SCHOOL";
  const visibleFeesTabs = useMemo(
    () => (isSchool ? FEES_TABS : FEES_TABS.filter((t) => t !== "operations")),
    [isSchool]
  );
  const { activeDivisionId } = useDivision();
  const [directoryStudents, setDirectoryStudents] = useState<any[]>([]);
  const availableStudents = directoryStudents.length > 0 ? directoryStudents : students;
  const [invoices, setInvoices] = useState<any[]>([]);
  const [structures, setStructures] = useState<any[]>([]);
  const [refunds, setRefunds] = useState<any[]>([]);
  const [summary, setSummary] = useState({
    totalInvoices: 0,
    totalBilled: 0,
    totalCollected: 0,
    totalOutstanding: 0,
    totalOverdue: 0,
    totalRefunded: 0,
    collectionRate: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<FeeInvoiceStatusFilter>("ALL");
  const [summaryCardFilter, setSummaryCardFilter] = useState<FeeSummaryCardFilter | null>(null);
  const [activeTab, setActiveTab] = useState<
    "overview" | "invoices" | "structures" | "collection" | "receipts" | "operations" | "concessions" | "refunds" | "team"
  >("overview");
  const [collectionView, setCollectionView] = useState<"workspace" | "counter">("workspace");
  const [editingStructureId, setEditingStructureId] = useState<string | null>(null);
  const [structureAcademicYearId, setStructureAcademicYearId] = useState("");
  const [structureSemester, setStructureSemester] = useState("1");
  const [structureError, setStructureError] = useState<string | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<any | null>(null);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const receiptIframeRef = useRef<HTMLIFrameElement | null>(null);
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<any | null>(null);
  const [offlineFeeStudentId, setOfflineFeeStudentId] = useState("");
  const [offlineFeeInvoiceId, setOfflineFeeInvoiceId] = useState("");

  const studentsWithOutstandingDues = useMemo(() => {
    const map = new Map<string, { id: string; fullName: string; rollNumber?: string }>();
    for (const inv of invoices) {
      if (inv.outstandingAmount > 0 && inv.student) {
        map.set(inv.student.id, {
          id: inv.student.id,
          fullName: inv.student.fullName,
          rollNumber: inv.student.rollNumber,
        });
      }
    }
    return [...map.values()];
  }, [invoices]);

  const outstandingInvoicesForSelectedStudent = useMemo(() => {
    if (!offlineFeeStudentId) return [];
    return invoices.filter(
      (inv) => inv.studentId === offlineFeeStudentId && inv.outstandingAmount > 0,
    );
  }, [invoices, offlineFeeStudentId]);

  // Concession & Refund & Structure state
  const [concessionInvoiceId, setConcessionInvoiceId] = useState("");
  const [concessionAmount, setConcessionAmount] = useState("");
  const [concessionReason, setConcessionReason] = useState("");
  const [refundPaymentId, setRefundPaymentId] = useState("");
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [structureName, setStructureName] = useState("");
  const [structureAmount, setStructureAmount] = useState("");
  const [structureInstalmentPlan, setStructureInstalmentPlan] = useState<"SINGLE" | "TWO_TERMS" | "THREE_TERMS">("SINGLE");
  const [structureIncludeTransport, setStructureIncludeTransport] = useState(false);
  const [structureTransportAmount, setStructureTransportAmount] = useState("1500");
  const [structureIncludeHostel, setStructureIncludeHostel] = useState(false);
  const [structureHostelAmount, setStructureHostelAmount] = useState("4500");

  // New Invoice Form
  const [invoiceStudentId, setInvoiceStudentId] = useState("");
  const [invoiceTitle, setInvoiceTitle] = useState("Semester 5 Tuition Fee");
  const [invoiceAmount, setInvoiceAmount] = useState("45000");
  const [invoiceDueDate, setInvoiceDueDate] = useState("2026-12-15");

  // Payment Form
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("UPI");
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentBankName, setPaymentBankName] = useState("");
  const [paymentInstrumentDate, setPaymentInstrumentDate] = useState(
    () => new Date().toISOString().slice(0, 10),
  );
  const paymentIdempotencyKeyRef = useRef<string | null>(null);
  const [dailyCollection, setDailyCollection] = useState<DailyCollectionSummary | null>(null);
  const [upiConfig, setUpiConfig] = useState<UpiConfigState>({
    upiId: null,
    displayName: null,
    isEnabled: false,
  });

  const fetchFeeData = async (divisionIdParam?: string, dateParam?: string) => {
    try {
      setLoading(true);
      const searchParams = new URLSearchParams();
      if (divisionIdParam && divisionIdParam !== ALL_DIVISIONS_ID) {
        searchParams.set("divisionId", divisionIdParam);
      }
      if (dateParam) {
        searchParams.set("date", dateParam);
      }
      const query = searchParams.toString() ? `?${searchParams.toString()}` : "";
      const res = await adminFetch(`/api/admin/fees${query}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        // Surface the backend failure instead of showing a silent zeroed dashboard.
        setLoadError(
          json?.error ||
            `Failed to load fee data (HTTP ${res.status}). Please refresh.`,
        );
        return;
      }
      setLoadError(null);
      if (json.success && json.data) {
        setInvoices(json.data.invoices || []);
        setStructures(json.data.structures || []);
        setRefunds(json.data.refunds || []);
        if (json.data.dailyCollection) {
          setDailyCollection(json.data.dailyCollection);
        }
        if (json.data.upiConfig) {
          setUpiConfig(json.data.upiConfig);
        }
        if (json.data.summary) {
          setSummary(json.data.summary);
        }
      }
    } catch (err) {
      console.warn("Failed to load fee invoices from backend:", err);
      setLoadError(
        "Could not reach the fee service. Check your connection and refresh.",
      );
    } finally {
      setLoading(false);
    }
  };

  const updateFeeRouteParams = useCallback(
    (nextTab: string, nextView?: "workspace" | "counter") => {
      const params = new URLSearchParams(
        typeof window !== "undefined" ? window.location.search : "",
      );
      params.set("tab", nextTab);
      if (nextTab === "collection") {
        if (nextView === "counter") {
          params.set("view", "counter");
        } else {
          params.delete("view");
        }
      } else {
        params.delete("view");
      }
      router.replace(`/admin/fees?${params.toString()}`, { scroll: false });
    },
    [router],
  );

  const handleSelectTab = useCallback(
    (tabId: typeof FEES_TABS[number]) => {
      setActiveTab(tabId);
      if (summaryCardFilter === "OUTSTANDING_DUES") setStatusFilter("ALL");
      setSummaryCardFilter(null);
      updateFeeRouteParams(tabId, tabId === "collection" ? collectionView : undefined);
    },
    [collectionView, summaryCardFilter, updateFeeRouteParams],
  );

  const handleSummaryCardSelect = useCallback((filter: FeeSummaryCardFilter) => {
    if (summaryCardFilter === filter) {
      setSummaryCardFilter(null);
      if (filter === "OUTSTANDING_DUES") setStatusFilter("ALL");
      return;
    }

    setSummaryCardFilter(filter);
    const destination = getFeeSummaryCardDestination(filter);

    if (filter === "TOTAL_INVOICED") {
      setSearch("");
    }
    setStatusFilter(destination.invoiceStatus || "ALL");

    setActiveTab(destination.tab);
    updateFeeRouteParams(destination.tab);
  }, [summaryCardFilter, updateFeeRouteParams]);

  const clearSummaryCardSelection = useCallback(() => {
    if (summaryCardFilter === "OUTSTANDING_DUES") setStatusFilter("ALL");
    setSummaryCardFilter(null);
  }, [summaryCardFilter]);

  const handleSelectCollectionView = useCallback(
    (view: "workspace" | "counter") => {
      setCollectionView(view);
      updateFeeRouteParams("collection", view);
    },
    [updateFeeRouteParams],
  );

  const handleResetToDashboard = useCallback(() => {
    setActiveTab("overview");
    setSummaryCardFilter(null);
    setStatusFilter("ALL");
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get("tab");
      const view = params.get("view");
      if (
        tab === "overview" ||
        tab === "invoices" ||
        tab === "structures" ||
        tab === "collection" ||
        tab === "receipts" ||
        tab === "concessions" ||
        tab === "refunds" ||
        (tab === "operations" && isSchool) ||
        tab === "team"
      ) {
        setActiveTab(tab);
      } else {
        setActiveTab("overview");
      }
      setCollectionView(view === "counter" ? "counter" : "workspace");
    }
    fetchFeeData(activeDivisionId);
    adminFetch("/api/admin/students/directory?take=200")
      .then((r) => r.json())
      .then((j) => {
        if (j.success && Array.isArray(j.data)) setDirectoryStudents(j.data);
      })
      .catch(() => {});
  }, [activeDivisionId]);

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceStudentId || !invoiceTitle || !invoiceAmount) return;

    try {
      const res = await adminFetch("/api/admin/fees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: invoiceStudentId,
          title: invoiceTitle,
          totalAmount: invoiceAmount,
          dueDate: invoiceDueDate,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setIsInvoiceModalOpen(false);
        fetchFeeData();
      } else {
        alert(data.error || "Failed to create invoice.");
      }
    } catch (err: any) {
      alert(err.message || "Network error");
    }
  };

  const handleOpenOfflineCollection = () => {
    setSelectedInvoice(null);
    setOfflineFeeStudentId("");
    setOfflineFeeInvoiceId("");
    setPaymentAmount("");
    setPaymentReference("");
    setPaymentBankName("");
    setPaymentInstrumentDate(() => new Date().toISOString().slice(0, 10));
    paymentIdempotencyKeyRef.current = null;
    setIsPaymentModalOpen(true);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();

    // Resolve invoice: pre-selected (from invoice table) or offline selection.
    let invoice = selectedInvoice;
    if (!invoice && offlineFeeInvoiceId) {
      invoice = invoices.find((inv) => inv.id === offlineFeeInvoiceId);
    }
    if (!invoice || !paymentAmount) return;

    const canonicalMethod =
      paymentMethod === "NET_BANKING"
        ? "BANK_TRANSFER"
        : paymentMethod === "CREDIT_CARD" || paymentMethod === "DEBIT_CARD"
          ? "CARD_POS"
          : paymentMethod;

    const reference = paymentReference.trim();
    const bankName = paymentBankName.trim();
    const instrumentDate = paymentInstrumentDate;

    const methodDetails: Record<string, string> = {};
    if (canonicalMethod === "CASH") {
      if (reference) methodDetails.counterReference = reference;
    } else if (canonicalMethod === "CHEQUE") {
      if (!reference || !bankName) {
        alert("Cheque / DD number and bank name are required.");
        return;
      }
      methodDetails.chequeNumber = reference;
      methodDetails.bankName = bankName;
      methodDetails.chequeDate = instrumentDate;
    } else if (canonicalMethod === "BANK_TRANSFER") {
      if (!reference) {
        alert("Bank transfer reference (UTR) is required.");
        return;
      }
      methodDetails.reference = reference;
      methodDetails.bankName = bankName;
      methodDetails.transferDate = instrumentDate;
    } else {
      if (!reference) {
        alert("A transaction reference (UTR / POS reference) is required.");
        return;
      }
      methodDetails.reference = reference;
    }

    try {
      if (!paymentIdempotencyKeyRef.current) {
        paymentIdempotencyKeyRef.current = globalThis.crypto.randomUUID();
      }
      const res = await adminFetch("/api/admin/fees/collection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: invoice.studentId,
          invoiceId: invoice.id,
          amount: paymentAmount,
          paymentMethod: canonicalMethod,
          methodDetails,
          idempotencyKey: paymentIdempotencyKeyRef.current,
        }),
      });
      const data = await res.json();
      if (data.success) {
        paymentIdempotencyKeyRef.current = null;
        setIsPaymentModalOpen(false);
        setSelectedInvoice(null);
        setOfflineFeeStudentId("");
        setOfflineFeeInvoiceId("");
        setPaymentReference("");
        setPaymentBankName("");
        if (data.data?.status === "PENDING") {
          alert(
            "Payment recorded as PENDING verification. No receipt has been issued yet.",
          );
        }
        fetchFeeData();
      } else {
        alert(data.error || "Payment recording failed.");
      }
    } catch (err: any) {
      alert(err.message || "Network error");
    }
  };

  const filteredInvoices = invoices.filter((inv) => {
    const matchesSearch =
      inv.invoiceNumber?.toLowerCase().includes(search.toLowerCase()) ||
      inv.title?.toLowerCase().includes(search.toLowerCase()) ||
      inv.student?.fullName?.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = matchesFeeInvoiceStatusFilter(inv, statusFilter);
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight">
            Fees & Finance
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Manage fee structures, generate invoices, and record student fee payments.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="w-4 h-4" />}
            onClick={() => setIsInvoiceModalOpen(true)}
          >
            Generate Fee Invoice
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<DollarSign className="w-4 h-4" />}
            onClick={handleOpenOfflineCollection}
          >
            Collect Offline Fee
          </Button>
        </div>
      </div>

      {loadError && (
        <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="flex-1">{loadError}</span>
          <button
            type="button"
            className="text-xs font-semibold underline underline-offset-2"
            onClick={() => fetchFeeData()}
          >
            Retry
          </button>
        </div>
      )}

      {/* Financial Summary Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
        <InteractiveSummaryCard
          label="Total Invoiced"
          value={`₹${summary.totalBilled.toLocaleString("en-IN")}`}
          description={`${summary.totalInvoices} total invoices`}
          icon={<FileText className="h-5 w-5" />}
          accent="amber"
          selected={summaryCardFilter === "TOTAL_INVOICED"}
          onClick={() => handleSummaryCardSelect("TOTAL_INVOICED")}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="Collected Amount"
          value={`₹${summary.totalCollected.toLocaleString("en-IN")}`}
          description="Verified by Backend"
          icon={<CheckCircle className="h-5 w-5" />}
          accent="green"
          selected={summaryCardFilter === "COLLECTED_AMOUNT"}
          onClick={() => handleSummaryCardSelect("COLLECTED_AMOUNT")}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="Outstanding Dues"
          value={`₹${summary.totalOutstanding.toLocaleString("en-IN")}`}
          description="Pending Realization"
          icon={<AlertCircle className="h-5 w-5" />}
          accent="red"
          selected={summaryCardFilter === "OUTSTANDING_DUES"}
          onClick={() => handleSummaryCardSelect("OUTSTANDING_DUES")}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="Collection Rate"
          value={`${summary.collectionRate}%`}
          description="Realization Ratio"
          icon={<TrendingUp className="h-5 w-5" />}
          accent="navy"
          selected={summaryCardFilter === "COLLECTION_RATE"}
          onClick={() => handleSummaryCardSelect("COLLECTION_RATE")}
          preventTextSelection
        />
      </div>
      {summaryCardFilter && (
        <div className="flex justify-end">
          <Button type="button" variant="outline" size="sm" onClick={clearSummaryCardSelection}>
            Clear summary selection
          </Button>
        </div>
      )}
      {/* Module Navigation Tabs */}
      <TabParamSync allowedTabs={visibleFeesTabs} onTabChange={(tab) => setActiveTab(tab as any)} />
      <Suspense fallback={null}>
        <FeeViewParamSyncInner onTabReset={handleResetToDashboard} onViewChange={setCollectionView} />
      </Suspense>
      <div className="flex w-full max-w-full flex-wrap items-center gap-1.5 rounded-xl bg-[#F1F5F9] p-1.5 border border-[#E2E8F0]">
        {[
          { id: "overview", label: "Overview", icon: TrendingUp },
          { id: "invoices", label: `Invoices (${invoices.length})`, icon: CreditCard },
          { id: "structures", label: `Fee Structures (${structures.length})`, icon: Layers },
          { id: "collection", label: "Fee Collection", icon: DollarSign },
          { id: "receipts", label: "Payments & Receipts", icon: Receipt },
          ...(isSchool ? [{ id: "operations", label: "Late Fines & Ops", icon: AlertCircle }] : []),
          { id: "concessions", label: "Concessions", icon: FileText },
          { id: "refunds", label: `Refunds (${refunds.length})`, icon: AlertCircle },
          { id: "team", label: "Department Team", icon: ListChecks },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              type="button"
              key={tab.id}
              onClick={() => handleSelectTab(tab.id as typeof FEES_TABS[number])}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === tab.id
                  ? "bg-[#123B5A] text-white shadow-xs"
                  : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === "overview" && (
        <div className="grid grid-cols-1 gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                {summaryCardFilter === "COLLECTION_RATE" ? "Collection Rate Performance" : "Finance & Collection Summary"}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 xl:grid-cols-6">
              <div className="flex flex-col gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <span className="text-[#64748B]">Total Billed</span>
                <span className="font-bold text-[#1E293B]">₹{(summary.totalBilled || 0).toLocaleString()}</span>
              </div>
              <div className="flex flex-col gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <span className="text-[#64748B]">Total Collected</span>
                <span className="font-bold text-[#16A34A]">₹{(summary.totalCollected || 0).toLocaleString()}</span>
              </div>
              <div className="flex flex-col gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <span className="text-[#64748B]">Total Outstanding</span>
                <span className="font-bold text-[#D97706]">₹{(summary.totalOutstanding || 0).toLocaleString()}</span>
              </div>
              <div className="flex flex-col gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <span className="text-[#64748B]">Overdue Balance</span>
                <span className="font-bold text-[#DC2626]">₹{(summary.totalOverdue || 0).toLocaleString()}</span>
              </div>
              <div className="flex flex-col gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <span className="text-[#64748B]">Refunds Processed</span>
                <span className="font-bold text-[#123B5A]">₹{(summary.totalRefunded || 0).toLocaleString()}</span>
              </div>
              <div className="flex flex-col gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <span className="text-[#64748B]">Collection Rate</span>
                <span className="font-bold text-[#123B5A]">{summary.collectionRate}%</span>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === "collection" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white p-2">
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={collectionView === "workspace" ? "primary" : "outline"}
                className="whitespace-nowrap"
                onClick={() => handleSelectCollectionView("workspace")}
              >
                Accountant Collection Workspace
              </Button>
              <Button
                type="button"
                size="sm"
                variant={collectionView === "counter" ? "primary" : "outline"}
                className="whitespace-nowrap"
                onClick={() => handleSelectCollectionView("counter")}
              >
                Offline Counter (Cash / POS / UPI QR)
              </Button>
            </div>
          </div>

          {collectionView === "workspace" ? (
            <FeeCollectionWorkspace
              onPaymentRecorded={() => fetchFeeData(activeDivisionId)}
              onGenerateInvoice={(studentId) => {
                setInvoiceStudentId(studentId);
                setIsInvoiceModalOpen(true);
              }}
            />
          ) : (
            <OfflineFeeCounter
              invoices={invoices}
              upiConfig={upiConfig}
              dailyCollection={dailyCollection}
              onRefreshData={(dateStr) => fetchFeeData(activeDivisionId, dateStr)}
              onReceiptReady={(receipt) => {
                setSelectedReceipt({
                  receiptNumber: receipt.receiptNumber,
                  invoiceNumber: receipt.invoiceNumber,
                  studentName: receipt.studentName,
                  studentRoll: receipt.admissionNo,
                  classSection: receipt.classSection,
                  paymentMethod: receipt.paymentMethod,
                  transactionRef: receipt.transactionRef,
                  amount: receipt.amountPaid,
                  previousPaid: receipt.previousPaid,
                  remainingBalance: receipt.remainingBalance,
                  cashierName: receipt.cashierName,
                  date: receipt.paymentDate,
                });
                setIsReceiptModalOpen(true);
              }}
            />
          )}
        </div>
      )}

      {activeTab === "concessions" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-bold text-[#1E293B]">Apply Fee Concession / Scholarship</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!concessionInvoiceId || !concessionAmount || !concessionReason.trim()) return;
                const res = await adminFetch("/api/admin/fees", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    type: "CONCESSION",
                    invoiceId: concessionInvoiceId,
                    concessionAmount: parseFloat(concessionAmount),
                    reason: concessionReason,
                  }),
                });
                const j = await res.json();
                if (j.success) {
                  setConcessionAmount("");
                  setConcessionReason("");
                  fetchFeeData();
                } else {
                  alert(j.error || "Failed to apply concession.");
                }
              }}
            >
              <div>
                <label className="block text-[11px] font-bold text-[#64748B] mb-1">Invoice</label>
                <select
                  value={concessionInvoiceId}
                  onChange={(e) => setConcessionInvoiceId(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white"
                >
                  <option value="">Select Invoice...</option>
                  {invoices
                    .filter((i) => i.outstandingAmount > 0)
                    .map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} — {inv.student?.fullName} (Due ₹{inv.outstandingAmount})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#64748B] mb-1">Concession Amount (₹)</label>
                <Input
                  type="number"
                  min="1"
                  value={concessionAmount}
                  onChange={(e) => setConcessionAmount(e.target.value)}
                  placeholder="5000"
                  required
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-[#64748B] mb-1">Reason / Approval Note</label>
                <Input
                  value={concessionReason}
                  onChange={(e) => setConcessionReason(e.target.value)}
                  placeholder="Merit Scholarship / Financial Aid"
                  required
                />
              </div>
              <Button type="submit" size="sm" variant="primary">
                Apply Concession
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {activeTab === "refunds" && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-bold text-[#1E293B]">Process Fee Refund</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!refundPaymentId || !refundAmount || !refundReason.trim()) return;
                  const res = await adminFetch("/api/admin/fees", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      type: "REFUND",
                      paymentId: refundPaymentId,
                      amount: parseFloat(refundAmount),
                      reason: refundReason,
                    }),
                  });
                  const j = await res.json();
                  if (j.success) {
                    setRefundAmount("");
                    setRefundReason("");
                    fetchFeeData();
                  } else {
                    alert(j.error || "Failed to process refund.");
                  }
                }}
              >
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Payment Record</label>
                  <select
                    value={refundPaymentId}
                    onChange={(e) => setRefundPaymentId(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white"
                  >
                    <option value="">Select Payment...</option>
                    {invoices.flatMap((inv) =>
                      (inv.payments || [])
                        .filter((p: any) => p.status === "SUCCESS")
                        .map((p: any) => (
                          <option key={p.id} value={p.id}>
                            {inv.invoiceNumber} — {inv.student?.fullName} (₹{p.amount} via {p.paymentMethod})
                          </option>
                        ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Refund Amount (₹)</label>
                  <Input
                    type="number"
                    min="1"
                    value={refundAmount}
                    onChange={(e) => setRefundAmount(e.target.value)}
                    placeholder="2000"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Reason</label>
                  <Input
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    placeholder="Overpayment / Withdrawal"
                    required
                  />
                </div>
                <Button type="submit" size="sm" variant="primary">
                  Process Refund
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-bold text-[#1E293B]">Refund Ledger ({refunds.length})</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Invoice #</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {refunds.length === 0 ? (
                    <TableEmpty colSpan={5} message="No refunds processed yet." />
                  ) : (
                    refunds.map((r: any) => (
                      <TableRow key={r.id}>
                        <TableCell className="font-mono text-xs font-bold">{r.invoiceNumber}</TableCell>
                        <TableCell className="text-xs font-semibold">{r.studentName}</TableCell>
                        <TableCell className="text-xs font-bold text-[#DC2626]">
                          ₹{Number(r.amount || 0).toLocaleString()}
                        </TableCell>
                        <TableCell className="text-xs">{r.reason}</TableCell>
                        <TableCell className="text-xs text-[#64748B]">
                          {new Date(r.createdAt).toLocaleDateString()}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === "invoices" && (
        <>
          {/* Filters & Search */}
          <Card className="border-[#E2E8F0]">
            <CardContent className="p-4 flex flex-col md:flex-row items-center justify-between gap-3">
              <div className="relative w-full md:w-80">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
                <input
                  type="text"
                  placeholder="Search by invoice #, student, title..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-hidden focus:ring-1 focus:ring-[#F5A000]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                {INVOICE_STATUS_FILTERS.map((status) => (
                  <button
                    key={status}
                    onClick={() => {
                      setStatusFilter(status);
                      setSummaryCardFilter(null);
                    }}
                    className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors ${
                      statusFilter === status
                        ? "bg-[#F5A000] text-white"
                        : "bg-[#F1F5F9] text-[#64748B] hover:bg-[#E2E8F0]"
                    }`}
                  >
                    {status === "OUTSTANDING" ? "OUTSTANDING DUES" : status}
                  </button>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Invoices Table */}
          <Card className="border-[#E2E8F0]">
            <CardHeader className="p-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center justify-between">
                <span>Fee Invoices Register</span>
                <span className="text-xs font-normal text-[#64748B]">
                  Showing {filteredInvoices.length} invoices
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#F8FAFC]">
                    <TableHead className="text-xs font-bold text-[#1E293B]">Invoice #</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Student</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Title</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Total (₹)</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Paid (₹)</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Due (₹)</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Due Date</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Status</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={9} className="text-center py-8 text-sm text-[#64748B]">
                        Loading invoices from database...
                      </TableCell>
                    </TableRow>
                  ) : filteredInvoices.length === 0 ? (
                    <TableEmpty colSpan={9} message="No invoices found matching the selected filter." />
                  ) : (
                    filteredInvoices.map((inv) => (
                      <TableRow key={inv.id} className="hover:bg-[#F8FAFC]">
                        <TableCell className="font-mono text-xs font-bold text-[#123B5A] whitespace-nowrap">
                          {inv.invoiceNumber}
                        </TableCell>
                        <TableCell className="text-xs font-semibold text-[#1E293B]">
                          {inv.student?.fullName || "Student Record"}
                        </TableCell>
                        <TableCell className="text-xs text-[#64748B]">{inv.title}</TableCell>
                        <TableCell className="text-xs font-semibold text-[#1E293B]">
                          ₹{inv.totalAmount?.toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="text-xs font-semibold text-[#16A34A]">
                          ₹{inv.paidAmount?.toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="text-xs font-semibold text-[#DC2626]">
                          ₹{inv.outstandingAmount?.toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="text-xs text-[#64748B]">
                          {new Date(inv.dueDate).toLocaleDateString()}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              inv.status === "PAID"
                                ? "success"
                                : inv.status === "PARTIAL"
                                ? "warning"
                                : "destructive"
                            }
                          >
                            {inv.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                            {inv.status !== "PAID" && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="text-xs"
                                onClick={() => {
                                  setSelectedInvoice(inv);
                                  setPaymentAmount(String(inv.outstandingAmount));
                                  setPaymentReference("");
                                  setPaymentBankName("");
                                  setPaymentInstrumentDate(new Date().toISOString().slice(0, 10));
                                  paymentIdempotencyKeyRef.current = null;
                                  setIsPaymentModalOpen(true);
                                }}
                              >
                                Record Payment
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}

      {activeTab === "team" && (
        <DepartmentStaffPanel departmentRole="ACCOUNTANT" departmentLabel="Accountant" />
      )}

      {isSchool && activeTab === "operations" && (
        <SchoolFinanceOperationsPanel onRefresh={() => void fetchFeeData(activeDivisionId)} />
      )}

      {activeTab === "structures" && (
        <div className="space-y-4">
          <Card className="border-[#E2E8F0]">
            <CardHeader>
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                {editingStructureId ? "Edit Fee Structure" : "Create Fee Structure"}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {structureError && (
                <div className="mb-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
                  {structureError}
                </div>
              )}
              <form
                className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setStructureError(null);
                  const parsedAmount = parseFloat(structureAmount);
                  if (!structureName.trim() || isNaN(parsedAmount) || parsedAmount <= 0) {
                    setStructureError("Structure name and a positive amount are required.");
                    return;
                  }
                  const baseDate = new Date(Date.now() + 15 * 86400000);
                  const instalments =
                    structureInstalmentPlan === "TWO_TERMS"
                      ? [
                          { label: "Instalment 1 (Term 1)", percentage: 50, dueDate: baseDate.toISOString().slice(0, 10) },
                          { label: "Instalment 2 (Term 2)", percentage: 50, dueDate: new Date(baseDate.getTime() + 90 * 86400000).toISOString().slice(0, 10) },
                        ]
                      : structureInstalmentPlan === "THREE_TERMS"
                        ? [
                            { label: "Instalment 1", percentage: 40, dueDate: baseDate.toISOString().slice(0, 10) },
                            { label: "Instalment 2", percentage: 30, dueDate: new Date(baseDate.getTime() + 60 * 86400000).toISOString().slice(0, 10) },
                            { label: "Instalment 3", percentage: 30, dueDate: new Date(baseDate.getTime() + 120 * 86400000).toISOString().slice(0, 10) },
                          ]
                        : [];
                  const res = await adminFetch("/api/admin/fees", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      type: "SAVE_STRUCTURE",
                      id: editingStructureId || undefined,
                      name: structureName.trim(),
                      amount: parsedAmount,
                      academicYearId: structureAcademicYearId || undefined,
                      semester: structureSemester ? parseInt(structureSemester, 10) : undefined,
                      ...(isSchool
                        ? {
                            instalments,
                            includeTransportFee: structureIncludeTransport,
                            transportFeeAmount: structureIncludeTransport ? Number(structureTransportAmount || 0) : 0,
                            includeHostelFee: structureIncludeHostel,
                            hostelFeeAmount: structureIncludeHostel ? Number(structureHostelAmount || 0) : 0,
                          }
                        : {}),
                    }),
                  });
                  const json = await res.json();
                  if (json.success) {
                    setEditingStructureId(null);
                    setStructureName("");
                    setStructureAmount("");
                    fetchFeeData();
                  } else {
                    setStructureError(json.error || "Failed to save fee structure.");
                  }
                }}
              >
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Structure Name *</label>
                  <Input
                    value={structureName}
                    onChange={(e) => setStructureName(e.target.value)}
                    placeholder="B.Tech CSE Semester Tuition"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Amount (₹) *</label>
                  <Input
                    type="number"
                    min="1"
                    value={structureAmount}
                    onChange={(e) => setStructureAmount(e.target.value)}
                    placeholder="45000"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Academic Year</label>
                  <select
                    value={structureAcademicYearId}
                    onChange={(e) => setStructureAcademicYearId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white"
                  >
                    <option value="">All / Current AY</option>
                    {academicYears.map((ay) => (
                      <option key={ay.id} value={ay.id}>
                        {ay.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-2">
                  <Button type="submit" size="sm" variant="primary">
                    {editingStructureId ? "Update" : "Save Structure"}
                  </Button>
                  {editingStructureId && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingStructureId(null);
                        setStructureName("");
                        setStructureAmount("");
                      }}
                    >
                      Cancel
                    </Button>
                  )}
                </div>
                    {isSchool && (
                      <div className="md:col-span-5 grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#F1F5F9]">
                        <div>
                          <label className="block text-[11px] font-bold text-[#64748B] mb-1">Instalment Plan</label>
                          <select
                            value={structureInstalmentPlan}
                            onChange={(e) => setStructureInstalmentPlan(e.target.value as any)}
                            className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white"
                          >
                            <option value="SINGLE">Single Full Invoice</option>
                            <option value="TWO_TERMS">2 Instalments (50% / 50%)</option>
                            <option value="THREE_TERMS">3 Instalments (40% / 30% / 30%)</option>
                          </select>
                        </div>
                        <div className="flex items-center gap-2 border border-[#E2E8F0] rounded-lg px-3 py-2">
                          <input
                            type="checkbox"
                            id="struct-transport"
                            checked={structureIncludeTransport}
                            onChange={(e) => setStructureIncludeTransport(e.target.checked)}
                          />
                          <label htmlFor="struct-transport" className="text-[11px] font-semibold text-[#334155]">
                            Auto-add Transport (₹)
                          </label>
                          {structureIncludeTransport && (
                            <Input
                              type="number"
                              min="0"
                              value={structureTransportAmount}
                              onChange={(e) => setStructureTransportAmount(e.target.value)}
                              className="w-24 text-xs"
                            />
                          )}
                        </div>
                        <div className="flex items-center gap-2 border border-[#E2E8F0] rounded-lg px-3 py-2">
                          <input
                            type="checkbox"
                            id="struct-hostel"
                            checked={structureIncludeHostel}
                            onChange={(e) => setStructureIncludeHostel(e.target.checked)}
                          />
                          <label htmlFor="struct-hostel" className="text-[11px] font-semibold text-[#334155]">
                            Auto-add Hostel (₹)
                          </label>
                          {structureIncludeHostel && (
                            <Input
                              type="number"
                              min="0"
                              value={structureHostelAmount}
                              onChange={(e) => setStructureHostelAmount(e.target.value)}
                              className="w-24 text-xs"
                            />
                          )}
                        </div>
                      </div>
                    )}
                  </form>
                </CardContent>
          </Card>

          {loading ? (
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-6 text-center text-xs text-[#64748B]">
                Loading fee structures from database...
              </CardContent>
            </Card>
          ) : structures.length === 0 ? (
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-6 text-center text-xs text-[#64748B]">
                No fee structures configured yet. Create your first fee structure above.
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {structures.map((tmpl: any) => (
                <Card key={tmpl.id} className="border-[#E2E8F0]">
                  <CardHeader className="p-4 border-b border-[#E2E8F0] bg-[#F8FAFC]">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#F5A000] bg-[#F5A000]/10 px-2 py-0.5 rounded">
                          {tmpl.semester ? `Semester ${tmpl.semester}` : "Institution Fee Structure"}
                        </span>
                        <h4 className="text-sm font-bold text-[#1E293B] mt-1">{tmpl.name}</h4>
                      </div>
                      <div className="text-right">
                        <div className="text-base font-extrabold text-[#123B5A]">
                          ₹{Number(tmpl.amount || 0).toLocaleString("en-IN")}
                        </div>
                        <div className="text-[10px] text-[#64748B]">
                          {academicYears.find((a) => a.id === tmpl.academicYearId)?.name || "General AY"}
                        </div>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="p-4 space-y-3">
                    <div className="space-y-1.5">
                      {(tmpl.items || []).map((h: any, i: number) => (
                        <div key={i} className="flex items-center justify-between text-xs py-1 px-2 rounded bg-[#F8FAFC]">
                          <span className="text-[#334155]">{h.description}</span>
                          <span className="font-semibold text-[#1E293B]">
                            ₹{Number(h.amount || 0).toLocaleString("en-IN")}
                          </span>
                        </div>
                      ))}
                      {isSchool && Array.isArray(tmpl.instalments) && tmpl.instalments.length > 1 && (
                        <div className="text-[11px] text-[#123B5A] bg-amber-50 border border-amber-200 rounded px-2 py-1 font-medium">
                          {tmpl.instalments.map((ins: any) => `${ins.label}: ${ins.percentage}%`).join(" • ")}
                        </div>
                      )}
                    </div>
                    <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingStructureId(tmpl.id);
                          setStructureName(tmpl.name || "");
                          setStructureAmount(String(tmpl.amount || ""));
                          setStructureAcademicYearId(tmpl.academicYearId || "");
                          setStructureSemester(tmpl.semester ? String(tmpl.semester) : "1");
                          const instCount = Array.isArray(tmpl.instalments) ? tmpl.instalments.length : 1;
                          setStructureInstalmentPlan(
                            instCount === 3 ? "THREE_TERMS" : instCount === 2 ? "TWO_TERMS" : "SINGLE"
                          );
                          setStructureIncludeTransport(Boolean(tmpl.includeTransportFee));
                          setStructureTransportAmount(String(tmpl.transportFeeAmount ?? "1500"));
                          setStructureIncludeHostel(Boolean(tmpl.includeHostelFee));
                          setStructureHostelAmount(String(tmpl.hostelFeeAmount ?? "4500"));
                        }}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={async () => {
                          const dueDate = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
                          const res = await adminFetch("/api/admin/fees", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              type: "ASSIGN_STRUCTURE",
                              title: tmpl.name,
                              totalAmount: tmpl.amount,
                              dueDate,
                              academicYearId: tmpl.academicYearId || undefined,
                              items: tmpl.items,
                              ...(isSchool
                                ? {
                                    instalments: tmpl.instalments,
                                    includeTransportFee: tmpl.includeTransportFee,
                                    transportFeeAmount: tmpl.transportFeeAmount,
                                    includeHostelFee: tmpl.includeHostelFee,
                                    hostelFeeAmount: tmpl.hostelFeeAmount,
                                  }
                                : {}),
                            }),
                          });
                          const j = await res.json();
                          if (j.success) {
                            alert(j.message || "Fee structure assigned to students.");
                            fetchFeeData();
                          } else {
                            alert(j.error || "Failed to assign fee structure.");
                          }
                        }}
                      >
                        Assign to Students
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "receipts" && (
        <Card className="border-[#E2E8F0]">
          <CardHeader className="p-4 border-b border-[#E2E8F0]">
            <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center justify-between">
              <span>Verified Payment Receipts Register</span>
              <span className="text-xs font-normal text-[#64748B]">
                Forensic transaction receipts verified by backend
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-[#F8FAFC]">
                  <TableHead className="text-xs font-bold text-[#1E293B]">Receipt #</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Student</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Invoice #</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Amount Paid (₹)</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Payment Mode</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Transaction Ref</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Status</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.flatMap((inv) =>
                  (inv.payments || [])
                    .filter((p: any) => summaryCardFilter === "COLLECTED_AMOUNT"
                      ? isCollectedPaymentForInvoice(inv.status, p.status)
                      : p.status === "SUCCESS")
                    .map((p: any) => {
                      const actualReceiptNo = p.receipt?.receiptNumber || null;
                      const receiptData = {
                        id: p.id,
                        receiptNumber: actualReceiptNo || "Receipt Unavailable",
                        hasOfficialReceipt: Boolean(actualReceiptNo),
                        invoiceNumber: inv.invoiceNumber,
                        studentName: inv.student?.fullName || "Student Record",
                        studentRoll: inv.student?.rollNumber || "N/A",
                        title: inv.title,
                        amount: p.amount,
                        paymentMethod: p.paymentMethod || "N/A",
                        transactionRef: p.transactionRef || "N/A",
                        date: p.receipt?.issuedDate || p.verifiedAt || p.createdAt || inv.dueDate,
                      };
                      return (
                        <TableRow key={receiptData.id} className="hover:bg-[#F8FAFC]">
                          <TableCell className="font-mono text-xs font-bold text-[#123B5A]">
                            {receiptData.hasOfficialReceipt ? (
                              receiptData.receiptNumber
                            ) : (
                              <span className="text-[#94A3B8] italic">Receipt Unavailable</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs font-semibold text-[#1E293B]">
                            {receiptData.studentName}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[#64748B]">
                            {receiptData.invoiceNumber}
                          </TableCell>
                          <TableCell className="text-xs font-semibold text-[#16A34A]">
                            ₹{receiptData.amount?.toLocaleString("en-IN")}
                          </TableCell>
                          <TableCell className="text-xs text-[#334155]">
                            <span className="font-mono text-[11px] bg-[#F1F5F9] px-2 py-0.5 rounded">
                              {receiptData.paymentMethod}
                            </span>
                          </TableCell>
                          <TableCell className="font-mono text-xs text-[#64748B]">
                            {receiptData.transactionRef}
                          </TableCell>
                          <TableCell>
                            <Badge variant={receiptData.hasOfficialReceipt ? "success" : "warning"}>
                              {receiptData.hasOfficialReceipt ? "VERIFIED" : "NO RECEIPT"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-xs"
                              disabled={!receiptData.hasOfficialReceipt}
                              leftIcon={<Printer className="w-3.5 h-3.5" />}
                              onClick={() => {
                                setSelectedReceipt(receiptData);
                                setIsReceiptModalOpen(true);
                              }}
                          >
                            Print Receipt
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Official Printable Receipt Preview Modal */}
      <Modal
        isOpen={isReceiptModalOpen}
        onClose={() => setIsReceiptModalOpen(false)}
        title="Official Fee Payment Receipt"
        description={
          selectedReceipt?.receiptNumber
            ? `Receipt ${selectedReceipt.receiptNumber} — A4 Portrait Print & PDF Preview`
            : undefined
        }
        maxWidth="4xl"
        fitViewport
      >
        {selectedReceipt && (
          <div className="space-y-4 text-xs">
            {selectedReceipt.receiptNumber &&
            selectedReceipt.receiptNumber !== "Receipt Unavailable" ? (
              <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-2 sm:p-3 overflow-hidden">
                <iframe
                  ref={receiptIframeRef}
                  src={`/api/admin/fees/receipts?html=1&receiptNumber=${encodeURIComponent(
                    selectedReceipt.receiptNumber
                  )}`}
                  title={`Official Fee Receipt ${selectedReceipt.receiptNumber}`}
                  className="w-full h-[68vh] min-h-[560px] max-h-[820px] rounded-lg bg-white border border-[#E2E8F0]"
                />
              </div>
            ) : (
              <div className="p-4 rounded-lg border border-amber-200 bg-amber-50 text-amber-900">
                Official receipt record is not available for this payment.
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-1 print:hidden">
              <div className="text-[11px] text-[#64748B]">
                {selectedReceipt.studentName} • {selectedReceipt.invoiceNumber} • ₹
                {Number(selectedReceipt.amount || 0).toLocaleString("en-IN")}
              </div>
              <div className="flex flex-col-reverse sm:flex-row gap-2">
                <Button
                  variant="outline"
                  className="w-full sm:w-auto"
                  onClick={() => setIsReceiptModalOpen(false)}
                >
                  Close
                </Button>
                {selectedReceipt.receiptNumber &&
                  selectedReceipt.receiptNumber !== "Receipt Unavailable" && (
                    <>
                      <Button
                        variant="outline"
                        className="w-full sm:w-auto"
                        leftIcon={<Download className="w-4 h-4" />}
                        onClick={() => {
                          if (isSchool) {
                            void adminFetch("/api/admin/fees/operations", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                action: "LOG_RECEIPT_REPRINT",
                                receiptNumber: selectedReceipt.receiptNumber,
                                reason: "Admin PDF download",
                              }),
                            }).catch(() => {});
                          }
                          const link = document.createElement("a");
                          link.href = `/api/admin/fees/receipts?download=1&receiptNumber=${encodeURIComponent(
                            selectedReceipt.receiptNumber
                          )}`;
                          link.download = `receipt-${selectedReceipt.receiptNumber}.pdf`;
                          document.body.appendChild(link);
                          link.click();
                          link.remove();
                        }}
                      >
                        Download PDF
                      </Button>
                      <Button
                        variant="primary"
                        className="w-full sm:w-auto"
                        leftIcon={<Printer className="w-4 h-4" />}
                        onClick={() => {
                          if (isSchool) {
                            void adminFetch("/api/admin/fees/operations", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                action: "LOG_RECEIPT_REPRINT",
                                receiptNumber: selectedReceipt.receiptNumber,
                                reason: "Admin receipt print",
                              }),
                            }).catch(() => {});
                          }
                          const frameWin = receiptIframeRef.current?.contentWindow;
                          if (frameWin) {
                            frameWin.focus();
                            frameWin.print();
                          } else {
                            window.open(
                              `/api/admin/fees/receipts?print=1&receiptNumber=${encodeURIComponent(
                                selectedReceipt.receiptNumber
                              )}`,
                              "_blank",
                              "noopener,noreferrer"
                            );
                          }
                        }}
                      >
                        Print Official Receipt
                      </Button>
                    </>
                  )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Create Invoice Modal */}
      <Modal
        isOpen={isInvoiceModalOpen}
        onClose={() => setIsInvoiceModalOpen(false)}
        title="Generate Student Fee Invoice"
      >
        <form onSubmit={handleCreateInvoice} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">
              Select Student *
            </label>
            <select
              value={invoiceStudentId}
              onChange={(e) => setInvoiceStudentId(e.target.value)}
              required
              className="w-full text-xs p-2 border border-[#CBD5E1] rounded-lg bg-white"
            >
              <option value="">-- Choose Student --</option>
              {availableStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.rollNumber})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">
              Invoice Title *
            </label>
            <Input
              value={invoiceTitle}
              onChange={(e) => setInvoiceTitle(e.target.value)}
              placeholder="e.g. Semester 5 Tuition Fee"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">
                Total Amount (₹) *
              </label>
              <Input
                type="number"
                value={invoiceAmount}
                onChange={(e) => setInvoiceAmount(e.target.value)}
                placeholder="45000"
                required
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">
                Due Date *
              </label>
              <Input
                type="date"
                value={invoiceDueDate}
                onChange={(e) => setInvoiceDueDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3">
            <Button variant="outline" type="button" onClick={() => setIsInvoiceModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              Save & Generate Invoice
            </Button>
          </div>
        </form>
      </Modal>

      {/* Record Payment Modal */}
      <Modal
        isOpen={isPaymentModalOpen}
        onClose={() => setIsPaymentModalOpen(false)}
        title={
          selectedInvoice
            ? `Record Payment for ${selectedInvoice.invoiceNumber}`
            : "Collect Offline Fee"
        }
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          {selectedInvoice ? (
            <div className="p-3 bg-[#F8FAFC] rounded-lg text-xs space-y-1">
              <p>
                <strong>Student:</strong> {selectedInvoice.student?.fullName}
              </p>
              <p>
                <strong>Invoice Amount:</strong> ₹{" "}
                {selectedInvoice.totalAmount?.toLocaleString("en-IN")}
              </p>
              <p className="text-[#DC2626]">
                <strong>Outstanding Due:</strong> ₹{" "}
                {selectedInvoice.outstandingAmount?.toLocaleString("en-IN")}
              </p>
            </div>
          ) : (
            <div className="p-3 bg-[#F8FAFC] rounded-lg text-xs space-y-1">
              <div>
                <label className="text-xs font-semibold text-[#1E293B] block mb-1">
                  Select Student *
                </label>
                <select
                  value={offlineFeeStudentId}
                  onChange={(e) => {
                    setOfflineFeeStudentId(e.target.value);
                    setOfflineFeeInvoiceId("");
                  }}
                  required
                  className="w-full text-xs p-2 border border-[#CBD5E1] rounded-lg bg-white"
                >
                  <option value="">-- Choose Student --</option>
                  {studentsWithOutstandingDues.map((s: { id: string; fullName: string; rollNumber?: string }) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.rollNumber})
                    </option>
                  ))}
                </select>
              </div>
              {offlineFeeStudentId && (
                <div className="mt-3">
                  <label className="text-xs font-semibold text-[#1E293B] block mb-1">
                    Select Outstanding Invoice *
                  </label>
                  <select
                    value={offlineFeeInvoiceId}
                    onChange={(e) => {
                      const inv = invoices.find((i) => i.id === e.target.value);
                      if (inv) setSelectedInvoice(inv);
                      setOfflineFeeInvoiceId(e.target.value);
                    }}
                    required
                    className="w-full text-xs p-2 border border-[#CBD5E1] rounded-lg bg-white"
                  >
                    <option value="">-- Choose Invoice --</option>
                    {outstandingInvoicesForSelectedStudent.map((inv: { id: string; invoiceNumber: string; title: string; outstandingAmount: number }) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} — {inv.title} (Due ₹{" "}
                        {inv.outstandingAmount?.toLocaleString("en-IN")})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">
              Payment Amount (₹) *
            </label>
            <Input
              type="number"
              value={paymentAmount}
              onChange={(e) => setPaymentAmount(e.target.value)}
              required
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">
              Payment Mode *
            </label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full text-xs p-2 border border-[#CBD5E1] rounded-lg bg-white"
            >
              <option value="UPI">UPI / QR Code</option>
              <option value="NET_BANKING">Net Banking (NEFT/RTGS)</option>
              <option value="CREDIT_CARD">Card / POS</option>
              <option value="CASH">Cash Counter</option>
              <option value="CHEQUE">Demand Draft / Cheque</option>
            </select>
            {paymentMethod !== "CASH" && (
              <p className="mt-1 text-[11px] text-[#64748B]">
                Non-cash payments are recorded as pending until an authorised
                verification is completed.
              </p>
            )}
          </div>

          {paymentMethod !== "CASH" && (
            <div className="space-y-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div>
                <label className="text-xs font-semibold text-[#1E293B] block mb-1">
                  {paymentMethod === "CHEQUE"
                    ? "Cheque / DD Number *"
                    : paymentMethod === "NET_BANKING"
                      ? "Bank Transfer Reference (UTR) *"
                      : paymentMethod === "UPI"
                        ? "UPI UTR / Transaction Reference *"
                        : "POS Transaction Reference *"}
                </label>
                <Input
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="Enter verified reference"
                  required
                />
              </div>
              {(paymentMethod === "CHEQUE" || paymentMethod === "NET_BANKING") && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-[#1E293B] block mb-1">
                      Bank Name *
                    </label>
                    <Input
                      value={paymentBankName}
                      onChange={(e) => setPaymentBankName(e.target.value)}
                      placeholder="Bank name"
                      required
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-[#1E293B] block mb-1">
                      {paymentMethod === "CHEQUE" ? "Cheque Date *" : "Transfer Date *"}
                    </label>
                    <Input
                      type="date"
                      value={paymentInstrumentDate}
                      onChange={(e) => setPaymentInstrumentDate(e.target.value)}
                      required
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3">
            <Button variant="outline" type="button" onClick={() => setIsPaymentModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              Confirm Payment
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
async function adminFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, credentials: init?.credentials ?? "include" });
}
