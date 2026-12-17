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

export default function AttendantsPage() {
  const { profile } = useInstitution();
  const institutionId = profile?.id;
  const [attendants, setAttendants] = useState<any[]>([]);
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
    badgeNumber: "",
    status: "ACTIVE",
  });

  const fetchAttendants = useCallback(async () => {
    if (!institutionId) return;
    try {
      setLoading(true);
      setError(null);
      setAccessDenied(false);
      const res = await fetch(`/api/admin/transport/attendants?institutionId=${institutionId}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (json.success) {
        setAttendants(json.data);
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
      setError("Failed to load attendants");
    } finally {
      setLoading(false);
    }
  }, [institutionId]);

  useEffect(() => {
    fetchAttendants();
  }, [fetchAttendants]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!institutionId) return;
    try {
      const method = editId ? "PUT" : "POST";
      const url = editId ? `/api/admin/transport/attendants/${editId}` : `/api/admin/transport/attendants`;
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          staffId: formData.staffId || undefined,
          employeeId: formData.employeeId,
          fullName: formData.fullName,
          phone: formData.phone,
          email: formData.email || undefined,
          badgeNumber: formData.badgeNumber || undefined,
          status: formData.status,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setIsModalOpen(false);
        setEditId(null);
        setFormData({ staffId: "", employeeId: "", fullName: "", phone: "", email: "", badgeNumber: "", status: "ACTIVE" });
        fetchAttendants();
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
      setError("Failed to save attendant");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this attendant?")) return;
    try {
      const res = await fetch(`/api/admin/transport/attendants/${id}`, { method: "DELETE" });
      const json = await res.json();
      if (json.success) fetchAttendants();
      else {
        const formatted = formatTransportAccessError(json.error, res.status);
        setError(formatted);
      }
    } catch (e) {
      setError("Failed to delete attendant");
    }
  };

  const handleEdit = (attendant: any) => {
    setEditId(attendant.id);
    setFormData({
      staffId: attendant.staffId || "",
      employeeId: attendant.employeeId,
      fullName: attendant.fullName,
      phone: attendant.phone,
      email: attendant.email || "",
      badgeNumber: attendant.badgeNumber || "",
      status: attendant.status,
    });
    setIsModalOpen(true);
  };

  const handleCancel = () => {
    setIsModalOpen(false);
    setEditId(null);
    setFormData({ staffId: "", employeeId: "", fullName: "", phone: "", email: "", badgeNumber: "", status: "ACTIVE" });
  };

  const totalAttendants = attendants.length;
  const activeAttendants = attendants.filter((a) => a.status === "ACTIVE").length;
  const inactiveAttendants = attendants.filter((a) => a.status === "INACTIVE").length;
  const onLeaveAttendants = attendants.filter((a) => a.status === "ON_LEAVE").length;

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
          <Button variant="outline" onClick={() => { setAccessDenied(false); setError(null); fetchAttendants(); }}>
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
          <h1 className="text-xl font-bold text-[#1E293B]">Attendant Management</h1>
          <p className="text-sm text-[#64748B]">Manage transport attendants and their assignments.</p>
        </div>
        <Button onClick={() => { setEditId(null); setFormData({ staffId: "", employeeId: "", fullName: "", phone: "", email: "", badgeNumber: "", status: "ACTIVE" }); setIsModalOpen(true); }}>
          <Plus className="w-4 h-4" /> Register Attendant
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
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Total Attendants</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#1E293B]">{totalAttendants}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Active</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#15803d]">{activeAttendants}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Inactive</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#b45309]">{inactiveAttendants}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">On Leave</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#3b82f6]">{onLeaveAttendants}</div>
          </CardContent>
        </Card>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-20">Employee ID</TableHead>
              <TableHead>Full Name</TableHead>
              <TableHead className="w-24">Phone</TableHead>
              <TableHead className="w-20">Badge</TableHead>
              <TableHead className="w-20">Status</TableHead>
              <TableHead className="w-32">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {attendants.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="h-24 text-center text-[#64748B]">
                  No attendants registered.
                </TableCell>
              </TableRow>
            ) : (
              attendants.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-medium text-[#1E293B]">{a.employeeId}</TableCell>
                  <TableCell>{a.fullName}</TableCell>
                  <TableCell>{a.phone}</TableCell>
                  <TableCell className="text-xs">{a.badgeNumber || "—"}</TableCell>
                  <TableCell>
                    <Badge variant={a.status === "ACTIVE" ? "success" : a.status === "INACTIVE" ? "secondary" : "default"}>
                      {a.status}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => handleEdit(a)}>
                        <Edit className="w-3 h-3" />
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => handleDelete(a.id)}>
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

      <Modal isOpen={isModalOpen} onClose={handleCancel} title={editId ? "Edit Attendant" : "Register Attendant"}>
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-w-md">
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#1E293B] block">Employee ID</label>
            <Input value={formData.employeeId} onChange={(e) => setFormData({ ...formData, employeeId: e.target.value })} placeholder="e.g. ATT-001" required />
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
              <label className="text-xs font-semibold text-[#1E293B] block">Badge Number</label>
              <Input value={formData.badgeNumber} onChange={(e) => setFormData({ ...formData, badgeNumber: e.target.value })} />
            </div>
          </div>
          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#1E293B] block">Status</label>
            <select value={formData.status} onChange={(e) => setFormData({ ...formData, status: e.target.value })} className="w-full px-3 py-2 border border-[#E2E8F0] rounded bg-white text-sm">
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="ON_LEAVE">On Leave</option>
            </select>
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
