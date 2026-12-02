"use client";

import React, { useState, useEffect, useCallback } from "react";
import { initialRoles, initialPermissionCategories } from "@/lib/defaults/institution-defaults";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert } from "@/components/ui/alert";
import {
  ShieldAlert,
  Plus,
  Users,
  CheckSquare,
  Square,
  Shield,
} from "lucide-react";

export default function RolesPermissionsPage() {
  const [roles, setRoles] = useState<any[]>(initialRoles);
  const [permissionCategories] = useState<any[]>(initialPermissionCategories);
  const [selectedRoleId, setSelectedRoleId] = useState<string>(initialRoles[0]?.id || "");
  const [isNewRoleModalOpen, setIsNewRoleModalOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleCode, setNewRoleCode] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const loadRolesData = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/admin/roles");
      const json = await res.json();
      if (json.success && json.data?.roles && json.data.roles.length > 0) {
        const mapped = json.data.roles.map((r: any) => ({
          id: r.id,
          name: r.name,
          code: r.code,
          description: r.description || "",
          isSystemRole: !!r.isSystem,
          userCount: r.userCount || 0,
          permissions: (r.permissions || []).map((p: any) => p.permissionId || p.permission?.id || p.id),
        }));
        setRoles(mapped);
        if (!selectedRoleId || !mapped.some((m: any) => m.id === selectedRoleId)) {
          setSelectedRoleId(mapped[0]?.id || "");
        }
      }
    } catch (err) {
      console.error("Error loading roles:", err);
    } finally {
      setIsLoading(false);
    }
  }, [selectedRoleId]);

  useEffect(() => {
    loadRolesData();
  }, [loadRolesData]);

  const selectedRole = roles.find((r) => r.id === selectedRoleId) || roles[0];

  const handleTogglePermission = async (permissionId: string) => {
    if (!selectedRole) return;
    const currentPermissions = selectedRole.permissions || [];
    const updated = currentPermissions.includes(permissionId)
      ? currentPermissions.filter((p: string) => p !== permissionId)
      : [...currentPermissions, permissionId];

    try {
      const res = await fetch("/api/admin/roles", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedRole.id,
          permissionIds: updated,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setRoles((prev) =>
          prev.map((r) => (r.id === selectedRole.id ? { ...r, permissions: updated } : r))
        );
        setSaveSuccess(true);
        setErrorMessage("");
        setTimeout(() => setSaveSuccess(false), 2500);
      } else {
        setErrorMessage(data.error || "Failed to update role permissions.");
        setTimeout(() => setErrorMessage(""), 3500);
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Network error updating permissions.");
      setTimeout(() => setErrorMessage(""), 3500);
    }
  };

  const handleToggleCategory = async (categoryPermissions: { id: string }[]) => {
    if (!selectedRole) return;
    const catIds = categoryPermissions.map((p) => p.id);
    const currentPermissions = selectedRole.permissions || [];
    const allSelected = catIds.every((id) => currentPermissions.includes(id));

    let updated: string[];
    if (allSelected) {
      updated = currentPermissions.filter((p: string) => !catIds.includes(p));
    } else {
      updated = Array.from(new Set([...currentPermissions, ...catIds]));
    }

    try {
      const res = await fetch("/api/admin/roles", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedRole.id,
          permissionIds: updated,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setRoles((prev) =>
          prev.map((r) => (r.id === selectedRole.id ? { ...r, permissions: updated } : r))
        );
        setSaveSuccess(true);
        setErrorMessage("");
        setTimeout(() => setSaveSuccess(false), 2500);
      } else {
        setErrorMessage(data.error || "Failed to update category permissions.");
        setTimeout(() => setErrorMessage(""), 3500);
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Network error updating category permissions.");
      setTimeout(() => setErrorMessage(""), 3500);
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim() || !newRoleCode.trim()) return;

    try {
      const res = await fetch("/api/admin/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newRoleName.trim(),
          code: newRoleCode.toUpperCase().trim(),
          description: newRoleDesc.trim(),
        }),
      });
      const data = await res.json();
      if (data.success) {
        await loadRolesData();
        setIsNewRoleModalOpen(false);
        setNewRoleName("");
        setNewRoleCode("");
        setNewRoleDesc("");
      } else {
        setErrorMessage(data.error || "Failed to create role.");
        setTimeout(() => setErrorMessage(""), 3500);
      }
    } catch (err: any) {
      setErrorMessage(err.message || "Network error creating role.");
      setTimeout(() => setErrorMessage(""), 3500);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B]">
            Roles & Permissions
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Configure institutional roles, access permissions, and security boundaries.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={() => setIsNewRoleModalOpen(true)}
          leftIcon={<Plus className="w-4 h-4" />}
        >
          Create Custom Role
        </Button>
      </div>

      {/* Security Governance Callout */}
      <Alert
        variant="info"
        title="Role-Based Access Control (RBAC) Governance"
        icon={<ShieldAlert className="w-5 h-5 text-[#F5A000]" />}
      >
        <p className="text-xs leading-relaxed text-[#1E293B]">
          Institutional roles establish granular permission boundaries across academic management, student operations, and administrative functions. Updates made to role permissions take effect across assigned staff and faculty members upon their next active session.
        </p>
      </Alert>

      {saveSuccess && selectedRole && (
        <Alert variant="success" title="Permission Grant Updated">
          Role permissions for <strong>{selectedRole?.name || "Selected Role"}</strong> were updated and persisted.
        </Alert>
      )}

      {errorMessage && (
        <Alert variant="error" title="Action Prohibited">
          {errorMessage}
        </Alert>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Roles Selector (4 Cols) */}
        <div className="lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-sm font-bold text-[#1E293B] uppercase tracking-wider">
              Security Roles ({roles.length})
            </h3>
            <span className="text-xs text-[#64748B]">Select to edit</span>
          </div>

          <div className="space-y-2">
            {roles.map((role) => {
              const isSelected = role.id === selectedRole?.id;
              return (
                <div
                  key={role.id}
                  onClick={() => setSelectedRoleId(role.id)}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? "bg-[#123B5A] text-white border-[#123B5A] shadow-md ring-2 ring-[#F5A000]/40"
                      : "bg-white text-[#1E293B] border-[#E2E8F0] hover:border-[#F5A000]/40 hover:bg-[#F8FAFC]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm">{role.name}</span>
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded font-bold ${
                        isSelected ? "bg-white/20 text-white" : "bg-[#F1F5F9] text-[#64748B]"
                      }`}
                    >
                      {role.code}
                    </span>
                  </div>

                  <p
                    className={`text-xs mt-1 line-clamp-2 ${
                      isSelected ? "text-[#E2E8F0]" : "text-[#64748B]"
                    }`}
                  >
                    {role.description}
                  </p>

                  <div className="mt-3 flex items-center justify-between text-xs pt-2 border-t border-current/10">
                    <span className="flex items-center gap-1 font-medium">
                      <Users className="w-3.5 h-3.5" />
                      {role.userCount} Assigned Staff
                    </span>
                    <span className="font-semibold">
                      {role.permissions.length} Grants
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Column: Permission Categories Matrix (8 Cols) */}
        <div className="lg:col-span-8 space-y-4">
          <Card>
            <CardHeader className="bg-[#F8FAFC]">
              <div className="flex items-center justify-between w-full">
                <div>
                  <div className="flex items-center gap-2">
                    <Shield className="w-5 h-5 text-[#F5A000]" />
                    <CardTitle>Permissions Granted to {selectedRole?.name || "Selected Role"}</CardTitle>
                  </div>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    {selectedRole?.permissions?.length || 0} total permissions enabled for this role
                  </p>
                </div>
                {selectedRole && (
                  <Badge variant={selectedRole.isSystemRole ? "navy" : "teal"} size="md">
                    {selectedRole.isSystemRole ? "System Built-In Role" : "Custom User Role"}
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent className="p-6 space-y-6">
              {!selectedRole ? (
                <div className="p-8 text-center text-sm text-[#64748B]">
                  No security role selected. Choose a role from the left to configure permissions.
                </div>
              ) : (
                permissionCategories.map((cat) => {
                  const catIds = cat.permissions.map((p: any) => p.id);
                  const selectedCount = catIds.filter((id: any) =>
                    selectedRole.permissions.includes(id)
                  ).length;
                const allSelected = selectedCount === catIds.length;

                return (
                  <div
                    key={cat.id}
                    className="p-4 rounded-xl border border-[#E2E8F0] bg-white space-y-3"
                  >
                    <div className="flex items-center justify-between border-b border-[#F1F5F9] pb-2">
                      <div>
                        <h4 className="text-sm font-bold text-[#123B5A]">{cat.name}</h4>
                        <p className="text-xs text-[#64748B]">{cat.description}</p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleToggleCategory(cat.permissions)}
                        className="text-xs text-[#F5A000]"
                      >
                        {allSelected ? "Deselect All" : "Select Category"}
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                      {cat.permissions.map((perm: any) => {
                        const isGranted = selectedRole.permissions.includes(perm.id);
                        return (
                          <div
                            key={perm.id}
                            onClick={() => handleTogglePermission(perm.id)}
                            className={`p-2.5 rounded-lg border transition-all cursor-pointer flex items-start gap-2.5 ${
                              isGranted
                                ? "bg-[#EFF6FF] border-[#BFDBFE] text-[#F5A000]"
                                : "bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B] hover:bg-[#F1F5F9]"
                            }`}
                          >
                            <div className="mt-0.5">
                              {isGranted ? (
                                <CheckSquare className="w-4 h-4 text-[#F5A000] shrink-0" />
                              ) : (
                                <Square className="w-4 h-4 text-[#CBD5E1] shrink-0" />
                              )}
                            </div>
                            <div className="space-y-0.5 text-xs">
                              <span className="font-bold text-[#1E293B] block">
                                {perm.name}
                              </span>
                              <span className="text-[11px] leading-tight block text-[#64748B]">
                                {perm.description}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              }))}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Modal: Create Custom Role */}
      <Modal
        isOpen={isNewRoleModalOpen}
        onClose={() => setIsNewRoleModalOpen(false)}
        title="Create Custom Security Role"
        description="Define a new role with a specific permission ceiling."
        maxWidth="md"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsNewRoleModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="button" variant="primary" size="sm" onClick={handleCreateRole}>
              Create Role
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Role Display Name"
            required
            placeholder="e.g. Lab Superintendent, Assistant Registrar"
            value={newRoleName}
            onChange={(e) => setNewRoleName(e.target.value)}
          />

          <Input
            label="Role Unique Identifier Code"
            required
            placeholder="e.g. ROLE_LAB_SUPER"
            value={newRoleCode}
            onChange={(e) => setNewRoleCode(e.target.value)}
            helperText="Prefixed with ROLE_ in uppercase"
          />

          <div>
            <label className="block text-[13px] font-medium text-[#1E293B] mb-1">
              Role Purpose / Description
            </label>
            <textarea
              rows={3}
              value={newRoleDesc}
              onChange={(e) => setNewRoleDesc(e.target.value)}
              placeholder="Scope of authority, assigned duties, and security boundaries"
              className="w-full rounded-lg border border-[#CBD5E1] p-2.5 text-xs text-[#1E293B] focus:border-[#F5A000] focus:outline-none"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
