"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Alert } from "@/components/ui/alert";
import {
  ASSIGNABLE_PERMISSION_DEFINITIONS,
  groupDbPermissionsByCategory,
  isValidPermissionUuid,
  type DbPermissionRow,
} from "@/lib/security/permission-catalog";
import { RESERVED_PRIVILEGED_ROLE_CODES } from "@/lib/security/rbac";
import {
  ShieldAlert,
  Plus,
  Users,
  CheckSquare,
  Square,
  Shield,
  Lock,
} from "lucide-react";

interface RoleViewModel {
  id: string;
  name: string;
  code: string;
  description: string;
  isSystemRole: boolean;
  userCount: number;
  permissions: string[];
}

export default function RolesPermissionsPage() {
  const [roles, setRoles] = useState<RoleViewModel[]>([]);
  const [dbPermissions, setDbPermissions] = useState<DbPermissionRow[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<string>("");
  const [isNewRoleModalOpen, setIsNewRoleModalOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleCode, setNewRoleCode] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const loadRolesData = useCallback(async (preferredRoleId?: string) => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/admin/roles", { cache: "no-store" });
      const json = await res.json();
      if (!json.success) {
        setErrorMessage(json.error || "Failed to load roles and permissions.");
        return;
      }

      let rawPermissions: DbPermissionRow[] = Array.isArray(json.data?.permissions)
        ? json.data.permissions
        : [];
      const existingCodes = new Set(rawPermissions.map((p) => String(p.code || "").toLowerCase()));
      const hasMissingCatalogPerms = ASSIGNABLE_PERMISSION_DEFINITIONS.some(
        (def) => !existingCodes.has(def.code.toLowerCase())
      );
      if (hasMissingCatalogPerms) {
        try {
          const initRes = await fetch("/api/admin/roles", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "INITIALIZE_PERMISSIONS" }),
          });
          const initJson = await initRes.json();
          if (initJson.success && Array.isArray(initJson.data?.permissions)) {
            rawPermissions = initJson.data.permissions;
          }
        } catch {
          // Non-fatal fallback
        }
      }
      setDbPermissions(rawPermissions);

      const rawRoles = Array.isArray(json.data?.roles) ? json.data.roles : [];
      const mapped: RoleViewModel[] = rawRoles.map((r: any) => ({
        id: String(r.id),
        name: String(r.name || ""),
        code: String(r.code || ""),
        description: r.description || "",
        isSystemRole:
          Boolean(r.isSystem) ||
          RESERVED_PRIVILEGED_ROLE_CODES.has(String(r.code || "").toUpperCase()),
        userCount:
          typeof r.userCount === "number"
            ? r.userCount
            : Number(r._count?.userAssignments ?? 0),
        permissions: Array.from(
          new Set<string>(
            (r.permissions || [])
              .map((p: any) => p.permissionId || p.permission?.id || p.id)
              .filter((id: unknown): id is string => isValidPermissionUuid(id))
          )
        ),
      }));

      setRoles(mapped);
      setSelectedRoleId((prev) => {
        if (preferredRoleId && mapped.some((m) => m.id === preferredRoleId)) {
          return preferredRoleId;
        }
        if (prev && mapped.some((m) => m.id === prev)) {
          return prev;
        }
        return mapped[0]?.id || "";
      });
    } catch (err: any) {
      console.error("Error loading roles:", err);
      setErrorMessage(err?.message || "Network error loading roles and permissions.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRolesData();
  }, [loadRolesData]);

  const permissionCategories = useMemo(
    () => groupDbPermissionsByCategory(dbPermissions),
    [dbPermissions]
  );

  const validCatalogPermissionIds = useMemo(
    () =>
      new Set(
        permissionCategories.flatMap((cat) =>
          cat.permissions.map((perm) => perm.id)
        )
      ),
    [permissionCategories]
  );

  const selectedRole = roles.find((r) => r.id === selectedRoleId) || roles[0] || null;

  const persistRolePermissions = async (role: RoleViewModel, candidateIds: string[], fallbackMsg: string) => {
    if (role.isSystemRole) {
      setErrorMessage("System or reserved roles cannot be modified. Create or select a custom role.");
      return;
    }

    const sanitizedPermissionIds = Array.from(
      new Set(
        candidateIds.filter(
          (id) => isValidPermissionUuid(id) && validCatalogPermissionIds.has(id)
        )
      )
    );

    try {
      setIsSaving(true);
      const res = await fetch("/api/admin/roles", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: role.id,
          permissionIds: sanitizedPermissionIds,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setRoles((prev) =>
          prev.map((r) =>
            r.id === role.id ? { ...r, permissions: sanitizedPermissionIds } : r
          )
        );
        setSaveSuccess(true);
        setErrorMessage("");
        setTimeout(() => setSaveSuccess(false), 2500);
      } else {
        setErrorMessage(data.error || fallbackMsg);
        setTimeout(() => setErrorMessage(""), 4000);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Network error updating permissions.");
      setTimeout(() => setErrorMessage(""), 4000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleTogglePermission = async (permissionId: string) => {
    if (!selectedRole || isSaving) return;
    if (!isValidPermissionUuid(permissionId)) {
      setErrorMessage("Selected permission is missing a valid catalog identifier. Refresh and retry.");
      return;
    }
    const currentPermissions = (selectedRole.permissions || []).filter((id) =>
      isValidPermissionUuid(id)
    );
    const updated = currentPermissions.includes(permissionId)
      ? currentPermissions.filter((p) => p !== permissionId)
      : [...currentPermissions, permissionId];

    await persistRolePermissions(selectedRole, updated, "Failed to update role permissions.");
  };

  const handleToggleCategory = async (categoryPermissions: { id: string }[]) => {
    if (!selectedRole || isSaving) return;
    const catIds = categoryPermissions.map((p) => p.id).filter(isValidPermissionUuid);
    if (catIds.length === 0) return;

    const currentPermissions = (selectedRole.permissions || []).filter((id) =>
      isValidPermissionUuid(id)
    );
    const allSelected = catIds.every((id) => currentPermissions.includes(id));

    const updated = allSelected
      ? currentPermissions.filter((p) => !catIds.includes(p))
      : Array.from(new Set([...currentPermissions, ...catIds]));

    await persistRolePermissions(selectedRole, updated, "Failed to update category permissions.");
  };

  const handleCreateRole = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newRoleName.trim() || !newRoleCode.trim() || isSaving) return;

    try {
      setIsSaving(true);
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
        const createdId = data.data?.id ? String(data.data.id) : undefined;
        await loadRolesData(createdId);
        setIsNewRoleModalOpen(false);
        setNewRoleName("");
        setNewRoleCode("");
        setNewRoleDesc("");
        setErrorMessage("");
      } else {
        setErrorMessage(data.error || "Failed to create role.");
        setTimeout(() => setErrorMessage(""), 4000);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Network error creating role.");
      setTimeout(() => setErrorMessage(""), 4000);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-[#E2E8F0]">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#1E293B]">
            Roles &amp; Permissions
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
          Institutional roles establish granular permission boundaries across admissions, student imports, finance, hostel, and transport operations. Permission updates take effect automatically on the next session refresh.
        </p>
      </Alert>

      {saveSuccess && selectedRole && (
        <Alert variant="success" title="Permission Grant Updated">
          Role permissions for <strong>{selectedRole.name}</strong> were updated and persisted.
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

          {isLoading ? (
            <div className="space-y-2" aria-label="Loading roles">
              <div className="h-24 rounded-xl bg-white border border-[#E2E8F0] animate-pulse" />
              <div className="h-24 rounded-xl bg-white border border-[#E2E8F0] animate-pulse" />
            </div>
          ) : roles.length === 0 ? (
            <div className="p-5 rounded-xl border border-dashed border-[#CBD5E1] bg-white text-xs text-[#64748B]">
              No institutional roles found yet. Use &ldquo;Create Custom Role&rdquo; to define a departmental role.
            </div>
          ) : (
            <div className="space-y-2">
              {roles.map((role) => {
                const isSelected = role.id === selectedRole?.id;
                return (
                  <button
                    data-button-style="preserve"
                    key={role.id}
                    type="button"
                    onClick={() => setSelectedRoleId(role.id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? "bg-[#123B5A] text-white border-[#123B5A] shadow-md ring-2 ring-[#F5A000]/40"
                        : "bg-white text-[#1E293B] border-[#E2E8F0] hover:border-[#F5A000]/40 hover:bg-[#F8FAFC]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm">{role.name}</span>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded font-bold shrink-0 ${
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
                      {role.description || "Institutional role assignment"}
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
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Permission Categories Matrix (8 Cols) */}
        <div className="lg:col-span-8 space-y-4">
          <Card>
            <CardHeader className="bg-[#F8FAFC]">
              <div className="flex items-center justify-between w-full gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Shield className="w-5 h-5 text-[#F5A000]" />
                    <CardTitle>
                      Permissions Granted to {selectedRole?.name || "Selected Role"}
                    </CardTitle>
                  </div>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    {selectedRole?.permissions?.length || 0} total database permissions enabled for this role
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
              {isLoading ? (
                <div className="p-8 text-center text-sm text-[#64748B]">
                  Loading database permission catalog...
                </div>
              ) : !selectedRole ? (
                <div className="p-8 text-center text-sm text-[#64748B]">
                  No security role selected. Choose a role from the left or create a custom role to configure permissions.
                </div>
              ) : permissionCategories.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#64748B]">
                  No assignable permissions are currently available in the permission catalog.
                </div>
              ) : (
                <>
                  {selectedRole.isSystemRole && (
                    <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                      <Lock className="w-4 h-4 shrink-0 text-amber-700" />
                      <span>
                        This is a protected system role. Create or select a custom role to modify granular permissions.
                      </span>
                    </div>
                  )}
                  {permissionCategories.map((cat) => {
                    const catIds = cat.permissions.map((p) => p.id);
                    const selectedCount = catIds.filter((id) =>
                      selectedRole.permissions.includes(id)
                    ).length;
                    const allSelected = catIds.length > 0 && selectedCount === catIds.length;
                    const isReadOnly = selectedRole.isSystemRole || isSaving;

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
                            disabled={isReadOnly}
                            onClick={() => handleToggleCategory(cat.permissions)}
                            className="text-xs text-[#F5A000]"
                          >
                            {allSelected ? "Deselect All" : "Select Category"}
                          </Button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                          {cat.permissions.map((perm) => {
                            const isGranted = selectedRole.permissions.includes(perm.id);
                            return (
                              <button
                                key={perm.id}
                                type="button"
                                disabled={isReadOnly}
                                aria-pressed={isGranted}
                                data-permission-code={perm.code}
                                onClick={() => handleTogglePermission(perm.id)}
                                className={`text-left p-2.5 rounded-lg border transition-all flex items-start gap-2.5 ${
                                  isReadOnly
                                    ? "opacity-75 cursor-not-allowed"
                                    : "cursor-pointer"
                                } ${
                                  isGranted
                                    ? "bg-[#EFF6FF] border-[#BFDBFE] text-[#123B5A]"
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
                                <div className="space-y-0.5 text-xs min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-bold text-[#1E293B]">
                                      {perm.name}
                                    </span>
                                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                      {perm.code}
                                    </span>
                                  </div>
                                  <span className="text-[11px] leading-tight block text-[#64748B]">
                                    {perm.description}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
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
            <Button type="button" variant="primary" size="sm" disabled={isSaving} onClick={() => void handleCreateRole()}>
              {isSaving ? "Creating..." : "Create Role"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Role Display Name"
            required
            placeholder="e.g. Admissions Import Coordinator"
            value={newRoleName}
            onChange={(e) => setNewRoleName(e.target.value)}
          />

          <Input
            label="Role Unique Identifier Code"
            required
            placeholder="e.g. ADMISSIONS_IMPORT_COORDINATOR"
            value={newRoleCode}
            onChange={(e) => setNewRoleCode(e.target.value)}
            helperText="Stored in uppercase (e.g. CUSTOM_ADMISSIONS)"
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
