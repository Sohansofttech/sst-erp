"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Plus, Trash2, Edit, X, AlertCircle, RefreshCw } from "lucide-react";
import { useInstitution } from "@/lib/store";
import { formatTransportAccessError } from "@/lib/services/transport-ui-error";

export default function DriversPage() {
  const { profile } = useInstitution();
  const institutionId = profile?.id;
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    staffId: "",
    employeeId: "",
    fullName: "",
    phone: "",
    email: "",
    licenseNumber: "",
    licenseExpiry: "",
    badgeNumber: "",
    status: "ACTIVE",
  });

  const fetchDrivers = useCallback(async () => {
    if (!institutionId) return;
    try {
      setLoading(true);
      setError(null);
      setAccessDenied(false);
      const res = await fetch(`/api/admin/transport/drivers?institutionId=${institutionId}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (json.success) {
        setDrivers(json.data);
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
      setError("Failed to load drivers");
    } finally {
      setLoading(false);
    }
  }, [institutionId]);

  useEffect(() => {
    fetchDrivers();
  }, [fetchDrivers]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!institutionId) return;
    try {
      const method = editId ? "PUT" : "POST";
      const url = editId ? `/api/admin/transport/drivers/${editId}` : `/api/admin/transport/drivers`;
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          staffId: formData.staffId || undefined,
          employeeId: formData.employeeId,
          fullName: formData.fullName,
          phone: formData.phone,
          email: formData.email || undefined,
          licenseNumber: formData.licenseNumber,
          licenseExpiry: formData.licenseExpiry || undefined,
          badgeNumber: formData.badgeNumber || undefined,
          status: formData.status,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setIsModalOpen(false);
        setEditId(null);
        setFormData({ staffId: "", employeeId: "", fullName: "", phone: "", email: "", licenseNumber: "", licenseExpiry: "", badgeNumber: "", status: "ACTIVE" });
        fetchDrivers();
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
      setError("Failed to save driver");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this driver?")) return;
    try {
      const res = await fetch(`/api/admin/transport/drivers/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) fetchDrivers();
      else {
        const formatted = formatTransportAccessError(json.error, res.status);
        setError(formatted);
      }
    } catch (e) {
      setError("Failed to delete driver");
    }
  };

  const handleEdit = (driver: any) => {
    setEditId(driver.id);
    setFormData({
      staffId: driver.staffId || "",
      employeeId: driver.employeeId,
      fullName: driver.fullName,
      phone: driver.phone,
      email: driver.email || "",
      licenseNumber: driver.licenseNumber,
      licenseExpiry: driver.licenseExpiry || "",
      badgeNumber: driver.badgeNumber || "",
      status: driver.status,
    });
    setIsModalOpen(true);
  };

  const handleCancel = () => {
    setIsModalOpen(false);
    setEditId(null);
    setFormData({ staffId: "", employeeId: "", fullName: "", phone: "", email: "", licenseNumber: "", licenseExpiry: "", badgeNumber: "", status: "ACTIVE" });
  };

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
          <Button variant="outline" onClick={() => { setAccessDenied(false); setError(null); fetchDrivers(); }}>
            <RefreshCw className="w-3 h-3 mr-1" /> Retry
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="flex items-center gap-4 mb-6">
        <h1 className="text-xl font-bold text-[#1E293B]">Driver Management</h1>
        <Button onClick={() => { setEditId(null); setFormData({ staffId: "", employeeId: "", fullName: "", phone: "", email: "", licenseNumber: "", licenseExpiry: "", badgeNumber: "", status: "ACTIVE" }); setIsModalOpen(true); }}>
          <Plus className="w-4 h-4" /> Register Driver
        </Button>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded bg-[#FEE2E2] border border-[#EF4444] text-xs text-[#991B1B]">
          {error}
        </div>
      )}

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-20">Employee ID</TableHead>
              <TableHead>Full Name</TableHead>
              <TableHead className="w-24">Phone</TableHead>
              <TableHead className="w-32">License Number</TableHead>
              <TableHead className="w-20">Badge</TableHead>
              <TableHead className="w-20">Status</TableHead>
              <TableHead className="w-32">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {drivers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center text-[#64748B]">
                  No drivers registered.
                </TableCell>
              </TableRow>
            ) : (
              drivers.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium text-[#1E293B]">{d.employeeId}</TableCell>
                  <TableCell>{d.fullName}</TableCell>
                  <TableCell>{d.phone}</TableCell>
                  <TableCell className="text-xs">{d.licenseNumber}</TableCell>
                  <TableCell className="text-xs">{d.badgeNumber || "—"}</TableCell>
                  <TableCell>
                    <Badge variant={d.status === "ACTIVE" ? "success" : "secondary"}>{d.status}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => handleEdit(d)}>
                        <Edit className="w-3 h-3" />
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => handleDelete(d.id)}>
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

      <Modal isOpen={isModalOpen} onClose={handleCancel} title={editId ? "Edit Driver" : "Register Driver"}>
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-w-md">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#1E293B] block">Employee ID</label>
            <Input value={formData.employeeId} onChange={(e) => setFormData({ ...formData, employeeId: e.target.value })} placeholder="e.g. DRV-001" required />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Full Name</label>
              <Input value={formData.fullName} onChange={(e) => setFormData({ ...formData, fullName: e.target.value })} required />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Phone</label>
              <Input value={formData.phone} onChange={(e) => setFormData({ ...formData, phone: e.target.value })} required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Email</label>
              <Input type="email" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">License Number</label>
              <Input value={formData.licenseNumber} onChange={(e) => setFormData({ ...formData, licenseNumber: e.target.value })} required />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">License Expiry</label>
              <Input type="date" value={formData.licenseExpiry} onChange={(e) => setFormData({ ...formData, licenseExpiry: e.target.value })} />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Badge Number</label>
              <Input value={formData.badgeNumber} onChange={(e) => setFormData({ ...formData, badgeNumber: e.target.value })} />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[#1E293B] block">Status</label>
              <select value={formData.status} onChange={(e) => setFormData({ ...formData, status: e.target.value })} className="w-full px-3 py-2 border border-[#E2E8F0] rounded bg-white text-sm">
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
                <option value="ON_LEAVE">On Leave</option>
              </select>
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
