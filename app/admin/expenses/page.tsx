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
  TableEmpty,
} from "@/components/ui/table";
import { useAdminRole, useAdminPermissions } from "@/components/layout/AdminLayout";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";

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

export default function ExpensesPage() {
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

  const [manage, setManage] = useState<"category" | "vendor" | null>(null);
  const [manageName, setManageName] = useState("");
  const [manageCode, setManageCode] = useState("");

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
    return sp;
  }, [search, status, paymentStatus, categoryId, vendorId, dateFrom, dateTo, page]);

  const load = useCallback(async () => {
    if (!canRead) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [listRes, catRes, venRes, repRes] = await Promise.all([
        fetch(`/api/admin/expenses?${buildQuery().toString()}`),
        fetch("/api/admin/expenses/categories"),
        fetch("/api/admin/expenses/vendors"),
        canReport ? fetch(`/api/admin/reports/expenses?dateFrom=${dateFrom}&dateTo=${dateTo}`) : Promise.resolve(null),
      ]);
      const listJson = await listRes.json();
      if (!listRes.ok) throw new Error(listJson.error || "Failed to load expenses.");
      setExpenses(listJson.data || []);
      setPagination(listJson.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 });
      if (catRes.ok) setCategories((await catRes.json()).data || []);
      if (venRes.ok) setVendors((await venRes.json()).data || []);
      if (repRes && repRes.ok) setReport((await repRes.json()).data || null);
    } catch (e: any) {
      setError(e.message || "Failed to load expenses.");
    } finally {
      setLoading(false);
    }
  }, [buildQuery, canRead, canReport, dateFrom, dateTo]);

  useEffect(() => {
    load();
  }, [load]);

  const resetFilters = () => {
    setSearch("");
    setStatus("");
    setPaymentStatus("");
    setCategoryId("");
    setVendorId("");
    setDateFrom("");
    setDateTo("");
    setPage(1);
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
      const res = await fetch(url, {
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
      const res = await fetch(`/api/admin/expenses/${id}/${path}`, { method });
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
      const res = await fetch(`/api/admin/expenses/${isCat ? "categories" : "vendors"}`, {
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

  const exportHref = useMemo(() => `/api/admin/expenses/export?${buildQuery().toString()}`, [buildQuery]);

  if (!canRead) {
    return (
      <div className="p-6">
        <EmptyState title="Access restricted" description="You do not have permission to view expenses." />
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 space-y-6">
      <PageHeader
        title="Expense Management"
        subtitle="Track, approve and settle institutional expenses."
        action={
          <div className="flex flex-wrap gap-2">
            {canReport && (
              <a href={exportHref}>
                <Button variant="outline" size="sm">
                  Export CSV
                </Button>
              </a>
            )}
            {canWrite && (
              <Button size="sm" onClick={openCreate}>
                New Expense
              </Button>
            )}
          </div>
        }
      />

      {error && <ErrorState description={error} onRetry={load} />}

      {report && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <StatCard label="Total Expenses" value={`₹${report.summary.total}`} tone="primary" />
          <StatCard label="Pending Approval" value={`₹${report.summary.pendingApproval}`} tone="warning" />
          <StatCard label="Approved Unpaid" value={`₹${report.summary.approvedUnpaid}`} tone="teal" />
          <StatCard label="Paid" value={`₹${report.summary.paid}`} tone="success" />
        </div>
      )}

      <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <Input placeholder="Search title / reference / notes" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
          <NativeSelect
            options={[{ value: "", label: "All statuses" }, ...["PENDING", "APPROVED", "REJECTED"].map((s) => ({ value: s, label: s }))]}
            value={status}
            onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          />
          <NativeSelect
            options={[{ value: "", label: "All payment statuses" }, ...["UNPAID", "PAID"].map((s) => ({ value: s, label: s }))]}
            value={paymentStatus}
            onChange={(e) => { setPaymentStatus(e.target.value); setPage(1); }}
          />
          <NativeSelect
            options={[{ value: "", label: "All categories" }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
            value={categoryId}
            onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}
          />
          <NativeSelect
            options={[{ value: "", label: "All vendors" }, ...vendors.map((v) => ({ value: v.id, label: v.name }))]}
            value={vendorId}
            onChange={(e) => { setVendorId(e.target.value); setPage(1); }}
          />
          <Input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} />
          <Input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} />
          <Button variant="ghost" size="sm" onClick={resetFilters}>
            Clear
          </Button>
        </div>
        <div className="flex justify-end gap-2">
          {canWrite && (
            <>
              <Button variant="outline" size="sm" onClick={() => setManage("category")}>
                Manage Categories
              </Button>
              <Button variant="outline" size="sm" onClick={() => setManage("vendor")}>
                Manage Vendors
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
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
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Vendor</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Payment</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenses.map((e) => (
                  <TableRow key={e.id} className={e.isArchived ? "opacity-60" : ""}>
                    <TableCell className="font-medium">{e.title}</TableCell>
                    <TableCell>
                      {e.currency} {Number(e.amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </TableCell>
                    <TableCell>{e.category?.name || "—"}</TableCell>
                    <TableCell>{e.vendor?.name || "—"}</TableCell>
                    <TableCell>{e.expenseDate.slice(0, 10)}</TableCell>
                    <TableCell>
                      <span className={`px-2 py-0.5 rounded text-xs font-semibold ${STATUS_TONE[e.status]}`}>{e.status}</span>
                    </TableCell>
                    <TableCell>
                      <span className={`px-2 py-0.5 rounded text-xs font-semibold ${PAY_TONE[e.paymentStatus]}`}>{e.paymentStatus}</span>
                    </TableCell>
                    <TableCell className="text-right space-x-1">
                      <Button variant="ghost" size="sm" onClick={() => setDetail(e)}>
                        View
                      </Button>
                      {canWrite && !e.isArchived && (
                        <Button variant="ghost" size="sm" onClick={() => openEdit(e)}>
                          Edit
                        </Button>
                      )}
                      {canApprove && e.status === "PENDING" && !e.isArchived && (
                        <Button variant="outline" size="sm" onClick={() => action(e.id, "approve")}>
                          Approve
                        </Button>
                      )}
                      {canApprove && e.status === "PENDING" && !e.isArchived && (
                        <Button variant="danger" size="sm" onClick={() => action(e.id, "reject")}>
                          Reject
                        </Button>
                      )}
                      {canPay && e.status === "APPROVED" && e.paymentStatus === "UNPAID" && !e.isArchived && (
                        <Button size="sm" onClick={() => action(e.id, "mark-paid")}>
                          Mark Paid
                        </Button>
                      )}
                      {canArchive && !e.isArchived && (
                        <Button variant="ghost" size="sm" onClick={() => action(e.id, "", "DELETE")}>
                          Archive
                        </Button>
                      )}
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