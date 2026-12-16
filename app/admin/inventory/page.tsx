"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  ClipboardList,
  Package,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Truck,
  Wrench,
  XCircle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Modal } from "@/components/shared/Modal";
import { useAdminPermissions, useAdminRole } from "@/components/layout/AdminLayout";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { ALL_DIVISIONS_ID, useDivision } from "@/lib/division-store";

type InventoryTab = "stock" | "suppliers" | "procurement" | "assets";

export default function AdminInventoryPage() {
  const role = useAdminRole();
  const permissions = useAdminPermissions();
  const canWrite = hasPermission(permissions, PERMISSIONS.INVENTORY_WRITE, role);
  const { activeDivisionId } = useDivision();
  const divisionParam =
    activeDivisionId && activeDivisionId !== ALL_DIVISIONS_ID ? activeDivisionId : "";

  const [tab, setTab] = useState<InventoryTab>("stock");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [overview, setOverview] = useState<any>(null);
  const [categories, setCategories] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [purchaseRequests, setPurchaseRequests] = useState<any[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<any[]>([]);
  const [assets, setAssets] = useState<any[]>([]);
  const [maintenanceLogs, setMaintenanceLogs] = useState<any[]>([]);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [lowStockOnly, setLowStockOnly] = useState(false);

  // Modals
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catForm, setCatForm] = useState({ name: "", code: "", description: "" });

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [itemForm, setItemForm] = useState({
    name: "",
    sku: "",
    unit: "PCS",
    categoryId: "",
    preferredSupplierId: "",
    currentStock: "0",
    minStockLevel: "5",
    reorderQuantity: "10",
    unitCost: "0",
    location: "Central Store",
  });

  const [movementModalOpen, setMovementModalOpen] = useState(false);
  const [movementForm, setMovementForm] = useState({
    itemId: "",
    movementType: "INWARD" as "INWARD" | "ISSUE" | "RETURN" | "ADJUSTMENT" | "TRANSFER",
    quantity: "1",
    unitCost: "",
    fromLocation: "",
    toLocation: "",
    issuedToName: "",
    issuedToDepartment: "",
    referenceNumber: "",
    notes: "",
  });

  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [supplierForm, setSupplierForm] = useState({
    name: "",
    code: "",
    contactPerson: "",
    phone: "",
    email: "",
    gstNumber: "",
    address: "",
  });

  const [prModalOpen, setPrModalOpen] = useState(false);
  const [prForm, setPrForm] = useState({
    title: "",
    department: "",
    requestedByName: "Inventory Store",
    neededByDate: "",
    itemId: "",
    itemName: "",
    quantity: "10",
    estimatedUnitCost: "0",
    notes: "",
  });

  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poForm, setPoForm] = useState({
    supplierId: "",
    purchaseRequestId: "",
    expectedDate: "",
    itemId: "",
    itemName: "",
    quantityOrdered: "10",
    unitCost: "0",
    notes: "",
  });

  const [grnModalPo, setGrnModalPo] = useState<any | null>(null);
  const [grnForm, setGrnForm] = useState({
    receivedByName: "Store Officer",
    invoiceNumber: "",
    notes: "",
    quantities: {} as Record<string, string>,
  });

  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [assetForm, setAssetForm] = useState({
    name: "",
    assetTag: "",
    categoryId: "",
    supplierId: "",
    serialNumber: "",
    modelNumber: "",
    location: "",
    assignedToName: "",
    assignedDepartment: "",
    purchaseDate: "",
    purchaseCost: "",
    warrantyExpiry: "",
    condition: "GOOD",
  });

  const [assetMaintModalOpen, setAssetMaintModalOpen] = useState(false);
  const [assetMaintForm, setAssetMaintForm] = useState({
    assetId: "",
    maintenanceType: "REPAIR",
    vendorName: "",
    cost: "0",
    summary: "",
    nextDueDate: "",
    status: "SCHEDULED",
  });

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const q = divisionParam ? `?divisionId=${encodeURIComponent(divisionParam)}` : "";
      const [invRes, procRes, assetRes] = await Promise.all([
        fetch(`/api/admin/inventory${q}`, { cache: "no-store" }).then((r) => r.json()),
        fetch(`/api/admin/inventory/procurement${q}`, { cache: "no-store" }).then((r) => r.json()),
        fetch(`/api/admin/inventory/assets${q}`, { cache: "no-store" }).then((r) => r.json()),
      ]);

      if (!invRes.success) throw new Error(invRes.error || "Failed to load inventory.");
      const inv = invRes.data || {};
      setOverview(inv.overview || null);
      setCategories(Array.isArray(inv.categories) ? inv.categories : []);
      setSuppliers(Array.isArray(inv.suppliers) ? inv.suppliers : []);
      setItems(Array.isArray(inv.items) ? inv.items : []);
      setMovements(Array.isArray(inv.movements) ? inv.movements : []);

      if (procRes.success && procRes.data) {
        setPurchaseRequests(procRes.data.requests || []);
        setPurchaseOrders(procRes.data.orders || []);
      }
      if (assetRes.success && assetRes.data) {
        setAssets(assetRes.data.assets || []);
        setMaintenanceLogs(assetRes.data.maintenanceLogs || []);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to load inventory module.");
    } finally {
      setLoading(false);
    }
  }, [divisionParam]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredItems = useMemo(() => {
    return items.filter((it) => {
      if (categoryFilter !== "ALL" && it.categoryId !== categoryFilter) return false;
      if (lowStockOnly && !it.isLowStock) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          it.name.toLowerCase().includes(q) ||
          it.sku.toLowerCase().includes(q) ||
          (it.location || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, categoryFilter, lowStockOnly, search]);

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "CREATE_CATEGORY", ...catForm }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error);
      toast.success(json.message);
      setCatModalOpen(false);
      setCatForm({ name: "", code: "", description: "" });
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create category.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...itemForm,
          categoryId: itemForm.categoryId || null,
          preferredSupplierId: itemForm.preferredSupplierId || null,
          divisionId: divisionParam || null,
          currentStock: Number(itemForm.currentStock || 0),
          minStockLevel: Number(itemForm.minStockLevel || 5),
          reorderQuantity: Number(itemForm.reorderQuantity || 10),
          unitCost: Number(itemForm.unitCost || 0),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error);
      toast.success(json.message);
      setItemModalOpen(false);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create item.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "STOCK_MOVEMENT",
          ...movementForm,
          quantity: Number(movementForm.quantity),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error);
      toast.success(json.message);
      setMovementModalOpen(false);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to record movement.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "CREATE_SUPPLIER", ...supplierForm }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error);
      toast.success(json.message);
      setSupplierModalOpen(false);
      setSupplierForm({ name: "", code: "", contactPerson: "", phone: "", email: "", gstNumber: "", address: "" });
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to add supplier.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreatePr = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const selectedItem = items.find((i) => i.id === prForm.itemId);
      const res = await fetch("/api/admin/inventory/procurement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: prForm.title,
          department: prForm.department,
          requestedByName: prForm.requestedByName,
          neededByDate: prForm.neededByDate || undefined,
          divisionId: divisionParam || null,
          notes: prForm.notes,
          items: [
            {
              itemId: prForm.itemId || undefined,
              itemName: selectedItem?.name || prForm.itemName,
              quantity: Number(prForm.quantity || 1),
              estimatedUnitCost: Number(prForm.estimatedUnitCost || selectedItem?.unitCost || 0),
            },
          ],
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error);
      toast.success(json.message);
      setPrModalOpen(false);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create purchase request.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewPr = async (id: string, decision: "APPROVED" | "REJECTED") => {
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/inventory/procurement", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "REVIEW_PR", id, decision }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error);
      toast.success(json.message);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to review PR.");
    } finally {
      setSubmitting(false);
    }
  };

  const openPoFromPr = (pr: any) => {
    const first = pr.items?.[0] || {};
    setPoForm({
      supplierId: suppliers[0]?.id || "",
      purchaseRequestId: pr.id,
      expectedDate: "",
      itemId: first.itemId || "",
      itemName: first.itemName || pr.title,
      quantityOrdered: String(first.quantity || 1),
      unitCost: String(first.estimatedUnitCost || 0),
      notes: `From ${pr.requestNumber}`,
    });
    setPoModalOpen(true);
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const selectedItem = items.find((i) => i.id === poForm.itemId);
      const res = await fetch("/api/admin/inventory/procurement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "CREATE_PO",
          supplierId: poForm.supplierId,
          purchaseRequestId: poForm.purchaseRequestId || undefined,
          expectedDate: poForm.expectedDate || undefined,
          divisionId: divisionParam || null,
          notes: poForm.notes,
          items: [
            {
              itemId: poForm.itemId || undefined,
              itemName: selectedItem?.name || poForm.itemName,
              quantityOrdered: Number(poForm.quantityOrdered || 1),
              unitCost: Number(poForm.unitCost || 0),
            },
          ],
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error);
      toast.success(json.message);
      setPoModalOpen(false);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create PO.");
    } finally {
      setSubmitting(false);
    }
  };

  const openGrnModal = (po: any) => {
    const qMap: Record<string, string> = {};
    for (const it of po.items || []) {
      const remaining = Math.max(0, Number(it.quantityOrdered) - Number(it.quantityReceived));
      qMap[it.id] = String(remaining);
    }
    setGrnForm({
      receivedByName: "Store Officer",
      invoiceNumber: "",
      notes: "",
      quantities: qMap,
    });
    setGrnModalPo(po);
  };

  const handleReceiveGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grnModalPo) return;
    try {
      setSubmitting(true);
      const lines = (grnModalPo.items || []).map((it: any) => ({
        poItemId: it.id,
        quantityReceived: Number(grnForm.quantities[it.id] || 0),
      }));
      const res = await fetch("/api/admin/inventory/procurement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "RECEIVE_GRN",
          purchaseOrderId: grnModalPo.id,
          receivedByName: grnForm.receivedByName,
          invoiceNumber: grnForm.invoiceNumber,
          notes: grnForm.notes,
          items: lines,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error);
      toast.success(json.message);
      setGrnModalPo(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to record GRN.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/inventory/assets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...assetForm,
          categoryId: assetForm.categoryId || null,
          supplierId: assetForm.supplierId || null,
          divisionId: divisionParam || null,
          purchaseCost: assetForm.purchaseCost ? Number(assetForm.purchaseCost) : null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error);
      toast.success(json.message);
      setAssetModalOpen(false);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to register asset.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogAssetMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await fetch("/api/admin/inventory/assets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "LOG_MAINTENANCE",
          ...assetMaintForm,
          cost: Number(assetMaintForm.cost || 0),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error);
      toast.success(json.message);
      setAssetMaintModalOpen(false);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to log maintenance.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateAssetMaintStatus = async (id: string, status: "COMPLETED" | "IN_PROGRESS") => {
    try {
      const res = await fetch("/api/admin/inventory/assets", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "UPDATE_MAINTENANCE_STATUS", id, status }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error);
      toast.success(json.message);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update maintenance status.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#123B5A] flex items-center gap-2">
            <Package className="w-6 h-6 text-[#F5A000]" />
            Inventory, Procurement &amp; Fixed Assets
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Stock ledger, low-stock alerts, suppliers, PR/PO/GRN procurement workflow, and asset maintenance.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {canWrite && (
            <>
              <Button variant="outline" size="sm" onClick={() => setCatModalOpen(true)}>
                + Category
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setMovementForm({
                    itemId: items[0]?.id || "",
                    movementType: "INWARD",
                    quantity: "1",
                    unitCost: "",
                    fromLocation: "",
                    toLocation: "",
                    issuedToName: "",
                    issuedToDepartment: "",
                    referenceNumber: "",
                    notes: "",
                  });
                  setMovementModalOpen(true);
                }}
              >
                <ArrowLeftRight className="w-4 h-4 mr-1.5" />
                Stock Movement
              </Button>
              <Button size="sm" onClick={() => setItemModalOpen(true)} className="bg-[#123B5A] hover:bg-[#0D2B42]">
                <Plus className="w-4 h-4 mr-1.5" />
                Add Item
              </Button>
            </>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Card className="border-slate-200">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Catalog SKUs</p>
            <p className="text-xl font-bold text-[#123B5A] mt-0.5">{overview?.totalSkus ?? items.length}</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Low Stock Alerts</p>
            <p className={`text-xl font-bold mt-0.5 ${(overview?.lowStockCount ?? 0) > 0 ? "text-rose-600" : "text-emerald-600"}`}>
              {overview?.lowStockCount ?? 0}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Stock Value</p>
            <p className="text-xl font-bold text-[#123B5A] mt-0.5">
              ₹{Number(overview?.totalStockValue || 0).toLocaleString("en-IN")}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">PR / Open POs</p>
            <p className="text-xl font-bold text-amber-600 mt-0.5">
              {overview?.pendingPurchaseRequests ?? 0} / {overview?.openPurchaseOrders ?? 0}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-3.5">
            <p className="text-[11px] font-semibold text-slate-500 uppercase">Fixed Assets (Maint.)</p>
            <p className="text-xl font-bold text-[#123B5A] mt-0.5">
              {overview?.activeFixedAssets ?? assets.length}{" "}
              <span className="text-xs font-normal text-slate-500">
                ({overview?.openAssetMaintenance ?? 0} open)
              </span>
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Low-stock alert banner */}
      {overview?.lowStockCount > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>{overview.lowStockCount} item(s)</strong> are at or below minimum stock threshold:{" "}
              {(overview.lowStockItems || [])
                .slice(0, 4)
                .map((i: any) => `${i.name} (${i.currentStock}/${i.minStockLevel})`)
                .join(", ")}
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setTab("stock");
              setLowStockOnly(true);
            }}
          >
            View Low Stock
          </Button>
        </div>
      )}

      {/* Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1.5 border border-slate-200">
        {[
          { id: "stock" as const, label: `Stock & Ledger (${items.length})`, icon: Package },
          { id: "suppliers" as const, label: `Suppliers (${suppliers.length})`, icon: Truck },
          { id: "procurement" as const, label: `Procurement PR/PO/GRN (${purchaseOrders.length})`, icon: ShoppingCart },
          { id: "assets" as const, label: `Fixed Assets & Maint. (${assets.length})`, icon: Building2 },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                active
                  ? "bg-[#123B5A] text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/80"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
          {error}
        </div>
      )}

      {/* TAB 1: STOCK & LEDGER */}
      {tab === "stock" && (
        <div className="space-y-6">
          <Card className="border-slate-200">
            <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <CardTitle className="text-base">Stock Items ({filteredItems.length})</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-60">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search SKU, item, location..."
                    className="pl-9 h-9 text-xs"
                  />
                </div>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="h-9 rounded-md border border-slate-200 bg-white px-2.5 text-xs"
                >
                  <option value="ALL">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer px-2">
                  <input
                    type="checkbox"
                    checked={lowStockOnly}
                    onChange={(e) => setLowStockOnly(e.target.checked)}
                  />
                  Low stock only
                </label>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>SKU &amp; Item</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Location</TableHead>
                      <TableHead className="text-right">Stock / Min</TableHead>
                      <TableHead className="text-right">Unit Cost</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredItems.length === 0 ? (
                      <TableEmpty colSpan={6} message="No inventory items found." />
                    ) : (
                      filteredItems.map((it) => (
                        <TableRow key={it.id}>
                          <TableCell className="text-xs">
                            <p className="font-semibold text-slate-900">{it.name}</p>
                            <p className="text-[11px] font-mono text-slate-500">{it.sku}</p>
                          </TableCell>
                          <TableCell className="text-xs">{it.category?.name || "Uncategorized"}</TableCell>
                          <TableCell className="text-xs text-slate-600">{it.location || "Central Store"}</TableCell>
                          <TableCell className="text-right text-xs">
                            <Badge variant={it.isLowStock ? "destructive" : "success"}>
                              {it.currentStock} {it.unit} (min {it.minStockLevel})
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right text-xs">
                            ₹{Number(it.unitCost || 0).toFixed(2)}
                          </TableCell>
                          <TableCell className="text-right">
                            {canWrite && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setMovementForm({
                                    itemId: it.id,
                                    movementType: "ISSUE",
                                    quantity: "1",
                                    unitCost: String(it.unitCost || ""),
                                    fromLocation: it.location || "",
                                    toLocation: "",
                                    issuedToName: "",
                                    issuedToDepartment: "",
                                    referenceNumber: "",
                                    notes: "",
                                  });
                                  setMovementModalOpen(true);
                                }}
                              >
                                Move / Issue
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-base">Stock Ledger History ({movements.length})</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Item</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Balance</TableHead>
                      <TableHead>Location / Recipient</TableHead>
                      <TableHead>Ref / Notes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {movements.length === 0 ? (
                      <TableEmpty colSpan={7} message="No stock ledger entries yet." />
                    ) : (
                      movements.slice(0, 50).map((m) => (
                        <TableRow key={m.id}>
                          <TableCell className="text-xs text-slate-500">
                            {new Date(m.createdAt).toLocaleDateString("en-IN")}
                          </TableCell>
                          <TableCell className="text-xs font-medium">
                            {m.item?.name} <span className="font-mono text-[10px] text-slate-400">({m.item?.sku})</span>
                          </TableCell>
                          <TableCell>
                            <Badge variant={m.movementType === "ISSUE" ? "warning" : m.movementType === "INWARD" || m.movementType === "RETURN" ? "success" : "info"}>
                              {m.movementType}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right text-xs font-semibold">{m.quantity}</TableCell>
                          <TableCell className="text-right text-xs">{m.balanceAfter}</TableCell>
                          <TableCell className="text-xs text-slate-600">
                            {m.movementType === "TRANSFER"
                              ? `${m.fromLocation || "—"} → ${m.toLocation || "—"}`
                              : m.issuedToName || m.toLocation || m.fromLocation || "—"}
                          </TableCell>
                          <TableCell className="text-xs text-slate-500">
                            {m.referenceNumber || m.notes || "—"}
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
      )}

      {/* TAB 2: SUPPLIERS */}
      {tab === "suppliers" && (
        <Card className="border-slate-200">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Approved Suppliers ({suppliers.length})</CardTitle>
            {canWrite && (
              <Button size="sm" onClick={() => setSupplierModalOpen(true)}>
                <Plus className="w-4 h-4 mr-1" />
                Add Supplier
              </Button>
            )}
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Supplier</TableHead>
                    <TableHead>Contact Person</TableHead>
                    <TableHead>Phone / Email</TableHead>
                    <TableHead>GST / Tax ID</TableHead>
                    <TableHead>Address</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {suppliers.length === 0 ? (
                    <TableEmpty colSpan={5} message="No suppliers registered yet." />
                  ) : (
                    suppliers.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="text-xs font-semibold">
                          {s.name}
                          {s.code && <span className="ml-1 font-mono text-[10px] text-slate-400">({s.code})</span>}
                        </TableCell>
                        <TableCell className="text-xs">{s.contactPerson || "—"}</TableCell>
                        <TableCell className="text-xs">
                          <div>{s.phone || "—"}</div>
                          <div className="text-[11px] text-slate-500">{s.email || ""}</div>
                        </TableCell>
                        <TableCell className="text-xs font-mono">{s.gstNumber || "—"}</TableCell>
                        <TableCell className="text-xs text-slate-600">{s.address || "—"}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* TAB 3: PROCUREMENT (PR -> PO -> GRN) */}
      {tab === "procurement" && (
        <div className="space-y-6">
          <Card className="border-slate-200">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <ClipboardList className="w-4 h-4" />
                Purchase Requests ({purchaseRequests.length})
              </CardTitle>
              {canWrite && (
                <Button size="sm" variant="outline" onClick={() => setPrModalOpen(true)}>
                  + New Purchase Request
                </Button>
              )}
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>PR #</TableHead>
                      <TableHead>Title &amp; Dept</TableHead>
                      <TableHead>Requested By</TableHead>
                      <TableHead className="text-right">Est. Total</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {purchaseRequests.length === 0 ? (
                      <TableEmpty colSpan={6} message="No purchase requests yet." />
                    ) : (
                      purchaseRequests.map((pr) => (
                        <TableRow key={pr.id}>
                          <TableCell className="text-xs font-mono font-semibold">{pr.requestNumber}</TableCell>
                          <TableCell className="text-xs">
                            <p className="font-medium">{pr.title}</p>
                            <p className="text-[11px] text-slate-500">{pr.department || "General"}</p>
                          </TableCell>
                          <TableCell className="text-xs">{pr.requestedByName}</TableCell>
                          <TableCell className="text-right text-xs font-semibold">
                            ₹{Number(pr.estimatedTotal || 0).toFixed(2)}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                pr.status === "APPROVED" || pr.status === "CONVERTED_TO_PO"
                                  ? "success"
                                  : pr.status === "REJECTED"
                                    ? "destructive"
                                    : "warning"
                              }
                            >
                              {pr.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            {canWrite && (
                              <div className="inline-flex gap-1.5">
                                {pr.status === "PENDING" && (
                                  <>
                                    <Button size="sm" variant="outline" onClick={() => void handleReviewPr(pr.id, "APPROVED")}>
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                    </Button>
                                    <Button size="sm" variant="ghost" onClick={() => void handleReviewPr(pr.id, "REJECTED")}>
                                      <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                    </Button>
                                  </>
                                )}
                                {pr.status === "APPROVED" && (
                                  <Button size="sm" variant="outline" onClick={() => openPoFromPr(pr)}>
                                    Convert to PO
                                  </Button>
                                )}
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <PackageCheck className="w-4 h-4" />
                Purchase Orders &amp; Goods Receipt (GRN) ({purchaseOrders.length})
              </CardTitle>
              {canWrite && (
                <Button
                  size="sm"
                  onClick={() => {
                    setPoForm({
                      supplierId: suppliers[0]?.id || "",
                      purchaseRequestId: "",
                      expectedDate: "",
                      itemId: items[0]?.id || "",
                      itemName: "",
                      quantityOrdered: "10",
                      unitCost: String(items[0]?.unitCost || 0),
                      notes: "",
                    });
                    setPoModalOpen(true);
                  }}
                >
                  + Create Purchase Order
                </Button>
              )}
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>PO #</TableHead>
                      <TableHead>Supplier</TableHead>
                      <TableHead>Line Items</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">GRN Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {purchaseOrders.length === 0 ? (
                      <TableEmpty colSpan={6} message="No purchase orders created yet." />
                    ) : (
                      purchaseOrders.map((po) => (
                        <TableRow key={po.id}>
                          <TableCell className="text-xs font-mono font-semibold">{po.poNumber}</TableCell>
                          <TableCell className="text-xs">{po.supplier?.name || "Supplier"}</TableCell>
                          <TableCell className="text-xs text-slate-600">
                            {(po.items || [])
                              .map((it: any) => `${it.itemName} (${it.quantityReceived}/${it.quantityOrdered})`)
                              .join(", ")}
                          </TableCell>
                          <TableCell className="text-right text-xs font-semibold">
                            ₹{Number(po.totalAmount || 0).toFixed(2)}
                          </TableCell>
                          <TableCell>
                            <Badge variant={po.status === "RECEIVED" ? "success" : po.status === "CANCELLED" ? "destructive" : "info"}>
                              {po.status}
                            </Badge>
                            {Array.isArray(po.grns) && po.grns.length > 0 && (
                              <div className="mt-1 space-y-0.5 text-[11px] text-emerald-700">
                                {po.grns.slice(0, 2).map((g: any) => (
                                  <div key={g.id} className="font-mono">
                                    {g.grnNumber}
                                  </div>
                                ))}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {canWrite && (po.status === "ORDERED" || po.status === "PARTIAL") && (
                              <Button size="sm" variant="outline" onClick={() => openGrnModal(po)}>
                                Receive GRN
                              </Button>
                            )}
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
      )}

      {/* TAB 4: FIXED ASSETS & MAINTENANCE */}
      {tab === "assets" && (
        <div className="space-y-6">
          <Card className="border-slate-200">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Fixed Asset Register ({assets.length})</CardTitle>
              {canWrite && (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setAssetMaintForm({
                        assetId: assets[0]?.id || "",
                        maintenanceType: "REPAIR",
                        vendorName: "",
                        cost: "0",
                        summary: "",
                        nextDueDate: "",
                        status: "SCHEDULED",
                      });
                      setAssetMaintModalOpen(true);
                    }}
                  >
                    <Wrench className="w-3.5 h-3.5 mr-1" />
                    Log Maintenance
                  </Button>
                  <Button size="sm" onClick={() => setAssetModalOpen(true)}>
                    + Register Asset
                  </Button>
                </div>
              )}
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Asset Tag &amp; Name</TableHead>
                      <TableHead>Serial / Model</TableHead>
                      <TableHead>Location &amp; Custodian</TableHead>
                      <TableHead>Warranty</TableHead>
                      <TableHead>Condition / Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {assets.length === 0 ? (
                      <TableEmpty colSpan={5} message="No fixed assets registered yet." />
                    ) : (
                      assets.map((a) => (
                        <TableRow key={a.id}>
                          <TableCell className="text-xs">
                            <p className="font-semibold">{a.name}</p>
                            <p className="text-[11px] font-mono text-slate-500">{a.assetTag}</p>
                          </TableCell>
                          <TableCell className="text-xs font-mono text-slate-600">
                            {a.serialNumber || a.modelNumber || "—"}
                          </TableCell>
                          <TableCell className="text-xs">
                            <div>{a.location || "—"}</div>
                            <div className="text-[11px] text-slate-500">
                              {[a.assignedToName, a.assignedDepartment].filter(Boolean).join(" • ") || "Unassigned"}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs">
                            {a.warrantyExpiry ? new Date(a.warrantyExpiry).toLocaleDateString("en-IN") : "—"}
                          </TableCell>
                          <TableCell>
                            <Badge variant={a.status === "ACTIVE" ? "success" : "warning"}>
                              {a.condition} • {a.status}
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

          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-base">Asset Maintenance Logs ({maintenanceLogs.length})</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Asset</TableHead>
                      <TableHead>Type &amp; Summary</TableHead>
                      <TableHead className="text-right">Cost</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {maintenanceLogs.length === 0 ? (
                      <TableEmpty colSpan={6} message="No asset maintenance logs yet." />
                    ) : (
                      maintenanceLogs.map((m) => (
                        <TableRow key={m.id}>
                          <TableCell className="text-xs">
                            {new Date(m.maintenanceDate).toLocaleDateString("en-IN")}
                          </TableCell>
                          <TableCell className="text-xs font-medium">
                            {m.asset?.name} <span className="font-mono text-[10px]">({m.asset?.assetTag})</span>
                          </TableCell>
                          <TableCell className="text-xs">
                            <span className="font-semibold">{m.maintenanceType}:</span> {m.summary}
                          </TableCell>
                          <TableCell className="text-right text-xs">₹{Number(m.cost || 0).toFixed(2)}</TableCell>
                          <TableCell>
                            <Badge variant={m.status === "COMPLETED" ? "success" : "warning"}>{m.status}</Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            {canWrite && m.status !== "COMPLETED" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void handleUpdateAssetMaintStatus(m.id, "COMPLETED")}
                              >
                                Mark Complete
                              </Button>
                            )}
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
      )}

      {/* MODALS */}
      <Modal isOpen={catModalOpen} onClose={() => setCatModalOpen(false)} title="Create Inventory Category">
        <form onSubmit={handleCreateCategory} className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-semibold">Category Name *</span>
            <Input required value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} />
          </label>
          <label className="block space-y-1">
            <span className="font-semibold">Code (optional)</span>
            <Input value={catForm.code} onChange={(e) => setCatForm({ ...catForm, code: e.target.value })} placeholder="LAB_CONSUMABLES" />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCatModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={submitting}>Save Category</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={itemModalOpen} onClose={() => setItemModalOpen(false)} title="Add Stock Item">
        <form onSubmit={handleCreateItem} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1 col-span-2">
              <span className="font-semibold">Item Name *</span>
              <Input required value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">SKU (auto if blank)</span>
              <Input value={itemForm.sku} onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Unit</span>
              <Input value={itemForm.unit} onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Category</span>
              <select
                value={itemForm.categoryId}
                onChange={(e) => setItemForm({ ...itemForm, categoryId: e.target.value })}
                className="w-full h-9 rounded-md border border-slate-200 px-2"
              >
                <option value="">Uncategorized</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Store Location</span>
              <Input value={itemForm.location} onChange={(e) => setItemForm({ ...itemForm, location: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Opening Stock</span>
              <Input type="number" step="0.01" min={0} value={itemForm.currentStock} onChange={(e) => setItemForm({ ...itemForm, currentStock: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Min Stock Alert</span>
              <Input type="number" step="0.01" min={0} value={itemForm.minStockLevel} onChange={(e) => setItemForm({ ...itemForm, minStockLevel: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Unit Cost (₹)</span>
              <Input type="number" step="0.01" min={0} value={itemForm.unitCost} onChange={(e) => setItemForm({ ...itemForm, unitCost: e.target.value })} />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setItemModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={submitting}>Add Item</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={movementModalOpen} onClose={() => setMovementModalOpen(false)} title="Record Stock Ledger Movement">
        <form onSubmit={handleRecordMovement} className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-semibold">Item *</span>
            <select
              required
              value={movementForm.itemId}
              onChange={(e) => setMovementForm({ ...movementForm, itemId: e.target.value })}
              className="w-full h-9 rounded-md border border-slate-200 px-2"
            >
              <option value="">Select item...</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>{it.name} ({it.currentStock} {it.unit})</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-semibold">Movement Type *</span>
              <select
                value={movementForm.movementType}
                onChange={(e) => setMovementForm({ ...movementForm, movementType: e.target.value as any })}
                className="w-full h-9 rounded-md border border-slate-200 px-2"
              >
                <option value="INWARD">INWARD (Add Stock)</option>
                <option value="ISSUE">ISSUE (Deduct Stock)</option>
                <option value="RETURN">RETURN (Return to Store)</option>
                <option value="TRANSFER">TRANSFER (Move Location)</option>
                <option value="ADJUSTMENT">ADJUSTMENT (+/- Delta)</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Quantity *</span>
              <Input
                type="number"
                step="0.01"
                required
                value={movementForm.quantity}
                onChange={(e) => setMovementForm({ ...movementForm, quantity: e.target.value })}
              />
            </label>
          </div>
          {movementForm.movementType === "TRANSFER" ? (
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-semibold">From Location</span>
                <Input value={movementForm.fromLocation} onChange={(e) => setMovementForm({ ...movementForm, fromLocation: e.target.value })} />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold">To Location *</span>
                <Input required value={movementForm.toLocation} onChange={(e) => setMovementForm({ ...movementForm, toLocation: e.target.value })} />
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-semibold">Recipient / Staff Name</span>
                <Input value={movementForm.issuedToName} onChange={(e) => setMovementForm({ ...movementForm, issuedToName: e.target.value })} />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold">Department</span>
                <Input value={movementForm.issuedToDepartment} onChange={(e) => setMovementForm({ ...movementForm, issuedToDepartment: e.target.value })} />
              </label>
            </div>
          )}
          <label className="block space-y-1">
            <span className="font-semibold">Reference / Notes</span>
            <Input value={movementForm.notes} onChange={(e) => setMovementForm({ ...movementForm, notes: e.target.value })} />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setMovementModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={submitting}>Save Movement</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={supplierModalOpen} onClose={() => setSupplierModalOpen(false)} title="Add Supplier">
        <form onSubmit={handleCreateSupplier} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1 col-span-2">
              <span className="font-semibold">Supplier Name *</span>
              <Input required value={supplierForm.name} onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Contact Person</span>
              <Input value={supplierForm.contactPerson} onChange={(e) => setSupplierForm({ ...supplierForm, contactPerson: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Phone</span>
              <Input value={supplierForm.phone} onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Email</span>
              <Input type="email" value={supplierForm.email} onChange={(e) => setSupplierForm({ ...supplierForm, email: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">GST / Tax No.</span>
              <Input value={supplierForm.gstNumber} onChange={(e) => setSupplierForm({ ...supplierForm, gstNumber: e.target.value })} />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setSupplierModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={submitting}>Save Supplier</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={prModalOpen} onClose={() => setPrModalOpen(false)} title="Create Purchase Request">
        <form onSubmit={handleCreatePr} className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-semibold">Request Title *</span>
            <Input required value={prForm.title} onChange={(e) => setPrForm({ ...prForm, title: e.target.value })} placeholder="Science Lab Replenishment" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-semibold">Department</span>
              <Input value={prForm.department} onChange={(e) => setPrForm({ ...prForm, department: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Requested By *</span>
              <Input required value={prForm.requestedByName} onChange={(e) => setPrForm({ ...prForm, requestedByName: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Link Stock Item (optional)</span>
              <select
                value={prForm.itemId}
                onChange={(e) => {
                  const found = items.find((i) => i.id === e.target.value);
                  setPrForm({
                    ...prForm,
                    itemId: e.target.value,
                    itemName: found?.name || prForm.itemName,
                    estimatedUnitCost: found ? String(found.unitCost) : prForm.estimatedUnitCost,
                  });
                }}
                className="w-full h-9 rounded-md border border-slate-200 px-2"
              >
                <option value="">Custom item...</option>
                {items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Item Name *</span>
              <Input required value={prForm.itemName} onChange={(e) => setPrForm({ ...prForm, itemName: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Quantity *</span>
              <Input type="number" min={1} required value={prForm.quantity} onChange={(e) => setPrForm({ ...prForm, quantity: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Est. Unit Cost (₹)</span>
              <Input type="number" step="0.01" min={0} value={prForm.estimatedUnitCost} onChange={(e) => setPrForm({ ...prForm, estimatedUnitCost: e.target.value })} />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPrModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={submitting}>Submit PR</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={poModalOpen} onClose={() => setPoModalOpen(false)} title="Create Purchase Order">
        <form onSubmit={handleCreatePo} className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-semibold">Supplier *</span>
            <select
              required
              value={poForm.supplierId}
              onChange={(e) => setPoForm({ ...poForm, supplierId: e.target.value })}
              className="w-full h-9 rounded-md border border-slate-200 px-2"
            >
              <option value="">Select supplier...</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-semibold">Stock Item</span>
              <select
                value={poForm.itemId}
                onChange={(e) => {
                  const found = items.find((i) => i.id === e.target.value);
                  setPoForm({
                    ...poForm,
                    itemId: e.target.value,
                    itemName: found?.name || poForm.itemName,
                    unitCost: found ? String(found.unitCost) : poForm.unitCost,
                  });
                }}
                className="w-full h-9 rounded-md border border-slate-200 px-2"
              >
                <option value="">Custom item...</option>
                {items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Item Name *</span>
              <Input required value={poForm.itemName} onChange={(e) => setPoForm({ ...poForm, itemName: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Quantity *</span>
              <Input type="number" min={1} required value={poForm.quantityOrdered} onChange={(e) => setPoForm({ ...poForm, quantityOrdered: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Unit Cost (₹) *</span>
              <Input type="number" step="0.01" min={0} required value={poForm.unitCost} onChange={(e) => setPoForm({ ...poForm, unitCost: e.target.value })} />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPoModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={submitting}>Issue PO</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={Boolean(grnModalPo)} onClose={() => setGrnModalPo(null)} title={grnModalPo ? `Receive Goods (GRN) — ${grnModalPo.poNumber}` : "GRN"}>
        {grnModalPo && (
          <form onSubmit={handleReceiveGrn} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-semibold">Received By *</span>
                <Input required value={grnForm.receivedByName} onChange={(e) => setGrnForm({ ...grnForm, receivedByName: e.target.value })} />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold">Supplier Invoice #</span>
                <Input value={grnForm.invoiceNumber} onChange={(e) => setGrnForm({ ...grnForm, invoiceNumber: e.target.value })} />
              </label>
            </div>
            <div className="space-y-2 border border-slate-200 rounded-lg p-3">
              {(grnModalPo.items || []).map((it: any) => (
                <div key={it.id} className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">{it.itemName}</p>
                    <p className="text-[11px] text-slate-500">Ordered {it.quantityOrdered}, Recd {it.quantityReceived}</p>
                  </div>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    className="w-24 h-8"
                    value={grnForm.quantities[it.id] || "0"}
                    onChange={(e) =>
                      setGrnForm({
                        ...grnForm,
                        quantities: { ...grnForm.quantities, [it.id]: e.target.value },
                      })
                    }
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setGrnModalPo(null)}>Cancel</Button>
              <Button type="submit" disabled={submitting}>Confirm GRN &amp; Update Stock</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal isOpen={assetModalOpen} onClose={() => setAssetModalOpen(false)} title="Register Fixed Asset">
        <form onSubmit={handleCreateAsset} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1 col-span-2">
              <span className="font-semibold">Asset Name *</span>
              <Input required value={assetForm.name} onChange={(e) => setAssetForm({ ...assetForm, name: e.target.value })} placeholder="Smart Interactive Panel 75-inch" />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Asset Tag (auto if blank)</span>
              <Input value={assetForm.assetTag} onChange={(e) => setAssetForm({ ...assetForm, assetTag: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Serial Number</span>
              <Input value={assetForm.serialNumber} onChange={(e) => setAssetForm({ ...assetForm, serialNumber: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Location</span>
              <Input value={assetForm.location} onChange={(e) => setAssetForm({ ...assetForm, location: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Assigned Department</span>
              <Input value={assetForm.assignedDepartment} onChange={(e) => setAssetForm({ ...assetForm, assignedDepartment: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Purchase Cost (₹)</span>
              <Input type="number" step="0.01" value={assetForm.purchaseCost} onChange={(e) => setAssetForm({ ...assetForm, purchaseCost: e.target.value })} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Warranty Expiry</span>
              <Input type="date" value={assetForm.warrantyExpiry} onChange={(e) => setAssetForm({ ...assetForm, warrantyExpiry: e.target.value })} />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAssetModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={submitting}>Register Asset</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={assetMaintModalOpen} onClose={() => setAssetMaintModalOpen(false)} title="Log Asset Maintenance">
        <form onSubmit={handleLogAssetMaintenance} className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="font-semibold">Asset *</span>
            <select
              required
              value={assetMaintForm.assetId}
              onChange={(e) => setAssetMaintForm({ ...assetMaintForm, assetId: e.target.value })}
              className="w-full h-9 rounded-md border border-slate-200 px-2"
            >
              <option value="">Select asset...</option>
              {assets.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.assetTag})</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-semibold">Type</span>
              <select
                value={assetMaintForm.maintenanceType}
                onChange={(e) => setAssetMaintForm({ ...assetMaintForm, maintenanceType: e.target.value })}
                className="w-full h-9 rounded-md border border-slate-200 px-2"
              >
                <option value="REPAIR">REPAIR</option>
                <option value="PREVENTIVE">PREVENTIVE</option>
                <option value="CALIBRATION">CALIBRATION</option>
                <option value="INSPECTION">INSPECTION</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold">Cost (₹)</span>
              <Input type="number" step="0.01" value={assetMaintForm.cost} onChange={(e) => setAssetMaintForm({ ...assetMaintForm, cost: e.target.value })} />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-semibold">Summary *</span>
            <Input required value={assetMaintForm.summary} onChange={(e) => setAssetMaintForm({ ...assetMaintForm, summary: e.target.value })} />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAssetMaintModalOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={submitting}>Save Maintenance</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
