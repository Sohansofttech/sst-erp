"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableEmpty } from "@/components/ui/table";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import {
  AlertCircle,
  AlertTriangle,
  Bus,
  Clock,
  Download,
  LayoutDashboard,
  MapPin,
  Navigation,
  Plus,
  Printer,
  Radio,
  RefreshCw,
  Route,
  Search,
  Trash2,
  Users,
  Wrench,
} from "lucide-react";
import { useInstitution } from "@/lib/store";
import { DepartmentStaffPanel } from "@/components/admin/DepartmentStaffPanel";
import { InteractiveSummaryCard } from "@/components/shared/InteractiveSummaryCard";
import { useSearchParams } from "next/navigation";

type TransportTab = "overview" | "allocations" | "fleet" | "routes" | "maintenance" | "team";
type TransportCardKey = "routes" | "fleet" | "scholars" | "ontime";

const ALLOWED_TABS: readonly TransportTab[] = ["overview", "allocations", "fleet", "routes", "maintenance", "team"];

function isTransportTab(value: string | null): value is TransportTab {
  return Boolean(value && (ALLOWED_TABS as readonly string[]).includes(value));
}

function formatTransportAccessError(rawError?: string | null, status?: number): string {
  const msg = String(rawError || "").trim();
  if (msg.includes("NOT_INCLUDED_IN_PLAN")) {
    return "Transport Management is not included in your institution's current subscription plan. Upgrade or enable Transport in Subscription Center.";
  }
  if (msg.includes("INSTITUTION_DISABLED")) {
    return "Transport Management has been disabled for your institution. Contact your platform administrator to re-enable access.";
  }
  if (msg.includes("FEATURE_UNAVAILABLE")) {
    return "Transport Management is currently disabled or unavailable across the platform.";
  }
  if (msg.includes("NO_ACTIVE_SUBSCRIPTION") || status === 402) {
    return "An active or trial institutional subscription is required to use Transport Management.";
  }
  if (status === 403 && !msg) {
    return "You do not have permission or plan entitlement to access Transport Management.";
  }
  return msg || "Unable to load transport records.";
}

export default function TransportPage() {
  const searchParams = useSearchParams();
  const { students, institutionKind } = useInstitution();
  const isSchool = institutionKind === "SCHOOL";
  const [directoryStudents, setDirectoryStudents] = useState<any[]>([]);
  const availableStudents = directoryStudents.length > 0 ? directoryStudents : students;
  const [allocations, setAllocations] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [maintenance, setMaintenance] = useState<any[]>([]);
  const [expiryAlerts, setExpiryAlerts] = useState<any[]>([]);
  const [rosters, setRosters] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ type: "error" | "success"; text: string } | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [printableRoster, setPrintableRoster] = useState<any | null>(null);

  const searchKey = searchParams.toString();
  const urlTab = searchParams.get("tab");
  const resolvedUrlTab: TransportTab = isTransportTab(urlTab) ? urlTab : "allocations";
  const [prevSearchKey, setPrevSearchKey] = useState(searchKey);
  const [expectedSearchKey, setExpectedSearchKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TransportTab>(resolvedUrlTab);
  const [selectedCard, setSelectedCard] = useState<TransportCardKey | null>(null);
  const [routeStatusFilter, setRouteStatusFilter] = useState<"ALL" | "ACTIVE" | "MAINTENANCE" | "INACTIVE">("ALL");
  const [fleetStatusFilter, setFleetStatusFilter] = useState<"ALL" | "ACTIVE" | "MAINTENANCE" | "INACTIVE">("ALL");
  const [allocationSearch, setAllocationSearch] = useState("");

  if (searchKey !== prevSearchKey) {
    setPrevSearchKey(searchKey);
    if (expectedSearchKey !== null) {
      if (searchKey === expectedSearchKey) {
        setExpectedSearchKey(null);
      }
    } else if (activeTab !== resolvedUrlTab) {
      setActiveTab(resolvedUrlTab);
    }
  }

  // Catalog form
  const [editingCatalogId, setEditingCatalogId] = useState<string | null>(null);
  const [editingVehicleId, setEditingVehicleId] = useState<string | null>(null);
  const [catRouteNo, setCatRouteNo] = useState("");
  const [catRouteName, setCatRouteName] = useState("");
  const [catVehicleNo, setCatVehicleNo] = useState("");
  const [catCapacity, setCatCapacity] = useState("40");
  const [catDriverName, setCatDriverName] = useState("");
  const [catDriverContact, setCatDriverContact] = useState("");
  const [catAttendantName, setCatAttendantName] = useState("");
  const [catAttendantContact, setCatAttendantContact] = useState("");
  const [catInsuranceExpiry, setCatInsuranceExpiry] = useState("");
  const [catPermitExpiry, setCatPermitExpiry] = useState("");
  const [catFitnessExpiry, setCatFitnessExpiry] = useState("");
  const [catPucExpiry, setCatPucExpiry] = useState("");
  const [catStops, setCatStops] = useState("");
  const [catStatus, setCatStatus] = useState<"ACTIVE" | "INACTIVE" | "MAINTENANCE">("ACTIVE");

  // Maintenance form
  const [maintVehicle, setMaintVehicle] = useState("");
  const [maintSummary, setMaintSummary] = useState("");
  const [maintCost, setMaintCost] = useState("");

  // Allocation modal form
  const [studentId, setStudentId] = useState("");
  const [routeName, setRouteName] = useState("");
  const [routeNumber, setRouteNumber] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [driverName, setDriverName] = useState("");
  const [driverContact, setDriverContact] = useState("");
  const [pickupPoint, setPickupPoint] = useState("");
  const [pickupTime, setPickupTime] = useState("07:30 AM");
  const [dropTime, setDropTime] = useState("05:15 PM");

  const fetchAllocations = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/admin/transport", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !Array.isArray(json.data)) {
        throw new Error(formatTransportAccessError(json?.error, res.status));
      }
      setAllocations(json.data);
      setCatalog(Array.isArray(json.catalog) ? json.catalog : []);
      setVehicles(Array.isArray(json.vehicles) ? json.vehicles : []);
      setMaintenance(Array.isArray(json.maintenance) ? json.maintenance : []);
      setExpiryAlerts(Array.isArray(json.expiryAlerts) ? json.expiryAlerts : []);
      setRosters(Array.isArray(json.rosters) ? json.rosters : []);
      setLoadError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to load transport records.";
      setLoadError(msg);
      console.warn("Failed to load transport data:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAllocations();
    fetch("/api/admin/students/directory?take=200")
      .then((r) => r.json())
      .then((j) => {
        if (j.success && Array.isArray(j.data)) setDirectoryStudents(j.data);
      })
      .catch(() => {});
  }, [fetchAllocations]);

  const navigateToTab = useCallback((tab: TransportTab, cardKey: TransportCardKey | null = null) => {
    setActiveTab(tab);
    setSelectedCard(cardKey);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      params.set("tab", tab);
      const query = params.toString();
      setExpectedSearchKey(query);
      window.history.replaceState(window.history.state, "", `/admin/transport?${query}`);
    }
  }, []);

  const handleCardClick = (cardKey: TransportCardKey) => {
    if (cardKey === "routes") {
      const togglingOff = selectedCard === "routes";
      setRouteStatusFilter(togglingOff ? "ALL" : "ACTIVE");
      navigateToTab("routes", togglingOff ? null : "routes");
      return;
    }
    if (cardKey === "fleet") {
      const togglingOff = selectedCard === "fleet";
      setFleetStatusFilter("ALL");
      navigateToTab("fleet", togglingOff ? null : "fleet");
      return;
    }
    if (cardKey === "scholars") {
      const togglingOff = selectedCard === "scholars";
      navigateToTab("allocations", togglingOff ? null : "scholars");
      return;
    }
    const togglingOff = selectedCard === "ontime";
    navigateToTab("overview", togglingOff ? null : "ontime");
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId || !routeName.trim() || !routeNumber.trim() || !vehicleNumber.trim()) return;

    try {
      const res = await fetch("/api/admin/transport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId,
          routeName: routeName.trim(),
          routeNumber: routeNumber.trim(),
          vehicleNumber: vehicleNumber.trim(),
          driverName: driverName.trim() || undefined,
          driverContact: driverContact.trim() || undefined,
          pickupPoint: pickupPoint.trim() || undefined,
          pickupTime: pickupTime.trim() || undefined,
          dropTime: dropTime.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setIsModalOpen(false);
        setStudentId("");
        setActionFeedback({ type: "success", text: data.message || "Transport route allocated." });
        void fetchAllocations();
      } else {
        setActionFeedback({ type: "error", text: data?.error || "Transport allocation failed." });
      }
    } catch (err: any) {
      setActionFeedback({ type: "error", text: err?.message || "Network error" });
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Remove this transport route allocation?")) return;
    try {
      const res = await fetch(`/api/admin/transport?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setActionFeedback({ type: "success", text: data.message || "Transport allocation revoked." });
        void fetchAllocations();
      } else {
        setActionFeedback({ type: "error", text: data?.error || "Failed to remove allocation." });
      }
    } catch (err: any) {
      setActionFeedback({ type: "error", text: err?.message || "Failed to remove allocation." });
    }
  };

  const metrics = useMemo(() => {
    const activeRoutesList = catalog.filter((item) => (item.status || "ACTIVE") === "ACTIVE");
    const maintenanceFleet = catalog.filter((item) => item.status === "MAINTENANCE");
    const uniqueVehicles = new Set(
      catalog.map((item) => String(item.vehicleNumber || "").trim().toUpperCase()).filter(Boolean),
    ).size || catalog.length;
    const totalSeats = catalog.reduce((sum, item) => sum + (Number(item.capacity) || 0), 0);
    const uniqueStops = new Set(
      allocations.map((a) => String(a.pickupPoint || "").trim()).filter(Boolean),
    ).size;
    return {
      activeRoutesCount: activeRoutesList.length,
      totalConfiguredRoutes: catalog.length,
      fleetVehiclesCount: uniqueVehicles,
      maintenanceFleetCount: maintenanceFleet.length,
      totalSeats,
      scholarsCount: allocations.length,
      uniqueStops,
    };
  }, [allocations, catalog]);

  const unavailable = Boolean(loadError && catalog.length === 0 && allocations.length === 0 && maintenance.length === 0);

  const filteredAllocations = useMemo(() => {
    const q = allocationSearch.trim().toLowerCase();
    if (!q) return allocations;
    return allocations.filter((a) =>
      `${a.student?.fullName || ""} ${a.student?.rollNumber || ""} ${a.routeNumber || ""} ${a.routeName || ""} ${a.vehicleNumber || ""} ${a.pickupPoint || ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [allocations, allocationSearch]);

  const filteredRoutes = useMemo(() => {
    if (routeStatusFilter === "ALL") return catalog;
    return catalog.filter((r) => (r.status || "ACTIVE") === routeStatusFilter);
  }, [catalog, routeStatusFilter]);

  const filteredFleet = useMemo(() => {
    if (fleetStatusFilter === "ALL") return catalog;
    return catalog.filter((v) => (v.status || "ACTIVE") === fleetStatusFilter);
  }, [catalog, fleetStatusFilter]);

  const openPrintableRosterWindow = (roster: any) => {
    if (!roster || typeof window === "undefined") return;
    const esc = (s: unknown) =>
      String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    const rows = (roster.students || [])
      .map(
        (st: any, i: number) =>
          `<tr><td>${i + 1}</td><td><strong>${esc(st.studentName)}</strong><br/><small>${esc(st.rollNumber)}</small></td><td>${esc(st.classSection)}</td><td>${esc(st.pickupPoint)}</td><td>${esc(st.pickupTime)} / ${esc(st.dropTime)}</td><td>${esc(st.contactPhone)}</td></tr>`
      )
      .join("");
    const html = `<!doctype html><html><head><title>Route ${esc(roster.routeNumber)} Roster</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#1e293b}h1{font-size:18px;margin:0 0 4px}p{font-size:12px;color:#475569;margin:0 0 16px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f1f5f9}</style></head><body><h1>Route ${esc(roster.routeNumber)} — ${esc(roster.routeName)}</h1><p>Vehicle: ${esc(roster.vehicleNumber)} | Driver: ${esc(roster.driverName)} (${esc(roster.driverContact)})</p><table><thead><tr><th>#</th><th>Student</th><th>Class</th><th>Pickup Stop</th><th>Timings</th><th>Phone</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No students assigned.</td></tr>'}</tbody></table></body></html>`;
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) {
      window.print();
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
  };

  const exportRosterCsv = (roster: any) => {
    const headers = [
      "Route #",
      "Route Name",
      "Vehicle #",
      "Driver",
      "Attendant",
      "Student Name",
      "Roll #",
      "Class / Section",
      "Pickup Stop",
      "Pickup Time",
      "Drop Time",
      "Contact Phone",
    ];
    const rows = (roster.students || []).map((st: any) => [
      roster.routeNumber,
      roster.routeName,
      roster.vehicleNumber,
      `${roster.driverName} (${roster.driverContact})`,
      `${roster.attendantName} (${roster.attendantContact})`,
      st.studentName,
      st.rollNumber,
      st.classSection,
      st.pickupPoint,
      st.pickupTime,
      st.dropTime,
      st.contactPhone,
    ]);
    const csv = [headers, ...rows]
      .map((row: unknown[]) => row.map((cell: unknown) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `route-${roster.routeNumber}-roster.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight">
            Transport Manager
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Manage institutional bus routes, fleet vehicles, maintenance logs, and student transit allocations.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchAllocations()}
            disabled={loading}
            className="h-9 px-3.5 rounded-lg border-[#CBD5E1] bg-white text-[#1E293B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            <span>{loading ? "Refreshing…" : "Refresh"}</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            className="h-9 px-3.5 rounded-lg text-xs font-semibold gap-1.5"
            leftIcon={<Plus className="w-4 h-4" />}
            disabled={Boolean(loadError)}
            onClick={() => {
              const defaultBus = catalog[0];
              if (defaultBus && !routeNumber && !vehicleNumber) {
                setRouteNumber(defaultBus.routeNumber || "");
                setRouteName(defaultBus.routeName || "");
                setVehicleNumber(defaultBus.vehicleNumber || "");
                setDriverName(defaultBus.driverName || "");
                setDriverContact(defaultBus.driverContact || "");
                setPickupPoint(Array.isArray(defaultBus.stops) && defaultBus.stops[0] ? defaultBus.stops[0] : "");
              }
              setIsModalOpen(true);
            }}
          >
            Assign Transport Route
          </Button>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#B91C1C]">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span className="flex-1">{loadError}</span>
          <button
            type="button"
            onClick={() => void fetchAllocations()}
            disabled={loading}
            className="text-xs font-semibold underline underline-offset-2 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {actionFeedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 rounded-lg border p-3 text-sm ${
            actionFeedback.type === "error"
              ? "border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          <span>{actionFeedback.text}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-xs font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Compliance Alerts Banner */}
      {isSchool && expiryAlerts.length > 0 && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs space-y-1.5">
          <div className="font-bold text-rose-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Compliance Alerts: Vehicle Insurance / Permit / Fitness / PUC Expiry Reminders ({expiryAlerts.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {expiryAlerts.map((a, idx) => (
              <Badge key={idx} variant={a.severity === "EXPIRED" ? "destructive" : "warning"}>
                {a.vehicleNumber} • {a.documentType}:{" "}
                {a.daysRemaining < 0
                  ? `EXPIRED ${Math.abs(a.daysRemaining)}d ago (${a.expiryDate})`
                  : `Due in ${a.daysRemaining}d (${a.expiryDate})`}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Transport KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
        <InteractiveSummaryCard
          label="Active Routes"
          value={unavailable ? "—" : metrics.activeRoutesCount}
          description={
            unavailable
              ? "Data unavailable"
              : metrics.totalConfiguredRoutes === 0
                ? "No routes configured"
                : `${metrics.totalConfiguredRoutes} configured route${metrics.totalConfiguredRoutes === 1 ? "" : "s"}`
          }
          icon={<Route className="w-5 h-5" />}
          accent="amber"
          selected={selectedCard === "routes"}
          ariaLabel={`Active Routes: ${unavailable ? "unavailable" : metrics.activeRoutesCount}. Filter routes`}
          onClick={() => handleCardClick("routes")}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="Fleet Vehicles"
          value={unavailable ? "—" : metrics.fleetVehiclesCount}
          description={
            unavailable
              ? "Data unavailable"
              : metrics.totalConfiguredRoutes === 0
                ? "No fleet vehicles registered"
                : `${metrics.totalSeats} seats · ${metrics.maintenanceFleetCount} in maintenance`
          }
          icon={<Bus className="w-5 h-5" />}
          accent="navy"
          selected={selectedCard === "fleet"}
          ariaLabel={`Fleet Vehicles: ${unavailable ? "unavailable" : metrics.fleetVehiclesCount}. Open Vehicles & Drivers`}
          onClick={() => handleCardClick("fleet")}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="Commuting Scholars"
          value={unavailable ? "—" : metrics.scholarsCount}
          description={
            unavailable
              ? "Data unavailable"
              : metrics.scholarsCount === 0
                ? "No scholar assignments"
                : `${metrics.uniqueStops} pickup stop${metrics.uniqueStops === 1 ? "" : "s"}`
          }
          icon={<Navigation className="w-5 h-5" />}
          accent="teal"
          selected={selectedCard === "scholars"}
          ariaLabel={`Commuting Scholars: ${unavailable ? "unavailable" : metrics.scholarsCount}. Open Student Allocations`}
          onClick={() => handleCardClick("scholars")}
          preventTextSelection
        />
        <InteractiveSummaryCard
          label="On-Time Score"
          value={unavailable ? "—" : "N/A"}
          description={
            unavailable
              ? "Data unavailable"
              : metrics.totalConfiguredRoutes === 0
                ? "No routes scheduled"
                : "No GPS telemetry connected"
          }
          icon={<Radio className="w-5 h-5" />}
          accent="green"
          selected={selectedCard === "ontime"}
          ariaLabel="On-Time Score: no GPS telemetry connected. View operational overview"
          onClick={() => handleCardClick("ontime")}
          preventTextSelection
        />
      </div>

      {/* Module Navigation Tabs */}
      <nav
        aria-label="Transport management sections"
        className="flex w-full max-w-full flex-wrap items-center gap-1.5 rounded-xl bg-[#F1F5F9] p-1.5 border border-[#E2E8F0]"
      >
        {[
          { id: "overview" as const, label: "Overview", icon: LayoutDashboard },
          { id: "allocations" as const, label: `Allocations (${allocations.length})`, icon: Navigation },
          { id: "fleet" as const, label: `Vehicles & Drivers (${catalog.length})`, icon: Bus },
          { id: "routes" as const, label: `Routes & Stops (${catalog.length})`, icon: Route },
          { id: "maintenance" as const, label: `Maintenance & Reports (${maintenance.length})`, icon: Wrench },
          { id: "team" as const, label: "Department Team", icon: Users },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => navigateToTab(id)}
            aria-current={activeTab === id ? "page" : undefined}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#123B5A] ${
              activeTab === id
                ? "bg-[#123B5A] text-white shadow-xs"
                : "text-[#475569] hover:text-[#1E293B] hover:bg-white/80"
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {activeTab === "team" && (
        <DepartmentStaffPanel departmentRole="TRANSPORT_OFFICER" departmentLabel="Transport Officer" />
      )}

      {activeTab === "overview" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
              <CardContent className="p-5">
                <span className="text-xs font-bold uppercase text-[#64748B]">Allocated Scholars</span>
                <h3 className="text-2xl font-bold text-[#1E293B] mt-1">{unavailable ? "—" : metrics.scholarsCount}</h3>
                <p className="text-xs text-[#64748B] mt-1">Active student transit passes</p>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
              <CardContent className="p-5">
                <span className="text-xs font-bold uppercase text-[#64748B]">Configured Routes / Vehicles</span>
                <h3 className="text-2xl font-bold text-[#123B5A] mt-1">{unavailable ? "—" : metrics.totalConfiguredRoutes}</h3>
                <p className="text-xs text-[#64748B] mt-1">{metrics.activeRoutesCount} active · {metrics.fleetVehiclesCount} unique vehicles</p>
              </CardContent>
            </Card>
            <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
              <CardContent className="p-5">
                <span className="text-xs font-bold uppercase text-[#64748B]">Maintenance Logs</span>
                <h3 className="text-2xl font-bold text-[#D97706] mt-1">{unavailable ? "—" : maintenance.length}</h3>
                <p className="text-xs text-[#64748B] mt-1">Recorded vehicle service entries</p>
              </CardContent>
            </Card>
          </div>

          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
            <CardHeader className="p-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B] flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#123B5A]" />
                Schedule &amp; Telemetry Status
              </CardTitle>
            </CardHeader>
            <CardContent className="p-5 text-sm text-[#475569] space-y-2">
              <p>
                Live GPS telemetry and trip punctuality tracking are not connected for this institution, so{" "}
                <strong>On-Time Score</strong> displays <strong>N/A</strong> rather than an estimated percentage.
              </p>
              <p className="text-xs text-[#64748B]">
                Configured capacity across all registered vehicles: {metrics.totalSeats} seats ({metrics.maintenanceFleetCount} vehicle(s) marked in maintenance).
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === "maintenance" && (
        <div className="space-y-4">
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
            <CardHeader className="p-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B]">Log Vehicle Maintenance</CardTitle>
            </CardHeader>
            <CardContent className="p-4">
              <form
                className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!maintVehicle.trim() || !maintSummary.trim()) return;
                  const res = await fetch("/api/admin/transport", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      type: "MAINTENANCE",
                      vehicleNumber: maintVehicle.trim(),
                      summary: maintSummary.trim(),
                      cost: maintCost ? parseFloat(maintCost) : 0,
                    }),
                  });
                  const j = await res.json().catch(() => null);
                  if (res.ok && j?.success) {
                    setMaintVehicle("");
                    setMaintSummary("");
                    setMaintCost("");
                    setActionFeedback({ type: "success", text: j.message || "Maintenance record saved." });
                    void fetchAllocations();
                  } else {
                    setActionFeedback({ type: "error", text: j?.error || "Failed to log maintenance." });
                  }
                }}
              >
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Vehicle Number *</label>
                  <Input
                    value={maintVehicle}
                    onChange={(e) => setMaintVehicle(e.target.value)}
                    placeholder="e.g., KA-01-F-4921"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Summary *</label>
                  <Input
                    value={maintSummary}
                    onChange={(e) => setMaintSummary(e.target.value)}
                    placeholder="Brake & tire inspection"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Cost (₹)</label>
                  <Input
                    type="number"
                    min="0"
                    value={maintCost}
                    onChange={(e) => setMaintCost(e.target.value)}
                    placeholder="0"
                  />
                </div>
                <Button type="submit" size="sm" variant="primary" disabled={Boolean(loadError)}>
                  Save Record
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="bg-[#F8FAFC]">
                    <TableHead className="text-xs font-bold text-[#1E293B]">Vehicle</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Summary</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Cost</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Status</TableHead>
                    <TableHead className="text-xs font-bold text-[#1E293B]">Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {maintenance.length === 0 ? (
                    <TableEmpty
                      colSpan={5}
                      message={unavailable ? "Transport maintenance records could not be loaded." : "No maintenance records logged yet."}
                    />
                  ) : (
                    maintenance.map((m: any) => (
                      <TableRow key={m.id} className="hover:bg-[#F8FAFC]">
                        <TableCell className="font-mono text-xs font-bold">{m.vehicleNumber}</TableCell>
                        <TableCell className="text-xs">{m.summary}</TableCell>
                        <TableCell className="text-xs font-semibold">₹{Number(m.cost || 0).toLocaleString()}</TableCell>
                        <TableCell>
                          <Badge variant="warning">{m.status}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-[#64748B]">
                          {new Date(m.createdAt).toLocaleDateString()}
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

      {activeTab === "allocations" && (
        <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
          <CardHeader className="p-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <CardTitle className="text-sm font-bold text-[#1E293B]">
              Assigned Student Fleet Routes ({filteredAllocations.length})
            </CardTitle>
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#94A3B8]" />
              <Input
                value={allocationSearch}
                onChange={(e) => setAllocationSearch(e.target.value)}
                placeholder="Search student, route, stop..."
                className="h-9 pl-9 text-xs"
              />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-[#F8FAFC]">
                  <TableHead className="text-xs font-bold text-[#1E293B]">Student</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Route &amp; Code</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Vehicle #</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Pickup Stop</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Timings</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B]">Driver Details</TableHead>
                  <TableHead className="text-xs font-bold text-[#1E293B] text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && allocations.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-8 text-sm text-[#64748B]">
                      Loading transport allocations...
                    </TableCell>
                  </TableRow>
                ) : filteredAllocations.length === 0 ? (
                  <TableEmpty
                    colSpan={7}
                    message={
                      unavailable
                        ? "Transport allocations could not be loaded."
                        : allocationSearch
                          ? "No student transport allocations match your search."
                          : "No student transport route assignments recorded."
                    }
                  />
                ) : (
                  filteredAllocations.map((a) => (
                    <TableRow key={a.id} className="hover:bg-[#F8FAFC]">
                      <TableCell className="text-xs font-semibold text-[#1E293B]">
                        {a.student?.fullName || "Student"}
                        <span className="text-[11px] text-[#64748B] block">{a.student?.rollNumber}</span>
                      </TableCell>
                      <TableCell className="text-xs font-bold text-[#123B5A]">
                        <span>{a.routeNumber}</span>
                        <span className="text-[11px] font-normal text-[#64748B] block">{a.routeName}</span>
                      </TableCell>
                      <TableCell className="text-xs font-mono font-medium text-[#1E293B]">
                        {a.vehicleNumber}
                      </TableCell>
                      <TableCell className="text-xs text-[#64748B]">
                        <div className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#F5A000]" />
                          <span>{a.pickupPoint}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-[#64748B]">
                        <div className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-[#14B8A6]" />
                          <span>{a.pickupTime} / {a.dropTime}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-[#64748B]">
                        <span>{a.driverName}</span>
                        <span className="text-[10px] block text-[#94A3B8]">{a.driverContact}</span>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="flex items-center justify-end whitespace-nowrap">
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`Remove transport allocation for ${a.student?.fullName || "student"}`}
                            className="text-xs text-[#DC2626] border-[#DC2626]/30 hover:bg-[#DC2626]/10"
                            onClick={() => void handleDelete(a.id)}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {activeTab === "fleet" && (
        <div className="space-y-4">
          <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
            <CardHeader className="p-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                {editingCatalogId ? "Edit Vehicle, Driver & Route" : "Register Vehicle, Driver & Route"}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4">
              <form
                className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const cap = parseInt(catCapacity, 10);
                  if (!catRouteNo.trim() || !catRouteName.trim() || !catVehicleNo.trim() || !catDriverName.trim() || isNaN(cap) || cap <= 0) {
                    setActionFeedback({ type: "error", text: "Route number, route name, vehicle plate, driver name, and positive capacity are required." });
                    return;
                  }
                  const stopsArr = catStops
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean);
                  if (isSchool) {
                    await fetch("/api/admin/transport", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        type: "SAVE_VEHICLE",
                        id: editingVehicleId || undefined,
                        vehicleNumber: catVehicleNo.trim(),
                        seatingCapacity: cap,
                        driverName: catDriverName.trim(),
                        driverContact: catDriverContact.trim(),
                        attendantName: catAttendantName.trim() || undefined,
                        attendantContact: catAttendantContact.trim() || undefined,
                        insuranceExpiry: catInsuranceExpiry || null,
                        permitExpiry: catPermitExpiry || null,
                        fitnessExpiry: catFitnessExpiry || null,
                        pucExpiry: catPucExpiry || null,
                        status: catStatus,
                      }),
                    });
                  }
                  const res = await fetch("/api/admin/transport", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      type: "SAVE_ROUTE",
                      id: editingCatalogId || undefined,
                      routeNumber: catRouteNo.trim(),
                      routeName: catRouteName.trim(),
                      vehicleNumber: catVehicleNo.trim(),
                      capacity: cap,
                      driverName: catDriverName.trim(),
                      driverContact: catDriverContact.trim(),
                      ...(isSchool
                        ? {
                            attendantName: catAttendantName.trim() || undefined,
                            attendantContact: catAttendantContact.trim() || undefined,
                          }
                        : {}),
                      stops: stopsArr,
                      status: catStatus,
                    }),
                  });
                  const j = await res.json().catch(() => null);
                  if (res.ok && j?.success) {
                    setEditingCatalogId(null);
                    setEditingVehicleId(null);
                    setCatRouteNo("");
                    setCatRouteName("");
                    setCatVehicleNo("");
                    setCatDriverName("");
                    setCatDriverContact("");
                    setCatAttendantName("");
                    setCatAttendantContact("");
                    setCatInsuranceExpiry("");
                    setCatPermitExpiry("");
                    setCatFitnessExpiry("");
                    setCatPucExpiry("");
                    setCatStops("");
                    setActionFeedback({ type: "success", text: j.message || "Vehicle and route saved." });
                    void fetchAllocations();
                  } else {
                    setActionFeedback({ type: "error", text: j?.error || "Failed to save vehicle/route." });
                  }
                }}
              >
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Route # *</label>
                  <Input value={catRouteNo} onChange={(e) => setCatRouteNo(e.target.value)} placeholder="R-12" required />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Route Name *</label>
                  <Input value={catRouteName} onChange={(e) => setCatRouteName(e.target.value)} placeholder="Airport via Indiranagar" required />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Vehicle Plate # *</label>
                  <Input value={catVehicleNo} onChange={(e) => setCatVehicleNo(e.target.value)} placeholder="KA-01-F-4921" required />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Seating Capacity *</label>
                  <Input type="number" min="1" value={catCapacity} onChange={(e) => setCatCapacity(e.target.value)} required />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Driver Name *</label>
                  <Input value={catDriverName} onChange={(e) => setCatDriverName(e.target.value)} placeholder="Mr. Manjunath S" required />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Driver Contact</label>
                  <Input value={catDriverContact} onChange={(e) => setCatDriverContact(e.target.value)} placeholder="+91 98450 77889" />
                </div>
                {isSchool && (
                  <>
                    <div>
                      <label className="block text-[11px] font-bold text-[#64748B] mb-1">Attendant Name</label>
                      <Input value={catAttendantName} onChange={(e) => setCatAttendantName(e.target.value)} placeholder="Bus Attendant" />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#64748B] mb-1">Attendant Contact</label>
                      <Input value={catAttendantContact} onChange={(e) => setCatAttendantContact(e.target.value)} placeholder="+91 98..." />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#64748B] mb-1">Insurance Expiry</label>
                      <Input type="date" value={catInsuranceExpiry} onChange={(e) => setCatInsuranceExpiry(e.target.value)} />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#64748B] mb-1">Permit Expiry</label>
                      <Input type="date" value={catPermitExpiry} onChange={(e) => setCatPermitExpiry(e.target.value)} />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#64748B] mb-1">Fitness Expiry</label>
                      <Input type="date" value={catFitnessExpiry} onChange={(e) => setCatFitnessExpiry(e.target.value)} />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#64748B] mb-1">PUC Expiry</label>
                      <Input type="date" value={catPucExpiry} onChange={(e) => setCatPucExpiry(e.target.value)} />
                    </div>
                  </>
                )}
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Stops (comma-separated)</label>
                  <Input value={catStops} onChange={(e) => setCatStops(e.target.value)} placeholder="Stop A, Stop B, Campus" />
                </div>
                <div className="flex gap-2 items-center">
                  <select
                    value={catStatus}
                    onChange={(e) => setCatStatus(e.target.value as any)}
                    className="h-9 px-2.5 text-xs rounded-lg border border-[#CBD5E1] bg-white"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="MAINTENANCE">MAINTENANCE</option>
                    <option value="INACTIVE">INACTIVE</option>
                  </select>
                  <Button type="submit" size="sm" variant="primary" disabled={Boolean(loadError)}>
                    {editingCatalogId ? "Update" : "Save"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-semibold text-[#64748B]">
              Showing {filteredFleet.length} of {catalog.length} configured vehicle(s)
            </p>
            <div className="flex items-center gap-2">
              {(["ALL", "ACTIVE", "MAINTENANCE", "INACTIVE"] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setFleetStatusFilter(status)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    fleetStatusFilter === status
                      ? "border-[#123B5A] bg-[#123B5A] text-white"
                      : "border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F8FAFC]"
                  }`}
                >
                  {status === "ALL" ? "All Vehicles" : status}
                </button>
              ))}
            </div>
          </div>

          {filteredFleet.length === 0 ? (
            <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
              <CardContent className="p-8 text-center text-xs text-[#64748B]">
                {unavailable
                  ? "Fleet vehicles could not be loaded."
                  : catalog.length === 0
                    ? "No vehicles or routes configured yet. Register your first vehicle and route above."
                    : "No vehicles match the selected status filter."}
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredFleet.map((bus: any) => {
                const usedSeats = allocations.filter(
                  (a) => a.vehicleNumber === bus.vehicleNumber && a.routeNumber === bus.routeNumber,
                ).length;
                const openPrintableRosterWindow = (roster: any) => {
    if (!roster || typeof window === "undefined") return;
    const esc = (s: unknown) =>
      String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    const rows = (roster.students || [])
      .map(
        (st: any, i: number) =>
          `<tr><td>${i + 1}</td><td><strong>${esc(st.studentName)}</strong><br/><small>${esc(st.rollNumber)}</small></td><td>${esc(st.classSection)}</td><td>${esc(st.pickupPoint)}</td><td>${esc(st.pickupTime)} / ${esc(st.dropTime)}</td><td>${esc(st.contactPhone)}</td></tr>`
      )
      .join("");
    const html = `<!doctype html><html><head><title>Route ${esc(roster.routeNumber)} Roster</title><style>body{font-family:system-ui,sans-serif;padding:24px;color:#1e293b}h1{font-size:18px;margin:0 0 4px}p{font-size:12px;color:#475569;margin:0 0 16px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f1f5f9}</style></head><body><h1>Route ${esc(roster.routeNumber)} — ${esc(roster.routeName)}</h1><p>Vehicle: ${esc(roster.vehicleNumber)} | Driver: ${esc(roster.driverName)} (${esc(roster.driverContact)})</p><table><thead><tr><th>#</th><th>Student</th><th>Class</th><th>Pickup Stop</th><th>Timings</th><th>Phone</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No students assigned.</td></tr>'}</tbody></table></body></html>`;
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) {
      window.print();
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
  };

  const exportRosterCsv = (roster: any) => {
    const headers = [
      "Route #",
      "Route Name",
      "Vehicle #",
      "Driver",
      "Attendant",
      "Student Name",
      "Roll #",
      "Class / Section",
      "Pickup Stop",
      "Pickup Time",
      "Drop Time",
      "Contact Phone",
    ];
    const rows = (roster.students || []).map((st: any) => [
      roster.routeNumber,
      roster.routeName,
      roster.vehicleNumber,
      `${roster.driverName} (${roster.driverContact})`,
      `${roster.attendantName} (${roster.attendantContact})`,
      st.studentName,
      st.rollNumber,
      st.classSection,
      st.pickupPoint,
      st.pickupTime,
      st.dropTime,
      st.contactPhone,
    ]);
    const csv = [headers, ...rows]
      .map((row: unknown[]) => row.map((cell: unknown) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `route-${roster.routeNumber}-roster.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
                  <Card key={bus.id} className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
                    <CardHeader className="p-3.5 border-b border-[#E2E8F0] bg-[#F8FAFC]">
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="font-bold text-xs text-[#123B5A]">{bus.routeNumber}</span>
                          <p className="font-mono text-[11px] text-[#64748B]">{bus.vehicleNumber}</p>
                        </div>
                        <Badge variant={bus.status === "ACTIVE" ? "success" : "warning"}>{bus.status || "ACTIVE"}</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="p-3.5 space-y-2 text-xs">
                      <div>
                        <span className="text-[#64748B] text-[10px] uppercase font-semibold">Route</span>
                        <p className="font-semibold text-[#1E293B] text-[11px] truncate">{bus.routeName}</p>
                      </div>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[#64748B]">Occupancy / Capacity:</span>
                        <span className="font-bold text-[#1E293B]">
                          {usedSeats} / {bus.capacity} Seats
                        </span>
                      </div>
                      <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-between">
                        <div>
                          <p className="text-[11px] font-medium text-[#1E293B]">{bus.driverName}</p>
                          <p className="text-[10px] text-[#F5A000]">{bus.driverContact || "—"}</p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const matchedVeh = vehicles.find(
                              (v) => String(v.vehicleNumber || "").toUpperCase() === String(bus.vehicleNumber || "").toUpperCase()
                            );
                            setEditingCatalogId(bus.id);
                            setEditingVehicleId(matchedVeh?.id || null);
                            setCatRouteNo(bus.routeNumber || "");
                            setCatRouteName(bus.routeName || "");
                            setCatVehicleNo(bus.vehicleNumber || "");
                            setCatCapacity(String(bus.capacity || 40));
                            setCatDriverName(bus.driverName || "");
                            setCatDriverContact(bus.driverContact || "");
                            setCatAttendantName(bus.attendantName || "");
                            setCatAttendantContact(bus.attendantContact || "");
                            setCatInsuranceExpiry(bus.insuranceExpiry || "");
                            setCatPermitExpiry(bus.permitExpiry || "");
                            setCatFitnessExpiry(bus.fitnessExpiry || "");
                            setCatPucExpiry(bus.pucExpiry || "");
                            setCatStops(Array.isArray(bus.stops) ? bus.stops.join(", ") : "");
                            setCatStatus(bus.status || "ACTIVE");
                          }}
                        >
                          Edit
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "routes" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-semibold text-[#64748B]">
              Showing {filteredRoutes.length} {routeStatusFilter === "ALL" ? "total" : routeStatusFilter.toLowerCase()} route(s)
            </p>
            <div className="flex items-center gap-2">
              {(["ALL", "ACTIVE", "MAINTENANCE", "INACTIVE"] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => {
                    setRouteStatusFilter(status);
                    if (status !== "ACTIVE" && selectedCard === "routes") setSelectedCard(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    routeStatusFilter === status
                      ? "border-[#123B5A] bg-[#123B5A] text-white"
                      : "border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F8FAFC]"
                  }`}
                >
                  {status === "ALL" ? "All Routes" : status}
                </button>
              ))}
            </div>
          </div>

          {filteredRoutes.length === 0 ? (
            <Card className="border-[#E2E8F0] shadow-xs rounded-xl bg-white">
              <CardContent className="p-8 text-center text-xs text-[#64748B]">
                {unavailable
                  ? "Routes could not be loaded."
                  : catalog.length === 0
                    ? "No routes configured yet. Add routes and stops in the Vehicles & Drivers tab."
                    : `No ${routeStatusFilter.toLowerCase()} routes match this filter.`}
              </CardContent>
            </Card>
          ) : (
            filteredRoutes.map((r: any) => {
              const matchedRoster =
                rosters.find((rs) => rs.routeNumber === r.routeNumber || rs.id === r.id) || {
                  ...r,
                  students: [],
                };
              const rosterCount = matchedRoster.students?.length || 0;
              return (
              <Card key={r.id} className="border-[#E2E8F0] shadow-xs rounded-xl bg-white overflow-hidden">
                <CardHeader className="p-4 border-b border-[#E2E8F0] bg-[#F8FAFC]">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-xs bg-[#F5A000]/10 text-[#F5A000] px-2 py-0.5 rounded uppercase">
                          {r.routeNumber}
                        </span>
                        <Badge variant={(r.status || "ACTIVE") === "ACTIVE" ? "success" : "warning"}>
                          {r.status || "ACTIVE"}
                        </Badge>
                      </div>
                      <h4 className="text-sm font-bold text-[#1E293B] mt-1">{r.routeName}</h4>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-[#64748B] bg-white border border-[#E2E8F0] px-2.5 py-1 rounded">
                        {r.vehicleNumber} • {r.driverName}
                      </span>
                      {isSchool && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setPrintableRoster(matchedRoster)}
                          >
                            <Printer className="w-3.5 h-3.5 mr-1.5" />
                            Route Roster ({rosterCount})
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => exportRosterCsv(matchedRoster)}
                          >
                            <Download className="w-3.5 h-3.5 mr-1.5" />
                            CSV
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-4">
                  {Array.isArray(r.stops) && r.stops.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      {r.stops.map((stopName: string, idx: number) => (
                        <div key={idx} className="p-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-xs">
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#123B5A]">
                            <span className="w-4 h-4 rounded-full bg-[#123B5A] text-white flex items-center justify-center text-[10px]">
                              {idx + 1}
                            </span>
                            <span className="truncate">{stopName}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#64748B]">No stops defined for this route yet.</p>
                  )}
                </CardContent>
              </Card>
            );
            })
          )}
        </div>
      )}

      {/* Assign Transport Modal */}
      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Assign Student Transport Route">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">Select Student *</label>
            <select
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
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

          {catalog.length > 0 && (
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Preset from Configured Route (Optional)</label>
              <select
                value=""
                onChange={(e) => {
                  const chosen = catalog.find((c) => c.id === e.target.value);
                  if (!chosen) return;
                  setRouteNumber(chosen.routeNumber || "");
                  setRouteName(chosen.routeName || "");
                  setVehicleNumber(chosen.vehicleNumber || "");
                  setDriverName(chosen.driverName || "");
                  setDriverContact(chosen.driverContact || "");
                  setPickupPoint(Array.isArray(chosen.stops) && chosen.stops[0] ? chosen.stops[0] : "");
                }}
                className="w-full text-xs p-2 border border-[#CBD5E1] rounded-lg bg-white"
              >
                <option value="">-- Fill from existing vehicle/route --</option>
                {catalog.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.routeNumber} · {c.routeName} ({c.vehicleNumber})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Route Number *</label>
              <Input value={routeNumber} onChange={(e) => setRouteNumber(e.target.value)} placeholder="R-12" required />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Vehicle Plate # *</label>
              <Input value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} placeholder="KA-01-F-4921" required />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">Route Name &amp; Destination *</label>
            <Input value={routeName} onChange={(e) => setRouteName(e.target.value)} placeholder="Route name" required />
          </div>

          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">Pickup Stop / Location</label>
            <Input value={pickupPoint} onChange={(e) => setPickupPoint(e.target.value)} placeholder="Pickup stop" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Pickup Time</label>
              <Input value={pickupTime} onChange={(e) => setPickupTime(e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Drop Time</label>
              <Input value={dropTime} onChange={(e) => setDropTime(e.target.value)} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Driver Name</label>
              <Input value={driverName} onChange={(e) => setDriverName(e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Driver Contact</label>
              <Input value={driverContact} onChange={(e) => setDriverContact(e.target.value)} />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3">
            <Button variant="outline" type="button" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              Confirm Route Assignment
            </Button>
          </div>
        </form>
      </Modal>
      {/* Printable Route Roster Modal */}
      {isSchool && (
        <Modal
          isOpen={Boolean(printableRoster)}
          onClose={() => setPrintableRoster(null)}
          title={
            printableRoster
              ? `Route ${printableRoster.routeNumber} — Student Roster (${printableRoster.students?.length || 0})`
              : "Route Roster"
          }
        >
        {printableRoster && (
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="font-bold text-[#123B5A]">{printableRoster.routeName}</p>
                <p className="text-slate-600 mt-0.5">
                  Vehicle: <span className="font-mono">{printableRoster.vehicleNumber}</span> • Driver:{" "}
                  {printableRoster.driverName} ({printableRoster.driverContact})
                </p>
              </div>
              <div className="flex gap-2 print:hidden">
                <Button size="sm" variant="outline" onClick={() => exportRosterCsv(printableRoster)}>
                  <Download className="w-3.5 h-3.5 mr-1" />
                  CSV
                </Button>
                <Button size="sm" onClick={() => openPrintableRosterWindow(printableRoster)}>
                  <Printer className="w-3.5 h-3.5 mr-1" />
                  Print
                </Button>
              </div>
            </div>
            <div className="max-h-80 print:max-h-none overflow-auto border rounded-lg">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead>Class / Section</TableHead>
                    <TableHead>Pickup Stop</TableHead>
                    <TableHead>Timings</TableHead>
                    <TableHead>Phone</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!printableRoster.students || printableRoster.students.length === 0 ? (
                    <TableEmpty colSpan={6} message="No students assigned to this route." />
                  ) : (
                    printableRoster.students.map((st: any, i: number) => (
                      <TableRow key={st.allocationId || st.studentId}>
                        <TableCell>{i + 1}</TableCell>
                        <TableCell>
                          <p className="font-semibold">{st.studentName}</p>
                          <p className="text-[10px] text-slate-500">{st.rollNumber}</p>
                        </TableCell>
                        <TableCell>{st.classSection}</TableCell>
                        <TableCell>{st.pickupPoint}</TableCell>
                        <TableCell>{st.pickupTime} / {st.dropTime}</TableCell>
                        <TableCell>{st.contactPhone}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
        </Modal>
      )}
    </div>
  );
}
