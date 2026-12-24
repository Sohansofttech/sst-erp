"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader, StatCard, EmptyState, ErrorState, LoadingState } from "@/components/shared";
import { Modal } from "@/components/shared/Modal";
import { Button } from "@/components/shared/Button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import { useAdminRole, useAdminPermissions } from "@/components/layout/AdminLayout";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { useRouter, useSearchParams } from "next/navigation";

type ExpenseStatus = "PENDING" | "APPROVED" | "REJECTED";
type PaymentStatus = "UNPAID" | "PAID";
type PaymentMode = "CASH" | "UPI" | "CARD" | "NET_BANKING" | "CHEQUE" | "UNKNOWN";

interface Category {
  id: string;
  name: string;
  code: string;
  isActive: boolean;
}
interface Vendor {
  id: string;
  name: string;
  isActive: boolean;
}
interface Expense {
  id: string;
  title: string;
  amount: string;
  currency: string;
  expenseDate: string;
  status: ExpenseStatus;
  paymentStatus: PaymentStatus;
  paymentMode: PaymentMode;
  referenceNumber?: string | null;
  notes?: string | null;
  isArchived: boolean;
  category?: Category | null;
  vendor?: Vendor | null;
  createdAt: string;
}
interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
interface Report {
  summary: { total: string; pendingApproval: string; approvedUnpaid: string; paid: string; count: number };
  monthly: { month: string; total: string }[];
  byCategory: { categoryId: string | null; name: string; total: string }[];
  byVendor: { vendorId: string | null; name: string; total: string }[];
}

const STATUS_TONE: Record<ExpenseStatus, string> = {
  PENDING: "bg-amber-100 text-amber-800",
  APPROVED: "bg-emerald-100 text-emerald-800",
  REJECTED: "bg-rose-100 text-rose-800",
};
const PAY_TONE: Record<PaymentStatus, string> = {
  UNPAID: "bg-slate-100 text-slate-700",
  PAID: "bg-emerald-100 text-emerald-800",
};

const formatInr = (value: string | number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));

const emptyForm = {
  title: "",
  amount: "",
  currency: "INR",
  expenseDate: new Date().toISOString().slice(0, 10),
  paymentMode: "UNKNOWN" as PaymentMode,
  categoryId: "",
  vendorId: "",
  referenceNumber: "",
  notes: "",
};

function ExpenseReportBars({
  title,
  items,
}: {
  title: string;
  items: { label: string; value: number }[];
}) {
  if (items.length === 0) {
    return (
      <div className="bg-white rounded-[6px] border border-[#E2E8F0] p-4 min-w-0">
        <h3 className="text-sm font-bold text-[#1E293B] mb-3">{title}</h3>
        <div className="min-h-32 flex items-center justify-center text-xs text-[#64748B]">
          No data for this report.
        </div>
      </div>
    );
  }

  const maxValue = Math.max(...items.map((item) => item.value), 1);
  return (
    <div className="bg-white rounded-[6px] border border-[#E2E8F0] p-4 min-w-0">
      <h3 className="text-sm font-bold text-[#1E293B] mb-4">{title}</h3>
      <div className="space-y-3">
        {items.map((item) => (
          <div key={item.label} className="space-y-1">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="truncate text-[#64748B]" title={item.label}>{item.label}</span>
              <span className="shrink-0 font-bold text-[#1E293B]">{formatInr(item.value)}</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-[#EEF2F6]">
              <div
                className="h-full rounded-full bg-[#F5A000] transition-all"
                style={{ width: `${Math.max((item.value / maxValue) * 100, item.value > 0 ? 3 : 0)}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ExpensesPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const role = useAdminRole();
  const permissions = useAdminPermissions();
  const canRead = hasPermission(permissions, PERMISSIONS.EXPENSE_READ, role);
  const canWrite = hasPermission(permissions, PERMISSIONS.EXPENSE_WRITE, role);
  const canApprove = hasPermission(permissions, PERMISSIONS.EXPENSE_APPROVE, role);
  const canPay = hasPermission(permissions, PERMISSIONS.EXPENSE_PAY, role);
  const canArchive = hasPermission(permissions, PERMISSIONS.EXPENSE_ARCHIVE, role);
  const canReport = hasPermission(permissions, PERMISSIONS.EXPENSE_REPORT, role);

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [report, setReport] = useState<Report | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [reportLoading, setReportLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [form, setForm] = useState<any>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<Expense | null>(null);
  const activeView: "expenses" | "reports" =
    searchParams.get("view") === "reports" && canReport ? "reports" : "expenses";

  const [manage, setManage] = useState<"category" | "vendor" | null>(null);
  const [manageName, setManageName] = useState("");
  const [manageCode, setManageCode] = useState("");
  const [sortBy, setSortBy] = useState("expenseDate");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [expenseImportOpen, setExpenseImportOpen] = useState(false);
  const [expenseImportFileName, setExpenseImportFileName] = useState("");
  const [expenseImportRows, setExpenseImportRows] = useState<Array<{
    sourceRow: number;
    vendorName: string;
    referenceNumber: string;
    title: string;
    amount: string;
    expenseDate: string;
    categoryName?: string;
    paymentMode?: string;
    notes?: string;
    status: "VALID" | "DUPLICATE" | "INVALID";
    reason: string;
  }>>([]);
  const [expenseImportLoading, setExpenseImportLoading] = useState(false);
  const [expenseImportError, setExpenseImportError] = useState<string | null>(null);
  const [expenseImportResult, setExpenseImportResult] = useState<{ imported: number; skipped: number; failed: number; failures: { sourceRow: number; reason: string }[] } | null>(null);

  const buildQuery = useCallback(() => {
    const sp = new URLSearchParams();
    if (search) sp.set("search", search);
    if (status) sp.set("status", status);
    if (paymentStatus) sp.set("paymentStatus", paymentStatus);
    if (categoryId) sp.set("categoryId", categoryId);
    if (vendorId) sp.set("vendorId", vendorId);
    if (dateFrom) sp.set("dateFrom", dateFrom);
    if (dateTo) sp.set("dateTo", dateTo);
    sp.set("page", String(page));
    sp.set("limit", "20");
    sp.set("sortBy", sortBy);
    sp.set("sortDir", sortDir);
    return sp;
  }, [search, status, paymentStatus, categoryId, vendorId, dateFrom, dateTo, page, sortBy, sortDir]);

  const load = useCallback(async () => {
    if (!canRead) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setReportLoading(canReport);
    setError(null);
    try {
      const [listRes, catRes, venRes, repRes] = await Promise.all([
        adminFetch(`/api/admin/expenses?${buildQuery().toString()}`),
        adminFetch("/api/admin/expenses/categories"),
        adminFetch("/api/admin/expenses/vendors"),
        canReport ? adminFetch(`/api/admin/reports/expenses?${buildQuery().toString()}`) : Promise.resolve(null),
      ]);
      const listJson = await listRes.json();
      if (!listRes.ok) throw new Error(listJson.error || "Failed to load expenses.");
      setExpenses(listJson.data || []);
      setPagination(listJson.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 });
      if (catRes.ok) {
        const catJson = await catRes.json();
        setCategories(Array.isArray(catJson.data) ? catJson.data : []);
      } else {
        setCategories([]);
      }
      if (venRes.ok) {
        const venJson = await venRes.json();
        setVendors(Array.isArray(venJson.data) ? venJson.data : []);
      } else {
        setVendors([]);
      }
      if (repRes && repRes.ok) {
        const repJson = await repRes.json();
        setReport(repJson.success ? (repJson.data || null) : null);
      } else {
        setReport(null);
      }
    } catch (e: any) {
      setError(e.message || "Failed to load expenses.");
    } finally {
      setLoading(false);
      setReportLoading(false);
    }
  }, [buildQuery, canRead, canReport, dateFrom, dateTo]);

  useEffect(() => {
    load();
  }, [load]);

  const navigateToView = (view: "expenses" | "reports") => {
    router.push(view === "reports" ? "/admin/expenses?view=reports" : "/admin/expenses");
  };

  const resetFilters = () => {
    setSearch("");
    setStatus("");
    setPaymentStatus("");
    setCategoryId("");
    setVendorId("");
    setDateFrom("");
    setDateTo("");
    setPage(1);
    setSortBy("expenseDate");
    setSortDir("desc");
  };

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setFormOpen(true);
  };
  const openEdit = (e: Expense) => {
    setEditing(e);
    setForm({
      title: e.title,
      amount: e.amount,
      currency: e.currency,
      expenseDate: e.expenseDate.slice(0, 10),
      paymentMode: e.paymentMode,
      categoryId: e.category?.id || "",
      vendorId: e.vendor?.id || "",
      referenceNumber: e.referenceNumber || "",
      notes: e.notes || "",
    });
    setFormOpen(true);
  };

  const saveExpense = async () => {
    setSaving(true);
    try {
      const url = editing ? `/api/admin/expenses/${editing.id}` : "/api/admin/expenses";
      const res = await adminFetch(url, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save expense.");
      setFormOpen(false);
      await load();
    } catch (e: any) {
      setError(e.message || "Failed to save expense.");
    } finally {
      setSaving(false);
    }
  };

  const action = async (id: string, path: string, method = "POST") => {
    try {
      const res = await adminFetch(`/api/admin/expenses/${id}/${path}`, { method });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Action failed.");
      setDetail(null);
      await load();
    } catch (e: any) {
      setError(e.message || "Action failed.");
    }
  };

  const addMaster = async () => {
    if (!manage) return;
    setSaving(true);
    try {
      const isCat = manage === "category";
      const body = isCat ? { name: manageName, code: manageCode } : { name: manageName };
      const res = await adminFetch(`/api/admin/expenses/${isCat ? "categories" : "vendors"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save.");
      setManageName("");
      setManageCode("");
      await load();
    } catch (e: any) {
      setError(e.message || "Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  const previewExpenseWorkbook = async (file: File) => {
    setExpenseImportLoading(true);
    setExpenseImportError(null);
    setExpenseImportResult(null);
    setExpenseImportRows([]);
    setExpenseImportFileName(file.name);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await adminFetch("/api/admin/expenses/import", {
        method: "POST",
        credentials: "include",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to preview expenses.");
      setExpenseImportRows(json.data.rows || []);
    } catch (e: any) {
      setExpenseImportError(e.message || "Failed to preview expenses.");
    } finally {
      setExpenseImportLoading(false);
    }
  };

  const importExpenseWorkbook = async () => {
    if (expenseImportRows.length === 0) return;
    setExpenseImportLoading(true);
    setExpenseImportError(null);
    try {
      const res = await adminFetch("/api/admin/expenses/import", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: expenseImportRows }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || "Failed to import expenses.");
      setExpenseImportResult(json.data);
      await load();
    } catch (e: any) {
      setExpenseImportError(e.message || "Failed to import expenses.");
    } finally {
      setExpenseImportLoading(false);
    }
  };

  const exportHref = useMemo(() => `/api/admin/expenses/export?${buildQuery().toString()}`, [buildQuery]);

  if (!canRead) {
    return (
      <div className="p-6">
        <EmptyState title="Access restricted" description="You do not have permission to view expenses." />
      </div>
    );
  }

  return (
    <div className="w-full max-w-full min-w-0 p-4 sm:p-6 space-y-5 overflow-x-hidden">
      <PageHeader
        title="Expenses"
        subtitle="Manage and track institutional expenses."
        action={
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canReport && (
              <a href={exportHref}>
                <Button variant="outline" size="sm" className="h-9 px-3 rounded-[6px] text-xs font-semibold">
                  Export CSV
                </Button>
              </a>
            )}
            {canWrite && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setExpenseImportError(null);
                    setExpenseImportResult(null);
                    setExpenseImportRows([]);
                    setExpenseImportFileName("");
                    setExpenseImportOpen(true);
                  }}
                  className="h-9 px-3 rounded-[6px] text-xs font-semibold"
                >
                  Import Excel
                </Button>
                <Button
                  size="sm"
                  onClick={openCreate}
                  className="h-9 px-3.5 rounded-[6px] text-xs font-semibold"
                >
                  Add Expense
                </Button>
              </>
            )}
          </div>
        }
      />

      {error && <ErrorState description={error} onRetry={load} />}

      {canReport && (
        <div
          role="tablist"
          aria-label="Expenses views"
          className="flex flex-wrap items-stretch gap-2 border-b border-[#E2E8F0]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeView === "expenses"}
            data-button-style="preserve"
            onClick={() => navigateToView("expenses")}
            className={`inline-flex h-10 items-center justify-center px-4 text-xs font-bold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeView === "expenses"
                ? "border-[#123B5A] text-[#123B5A]"
                : "border-transparent text-[#64748B] hover:text-[#1E293B]"
            }`}
          >
            Expense Records
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === "reports"}
            data-button-style="preserve"
            onClick={() => navigateToView("reports")}
            className={`inline-flex h-10 items-center justify-center px-4 text-xs font-bold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeView === "reports"
                ? "border-[#123B5A] text-[#123B5A]"
                : "border-transparent text-[#64748B] hover:text-[#1E293B]"
            }`}
          >
            Expense Reports
          </button>
        </div>
      )}

      {activeView === "reports" && reportLoading && (
        <LoadingState />
      )}

      {activeView === "reports" && report && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <StatCard label="Total Expenses" value={formatInr(report.summary.total)} tone="primary" className="rounded-[6px]" />
          <StatCard label="Pending Approval" value={formatInr(report.summary.pendingApproval)} tone="warning" className="rounded-[6px]" />
          <StatCard label="Approved Unpaid" value={formatInr(report.summary.approvedUnpaid)} tone="teal" className="rounded-[6px]" />
          <StatCard label="Paid" value={formatInr(report.summary.paid)} tone="success" className="rounded-[6px]" />
        </div>
      )}

      {activeView === "reports" && report && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 min-w-0">
          <ExpenseReportBars
            title="Monthly Totals"
            items={report.monthly.map((row) => ({ label: row.month, value: Number(row.total) }))}
          />
          <ExpenseReportBars
            title="By Category"
            items={report.byCategory.map((row) => ({ label: row.name, value: Number(row.total) }))}
          />
          <ExpenseReportBars
            title="By Vendor"
            items={report.byVendor.map((row) => ({ label: row.name, value: Number(row.total) }))}
          />
        </div>
      )}

      {activeView === "reports" && !reportLoading && (!report || report.summary.count === 0) && (
        <EmptyState
          title="No expense report data"
          description="No saved expense records are available for the selected filters."
        />
      )}

      {activeView === "expenses" && (
        <>
      <div className="bg-white rounded-[6px] border border-[#E2E8F0] shadow-xs p-4 space-y-3 min-w-0">
        {/* Row 1: Search, Expense Status, Payment Status, Category */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div className="min-w-0">
            <label htmlFor="exp-search" className="block text-[11px] font-semibold text-[#475569] mb-1">
              Search
            </label>
            <Input
              id="exp-search"
              placeholder="Search title / reference / notes"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="h-9 rounded-[6px] text-xs bg-[#F8FAFC]"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="exp-status" className="block text-[11px] font-semibold text-[#475569] mb-1">
              Expense Status
            </label>
            <NativeSelect
              id="exp-status"
              options={[{ value: "", label: "All statuses" }, ...["PENDING", "APPROVED", "REJECTED"].map((s) => ({ value: s, label: s }))]}
              value={status}
              onChange={(e) => { setStatus(e.target.value); setPage(1); }}
              className="h-9 rounded-[6px] text-xs bg-[#F8FAFC]"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="exp-payment-status" className="block text-[11px] font-semibold text-[#475569] mb-1">
              Payment Status
            </label>
            <NativeSelect
              id="exp-payment-status"
              options={[{ value: "", label: "All payment statuses" }, ...["UNPAID", "PAID"].map((s) => ({ value: s, label: s }))]}
              value={paymentStatus}
              onChange={(e) => { setPaymentStatus(e.target.value); setPage(1); }}
              className="h-9 rounded-[6px] text-xs bg-[#F8FAFC]"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="exp-category" className="block text-[11px] font-semibold text-[#475569] mb-1">
              Category
            </label>
            <NativeSelect
              id="exp-category"
              options={[{ value: "", label: "All categories" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
              value={categoryId}
              onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}
              className="h-9 rounded-[6px] text-xs bg-[#F8FAFC]"
            />
          </div>
        </div>

        {/* Row 2: Vendor, From Date, To Date, Sort By */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div className="min-w-0">
            <label htmlFor="exp-vendor" className="block text-[11px] font-semibold text-[#475569] mb-1">
              Vendor
            </label>
            <NativeSelect
              id="exp-vendor"
              options={[{ value: "", label: "All vendors" }, ...vendors.map((v) => ({ value: v.id, label: v.name }))]}
              value={vendorId}
              onChange={(e) => { setVendorId(e.target.value); setPage(1); }}
              className="h-9 rounded-[6px] text-xs bg-[#F8FAFC]"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="exp-date-from" className="block text-[11px] font-semibold text-[#475569] mb-1">
              From Date
            </label>
            <Input
              id="exp-date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
              className="h-9 rounded-[6px] text-xs bg-[#F8FAFC]"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="exp-date-to" className="block text-[11px] font-semibold text-[#475569] mb-1">
              To Date
            </label>
            <Input
              id="exp-date-to"
              type="date"
              value={dateTo}
              onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
              className="h-9 rounded-[6px] text-xs bg-[#F8FAFC]"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="exp-sort-by" className="block text-[11px] font-semibold text-[#475569] mb-1">
              Sort By
            </label>
            <NativeSelect
              id="exp-sort-by"
              options={[
                { value: "expenseDate", label: "Expense Date" },
                { value: "amount", label: "Amount" },
                { value: "title", label: "Title" },
                { value: "createdAt", label: "Created Date" },
              ]}
              value={sortBy}
              onChange={(e) => { setSortBy(e.target.value); setPage(1); }}
              className="h-9 rounded-[6px] text-xs bg-[#F8FAFC]"
            />
          </div>
        </div>

        {/* Row 3: Sort Direction, Clear Filters, Manage Categories, Manage Vendors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end pt-3 border-t border-[#F1F5F9]">
          <div className="min-w-0">
            <label htmlFor="exp-sort-dir" className="block text-[11px] font-semibold text-[#475569] mb-1">
              Sort Direction
            </label>
            <NativeSelect
              id="exp-sort-dir"
              options={[{ value: "desc", label: "Descending" }, { value: "asc", label: "Ascending" }]}
              value={sortDir}
              onChange={(e) => { setSortDir(e.target.value as "asc" | "desc"); setPage(1); }}
              className="h-9 rounded-[6px] text-xs bg-[#F8FAFC]"
            />
          </div>
          <div className="min-w-0 flex items-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetFilters}
              className="h-9 px-3.5 rounded-[6px] text-xs font-semibold w-full sm:w-auto"
            >
              Clear Filters
            </Button>
          </div>
          {canWrite && (
            <div className="min-w-0 sm:col-span-2 flex flex-wrap items-center sm:justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setManage("category")}
                className="h-9 px-3 rounded-[6px] text-xs font-semibold"
              >
                Manage Categories
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setManage("vendor")}
                className="h-9 px-3 rounded-[6px] text-xs font-semibold"
              >
                Manage Vendors
              </Button>
            </div>
          )}
        </div>
      </div>
      <div className="bg-white rounded-[6px] border border-[#E2E8F0] shadow-xs overflow-hidden min-w-0">
        {loading ? (
          <div className="p-6">
            <LoadingState />
          </div>
        ) : expenses.length === 0 ? (
          <EmptyState title="No expenses" description="No expenses match the current filters." />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-[#F8FAFC]">
                  <TableHead className="text-xs font-bold text-[#475569]">Vendor Name</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Reference Number</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569] text-right">Amount</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Expense Date</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Status</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569]">Payment</TableHead>
                  <TableHead className="text-xs font-bold text-[#475569] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenses.map((e) => (
                  <TableRow key={e.id} className={`hover:bg-[#F8FAFC] transition-colors ${e.isArchived ? "opacity-60" : ""}`}>
                    <TableCell className="text-xs font-semibold text-[#1E293B]">{e.vendor?.name || e.title}</TableCell>
                    <TableCell className="text-xs font-mono text-[#475569]">{e.referenceNumber || "—"}</TableCell>
                    <TableCell className="text-xs text-right font-mono tabular-nums font-semibold text-[#1E293B] whitespace-nowrap">
                      {formatInr(e.amount)}
                    </TableCell>
                    <TableCell className="text-xs text-[#475569] whitespace-nowrap">
                      {new Date(e.expenseDate).toLocaleDateString("en-IN")}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${STATUS_TONE[e.status]}`}>{e.status}</span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${PAY_TONE[e.paymentStatus]}`}>{e.paymentStatus}</span>
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                        <Button variant="ghost" size="sm" onClick={() => setDetail(e)} className="h-7 px-2 text-xs">
                          View
                        </Button>
                        {canWrite && !e.isArchived && (
                          <Button variant="ghost" size="sm" onClick={() => openEdit(e)} className="h-7 px-2 text-xs">
                            Edit
                          </Button>
                        )}
                        {canApprove && e.status === "PENDING" && !e.isArchived && (
                          <Button variant="outline" size="sm" onClick={() => action(e.id, "approve")} className="h-7 px-2 text-xs">
                            Approve
                          </Button>
                        )}
                        {canApprove && e.status === "PENDING" && !e.isArchived && (
                          <Button variant="danger" size="sm" onClick={() => action(e.id, "reject")} className="h-7 px-2 text-xs">
                            Reject
                          </Button>
                        )}
                        {canPay && e.status === "APPROVED" && e.paymentStatus === "UNPAID" && !e.isArchived && (
                          <Button size="sm" onClick={() => action(e.id, "mark-paid")} className="h-7 px-2 text-xs">
                            Mark Paid
                          </Button>
                        )}
                        {canArchive && !e.isArchived && (
                          <Button variant="ghost" size="sm" onClick={() => action(e.id, "", "DELETE")} className="h-7 px-2 text-xs">
                            Archive
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <div className="flex items-center justify-between px-4 py-3 border-t border-[#E2E8F0] text-sm">
          <span className="text-[#64748B]">
            Page {pagination.page} of {pagination.totalPages} · {pagination.total} records
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              Previous
            </Button>
            <Button variant="outline" size="sm" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        </div>
      </div>
        </>
      )}

      <Modal
        isOpen={expenseImportOpen}
        onClose={() => {
          if (expenseImportLoading) return;
          setExpenseImportOpen(false);
          setExpenseImportRows([]);
          setExpenseImportResult(null);
          setExpenseImportError(null);
          setExpenseImportFileName("");
        }}
        title="Import Expenses from Excel"
        maxWidth="2xl"
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => {
                setExpenseImportOpen(false);
                setExpenseImportRows([]);
                setExpenseImportResult(null);
                setExpenseImportError(null);
                setExpenseImportFileName("");
              }}
              disabled={expenseImportLoading}
            >
              Close
            </Button>
            {expenseImportRows.length > 0 && !expenseImportResult && (
              <Button
                isLoading={expenseImportLoading}
                disabled={!expenseImportRows.some((row) => row.status === "VALID")}
                onClick={importExpenseWorkbook}
              >
                Import Valid Expenses
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <div className="text-xs text-[#475569] space-y-1">
              <p>
                Upload an <strong>.xlsx</strong> or <strong>.xls</strong> workbook containing an{" "}
                <strong>Expenses</strong> worksheet (or a single worksheet such as <code>Sheet1</code>).
              </p>
              <p>
                Required columns: <strong>Vendor Name</strong>, <strong>Amount</strong>,{" "}
                <strong>Expense Date</strong>. Optional: <strong>Title</strong>, <strong>Category</strong>,{" "}
                <strong>Payment Mode</strong>, <strong>Reference</strong>, <strong>Notes</strong>.
              </p>
            </div>
            <a
              href="/api/admin/expenses/import?template=1"
              download="expenses-import-template.xlsx"
              className="shrink-0"
            >
              <Button type="button" variant="outline" size="sm" className="h-8 px-3 text-xs font-semibold">
                Download Template (.xlsx)
              </Button>
            </a>
          </div>
          {expenseImportError && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              {expenseImportError}
            </div>
          )}
          <input
            type="file"
            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            disabled={expenseImportLoading}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void previewExpenseWorkbook(file);
              event.target.value = "";
            }}
            className="block w-full text-sm"
          />
          {expenseImportLoading && <LoadingState />}
          {expenseImportFileName && expenseImportRows.length > 0 && (
            <div className="space-y-3">
              <p className="text-xs font-semibold text-[#475569]">
                Preview: {expenseImportFileName} · Valid {expenseImportRows.filter((row) => row.status === "VALID").length} ·
                Duplicates {expenseImportRows.filter((row) => row.status === "DUPLICATE").length} ·
                Invalid {expenseImportRows.filter((row) => row.status === "INVALID").length}
              </p>
              <div className="max-h-72 overflow-auto border rounded-lg">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Excel Row</TableHead>
                      <TableHead>Vendor Name</TableHead>
                      <TableHead>Title</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Mode</TableHead>
                      <TableHead>Reference</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {expenseImportRows.map((row) => (
                      <TableRow key={row.sourceRow}>
                        <TableCell>{row.sourceRow}</TableCell>
                        <TableCell>{row.vendorName || "—"}</TableCell>
                        <TableCell>{row.title || "—"}</TableCell>
                        <TableCell>{row.categoryName || "—"}</TableCell>
                        <TableCell>{row.paymentMode || "UNKNOWN"}</TableCell>
                        <TableCell>{row.referenceNumber || "—"}</TableCell>
                        <TableCell>{row.amount ? `INR ${Number(row.amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}` : "—"}</TableCell>
                        <TableCell>{row.expenseDate || "—"}</TableCell>
                        <TableCell>
                          <span className="block font-semibold">{row.status}</span>
                          {row.reason && <span className="text-xs text-[#64748B]">{row.reason}</span>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
          {expenseImportResult && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 space-y-1">
              <p>
                Imported: {expenseImportResult.imported} · Skipped duplicates/invalid: {expenseImportResult.skipped} · Failed:{" "}
                {expenseImportResult.failed}
              </p>
              {Array.isArray(expenseImportResult.failures) && expenseImportResult.failures.length > 0 && (
                <ul className="list-disc pl-5 text-xs text-red-800">
                  {expenseImportResult.failures.slice(0, 5).map((f, idx) => (
                    <li key={idx}>Row {f.sourceRow}: {f.reason}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </Modal>

      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? "Edit Expense" : "New Expense"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button isLoading={saving} onClick={saveExpense}>
              Save
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="sm:col-span-2 text-sm">
            Title
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="text-sm">
            Amount
            <Input type="number" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          </label>
          <label className="text-sm">
            Currency
            <Input value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} />
          </label>
          <label className="text-sm">
            Expense Date
            <Input type="date" value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} />
          </label>
          <label className="text-sm">
            Payment Mode
            <NativeSelect
              options={["UNKNOWN", "CASH", "UPI", "CARD", "NET_BANKING", "CHEQUE"].map((m) => ({ value: m, label: m }))}
              value={form.paymentMode}
              onChange={(e) => setForm({ ...form, paymentMode: e.target.value })}
            />
          </label>
          <label className="text-sm">
            Category
            <NativeSelect
              options={[{ value: "", label: "—" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
              value={form.categoryId}
              onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
            />
          </label>
          <label className="text-sm">
            Vendor
            <NativeSelect
              options={[{ value: "", label: "—" }, ...vendors.map((v) => ({ value: v.id, label: v.name }))]}
              value={form.vendorId}
              onChange={(e) => setForm({ ...form, vendorId: e.target.value })}
            />
          </label>
          <label className="text-sm">
            Reference Number
            <Input value={form.referenceNumber} onChange={(e) => setForm({ ...form, referenceNumber: e.target.value })} />
          </label>
          <label className="sm:col-span-2 text-sm">
            Notes
            <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
        </div>
      </Modal>

      <Modal isOpen={!!detail} onClose={() => setDetail(null)} title="Expense Details" maxWidth="xl">
        {detail && (
          <div className="space-y-2 text-sm">
            <div className="font-semibold text-lg">{detail.title}</div>
            <div>
              Amount: {detail.currency} {Number(detail.amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
            </div>
            <div>Date: {detail.expenseDate.slice(0, 10)}</div>
            <div>Status: {detail.status}</div>
            <div>Payment: {detail.paymentStatus}</div>
            <div>Mode: {detail.paymentMode}</div>
            <div>Category: {detail.category?.name || "—"}</div>
            <div>Vendor: {detail.vendor?.name || "—"}</div>
            {detail.referenceNumber && <div>Reference: {detail.referenceNumber}</div>}
            {detail.notes && <div>Notes: {detail.notes}</div>}
            <div className="text-xs text-[#64748B]">Created: {new Date(detail.createdAt).toLocaleString()}</div>
            {detail.isArchived && <div className="text-xs text-rose-600">Archived</div>}
          </div>
        )}
      </Modal>

      <Modal
        isOpen={!!manage}
        onClose={() => setManage(null)}
        title={manage === "category" ? "Manage Categories" : "Manage Vendors"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setManage(null)}>
              Close
            </Button>
            <Button isLoading={saving} onClick={addMaster} disabled={!manageName}>
              Add
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex gap-2">
            <Input placeholder="Name" value={manageName} onChange={(e) => setManageName(e.target.value)} />
            {manage === "category" && (
              <Input placeholder="Code" value={manageCode} onChange={(e) => setManageCode(e.target.value)} />
            )}
          </div>
          <div className="max-h-64 overflow-y-auto divide-y divide-[#E2E8F0]">
            {(manage === "category" ? categories : vendors).map((m: any) => (
              <div key={m.id} className="py-1.5 text-sm flex justify-between">
                <span>{m.name}{m.code ? ` (${m.code})` : ""}</span>
                <span className="text-xs text-[#64748B]">{m.isActive ? "Active" : "Inactive"}</span>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
async function adminFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(input, { ...init, credentials: init?.credentials ?? "include" });
}
