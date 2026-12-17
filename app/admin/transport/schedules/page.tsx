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

export default function SchedulesPage() {
  const { profile } = useInstitution();
  const institutionId = profile?.id;
  const [schedules, setSchedules] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [attendants, setAttendants] = useState<any[]>([]);
  const [routes, setRoutes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    routeId: "",
    vehicleId: "",
    driverId: "",
    attendantId: "",
    effectiveFrom: "",
    effectiveTo: "",
    status: "ACTIVE",
  });

  const fetchAll = useCallback(async () => {
    if (!institutionId) return;
    try {
      setLoading(true);
      setError(null);
      setAccessDenied(false);
      const fetchJson = async (url: string) => {
        const r = await fetch(url);
        return { status: r.status, json: await r.json() };
      };
      const [vRes, dRes, aRes, rRes, sRes] = await Promise.all([
        fetchJson(`/api/admin/transport/vehicles?institutionId=${institutionId}`),
        fetchJson(`/api/admin/transport/drivers?institutionId=${institutionId}`),
        fetchJson(`/api/admin/transport/attendants?institutionId=${institutionId}`),
        fetchJson(`/api/admin/transport/routes?institutionId=${institutionId}`),
        fetchJson(`/api/admin/transport/schedules?institutionId=${institutionId}`),
      ]);
      if (vRes.json.success) setVehicles(vRes.json.data);
      if (dRes.json.success) setDrivers(dRes.json.data);
      if (aRes.json.success) setAttendants(aRes.json.data);
      if (rRes.json.success) setRoutes(rRes.json.data);
      if (sRes.json.success) setSchedules(sRes.json.data);
      else {
        const formatted = formatTransportAccessError(sRes.json.error, sRes.status);
        if (sRes.status === 403 || sRes.status === 402) {
          setAccessDenied(true);
          setError(formatted);
        } else {
          setError(formatted);
        }
      }
    } catch (e) {
      setError("Failed to load schedules");
    } finally {
      setLoading(false);
    }
  }, [institutionId]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!institutionId) return;
    try {
      const method = editId ? "PUT" : "POST";
      const url = editId ? `/api/admin/transport/schedules/${editId}` : `/api/admin/transport/schedules`;
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routeId: formData.routeId,
          vehicleId: formData.vehicleId,
          driverId: formData.driverId,
          attendantId: formData.attendantId || undefined,
          effectiveFrom: formData.effectiveFrom,
          effectiveTo: formData.effectiveTo || undefined,
          status: formData.status,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setIsModalOpen(false);
        setEditId(null);
        setFormData({ routeId: "", vehicleId: "", driverId: "", attendantId: "", effectiveFrom: "", effectiveTo: "", status: "ACTIVE" });
        fetchAll();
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
      setError("Failed to save schedule");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this schedule?")) return;
    try {
      const res = await fetch(`/api/admin/transport/schedules/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) fetchAll();
      else {
        const formatted = formatTransportAccessError(json.error, res.status);
        setError(formatted);
      }
    } catch (e) {
      setError("Failed to delete schedule");
    }
  };

  const handleEdit = (schedule: any) => {
    setEditId(schedule.id);
    setFormData({
      routeId: schedule.routeId,
      vehicleId: schedule.vehicleId,
      driverId: schedule.driverId,
      attendantId: schedule.attendantId || "",
      effectiveFrom: schedule.effectiveFrom ? new Date(schedule.effectiveFrom).toISOString().split("T")[0] : "",
      effectiveTo: schedule.effectiveTo ? new Date(schedule.effectiveTo).toISOString().split("T")[0] : "",
      status: schedule.status,
    });
    setIsModalOpen(true);
  };

  const handleCancel = () => {
    setIsModalOpen(false);
    setEditId(null);
    setFormData({ routeId: "", vehicleId: "", driverId: "", attendantId: "", effectiveFrom: "", effectiveTo: "", status: "ACTIVE" });
  };

  const totalSchedules = schedules.length;
  const activeSchedules = schedules.filter((s) => s.status === "ACTIVE").length;
  const inactiveSchedules = schedules.filter((s) => s.status === "INACTIVE").length;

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
          <Button variant="outline" onClick={() => { setAccessDenied(false); setError(null); fetchAll(); }}>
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
          <h1 className="text-xl font-bold text-[#1E293B]">Schedule Management</h1>
          <p className="text-sm text-[#64748B]">Assign vehicles, drivers, and attendants to routes with effective dates.</p>
        </div>
        <Button onClick={() => { setEditId(null); setFormData({ routeId: "", vehicleId: "", driverId: "", attendantId: "", effectiveFrom: "", effectiveTo: "", status: "ACTIVE" }); setIsModalOpen(true); }}>
          <Plus className="w-4 h-4" /> Create Schedule
        </Button>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded bg-[#FEE2E2] border border-[#EF4444] text-xs text-[#991B1B]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Total Schedules</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#1E293B]">{totalSchedules}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Active</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#15803d]">{activeSchedules}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Inactive</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#b45309]">{inactiveSchedules}</div>
          </CardContent>
        </Card>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-20">Route</TableHead>
              <TableHead className="w-20">Vehicle</TableHead>
              <TableHead className="w-24">Driver</TableHead>
              <TableHead className="w-24">Attendant</TableHead>
              <TableHead className="w-24">Effective From</TableHead>
              <TableHead className="w-24">Effective To</TableHead>
              <TableHead className="w-16">Status</TableHead>
              <TableHead className="w-32">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {schedules.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="h-24 text-center text-[#64748B]">
                  No schedules defined.
                </TableCell>
              </TableRow>
            ) : (
              schedules.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="text-xs font-medium">{s.route?.routeNumber || "—"} {s.route?.routeName || ""}</TableCell>
                  <TableCell className="text-xs">{s.vehicle?.vehicleNumber || "—"}</TableCell>
                  <TableCell className="text-xs">{s.driver?.fullName || "—"}</TableCell>
                  <TableCell className="text-xs">{s.attendant?.fullName || "—"}</TableCell>
                  <TableCell className="text-xs">{s.effectiveFrom ? new Date(s.effectiveFrom).toLocaleDateString() : "—"}</TableCell>
                  <TableCell className="text-xs">{s.effectiveTo ? new Date(s.effectiveTo).toLocaleDateString() : "—"}</TableCell>
                  <TableCell>
                    <Badge variant={s.status === "ACTIVE" ? "success" : "secondary"}>{s.status}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => handleEdit(s)}>
                        <Edit className="w-3 h-3" />
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => handleDelete(s.id)}>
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

      <Modal isOpen={isModalOpen} onClose={handleCancel} title={editId ? "Edit Schedule" : "Create Schedule"}>
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-w-md">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Route</label>
              <select value={formData.routeId} onChange={(e) => setFormData({ ...formData, routeId: e.target.value })} className="w-full px-3 py-2 border border-[#E2E8F0] rounded bg-white text-sm" required>
                <option value="">Select route</option>
                {routes.map((r) => (<option key={r.id} value={r.id}>{r.routeNumber} - {r.routeName}</option>))}
              </select>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Vehicle</label>
              <select value={formData.vehicleId} onChange={(e) => setFormData({ ...formData, vehicleId: e.target.value })} className="w-full px-3 py-2 border border-[#E2E8F0] rounded bg-white text-sm" required>
                <option value="">Select vehicle</option>
                {vehicles.map((v) => (<option key={v.id} value={v.id}>{v.vehicleNumber}</option>))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Driver</label>
              <select value={formData.driverId} onChange={(e) => setFormData({ ...formData, driverId: e.target.value })} className="w-full px-3 py-2 border border-[#E2E8F0] rounded bg-white text-sm" required>
                <option value="">Select driver</option>
                {drivers.map((d) => (<option key={d.id} value={d.id}>{d.fullName}</option>))}
              </select>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Attendant</label>
              <select value={formData.attendantId} onChange={(e) => setFormData({ ...formData, attendantId: e.target.value })} className="w-full px-3 py-2 border border-[#E2E8F0] rounded bg-white text-sm">
                <option value="">None</option>
                {attendants.map((a) => (<option key={a.id} value={a.id}>{a.fullName}</option>))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Effective From</label>
              <Input type="date" value={formData.effectiveFrom} onChange={(e) => setFormData({ ...formData, effectiveFrom: e.target.value })} required />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Effective To</label>
              <Input type="date" value={formData.effectiveTo} onChange={(e) => setFormData({ ...formData, effectiveTo: e.target.value })} />
            </div>
          </div>
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#1E293B] block">Status</label>
            <select value={formData.status} onChange={(e) => setFormData({ ...formData, status: e.target.value })} className="w-full px-3 py-2 border border-[#E2E8F0] rounded bg-white text-sm">
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="outline" onClick={handleCancel}>
              <X className="w-3 h-3 mr-1" /> Cancel
            </Button>
            <Button type="submit" variant="primary">
              {editId ? "Update" : "Create"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
