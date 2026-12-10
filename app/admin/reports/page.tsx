"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  LoaderCircle,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableEmpty,
} from "@/components/ui/table";
import { useAdminPermissions, useAdminRole } from "@/components/layout/AdminLayout";
import { ALL_DIVISIONS_ID, useDivision } from "@/lib/division-store";
import { useInstitution } from "@/lib/store";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";

type ReportTab = "finance" | "daily" | "expenses";

interface FinanceReportData {
  summary: {
    totalInvoices: number;
    totalBilled: number;
    totalCollected: number;
    totalOutstanding: number;
    totalOverdue: number;
    collectionRate: number;
  };
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    showingFrom: number;
    showingTo: number;
    isTruncated: boolean;
  };
  dailyCollection?: {
    date?: string;
    totalCash?: number;
    totalCard?: number;
    totalUpi?: number;
    overallCollection?: number;
    transactionCount?: number;
  };
  invoices: Array<{
    invoiceNumber: string;
    divisionName: string;
    studentName: string;
    rollNumber: string;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    status: string;
    dueDate: string;
  }>;
}

interface ExpenseReportData {
  summary: {
    total: string;
    pendingApproval: string;
    approvedUnpaid: string;
    paid: string;
    count: number;
  };
  monthly: Array<{ month: string; total: string }>;
  byCategory: Array<{ categoryId: string | null; name: string; total: string }>;
  byVendor: Array<{ vendorId: string | null; name: string; total: string }>;
}

function currency(value: number | string | null | undefined) {
  return `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function ReportTypeSync({
  canFinance,
  canExpense,
  onSelect,
}: {
  canFinance: boolean;
  canExpense: boolean;
  onSelect: (tab: ReportTab) => void;
}) {
  const searchParams = useSearchParams();
  const typeParam = (searchParams.get("type") || "").toLowerCase();

  useEffect(() => {
    if (typeParam === "daily" && canFinance) {
      onSelect("daily");
    } else if (typeParam === "expenses" && canExpense) {
      onSelect("expenses");
    } else if (typeParam === "finance" && canFinance) {
      onSelect("finance");
    } else if (!canFinance && canExpense) {
      onSelect("expenses");
    } else if (canFinance) {
      onSelect("finance");
    }
  }, [typeParam, canFinance, canExpense, onSelect]);

  return null;
}

export default function AdminReportsPage() {
  const router = useRouter();
  const role = useAdminRole();
  const permissions = useAdminPermissions();
  const { activeDivisionId } = useDivision();
  const { activeAcademicYear } = useInstitution();

  const canFinance = hasPermission(permissions, PERMISSIONS.REPORTS_FINANCE, role);
  const canExpense = hasPermission(permissions, PERMISSIONS.EXPENSE_REPORT, role);

  const [reportTab, setReportTab] = useState<ReportTab>(
    canFinance ? "finance" : "expenses",
  );
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [financePage, setFinancePage] = useState(1);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [financeReport, setFinanceReport] = useState<FinanceReportData | null>(null);
  const [expenseReport, setExpenseReport] = useState<ExpenseReportData | null>(null);

  const activeAcademicYearId = activeAcademicYear?.id || "";

  const buildFinanceQueryParams = useCallback(
    (overrides?: { page?: number; pageSize?: number; all?: boolean }) => {
      const params = new URLSearchParams({ type: "finance" });
      if (activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID) {
        params.set("divisionId", activeDivisionId);
      }
      if (activeAcademicYearId) {
        params.set("academicYearId", activeAcademicYearId);
      }
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);
      if (overrides?.all) {
        params.set("all", "1");
      } else {
        params.set("page", String(overrides?.page ?? financePage));
        params.set("pageSize", String(overrides?.pageSize ?? 100));
      }
      return params;
    },
    [activeDivisionId, activeAcademicYearId, startDate, endDate, financePage],
  );

  const fetchReport = useCallback(async () => {
    if ((reportTab === "finance" || reportTab === "daily") && !canFinance) return;
    if (reportTab === "expenses" && !canExpense) return;

    setLoading(true);
    setError("");
    try {
      if (reportTab === "finance" || reportTab === "daily") {
        const params = buildFinanceQueryParams();
        const res = await fetch(`/api/admin/reports?${params.toString()}`);
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Unable to load financial report.");
        }
        setFinanceReport(json.data);
      } else {
        const params = new URLSearchParams();
        if (startDate) params.set("dateFrom", startDate);
        if (endDate) params.set("dateTo", endDate);
        const query = params.toString() ? `?${params.toString()}` : "";

        const res = await fetch(`/api/admin/reports/expenses${query}`);
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Unable to load expense report.");
        }
        setExpenseReport(json.data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load report.");
    } finally {
      setLoading(false);
    }
  }, [reportTab, canFinance, canExpense, buildFinanceQueryParams, startDate, endDate]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) void fetchReport();
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [fetchReport]);

  const handleTabChange = (nextTab: ReportTab) => {
    setReportTab(nextTab);
    router.replace(`/admin/reports?type=${nextTab}`, { scroll: false });
  };

  const exportFinanceCsv = async () => {
    if (!financeReport) return;
    setExportingCsv(true);
    try {
      let invoicesToExport = financeReport.invoices;
      if (financeReport.pagination?.isTruncated) {
        const params = buildFinanceQueryParams({ all: true });
        const res = await fetch(`/api/admin/reports?${params.toString()}`);
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Unable to export complete financial report.");
        }
        invoicesToExport = json.data.invoices || [];
      }

      const headers = [
        "Invoice Number",
        "Student",
        "Roll Number",
        "Division",
        "Total Amount",
        "Paid Amount",
        "Outstanding Amount",
        "Status",
        "Due Date",
      ];
      const rows = invoicesToExport.map((inv) => [
        inv.invoiceNumber,
        inv.studentName,
        inv.rollNumber,
        inv.divisionName,
        inv.totalAmount.toFixed(2),
        inv.paidAmount.toFixed(2),
        inv.outstandingAmount.toFixed(2),
        inv.status,
        new Date(inv.dueDate).toISOString().slice(0, 10),
      ]);
      const csv = [headers, ...rows]
        .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
        .join("\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `financial-report-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to export financial report.");
    } finally {
      setExportingCsv(false);
    }
  };

  if (!canFinance && !canExpense) {
    return (
      <Card className="border-red-200">
        <CardContent className="p-6 text-sm text-red-700" role="alert">
          You do not have permission to view financial or expense reports.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <ReportTypeSync
          canFinance={canFinance}
          canExpense={canExpense}
          onSelect={setReportTab}
        />
      </Suspense>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl font-extrabold text-[#123B5A] tracking-tight">
            {reportTab === "finance"
              ? "Financial Reports"
              : reportTab === "daily"
                ? "Daily Collection Report"
                : "Expense Reports"}
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Institution-scoped fee collection, invoice realization, and expenditure analytics
            {activeAcademicYear?.name ? ` • AY ${activeAcademicYear.name}` : ""}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {reportTab === "finance" && financeReport && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exportingCsv}
              onClick={() => void exportFinanceCsv()}
            >
              <Download className="w-4 h-4" />
              {exportingCsv ? "Exporting..." : "Export CSV"}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => void fetchReport()}>
            <RefreshCw className="w-4 h-4" />
            Refresh
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-xl bg-[#F1F5F9] p-1.5 border border-[#E2E8F0]">
          {canFinance && (
            <>
              <button
                type="button"
                onClick={() => handleTabChange("finance")}
                className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  reportTab === "finance"
                    ? "bg-[#123B5A] text-white shadow-xs"
                    : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                <span>Financial Reports</span>
              </button>
              <button
                type="button"
                onClick={() => handleTabChange("daily")}
                className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  reportTab === "daily"
                    ? "bg-[#123B5A] text-white shadow-xs"
                    : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Daily Collection</span>
              </button>
            </>
          )}
          {canExpense && (
            <button
              type="button"
              onClick={() => handleTabChange("expenses")}
              className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                reportTab === "expenses"
                  ? "bg-[#123B5A] text-white shadow-xs"
                  : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span>Expense Reports</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[11px] font-semibold text-[#475569]">
            From
            <Input
              type="date"
              value={startDate}
              onChange={(e) => {
                setFinancePage(1);
                setStartDate(e.target.value);
              }}
              className="mt-1 h-9 text-xs"
            />
          </label>
          <label className="text-[11px] font-semibold text-[#475569]">
            To
            <Input
              type="date"
              value={endDate}
              onChange={(e) => {
                setFinancePage(1);
                setEndDate(e.target.value);
              }}
              className="mt-1 h-9 text-xs"
            />
          </label>
          {(startDate || endDate) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setFinancePage(1);
                setStartDate("");
                setEndDate("");
              }}
            >
              Clear
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-[#CBD5E1] bg-white py-14 text-sm text-[#64748B]">
          <LoaderCircle className="w-4 h-4 animate-spin" />
          Loading report data...
        </div>
      ) : reportTab === "daily" && financeReport ? (
        <div className="space-y-6">
          <Card className="border-[#E2E8F0]">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-bold text-[#123B5A] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                Daily Counter Collection Summary
                {financeReport.dailyCollection?.date ? ` (${financeReport.dailyCollection.date})` : ""}
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg bg-[#F8FAFC] p-3">
                <span className="text-[#64748B] block">Cash</span>
                <strong className="text-[#1E293B]">
                  {currency(financeReport.dailyCollection?.totalCash)}
                </strong>
              </div>
              <div className="rounded-lg bg-[#F8FAFC] p-3">
                <span className="text-[#64748B] block">Card / POS</span>
                <strong className="text-[#1E293B]">
                  {currency(financeReport.dailyCollection?.totalCard)}
                </strong>
              </div>
              <div className="rounded-lg bg-[#F8FAFC] p-3">
                <span className="text-[#64748B] block">UPI</span>
                <strong className="text-[#1E293B]">
                  {currency(financeReport.dailyCollection?.totalUpi)}
                </strong>
              </div>
              <div className="rounded-lg bg-[#F8FAFC] p-3">
                <span className="text-[#64748B] block">Overall</span>
                <strong className="text-[#123B5A]">
                  {currency(financeReport.dailyCollection?.overallCollection)}
                </strong>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : reportTab === "finance" && financeReport ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4">
                <p className="text-xs font-semibold text-[#64748B] uppercase">Total Billed</p>
                <p className="text-xl font-bold text-[#123B5A] mt-1">
                  {currency(financeReport.summary.totalBilled)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  {financeReport.summary.totalInvoices} invoices
                </p>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4">
                <p className="text-xs font-semibold text-[#64748B] uppercase">Total Collected</p>
                <p className="text-xl font-bold text-[#16A34A] mt-1">
                  {currency(financeReport.summary.totalCollected)}
                </p>
                <p className="text-[11px] text-[#16A34A] mt-0.5">
                  {financeReport.summary.collectionRate}% realization
                </p>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4">
                <p className="text-xs font-semibold text-[#64748B] uppercase">Outstanding Dues</p>
                <p className="text-xl font-bold text-[#DC2626] mt-1">
                  {currency(financeReport.summary.totalOutstanding)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-0.5">Across open invoices</p>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4">
                <p className="text-xs font-semibold text-[#64748B] uppercase">Overdue Balance</p>
                <p className="text-xl font-bold text-[#D97706] mt-1">
                  {currency(financeReport.summary.totalOverdue)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-0.5">Past due date</p>
              </CardContent>
            </Card>
          </div>

          {financeReport.dailyCollection && (
            <Card className="border-[#E2E8F0]">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-[#123B5A] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                  Daily Counter Collection Summary
                </CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg bg-[#F8FAFC] p-3">
                  <span className="text-[#64748B] block">Cash</span>
                  <strong className="text-[#1E293B]">
                    {currency(financeReport.dailyCollection.totalCash)}
                  </strong>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] p-3">
                  <span className="text-[#64748B] block">Card / POS</span>
                  <strong className="text-[#1E293B]">
                    {currency(financeReport.dailyCollection.totalCard)}
                  </strong>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] p-3">
                  <span className="text-[#64748B] block">UPI</span>
                  <strong className="text-[#1E293B]">
                    {currency(financeReport.dailyCollection.totalUpi)}
                  </strong>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] p-3">
                  <span className="text-[#64748B] block">Overall</span>
                  <strong className="text-[#123B5A]">
                    {currency(financeReport.dailyCollection.overallCollection)}
                  </strong>
                </div>
              </CardContent>
            </Card>
          )}

          <Card className="border-[#E2E8F0]">
            <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm font-bold text-[#123B5A] flex items-center gap-2">
                <BarChart3 className="w-4 h-4" />
                {financeReport.pagination?.isTruncated
                  ? `Fee Invoices Breakdown (Showing ${financeReport.pagination.showingFrom}–${financeReport.pagination.showingTo} of ${financeReport.pagination.total})`
                  : `Fee Invoices Breakdown (${financeReport.summary.totalInvoices})`}
              </CardTitle>
              {financeReport.pagination && financeReport.pagination.totalPages > 1 && (
                <div className="flex items-center gap-2 text-xs text-[#64748B]">
                  <span>
                    Page {financeReport.pagination.page} of {financeReport.pagination.totalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={financeReport.pagination.page <= 1 || loading}
                    onClick={() => setFinancePage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={
                      financeReport.pagination.page >= financeReport.pagination.totalPages ||
                      loading
                    }
                    onClick={() => setFinancePage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              )}
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Invoice #</TableHead>
                      <TableHead>Student</TableHead>
                      <TableHead>Division</TableHead>
                      <TableHead>Due Date</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead className="text-right">Paid</TableHead>
                      <TableHead className="text-right">Outstanding</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {financeReport.invoices.length === 0 ? (
                      <TableEmpty
                        colSpan={8}
                        message="No invoice records found for the selected filters."
                      />
                    ) : (
                      financeReport.invoices.map((inv) => (
                        <TableRow key={inv.invoiceNumber}>
                          <TableCell className="font-mono text-xs font-semibold">
                            {inv.invoiceNumber}
                          </TableCell>
                          <TableCell className="text-xs">
                            <span className="font-semibold text-[#1E293B] block">
                              {inv.studentName}
                            </span>
                            <span className="text-[11px] text-[#64748B]">{inv.rollNumber}</span>
                          </TableCell>
                          <TableCell className="text-xs">{inv.divisionName}</TableCell>
                          <TableCell className="text-xs">
                            {new Date(inv.dueDate).toLocaleDateString("en-IN")}
                          </TableCell>
                          <TableCell className="text-right text-xs">
                            {currency(inv.totalAmount)}
                          </TableCell>
                          <TableCell className="text-right text-xs text-[#16A34A]">
                            {currency(inv.paidAmount)}
                          </TableCell>
                          <TableCell className="text-right text-xs font-semibold text-[#DC2626]">
                            {currency(inv.outstandingAmount)}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                inv.status === "PAID"
                                  ? "success"
                                  : inv.status === "PARTIAL"
                                    ? "warning"
                                    : "secondary"
                              }
                            >
                              {inv.status}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : reportTab === "expenses" && expenseReport ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4">
                <p className="text-xs font-semibold text-[#64748B] uppercase">Total Expenses</p>
                <p className="text-xl font-bold text-[#123B5A] mt-1">
                  {currency(expenseReport.summary.total)}
                </p>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  {expenseReport.summary.count} entries
                </p>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4">
                <p className="text-xs font-semibold text-[#64748B] uppercase">Pending Approval</p>
                <p className="text-xl font-bold text-[#D97706] mt-1">
                  {currency(expenseReport.summary.pendingApproval)}
                </p>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4">
                <p className="text-xs font-semibold text-[#64748B] uppercase">Approved Unpaid</p>
                <p className="text-xl font-bold text-[#DC2626] mt-1">
                  {currency(expenseReport.summary.approvedUnpaid)}
                </p>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-4">
                <p className="text-xs font-semibold text-[#64748B] uppercase">Paid</p>
                <p className="text-xl font-bold text-[#16A34A] mt-1">
                  {currency(expenseReport.summary.paid)}
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="border-[#E2E8F0]">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-[#123B5A]">By Category</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Category</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {expenseReport.byCategory.length === 0 ? (
                      <TableEmpty colSpan={2} message="No category breakdown available." />
                    ) : (
                      expenseReport.byCategory.map((c) => (
                        <TableRow key={c.categoryId || c.name}>
                          <TableCell className="text-xs font-medium">{c.name}</TableCell>
                          <TableCell className="text-right text-xs font-semibold">
                            {currency(c.total)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card className="border-[#E2E8F0]">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-bold text-[#123B5A]">By Vendor</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Vendor</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {expenseReport.byVendor.length === 0 ? (
                      <TableEmpty colSpan={2} message="No vendor breakdown available." />
                    ) : (
                      expenseReport.byVendor.map((v) => (
                        <TableRow key={v.vendorId || v.name}>
                          <TableCell className="text-xs font-medium">{v.name}</TableCell>
                          <TableCell className="text-right text-xs font-semibold">
                            {currency(v.total)}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}
