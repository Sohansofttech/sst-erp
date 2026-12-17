"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { Plus, Trash2, Edit, X, AlertCircle, RefreshCw } from "lucide-react";
import { useInstitution } from "@/lib/store";
import { formatTransportAccessError } from "@/lib/services/transport-ui-error";

export default function VehiclesPage() {
  const { profile } = useInstitution();
  const institutionId = profile?.id;
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    vehicleNumber: "",
    routeNumber: "",
    routeName: "",
    capacity: "40",
    driverId: "",
    attendantId: "",
    status: "ACTIVE",
    insuranceExpiry: "",
    fitnessExpiry: "",
    registrationExpiry: "",
  });
  const [drivers, setDrivers] = useState<any[]>([]);
  const [attendants, setAttendants] = useState<any[]>([]);

  const fetchVehicles = useCallback(async () => {
    if (!institutionId) return;
    try {
      setLoading(true);
      setError(null);
      setAccessDenied(false);
      const res = await fetch(`/api/admin/transport/vehicles?institutionId=${institutionId}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (json.success) {
        setVehicles(json.data);
      } else {
        const formatted = formatTransportAccessError(json.error, res.status);
        if (res.status === 403 || res.status === 402) {
          setAccessDenied(true);
          setError(formatted);
        } else {
          setError(formatted);
        }
      }
    } catch (e) {
      setError("Failed to load vehicles");
    } finally {
      setLoading(false);
    }
  }, [institutionId]);

  const fetchDriversAndAttendants = useCallback(async () => {
    if (!institutionId) return;
    try {
      const [dRes, aRes] = await Promise.all([
        fetch(`/api/admin/transport/drivers?institutionId=${institutionId}`)
          .then((r) => (r.ok ? r.json() : { success: false }))
          .catch(() => ({ success: false })),
        fetch(`/api/admin/transport/attendants?institutionId=${institutionId}`)
          .then((r) => (r.ok ? r.json() : { success: false }))
          .catch(() => ({ success: false })),
      ]);
      if (dRes?.success && Array.isArray(dRes.data)) setDrivers(dRes.data);
      if (aRes?.success && Array.isArray(aRes.data)) setAttendants(aRes.data);
    } catch {
      // Optional driver/attendant dropdowns degrade cleanly when enhancement migration is pending
    }
  }, [institutionId]);

  useEffect(() => {
    fetchVehicles();
    fetchDriversAndAttendants();
  }, [fetchVehicles, fetchDriversAndAttendants]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!institutionId) return;
    try {
      const method = editId ? "PUT" : "POST";
      const url = editId ? `/api/admin/transport/vehicles/${editId}` : `/api/admin/transport/vehicles`;
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vehicleNumber: formData.vehicleNumber,
          routeNumber: formData.routeNumber || undefined,
          routeName: formData.routeName || undefined,
          capacity: Number(formData.capacity),
          driverId: formData.driverId || undefined,
          attendantId: formData.attendantId || undefined,
          status: formData.status,
          insuranceExpiry: formData.insuranceExpiry || undefined,
          fitnessExpiry: formData.fitnessExpiry || undefined,
          registrationExpiry: formData.registrationExpiry || undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setIsModalOpen(false);
        setEditId(null);
        setFormData({
          vehicleNumber: "", routeNumber: "", routeName: "", capacity: "40",
          driverId: "", attendantId: "", status: "ACTIVE",
          insuranceExpiry: "", fitnessExpiry: "", registrationExpiry: "",
        });
        fetchVehicles();
      } else {
        const formatted = formatTransportAccessError(json.error, res.status);
        if (res.status === 403 || res.status === 402) {
          setAccessDenied(true);
          setError(formatted);
        } else {
          setError(formatted);
        }
      }
    } catch (e) {
      setError("Failed to save vehicle");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this vehicle?")) return;
    try {
      const res = await fetch(`/api/admin/transport/vehicles/${id}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (json.success) fetchVehicles();
      else {
        const formatted = formatTransportAccessError(json.error, res.status);
        setError(formatted);
      }
    } catch (e) {
      setError("Failed to delete vehicle");
    }
  };

  const handleEdit = (vehicle: any) => {
    setEditId(vehicle.id);
    setFormData({
      vehicleNumber: vehicle.vehicleNumber,
      routeNumber: vehicle.routeNumber || "",
      routeName: vehicle.routeName || "",
      capacity: String(vehicle.capacity),
      driverId: vehicle.driverId || "",
      attendantId: vehicle.attendantId || "",
      status: vehicle.status,
      insuranceExpiry: vehicle.insuranceExpiry || "",
      fitnessExpiry: vehicle.fitnessExpiry || "",
      registrationExpiry: vehicle.registrationExpiry || "",
    });
    setIsModalOpen(true);
  };

  const handleCancel = () => {
    setIsModalOpen(false);
    setEditId(null);
    setFormData({
      vehicleNumber: "", routeNumber: "", routeName: "", capacity: "40",
      driverId: "", attendantId: "", status: "ACTIVE",
      insuranceExpiry: "", fitnessExpiry: "", registrationExpiry: "",
    });
  };

  const totalVehicles = vehicles.length;
  const activeVehicles = vehicles.filter((v) => v.status === "ACTIVE").length;
  const maintenanceVehicles = vehicles.filter((v) => v.status === "MAINTENANCE").length;
  const inactiveVehicles = vehicles.filter((v) => v.status === "INACTIVE").length;

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#F5A000]" />
      </div>
    );
  }

  if (accessDenied) {
    return (
      <div className="p-6">
        <div className="flex flex-col items-center justify-center text-center min-h-[400px]">
          <div className="w-12 h-12 rounded-full bg-[#FEE2E2] flex items-center justify-center mb-4">
            <AlertCircle className="w-6 h-6 text-[#991B1B]" />
          </div>
          <h2 className="text-lg font-bold text-[#1E293B] mb-2">Access Denied</h2>
          <p className="text-[#64748B] mb-6 max-w-sm">{error}</p>
          <Button variant="outline" onClick={() => { setAccessDenied(false); setError(null); fetchVehicles(); }}>
            <RefreshCw className="w-3 h-3 mr-1" /> Retry
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="flex items-center gap-4 mb-6">
        <div>
          <h1 className="text-xl font-bold text-[#1E293B]">Vehicle Management</h1>
          <p className="text-sm text-[#64748B]">Manage transport vehicles, assignments, and documents.</p>
        </div>
        <Button onClick={() => { setEditId(null); setFormData({ vehicleNumber: "", routeNumber: "", routeName: "", capacity: "40", driverId: "", attendantId: "", status: "ACTIVE", insuranceExpiry: "", fitnessExpiry: "", registrationExpiry: "" }); setIsModalOpen(true); }}>
          <Plus className="w-4 h-4" /> Register Vehicle
        </Button>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded bg-[#FEE2E2] border border-[#EF4444] text-xs text-[#991B1B]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Total Vehicles</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#1E293B]">{totalVehicles}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Active</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#15803d]">{activeVehicles}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Maintenance</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#b45309]">{maintenanceVehicles}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Inactive</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#64748B]">{inactiveVehicles}</div>
          </CardContent>
        </Card>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-20">Vehicle Number</TableHead>
              <TableHead>Route</TableHead>
              <TableHead className="w-20">Capacity</TableHead>
              <TableHead className="w-24">Driver</TableHead>
              <TableHead className="w-24">Attendant</TableHead>
              <TableHead className="w-20">Status</TableHead>
              <TableHead className="w-32">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {vehicles.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-[#64748B]">
                  No vehicles registered.
                </TableCell>
              </TableRow>
            ) : (
              vehicles.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="font-medium text-[#1E293B]">{v.vehicleNumber}</TableCell>
                  <TableCell>
                    {v.routeNumber || v.routeName ? (
                      <span className="text-xs">{v.routeNumber || ""} {v.routeName || ""}</span>
                    ) : (
                      <span className="text-xs text-[#94A3B8]">Unassigned</span>
                    )}
                  </TableCell>
                  <TableCell>{v.capacity}</TableCell>
                  <TableCell className="text-xs">{v.driver?.fullName || "—"}</TableCell>
                  <TableCell className="text-xs">{v.attendant?.fullName || "—"}</TableCell>
                  <TableCell>
                    <Badge variant={v.status === "ACTIVE" ? "success" : v.status === "MAINTENANCE" ? "warning" : "secondary"}>
                      {v.status}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => handleEdit(v)}>
                        <Edit className="w-3 h-3" />
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => handleDelete(v.id)}>
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Modal isOpen={isModalOpen} onClose={handleCancel} title={editId ? "Edit Vehicle" : "Register Vehicle"}>
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-w-md">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#1E293B] block">Vehicle Number</label>
            <Input
              value={formData.vehicleNumber}
              onChange={(e) => setFormData({ ...formData, vehicleNumber: e.target.value })}
              placeholder="e.g. KA-01-F-4921"
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Route Number</label>
              <Input value={formData.routeNumber} onChange={(e) => setFormData({ ...formData, routeNumber: e.target.value })} placeholder="e.g. R-12" />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Route Name</label>
              <Input value={formData.routeName} onChange={(e) => setFormData({ ...formData, routeName: e.target.value })} placeholder="e.g. Route 12 - Airport Road" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Capacity</label>
              <Input type="number" value={formData.capacity} onChange={(e) => setFormData({ ...formData, capacity: e.target.value })} />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Status</label>
              <select value={formData.status} onChange={(e) => setFormData({ ...formData, status: e.target.value })} className="w-full px-3 py-2 border border-[#E2E8F0] rounded bg-white text-sm">
                <option value="ACTIVE">Active</option>
                <option value="MAINTENANCE">Maintenance</option>
                <option value="INACTIVE">Inactive</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Driver</label>
              <select value={formData.driverId} onChange={(e) => setFormData({ ...formData, driverId: e.target.value })} className="w-full px-3 py-2 border border-[#E2E8F0] rounded bg-white text-sm">
                <option value="">None</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName} ({d.employeeId})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Attendant</label>
              <select value={formData.attendantId} onChange={(e) => setFormData({ ...formData, attendantId: e.target.value })} className="w-full px-3 py-2 border border-[#E2E8F0] rounded bg-white text-sm">
                <option value="">None</option>
                {attendants.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName} ({a.employeeId})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Insurance Expiry</label>
              <Input type="date" value={formData.insuranceExpiry} onChange={(e) => setFormData({ ...formData, insuranceExpiry: e.target.value })} />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Fitness Expiry</label>
              <Input type="date" value={formData.fitnessExpiry} onChange={(e) => setFormData({ ...formData, fitnessExpiry: e.target.value })} />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Registration Expiry</label>
              <Input type="date" value={formData.registrationExpiry} onChange={(e) => setFormData({ ...formData, registrationExpiry: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="outline" onClick={handleCancel}>
              <X className="w-3 h-3 mr-1" /> Cancel
            </Button>
            <Button type="submit" variant="primary">
              {editId ? "Update" : "Register"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
