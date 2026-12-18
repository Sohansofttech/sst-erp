"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Alert } from "@/components/ui/alert";
import { useInstitution } from "@/lib/store";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import {
  ASSIGNABLE_PERMISSION_DEFINITIONS,
  groupDbPermissionsByCategory,
  isCatalogPermissionAllowedForInstitution,
  isPermissionBackendEnforced,
  isValidPermissionUuid,
  type DbPermissionRow,
  type GroupedPermissionItem,
} from "@/lib/security/permission-catalog";
import { BUILT_IN_ROLE_CODES, isRoleAllowedForInstitutionType, PERMISSIONS } from "@/lib/security/rbac";
import {
  ShieldAlert,
  Plus,
  Users,
  CheckSquare,
  Square,
  Shield,
  Lock,
  Pencil,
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
  const { institutionKind } = useInstitution();
  const isSchool = isSchoolInstitution(institutionKind);
  const [roles, setRoles] = useState<RoleViewModel[]>([]);
  const [dbPermissions, setDbPermissions] = useState<DbPermissionRow[]>([]);
  const [selectedRoleId, setSelectedRoleId] = useState<string>("");
  const [isNewRoleModalOpen, setIsNewRoleModalOpen] = useState(false);
  const [isEditRoleModalOpen, setIsEditRoleModalOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleCode, setNewRoleCode] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");
  const [editRoleName, setEditRoleName] = useState("");
  const [editRoleDesc, setEditRoleDesc] = useState("");
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [loadError, setLoadError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const loadRolesData = useCallback(async (preferredRoleId?: string) => {
    try {
      const res = await fetch("/api/admin/roles", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || json.success !== true) {
        throw new Error(json.error || "The roles and permissions request failed.");
      }
      if (!Array.isArray(json.data?.roles) || !Array.isArray(json.data?.permissions)) {
        throw new Error("The server returned an incomplete roles or permission catalog response.");
      }

      let rawPermissions: DbPermissionRow[] = json.data.permissions;
      const existingCodes = new Set(rawPermissions.map((p) => String(p.code || "").toLowerCase()));
      const hasMissingCatalogPerms = ASSIGNABLE_PERMISSION_DEFINITIONS.some(
        (def) =>
          isCatalogPermissionAllowedForInstitution(def.code, institutionKind) &&
          !existingCodes.has(def.code.toLowerCase())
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
      if (
        rawPermissions.some(
          (permission) =>
            !isValidPermissionUuid(permission?.id) || !String(permission?.code || "").trim()
        )
      ) {
        throw new Error("The permission catalog contains an invalid database record. Retry after it is corrected.");
      }
      setDbPermissions(rawPermissions);

      const mapped: RoleViewModel[] = json.data.roles
        .filter((r: any) => isRoleAllowedForInstitutionType(r?.code, institutionKind))
        .map((r: any) => {
        if (
          !isValidPermissionUuid(r?.id) ||
          !String(r?.name || "").trim() ||
          !String(r?.code || "").trim() ||
          !Number.isSafeInteger(r?.userCount) ||
          r.userCount < 0 ||
          !Array.isArray(r?.permissions)
        ) {
          throw new Error("The server returned an incomplete role record. Retry after it is corrected.");
        }
        const permissionIds = r.permissions.map(
          (assignment: any) => assignment.permissionId || assignment.permission?.id || assignment.id
        );
        if (permissionIds.some((id: unknown) => !isValidPermissionUuid(id))) {
          throw new Error(`Role ${r.name} contains a permission assignment with an invalid ID.`);
        }

        return {
          id: String(r.id),
          name: String(r.name),
          code: String(r.code),
          description: r.description || "",
          isSystemRole: Boolean(r.isSystem) || BUILT_IN_ROLE_CODES.has(String(r.code).toUpperCase()),
          userCount: r.userCount,
          permissions: Array.from(new Set<string>(permissionIds)),
        };
      });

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
      setErrorMessage("");
      return true;
    } catch (err: any) {
      console.error("Error loading roles:", err);
      setLoadError(err?.message || "Could not load roles and permissions.");
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [institutionKind]);

  useEffect(() => {
    void loadRolesData();
  }, [loadRolesData]);

  const permissionCategories = useMemo(
    () => groupDbPermissionsByCategory(dbPermissions, { institutionType: institutionKind }),
    [dbPermissions, institutionKind]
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

  const missingEnforcedPermissionCodes = useMemo(() => {
    const registeredCodes = new Set(dbPermissions.map((permission) => permission.code.toLowerCase()));
    const knownCodes = new Set([
      ...Object.values(PERMISSIONS),
      ...ASSIGNABLE_PERMISSION_DEFINITIONS.map((definition) => definition.code),
    ].filter(
      (code) =>
        code !== PERMISSIONS.ADMIN_ALL &&
        isPermissionBackendEnforced(code) &&
        isCatalogPermissionAllowedForInstitution(code, institutionKind)
    ));
    return Array.from(knownCodes)
      .filter((code) => !registeredCodes.has(code.toLowerCase()))
      .sort();
  }, [dbPermissions, institutionKind]);

  const unsupportedPermissionCodes = useMemo(
    () =>
      Array.from(new Set([
        ...Object.values(PERMISSIONS),
        ...ASSIGNABLE_PERMISSION_DEFINITIONS.map((definition) => definition.code),
      ]))
        .filter(
          (code) =>
            code !== PERMISSIONS.ADMIN_ALL &&
            !isPermissionBackendEnforced(code) &&
            isCatalogPermissionAllowedForInstitution(code, institutionKind)
        )
        .sort(),
    [institutionKind]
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
      setErrorMessage("");
      setSaveSuccess(false);
      const res = await fetch("/api/admin/roles", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: role.id,
          permissionIds: sanitizedPermissionIds,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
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
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Network error updating permissions.");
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
    const permission = permissionCategories
      .flatMap((category) => category.permissions)
      .find((item) => item.id === permissionId);
    if (!permission?.isSupported) {
      setErrorMessage("This permission is unavailable because its API enforcement is not implemented or verified.");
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

  const handleToggleCategory = async (categoryPermissions: GroupedPermissionItem[]) => {
    if (!selectedRole || isSaving) return;
    const catIds = categoryPermissions
      .filter((permission) => permission.isSupported)
      .map((permission) => permission.id)
      .filter(isValidPermissionUuid);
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

  const handleUpdateRoleDetails = async () => {
    if (!selectedRole || selectedRole.isSystemRole || isSaving) return;
    if (!editRoleName.trim()) {
      setErrorMessage("A custom role name is required.");
      return;
    }

    try {
      setIsSaving(true);
      setErrorMessage("");
      setSaveSuccess(false);
      const res = await fetch("/api/admin/roles", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedRole.id,
          name: editRoleName.trim(),
          description: editRoleDesc.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update custom role details.");
      }

      setRoles((current) =>
        current.map((role) =>
          role.id === selectedRole.id
            ? { ...role, name: editRoleName.trim(), description: editRoleDesc.trim() }
            : role
        )
      );
      setIsEditRoleModalOpen(false);
      setSaveSuccess(true);
    } catch (err: any) {
      setErrorMessage(err?.message || "Network error updating custom role details.");
    } finally {
      setIsSaving(false);
    }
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
      if (res.ok && data.success) {
        const createdId = data.data?.id ? String(data.data.id) : undefined;
        setIsLoading(true);
        setLoadError("");
        await loadRolesData(createdId);
        setIsNewRoleModalOpen(false);
        setNewRoleName("");
        setNewRoleCode("");
        setNewRoleDesc("");
        setErrorMessage("");
      } else {
        setErrorMessage(data.error || "Failed to create role.");
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "Network error creating role.");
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
        icon={<ShieldAlert className="w-5 h-5 text-[var(--admin-primary-btn)]" />}
      >
        <p className="text-xs leading-relaxed text-[#1E293B]">
          Institutional roles establish granular permission boundaries across admissions, student imports, finance, hostel, and transport operations. Permission updates take effect automatically on the next session refresh.
        </p>
      </Alert>

      {saveSuccess && selectedRole && (
        <Alert variant="success" title="Role Changes Saved">
          Changes to <strong>{selectedRole.name}</strong> were updated and persisted.
        </Alert>
      )}

      {errorMessage && (
        <Alert variant="error" title="Role or permission update failed">
          {errorMessage}
        </Alert>
      )}

      {loadError && (
        <Alert variant="error" title="Roles and permissions could not be loaded">
          <div className="space-y-3">
            <p>{loadError}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setIsLoading(true);
                setLoadError("");
                void loadRolesData();
              }}
            >
              Retry loading roles
            </Button>
          </div>
        </Alert>
      )}

      {!isLoading && !loadError && missingEnforcedPermissionCodes.length > 0 && (
        <Alert variant="warning" title="Enforced permissions are missing database records">
          These permissions have backend checks but are unavailable until their catalog records are added: {missingEnforcedPermissionCodes.join(", ")}.
        </Alert>
      )}

      {!isLoading && !loadError && unsupportedPermissionCodes.length > 0 && (
        <Alert variant="info" title="Some permission codes are not assignable">
          Backend authorization is not implemented or verified for: {unsupportedPermissionCodes.join(", ")}.
        </Alert>
      )}

      <section className="space-y-4 rounded-[6px] border border-[#E2E8F0] bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide text-[#1E293B]">
              Security Roles <span className="text-[#64748B]">{isLoading ? "(Loading)" : loadError ? "(Unavailable)" : `(${roles.length})`}</span>
            </h2>
            <p className="mt-1 text-xs text-[#64748B]">Select a role to review its database assignments.</p>
          </div>
          {selectedRole && <span className="text-xs text-[#64748B]">Role counts are loaded from this institution&apos;s records.</span>}
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Loading roles">
          {[0, 1, 2, 3].map((item) => <div key={item} className="h-36 animate-pulse rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC]" />)}
          </div>
        ) : !loadError && roles.length === 0 ? (
          <div className="rounded-[6px] border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center">
            <p className="text-sm font-semibold text-[#1E293B]">No institutional roles are registered.</p>
            <p className="mt-1 text-xs text-[#64748B]">Create a custom role to begin assigning institution-scoped permissions.</p>
          </div>
        ) : roles.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {roles.map((role) => {
              const isSelected = role.id === selectedRole?.id;
              return (
                <button
                  key={role.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedRoleId(role.id)}
                  className={`flex h-full min-h-36 min-w-0 flex-col justify-between rounded-[6px] border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--admin-primary-btn)] ${
                    isSelected
                      ? "border-[#123B5A] bg-[#123B5A] text-white shadow-sm"
                      : "border-[#E2E8F0] bg-white text-[#1E293B] hover:border-[#94A3B8] hover:bg-[#F8FAFC]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 break-words text-sm font-bold">{role.name}</span>
                      <span className={`max-w-[45%] shrink-0 break-all rounded-[6px] px-2 py-0.5 text-right font-mono text-[10px] font-bold ${isSelected ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"}`}>
                        {role.code}
                      </span>
                    </div>
                    <p className={`mt-2 line-clamp-2 break-words text-xs ${isSelected ? "text-white opacity-80" : "text-[#64748B]"}`}>
                      {role.description || "No role description provided."}
                    </p>
                    {role.isSystemRole && (
                      <span className={`mt-3 inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[10px] font-semibold ${isSelected ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"}`}>
                        <Lock className="h-3 w-3" /> Built-in role
                      </span>
                    )}
                  </div>
                  <div className={`mt-4 grid grid-cols-2 gap-2 border-t pt-3 text-xs ${isSelected ? "border-white/30 text-white" : "border-slate-100 text-[#64748B]"}`}>
                    <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5 shrink-0" />{role.userCount} staff</span>
                    <span className="text-right font-semibold">{role.permissions.length} assignments</span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : null}
      </section>

      {selectedRole && (
        <section className="flex flex-col gap-4 rounded-[6px] border border-[#E2E8F0] bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[#1E293B]">{selectedRole.name}</h2>
              <span className={`rounded-[6px] border px-2 py-1 text-[11px] font-semibold ${selectedRole.isSystemRole ? "border-slate-200 bg-slate-100 text-slate-700" : "border-slate-200 bg-white text-slate-700"}`}>
                {selectedRole.isSystemRole ? "Protected built-in" : "Custom role"}
              </span>
              <span className="rounded-[6px] bg-slate-100 px-2 py-1 font-mono text-[10px] text-slate-600">{selectedRole.code}</span>
            </div>
            <p className="mt-1 max-w-3xl text-xs text-[#64748B]">{selectedRole.description || "No role description provided."}</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-4 text-xs text-[#475569]">
            <span><strong className="text-[#1E293B]">{selectedRole.userCount}</strong> assigned staff</span>
            <span><strong className="text-[#1E293B]">{selectedRole.permissions.length}</strong> permission assignments</span>
            {!selectedRole.isSystemRole && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<Pencil className="h-3.5 w-3.5" />}
                disabled={isSaving || Boolean(loadError)}
                onClick={() => {
                  setEditRoleName(selectedRole.name);
                  setEditRoleDesc(selectedRole.description);
                  setIsEditRoleModalOpen(true);
                }}
              >
                Edit details
              </Button>
            )}
          </div>
        </section>
      )}

      <section className="min-w-0 space-y-4 rounded-[6px] border border-[#E2E8F0] bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-2 border-b border-[#E2E8F0] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Shield className="mt-0.5 h-5 w-5 shrink-0 text-[var(--admin-primary-btn)]" />
            <div>
              <h2 className="text-base font-bold text-[#1E293B]">Permission workspace</h2>
              <p className="mt-1 text-xs text-[#64748B]">
                {selectedRole ? `${selectedRole.permissions.length} stored permission assignments for ${selectedRole.name}. Changes save immediately; assignments without verified backend enforcement are labeled and not active.` : "Select a role to view its permissions."}
              </p>
            </div>
          </div>
          {selectedRole && <span className="rounded-[6px] border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700">{selectedRole.isSystemRole ? "Read-only system role" : "Editable custom role"}</span>}
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" aria-label="Loading permission catalog">
            {[0, 1, 2, 3].map((item) => <div key={item} className="h-64 animate-pulse rounded-[6px] border border-[#E2E8F0] bg-[#F8FAFC]" />)}
          </div>
        ) : loadError ? (
          <p className="rounded-[6px] bg-red-50 p-4 text-sm text-red-800">Permissions are hidden until the role and permission data can be loaded successfully.</p>
        ) : !selectedRole ? (
          <p className="rounded-[6px] border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-sm text-[#64748B]">
            {roles.length === 0 ? "No role is available to configure." : "Choose a role above to view its permission assignments."}
          </p>
        ) : permissionCategories.length === 0 ? (
          <p className="rounded-[6px] border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-sm text-[#64748B]">
            The database permission catalog is empty. No permissions are shown as assignable.
          </p>
        ) : (
          <>
            {selectedRole.isSystemRole && (
              <div className="flex items-center gap-2 rounded-[6px] border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                <Lock className="h-4 w-4 shrink-0 text-amber-700" />
                <span>This built-in role is protected. Its permission assignments are read-only.</span>
              </div>
            )}
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
              {permissionCategories.map((category, categoryIndex) => {
                const supportedPermissions = category.permissions.filter((permission) => permission.isSupported);
                const selectedCount = supportedPermissions.filter((permission) => selectedRole.permissions.includes(permission.id)).length;
                const allSelected = supportedPermissions.length > 0 && selectedCount === supportedPermissions.length;
                const isReadOnlyRole = selectedRole.isSystemRole || isSaving || Boolean(loadError);

                return (
                  <section
                    key={category.id}
                    className={`min-w-0 rounded-[6px] border border-[#E2E8F0] bg-white p-4 ${
                      permissionCategories.length % 2 === 1 && categoryIndex === permissionCategories.length - 1
                        ? "lg:col-span-2"
                        : ""
                    }`}
                  >
                    <div className="flex flex-col gap-2 border-b border-[#F1F5F9] pb-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-[#123B5A]">{category.name}</h3>
                        <p className="mt-1 text-xs text-[#64748B]">{category.description}</p>
                        <p className="mt-2 text-[11px] text-[#64748B]">{selectedCount} of {supportedPermissions.length} supported grants selected</p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={isReadOnlyRole || supportedPermissions.length === 0}
                        onClick={() => handleToggleCategory(category.permissions)}
                        className="shrink-0 text-xs text-[var(--admin-primary-btn)]"
                      >
                        {allSelected ? "Deselect All" : "Select All"}
                      </Button>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {category.permissions.map((permission) => {
                        const isAssigned = selectedRole.permissions.includes(permission.id);
                        const isGranted = permission.isSupported && isAssigned;
                        const hasUnenforcedStoredGrant = !permission.isSupported && isAssigned;
                        const isDisabled = isReadOnlyRole || !permission.isSupported;
                        return (
                          <button
                            key={permission.id}
                            type="button"
                            disabled={isDisabled}
                            aria-pressed={isGranted}
                            aria-label={`${permission.name} (${permission.code})${permission.isSupported ? "" : hasUnenforcedStoredGrant ? ", stored assignment is not enforced" : ", not assignable"}`}
                            data-permission-code={permission.code}
                            onClick={() => void handleTogglePermission(permission.id)}
                            className={`flex h-full min-h-24 min-w-0 items-start gap-2.5 rounded-[6px] border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--admin-primary-btn)] ${
                              isDisabled ? "cursor-not-allowed opacity-75" : "cursor-pointer"
                            } ${
                              isGranted
                                ? "border-[var(--admin-primary-btn)] bg-white text-[#1E293B]"
                                : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:bg-[#F1F5F9]"
                            }`}
                          >
                            <span className="mt-0.5 shrink-0" aria-hidden="true">
                              {isGranted ? <CheckSquare className="h-4 w-4 text-[var(--admin-primary-btn)]" /> : <Square className="h-4 w-4 text-slate-400" />}
                            </span>
                            <span className="min-w-0 space-y-1 text-xs">
                              <span className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-[#1E293B]">{permission.name}</span>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">{permission.code}</span>
                                {!permission.isSupported && <span className="rounded-[6px] bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">{hasUnenforcedStoredGrant ? "Stored, not enforced" : "Not assignable"}</span>}
                              </span>
                              <span className="block text-[11px] leading-relaxed text-[#64748B]">{permission.description}</span>
                              {permission.supportNote && <span className="block text-[11px] font-medium text-amber-800">{permission.supportNote}</span>}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </>
        )}
      </section>

      <Modal
        isOpen={isEditRoleModalOpen}
        onClose={() => setIsEditRoleModalOpen(false)}
        title="Edit Custom Role"
        description="Update the name and purpose of this institution-scoped custom role."
        maxWidth="md"
        footer={
          <>
            <Button type="button" variant="outline" size="sm" disabled={isSaving} onClick={() => setIsEditRoleModalOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant="primary" size="sm" disabled={isSaving} onClick={() => void handleUpdateRoleDetails()}>
              {isSaving ? "Saving..." : "Save Details"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Role Name" required value={editRoleName} onChange={(event) => setEditRoleName(event.target.value)} />
          <div>
            <label className="mb-1 block text-[13px] font-medium text-[#1E293B]" htmlFor="edit-role-description">Role Purpose / Description</label>
            <textarea
              id="edit-role-description"
              rows={3}
              value={editRoleDesc}
              onChange={(event) => setEditRoleDesc(event.target.value)}
              className="w-full rounded-[6px] border border-[#CBD5E1] p-2.5 text-xs text-[#1E293B] focus:border-[var(--admin-primary-btn)] focus:outline-none"
            />
          </div>
        </div>
      </Modal>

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
              className="w-full rounded-[6px] border border-[#CBD5E1] p-2.5 text-xs text-[#1E293B] focus:border-[var(--admin-primary-btn)] focus:outline-none"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
