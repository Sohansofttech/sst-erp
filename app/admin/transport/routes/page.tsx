"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { Plus, Trash2, Edit, X, AlertCircle, RefreshCw, MapPin } from "lucide-react";
import { useInstitution } from "@/lib/store";
import { formatTransportAccessError } from "@/lib/services/transport-ui-error";

export default function RoutesPage() {
  const { profile } = useInstitution();
  const institutionId = profile?.id;
  const [routes, setRoutes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    routeNumber: "",
    routeName: "",
    status: "ACTIVE",
    stops: [] as Array<{ stopNumber: number; stopName: string; pickupTime: string; dropTime: string }>,
  });

  const fetchRoutes = useCallback(async () => {
    if (!institutionId) return;
    try {
      setLoading(true);
      setError(null);
      setAccessDenied(false);
      const res = await fetch(`/api/admin/transport/routes?institutionId=${institutionId}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (json.success) {
        setRoutes(json.data);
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
      setError("Failed to load routes");
    } finally {
      setLoading(false);
    }
  }, [institutionId]);

  useEffect(() => {
    fetchRoutes();
  }, [fetchRoutes]);

  const addStop = () => {
    setFormData((prev) => ({
      ...prev,
      stops: [...prev.stops, { stopNumber: prev.stops.length + 1, stopName: "", pickupTime: "", dropTime: "" }],
    }));
  };

  const removeStop = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      stops: prev.stops.filter((_, i) => i !== index).map((s, i) => ({ ...s, stopNumber: i + 1 })),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!institutionId) return;
    try {
      const method = editId ? "PUT" : "POST";
      const url = editId ? `/api/admin/transport/routes/${editId}` : `/api/admin/transport/routes`;
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routeNumber: formData.routeNumber,
          routeName: formData.routeName,
          status: formData.status,
          stops: formData.stops.filter((s) => s.stopName.trim()),
        }),
      });
      const json = await res.json();
      if (json.success) {
        setIsModalOpen(false);
        setEditId(null);
        setFormData({ routeNumber: "", routeName: "", status: "ACTIVE", stops: [] });
        fetchRoutes();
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
      setError("Failed to save route");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this route?")) return;
    try {
      const res = await fetch(`/api/admin/transport/routes/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) fetchRoutes();
      else {
        const formatted = formatTransportAccessError(json.error, res.status);
        setError(formatted);
      }
    } catch (e) {
      setError("Failed to delete route");
    }
  };

  const handleEdit = (route: any) => {
    setEditId(route.id);
    setFormData({
      routeNumber: route.routeNumber,
      routeName: route.routeName,
      status: route.status,
      stops: (route.stops || []).map((s: any, i: number) => ({
        stopNumber: i + 1,
        stopName: s.stopName,
        pickupTime: s.pickupTime || "",
        dropTime: s.dropTime || "",
      })),
    });
    setIsModalOpen(true);
  };

  const handleCancel = () => {
    setIsModalOpen(false);
    setEditId(null);
    setFormData({ routeNumber: "", routeName: "", status: "ACTIVE", stops: [] });
  };

  const totalRoutes = routes.length;
  const activeRoutes = routes.filter((r) => r.status === "ACTIVE").length;
  const inactiveRoutes = routes.filter((r) => r.status === "INACTIVE").length;
  const totalStops = routes.reduce((sum, r) => sum + (r.stops?.length || 0), 0);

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
          <Button variant="outline" onClick={() => { setAccessDenied(false); setError(null); fetchRoutes(); }}>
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
          <h1 className="text-xl font-bold text-[#1E293B]">Route Management</h1>
          <p className="text-sm text-[#64748B]">Manage transport routes, stops, and schedules.</p>
        </div>
        <Button onClick={() => { setEditId(null); setFormData({ routeNumber: "", routeName: "", status: "ACTIVE", stops: [] }); setIsModalOpen(true); }}>
          <Plus className="w-4 h-4" /> Create Route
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
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Total Routes</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#1E293B]">{totalRoutes}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Active</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#15803d]">{activeRoutes}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Inactive</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#b45309]">{inactiveRoutes}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Total Stops</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#3b82f6]">{totalStops}</div>
          </CardContent>
        </Card>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-20">Route Number</TableHead>
              <TableHead>Route Name</TableHead>
              <TableHead className="w-20">Stops</TableHead>
              <TableHead className="w-20">Status</TableHead>
              <TableHead className="w-32">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {routes.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-[#64748B]">
                  No routes defined.
                </TableCell>
              </TableRow>
            ) : (
              routes.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium text-[#1E293B]">{r.routeNumber}</TableCell>
                  <TableCell>{r.routeName}</TableCell>
                  <TableCell className="text-xs">{r.stops?.length || 0}</TableCell>
                  <TableCell>
                    <Badge variant={r.status === "ACTIVE" ? "success" : "secondary"}>{r.status}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => handleEdit(r)}>
                        <Edit className="w-3 h-3" />
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => handleDelete(r.id)}>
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

      <Modal isOpen={isModalOpen} onClose={handleCancel} title={editId ? "Edit Route" : "Create Route"}>
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-w-md">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#1E293B] block">Route Number</label>
            <Input value={formData.routeNumber} onChange={(e) => setFormData({ ...formData, routeNumber: e.target.value })} placeholder="e.g. R-12" required />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#1E293B] block">Route Name</label>
            <Input value={formData.routeName} onChange={(e) => setFormData({ ...formData, routeName: e.target.value })} placeholder="e.g. Route 12 - Airport Road" required />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#1E293B] block">Status</label>
            <select value={formData.status} onChange={(e) => setFormData({ ...formData, status: e.target.value })} className="w-full px-3 py-2 border border-[#E2E8F0] rounded bg-white text-sm">
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </div>
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#1E293B] block flex items-center gap-1">
              <MapPin className="w-3 h-3" /> Stops ({formData.stops.length})
            </label>
            <div className="space-y-2">
              {formData.stops.map((stop, index) => (
                <div key={index} className="flex items-center gap-2 p-2 border border-[#E2E8F0] rounded bg-[#F8FAFC]">
                  <Input value={stop.stopName} onChange={(e) => { const s = [...formData.stops]; s[index].stopName = e.target.value; setFormData({ ...formData, stops: s }); }} placeholder="Stop name" className="flex-1 text-xs" />
                  <Input value={stop.pickupTime} onChange={(e) => { const s = [...formData.stops]; s[index].pickupTime = e.target.value; setFormData({ ...formData, stops: s }); }} placeholder="Pickup" className="w-24 text-xs" />
                  <Input value={stop.dropTime} onChange={(e) => { const s = [...formData.stops]; s[index].dropTime = e.target.value; setFormData({ ...formData, stops: s }); }} placeholder="Drop" className="w-24 text-xs" />
                  <Button type="button" size="sm" variant="destructive" onClick={() => removeStop(index)}>
                    <X className="w-3 h-3" />
                  </Button>
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={addStop}>
                <Plus className="w-3 h-3 mr-1" /> Add Stop
              </Button>
            </div>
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
