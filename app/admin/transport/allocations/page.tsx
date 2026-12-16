"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { Plus, Trash2, Edit, X, Clock, AlertCircle, RefreshCw } from "lucide-react";
import { useInstitution } from "@/lib/store";
import { formatTransportAccessError } from "@/lib/services/transport-ui-error";

export default function AllocationsPage() {
  const { profile } = useInstitution();
  const institutionId = profile?.id;
  const [allocations, setAllocations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [action, setAction] = useState<"update" | "withdraw" | "change" | "approve" | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    id: "",
    startDate: "",
    endDate: "",
    status: "ACTIVE",
    changeRequestReason: "",
    newRouteNumber: "",
    newVehicleNumber: "",
    newDriverName: "",
    reason: "",
    approvedBy: "",
  });

  const fetchAllocations = useCallback(async () => {
    if (!institutionId) return;
    try {
      setLoading(true);
      setError(null);
      setAccessDenied(false);
      const res = await fetch(`/api/admin/transport/allocations/lifecycle?institutionId=${institutionId}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (json.success) {
        setAllocations(json.data);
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
      setError("Failed to load allocations");
    } finally {
      setLoading(false);
    }
  }, [institutionId]);

  useEffect(() => {
    fetchAllocations();
  }, [fetchAllocations]);

  const handleLifecycleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!institutionId) return;
    try {
      const res = await fetch(`/api/admin/transport/allocations/lifecycle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_lifecycle",
          id: formData.id,
          startDate: formData.startDate || undefined,
          endDate: formData.endDate || undefined,
          status: formData.status,
          changeRequestReason: formData.changeRequestReason || undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setIsModalOpen(false);
        setAction(null);
        setFormData({ id: "", startDate: "", endDate: "", status: "ACTIVE", changeRequestReason: "", newRouteNumber: "", newVehicleNumber: "", newDriverName: "", reason: "", approvedBy: "" });
        fetchAllocations();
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
      setError("Failed to update allocation");
    }
  };

  const handleWithdraw = async (id: string) => {
    if (!confirm("Withdraw this transport allocation? This preserves history but marks it as withdrawn.")) return;
    try {
      const res = await fetch(`/api/admin/transport/allocations/lifecycle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "withdraw", id }),
      });
      const json = await res.json();
      if (json.success) fetchAllocations();
      else {
        const formatted = formatTransportAccessError(json.error, res.status);
        setError(formatted);
      }
    } catch (e) {
      setError("Failed to withdraw allocation");
    }
  };

  const handleRequestChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!institutionId || !formData.id) return;
    try {
      const res = await fetch(`/api/admin/transport/allocations/lifecycle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request_change",
          id: formData.id,
          newRouteNumber: formData.newRouteNumber || undefined,
          newVehicleNumber: formData.newVehicleNumber || undefined,
          newDriverName: formData.newDriverName || undefined,
          reason: formData.reason,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setIsModalOpen(false);
        setAction(null);
        setFormData({ id: "", startDate: "", endDate: "", status: "ACTIVE", changeRequestReason: "", newRouteNumber: "", newVehicleNumber: "", newDriverName: "", reason: "", approvedBy: "" });
        fetchAllocations();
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
      setError("Failed to request change");
    }
  };

  const handleApproveChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!institutionId || !formData.id) return;
    try {
      const res = await fetch(`/api/admin/transport/allocations/lifecycle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve_change",
          id: formData.id,
          approvedBy: formData.approvedBy,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setIsModalOpen(false);
        setAction(null);
        setFormData({ id: "", startDate: "", endDate: "", status: "ACTIVE", changeRequestReason: "", newRouteNumber: "", newVehicleNumber: "", newDriverName: "", reason: "", approvedBy: "" });
        fetchAllocations();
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
      setError("Failed to approve change");
    }
  };

  const handleCancel = () => {
    setIsModalOpen(false);
    setAction(null);
    setFormData({ id: "", startDate: "", endDate: "", status: "ACTIVE", changeRequestReason: "", newRouteNumber: "", newVehicleNumber: "", newDriverName: "", reason: "", approvedBy: "" });
  };

  const totalAllocations = allocations.length;
  const activeAllocations = allocations.filter((a) => a.status === "ACTIVE").length;
  const withdrawnAllocations = allocations.filter((a) => a.status === "WITHDRAWN").length;
  const pendingChangeAllocations = allocations.filter((a) => a.status === "PENDING_CHANGE").length;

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
          <Button variant="outline" onClick={() => { setAccessDenied(false); setError(null); fetchAllocations(); }}>
            <RefreshCw className="w-3 h-3 mr-1" /> Retry
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="flex items-center gap-4 mb-6">
        <h1 className="text-xl font-bold text-[#1E293B]">Allocation Lifecycle</h1>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded bg-[#FEE2E2] border border-[#EF4444] text-xs text-[#991B1B]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Total Allocations</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#1E293B]">{totalAllocations}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Active</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#15803d]">{activeAllocations}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Withdrawn</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#b45309]">{withdrawnAllocations}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="p-3 border-none">
            <CardTitle className="text-xs font-bold text-[#64748B] uppercase tracking-wider">Pending Change</CardTitle>
          </CardHeader>
          <CardContent className="p-3">
            <div className="text-2xl font-bold text-[#3b82f6]">{pendingChangeAllocations}</div>
          </CardContent>
        </Card>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-20">Student</TableHead>
              <TableHead className="w-20">Route</TableHead>
              <TableHead className="w-24">Vehicle</TableHead>
              <TableHead className="w-24">Driver</TableHead>
              <TableHead className="w-20">Pickup</TableHead>
              <TableHead className="w-20">Drop</TableHead>
              <TableHead className="w-20">Status</TableHead>
              <TableHead className="w-32">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {allocations.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="h-24 text-center text-[#64748B]">
                  No transport allocations found.
                </TableCell>
              </TableRow>
            ) : (
              allocations.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="text-xs font-medium">{a.student?.fullName || "—"}</TableCell>
                  <TableCell className="text-xs">{a.routeNumber}</TableCell>
                  <TableCell className="text-xs">{a.vehicleNumber}</TableCell>
                  <TableCell className="text-xs">{a.driverName}</TableCell>
                  <TableCell className="text-xs">{a.pickupTime}</TableCell>
                  <TableCell className="text-xs">{a.dropTime}</TableCell>
                  <TableCell>
                    <Badge variant={a.status === "ACTIVE" ? "success" : a.status === "WITHDRAWN" ? "destructive" : a.status === "PENDING_CHANGE" ? "warning" : "secondary"}>
                      {a.status}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      {a.status === "PENDING_CHANGE" ? (
                        <Button size="sm" variant="outline" onClick={() => { setEditId(a.id); setAction("approve"); setIsModalOpen(true); }}>
                          <RefreshCw className="w-3 h-3" />
                        </Button>
                      ) : (
                        <>
                          <Button size="sm" variant="outline" onClick={() => { setEditId(a.id); setAction("update"); setIsModalOpen(true); }}>
                            <Edit className="w-3 h-3" />
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => { setEditId(a.id); setAction("change"); setIsModalOpen(true); }}>
                            <Clock className="w-3 h-3" />
                          </Button>
                          <Button size="sm" variant="destructive" onClick={() => handleWithdraw(a.id)}>
                            <AlertCircle className="w-3 h-3" />
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {action && isModalOpen && (
        <Modal isOpen={isModalOpen} onClose={handleCancel} title={action === "update" ? "Update Allocation" : action === "change" ? "Request Change" : "Approve Change"}>
          <form className="p-6 space-y-4 max-w-md">
            {action === "update" && (
              <>
                <h2 className="text-lg font-bold text-[#1E293B] mb-2">Update Allocation Lifecycle</h2>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#1E293B] block">Start Date</label>
                  <Input type="date" value={formData.startDate} onChange={(e) => setFormData({ ...formData, startDate: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#1E293B] block">End Date</label>
                  <Input type="date" value={formData.endDate} onChange={(e) => setFormData({ ...formData, endDate: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#1E293B] block">Status</label>
                  <select value={formData.status} onChange={(e) => setFormData({ ...formData, status: e.target.value })} className="w-full px-3 py-2 border border-[#E2E8F0] rounded bg-white text-sm">
                    <option value="ACTIVE">Active</option>
                    <option value="INACTIVE">Inactive</option>
                    <option value="WITHDRAWN">Withdrawn</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#1E293B] block">Change Reason</label>
                  <Input value={formData.changeRequestReason} onChange={(e) => setFormData({ ...formData, changeRequestReason: e.target.value })} placeholder="Reason for change" />
                </div>
              </>
            )}
            {action === "change" && (
              <>
                <h2 className="text-lg font-bold text-[#1E293B] mb-2">Request Route/Vehicle Change</h2>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#1E293B] block">Reason</label>
                  <Input value={formData.reason} onChange={(e) => setFormData({ ...formData, reason: e.target.value })} placeholder="Reason for route/vehicle change" required />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-[#1E293B] block">New Route Number</label>
                    <Input value={formData.newRouteNumber} onChange={(e) => setFormData({ ...formData, newRouteNumber: e.target.value })} placeholder="e.g. R-15" />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-[#1E293B] block">New Vehicle Number</label>
                    <Input value={formData.newVehicleNumber} onChange={(e) => setFormData({ ...formData, newVehicleNumber: e.target.value })} placeholder="e.g. KA-01-F-5000" />
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#1E293B] block">New Driver Name</label>
                  <Input value={formData.newDriverName} onChange={(e) => setFormData({ ...formData, newDriverName: e.target.value })} placeholder="Driver name" />
                </div>
              </>
            )}
            {action === "approve" && (
              <>
                <h2 className="text-lg font-bold text-[#1E293B] mb-2">Approve Change Request</h2>
                <p className="text-xs text-[#64748B]">Approving will apply the pending route/vehicle/driver changes to the allocation.</p>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#1E293B] block">Approved By</label>
                  <Input value={formData.approvedBy} onChange={(e) => setFormData({ ...formData, approvedBy: e.target.value })} required />
                </div>
              </>
            )}
            <div className="flex justify-end gap-2 pt-4">
              <Button type="button" variant="outline" onClick={handleCancel}>
                <X className="w-3 h-3 mr-1" /> Cancel
              </Button>
              <Button type="submit" variant="primary">
                {action === "update" ? "Update" : action === "change" ? "Request Change" : "Approve"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
