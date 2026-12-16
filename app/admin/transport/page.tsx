"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableEmpty } from "@/components/ui/table";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import {
  AlertTriangle,
  Bus,
  Plus,
  Trash2,
  MapPin,
  Clock,
  Navigation,
  Printer,
  Route,
  CheckCircle2,
  ShieldAlert,
  Download,
} from "lucide-react";
import { useInstitution } from "@/lib/store";
import { DepartmentStaffPanel } from "@/components/admin/DepartmentStaffPanel";
import { useRouter, useSearchParams } from "next/navigation";

export default function TransportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { students } = useInstitution();
  const [directoryStudents, setDirectoryStudents] = useState<any[]>([]);
  const availableStudents = directoryStudents.length > 0 ? directoryStudents : students;
  const [allocations, setAllocations] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [maintenance, setMaintenance] = useState<any[]>([]);
  const [expiryAlerts, setExpiryAlerts] = useState<any[]>([]);
  const [rosters, setRosters] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [transportError, setTransportError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [printableRoster, setPrintableRoster] = useState<any | null>(null);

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

  const tabParam = searchParams.get("tab");
  const activeTab: "overview" | "allocations" | "fleet" | "routes" | "maintenance" | "team" =
    tabParam === "overview" ||
    tabParam === "allocations" ||
    tabParam === "fleet" ||
    tabParam === "routes" ||
    tabParam === "maintenance" ||
    tabParam === "team"
      ? tabParam
      : "allocations";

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
  const [maintVehicle, setMaintVehicle] = useState("KA-01-F-4921");
  const [maintSummary, setMaintSummary] = useState("");
  const [maintCost, setMaintCost] = useState("");

  // Allocation Form
  const [studentId, setStudentId] = useState("");
  const [routeName, setRouteName] = useState("Route 12 - Airport Road via Indiranagar");
  const [routeNumber, setRouteNumber] = useState("R-12");
  const [vehicleNumber, setVehicleNumber] = useState("KA-01-F-4921");
  const [driverName, setDriverName] = useState("Mr. Manjunath S");
  const [driverContact, setDriverContact] = useState("+91 98450 77889");
  const [pickupPoint, setPickupPoint] = useState("Sony Signal Koramangala");
  const [pickupTime, setPickupTime] = useState("07:30 AM");
  const [dropTime, setDropTime] = useState("05:15 PM");

  const fetchAllocations = async () => {
    try {
      setLoading(true);
      setTransportError(null);
      const res = await fetch("/api/admin/transport", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setTransportError(json.error || `Unable to load transport workspace (HTTP ${res.status}).`);
        return;
      }
      if (json.data) {
        setAllocations(json.data);
        setCatalog(json.catalog || []);
        setVehicles(json.vehicles || []);
        setMaintenance(json.maintenance || []);
        setExpiryAlerts(json.expiryAlerts || []);
        setRosters(json.rosters || []);
      }
    } catch (err: any) {
      console.warn("Failed to load transport allocations:", err);
      setTransportError(err?.message || "Failed to load transport allocations.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAllocations();
    fetch("/api/admin/students/directory?take=200")
      .then((r) => r.json())
      .then((j) => {
        if (j.success && Array.isArray(j.data)) setDirectoryStudents(j.data);
      })
      .catch(() => {});
  }, []);

  const navigateToTab = (tab: "overview" | "allocations" | "fleet" | "routes" | "maintenance" | "team") => {
    router.push(`/admin/transport?tab=${tab}`);
  };

  const activeRoutesCount = useMemo(
    () => catalog.filter((r) => (r.status || "ACTIVE") === "ACTIVE").length,
    [catalog]
  );

  const expiredDocsCount = useMemo(
    () => expiryAlerts.filter((a) => a.severity === "EXPIRED").length,
    [expiryAlerts]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId || !routeName || !routeNumber || !vehicleNumber) return;

    try {
      const res = await fetch("/api/admin/transport", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId,
          routeName,
          routeNumber,
          vehicleNumber,
          driverName,
          driverContact,
          pickupPoint,
          pickupTime,
          dropTime,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setIsModalOpen(false);
        fetchAllocations();
      } else {
        alert(data.error || "Transport allocation failed.");
      }
    } catch (err: any) {
      alert(err.message || "Network error");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Remove this transport route allocation?")) return;
    try {
      const res = await fetch(`/api/admin/transport?id=${id}`, { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        fetchAllocations();
      }
    } catch (err: any) {
      alert(err.message);
    }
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
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B] tracking-tight">
            Transport Management
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Normalized fleet, routes, stops, compliance expiry reminders, and printable student rosters.
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          leftIcon={<Plus className="w-4 h-4" />}
          onClick={() => setIsModalOpen(true)}
        >
          Assign Transport Route
        </Button>
      </div>

      {/* Live Transport KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#64748B] uppercase">Active Routes</p>
              <h3 className="text-2xl font-bold text-[#1E293B] mt-1">
                {activeRoutesCount} <span className="text-xs font-normal text-[#64748B]">/ {catalog.length}</span>
              </h3>
              <p className="text-[11px] text-[#64748B] mt-0.5">Configured routes</p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-[#F5A000]/10 flex items-center justify-center text-[#F5A000]">
              <Route className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#64748B] uppercase">Fleet Vehicles</p>
              <h3 className="text-2xl font-bold text-[#123B5A] mt-1">{vehicles.length} Vehicles</h3>
              <p className="text-[11px] text-[#64748B] mt-0.5 font-medium">
                {vehicles.filter((v) => v.status === "ACTIVE").length} active in service
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-[#123B5A]/10 flex items-center justify-center text-[#123B5A]">
              <Bus className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#64748B] uppercase">Allocated Students</p>
              <h3 className="text-2xl font-bold text-[#F5A000] mt-1">{allocations.length} Active</h3>
              <p className="text-[11px] text-[#64748B] mt-0.5">Transit Pass Holders</p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-[#FEF3C7] flex items-center justify-center text-[#F5A000]">
              <Navigation className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#E2E8F0]">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[#64748B] uppercase">Compliance Alerts</p>
              <h3 className={`text-2xl font-bold mt-1 ${expiryAlerts.length > 0 ? "text-rose-600" : "text-[#16A34A]"}`}>
                {expiryAlerts.length} Due
              </h3>
              <p className="text-[11px] text-[#64748B] mt-0.5 font-medium">
                {expiredDocsCount} expired • 30-day window
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-rose-50 flex items-center justify-center text-rose-600">
              <ShieldAlert className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Subscription / Entitlement / Load Errors */}
      {transportError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{transportError}</span>
        </div>
      )}

      {/* Compliance Expiry Reminders Banner */}
      {expiryAlerts.length > 0 && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs space-y-1.5">
          <div className="font-bold text-rose-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Vehicle Insurance / Permit / Fitness / PUC Expiry Reminders ({expiryAlerts.length})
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

      {/* Module Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#E2E8F0]">
        <button
          onClick={() => navigateToTab("overview")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === "overview"
              ? "border-emerald-600 text-emerald-700"
              : "border-transparent text-[#64748B] hover:text-[#1E293B]"
          }`}
        >
          <Bus className="w-4 h-4" />
          Overview
        </button>
        <button
          onClick={() => navigateToTab("allocations")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === "allocations"
              ? "border-emerald-600 text-emerald-700"
              : "border-transparent text-[#64748B] hover:text-[#1E293B]"
          }`}
        >
          <Navigation className="w-4 h-4" />
          Student Route Allocations ({allocations.length})
        </button>
        <button
          onClick={() => navigateToTab("fleet")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === "fleet"
              ? "border-emerald-600 text-emerald-700"
              : "border-transparent text-[#64748B] hover:text-[#1E293B]"
          }`}
        >
          <Bus className="w-4 h-4" />
          Vehicles, Drivers &amp; Compliance ({catalog.length})
        </button>
        <button
          onClick={() => navigateToTab("routes")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === "routes"
              ? "border-emerald-600 text-emerald-700"
              : "border-transparent text-[#64748B] hover:text-[#1E293B]"
          }`}
        >
          <Route className="w-4 h-4" />
          Stops &amp; Printable Rosters
        </button>
        <button
          onClick={() => navigateToTab("maintenance")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === "maintenance"
              ? "border-emerald-600 text-emerald-700"
              : "border-transparent text-[#64748B] hover:text-[#1E293B]"
          }`}
        >
          <CheckCircle2 className="w-4 h-4" />
          Maintenance &amp; Reports ({maintenance.length})
        </button>
        <button
          onClick={() => navigateToTab("team")}
          className={`pb-3 px-4 text-xs font-bold border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
            activeTab === "team"
              ? "border-emerald-600 text-emerald-700"
              : "border-transparent text-[#64748B] hover:text-[#1E293B]"
          }`}
        >
          <Bus className="w-4 h-4" />
          Department Team
        </button>
      </div>

      {activeTab === "team" && (
        <DepartmentStaffPanel departmentRole="TRANSPORT_OFFICER" departmentLabel="Transport Officer" />
      )}

      {activeTab === "overview" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card>
            <CardContent className="p-4">
              <span className="text-xs font-bold uppercase text-[#64748B]">Allocated Students</span>
              <h3 className="text-2xl font-black text-[#1E293B] mt-1">{allocations.length}</h3>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <span className="text-xs font-bold uppercase text-[#64748B]">Configured Routes / Vehicles</span>
              <h3 className="text-2xl font-black text-[#123B5A] mt-1">{catalog.length} / {vehicles.length}</h3>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <span className="text-xs font-bold uppercase text-[#64748B]">Maintenance Records</span>
              <h3 className="text-2xl font-black text-[#D97706] mt-1">{maintenance.length}</h3>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === "maintenance" && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-bold text-[#1E293B]">Log Vehicle Maintenance</CardTitle>
            </CardHeader>
            <CardContent>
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
                      vehicleNumber: maintVehicle,
                      summary: maintSummary,
                      cost: maintCost ? parseFloat(maintCost) : 0,
                    }),
                  });
                  const j = await res.json();
                  if (j.success) {
                    setMaintSummary("");
                    setMaintCost("");
                    fetchAllocations();
                  } else {
                    alert(j.error || "Failed to log maintenance.");
                  }
                }}
              >
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Vehicle Number</label>
                  <Input value={maintVehicle} onChange={(e) => setMaintVehicle(e.target.value)} required />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Summary</label>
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
                    placeholder="3500"
                  />
                </div>
                <Button type="submit" size="sm" variant="primary">
                  Save Record
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Vehicle</TableHead>
                    <TableHead>Summary</TableHead>
                    <TableHead>Cost</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {maintenance.length === 0 ? (
                    <TableEmpty colSpan={6} message="No maintenance records logged yet." />
                  ) : (
                    maintenance.map((m: any) => (
                      <TableRow key={m.id}>
                        <TableCell className="font-mono text-xs font-bold">{m.vehicleNumber}</TableCell>
                        <TableCell className="text-xs">{m.summary}</TableCell>
                        <TableCell className="text-xs font-semibold">₹{Number(m.cost || 0).toLocaleString()}</TableCell>
                        <TableCell>
                          <Badge variant={m.status === "COMPLETED" ? "success" : "warning"}>{m.status}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-[#64748B]">
                          {new Date(m.createdAt).toLocaleDateString()}
                        </TableCell>
                        <TableCell className="text-right">
                          {m.status !== "COMPLETED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                await fetch("/api/admin/transport", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    type: "UPDATE_MAINTENANCE",
                                    id: m.id,
                                    status: "COMPLETED",
                                  }),
                                });
                                fetchAllocations();
                              }}
                            >
                              Complete
                            </Button>
                          )}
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
        <Card className="border-[#E2E8F0]">
          <CardHeader className="p-4 border-b border-[#E2E8F0]">
            <CardTitle className="text-sm font-bold text-[#1E293B]">
              Assigned Student Fleet Routes ({allocations.length})
            </CardTitle>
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
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-8 text-sm text-[#64748B]">
                      Loading transport allocations...
                    </TableCell>
                  </TableRow>
                ) : allocations.length === 0 ? (
                  <TableEmpty colSpan={7} message="No student transport route assignments recorded." />
                ) : (
                  allocations.map((a) => (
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
                            className="text-xs text-[#DC2626] border-[#DC2626]/30 hover:bg-[#DC2626]/10"
                            onClick={() => handleDelete(a.id)}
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
          <Card className="border-[#E2E8F0]">
            <CardHeader className="p-4 border-b border-[#E2E8F0]">
              <CardTitle className="text-sm font-bold text-[#1E293B]">
                {editingCatalogId
                  ? "Edit Vehicle, Driver, Attendant, Compliance & Route"
                  : "Register Vehicle, Driver, Attendant, Compliance & Route"}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4">
              <form
                className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const cap = parseInt(catCapacity, 10);
                  if (!catRouteNo.trim() || !catRouteName.trim() || !catVehicleNo.trim() || !catDriverName.trim() || isNaN(cap) || cap <= 0) {
                    alert("Route number, route name, vehicle plate, driver name, and positive capacity are required.");
                    return;
                  }
                  const stopsArr = catStops
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean);

                  // Save vehicle compliance fields first, then route & stops
                  const vehRes = await fetch("/api/admin/transport", {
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
                  const vehJson = await vehRes.json();
                  if (!vehJson.success) {
                    alert(vehJson.error || "Failed to save vehicle compliance details.");
                    return;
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
                      attendantName: catAttendantName.trim() || undefined,
                      attendantContact: catAttendantContact.trim() || undefined,
                      stops: stopsArr,
                      status: catStatus,
                    }),
                  });
                  const j = await res.json();
                  if (j.success) {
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
                    fetchAllocations();
                  } else {
                    alert(j.error || "Failed to save vehicle/route.");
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
                <div className="md:col-span-3">
                  <label className="block text-[11px] font-bold text-[#64748B] mb-1">Stops (comma-separated)</label>
                  <Input value={catStops} onChange={(e) => setCatStops(e.target.value)} placeholder="Stop A, Stop B, Campus" />
                </div>
                <div className="flex gap-2 items-center">
                  <select
                    value={catStatus}
                    onChange={(e) => setCatStatus(e.target.value as any)}
                    className="px-2.5 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="MAINTENANCE">MAINTENANCE</option>
                    <option value="INACTIVE">INACTIVE</option>
                  </select>
                  <Button type="submit" size="sm" variant="primary">
                    {editingCatalogId ? "Update" : "Save"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {catalog.length === 0 ? (
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-6 text-center text-xs text-[#64748B]">
                No vehicles or routes configured yet. Register your first vehicle and route above.
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {catalog.map((bus: any) => {
                const usedSeats = allocations.filter(
                  (a) => a.vehicleNumber === bus.vehicleNumber && a.routeNumber === bus.routeNumber
                ).length;
                const busAlerts = expiryAlerts.filter((al) => al.vehicleNumber === bus.vehicleNumber);
                return (
                  <Card key={bus.id} className="border-[#E2E8F0]">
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
                      <div className="text-[11px] text-[#64748B]">
                        Attendant: <strong className="text-[#1E293B]">{bus.attendantName || "—"}</strong>{" "}
                        {bus.attendantContact ? `(${bus.attendantContact})` : ""}
                      </div>
                      <div className="grid grid-cols-2 gap-1 text-[10px] text-slate-600 bg-slate-50 p-2 rounded">
                        <span>Ins: {bus.insuranceExpiry || "—"}</span>
                        <span>Permit: {bus.permitExpiry || "—"}</span>
                        <span>Fitness: {bus.fitnessExpiry || "—"}</span>
                        <span>PUC: {bus.pucExpiry || "—"}</span>
                      </div>
                      {busAlerts.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {busAlerts.map((al, idx) => (
                            <Badge key={idx} variant={al.severity === "EXPIRED" ? "destructive" : "warning"}>
                              {al.documentType} {al.severity === "EXPIRED" ? "Expired" : `${al.daysRemaining}d`}
                            </Badge>
                          ))}
                        </div>
                      )}
                      <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-between">
                        <div>
                          <p className="text-[11px] font-medium text-[#1E293B]">{bus.driverName}</p>
                          <p className="text-[10px] text-[#F5A000]">{bus.driverContact || "—"}</p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingCatalogId(bus.id);
                            const matchedVeh = vehicles.find(
                              (v) => String(v.vehicleNumber || "").toUpperCase() === String(bus.vehicleNumber || "").toUpperCase()
                            );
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
          {rosters.length === 0 && catalog.length === 0 ? (
            <Card className="border-[#E2E8F0]">
              <CardContent className="p-6 text-center text-xs text-[#64748B]">
                No routes configured yet. Add routes and stops in the Vehicles, Drivers &amp; Compliance tab.
              </CardContent>
            </Card>
          ) : (
            (rosters.length > 0 ? rosters : catalog).map((r: any) => {
              const stopsList = Array.isArray(r.stops) ? r.stops : [];
              const studentsCount = r.students?.length ?? 0;
              return (
                <Card key={r.routeId || r.id || r.routeNumber} className="border-[#E2E8F0]">
                  <CardHeader className="p-4 border-b border-[#E2E8F0] bg-[#F8FAFC]">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-xs bg-[#F5A000]/10 text-[#F5A000] px-2 py-0.5 rounded uppercase">
                          {r.routeNumber}
                        </span>
                        <h4 className="text-sm font-bold text-[#1E293B] mt-1">{r.routeName}</h4>
                        <p className="text-[11px] text-[#64748B] mt-0.5">
                          Driver: {r.driverName} ({r.driverContact || "—"}) • Attendant: {r.attendantName || "—"} •{" "}
                          <strong>{studentsCount} students</strong>
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-[#64748B] bg-white border px-2.5 py-1 rounded">
                          {r.vehicleNumber}
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setPrintableRoster(r)}
                        >
                          <Printer className="w-3.5 h-3.5 mr-1.5" />
                          Route Roster ({studentsCount})
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => exportRosterCsv(r)}
                        >
                          <Download className="w-3.5 h-3.5 mr-1.5" />
                          CSV
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="p-4">
                    {stopsList.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        {stopsList.map((stopItem: any, idx: number) => {
                          const stopName = typeof stopItem === "string" ? stopItem : stopItem.stopName;
                          return (
                            <div key={idx} className="p-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-xs">
                              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#123B5A]">
                                <span className="w-4 h-4 rounded-full bg-[#123B5A] text-white flex items-center justify-center text-[10px]">
                                  {idx + 1}
                                </span>
                                <span className="truncate">{stopName}</span>
                              </div>
                            </div>
                          );
                        })}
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

      {/* Printable Route Roster Modal */}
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
                  {printableRoster.driverName} ({printableRoster.driverContact}) • Attendant:{" "}
                  {printableRoster.attendantName} ({printableRoster.attendantContact})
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

            <div className="max-h-96 overflow-y-auto print:max-h-none print:overflow-visible border border-slate-200 rounded-lg">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Student</TableHead>
                    <TableHead>Class</TableHead>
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
                        <TableCell>
                          {st.pickupTime} / {st.dropTime}
                        </TableCell>
                        <TableCell className="font-mono">{st.contactPhone}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </Modal>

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

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Route Number *</label>
              <Input value={routeNumber} onChange={(e) => setRouteNumber(e.target.value)} required />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#1E293B] block mb-1">Vehicle Plate # *</label>
              <Input value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} required />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">Route Name &amp; Destination *</label>
            <Input value={routeName} onChange={(e) => setRouteName(e.target.value)} required />
          </div>

          <div>
            <label className="text-xs font-semibold text-[#1E293B] block mb-1">Pickup Stop / Location</label>
            <Input value={pickupPoint} onChange={(e) => setPickupPoint(e.target.value)} />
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
    </div>
  );
}
