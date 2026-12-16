import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { portalRoleAllows } from "../lib/auth/portal-roles";
import {
  canAccessAdminPage,
  getDefaultPermissionsForRole,
  getRoleLandingRoute,
  isAdminPortalRole,
  isDepartmentalRole,
  isFullAdminRole,
  isSchoolExecutiveRole,
  PERMISSIONS,
  RESERVED_PRIVILEGED_ROLE_CODES,
  resolveEffectivePermissions,
  resolveSafeAdminRedirectTarget,
} from "../lib/security/rbac";
import {
  ASSIGNABLE_PERMISSION_DEFINITIONS,
  groupDbPermissionsByCategory,
} from "../lib/security/permission-catalog";
import {
  getAuthorizedAdminLandingRoute,
  isAdminPageAuthorized,
} from "../lib/security/admin-page-auth-rules";

test("Phase 1 school roles are accepted by ADMIN/INSTITUTION_ADMIN portals and isolated from STUDENT/TEACHER/SUPER_ADMIN", () => {
  for (const role of ["PRINCIPAL", "VICE_PRINCIPAL", "LIBRARIAN", "INVENTORY_STAFF"]) {
    assert.equal(portalRoleAllows("ADMIN", role), true);
    assert.equal(portalRoleAllows("INSTITUTION_ADMIN", role), true);
    assert.equal(portalRoleAllows("STUDENT", role), false);
    assert.equal(portalRoleAllows("TEACHER", role), false);
    assert.equal(portalRoleAllows("SUPER_ADMIN", role), false);
    assert.equal(portalRoleAllows("SECURITY", role), false);
    assert.equal(isAdminPortalRole(role), true);
    assert.equal(isDepartmentalRole(role), true);
    assert.equal(isFullAdminRole(role), false);
    assert.equal(RESERVED_PRIVILEGED_ROLE_CODES.has(role), false);
  }
  assert.equal(isSchoolExecutiveRole("PRINCIPAL"), true);
  assert.equal(isSchoolExecutiveRole("VICE_PRINCIPAL"), true);
  assert.equal(isSchoolExecutiveRole("LIBRARIAN"), false);
});

test("Phase 1 roles receive least-privilege default permissions without admin:all", () => {
  const librarianPerms = getDefaultPermissionsForRole("LIBRARIAN");
  assert.deepEqual(librarianPerms.sort(), [
    PERMISSIONS.LIBRARY_READ,
    PERMISSIONS.LIBRARY_WRITE,
    PERMISSIONS.STUDENTS_READ,
  ].sort());
  assert.equal(librarianPerms.includes(PERMISSIONS.ADMIN_ALL), false);
  assert.equal(librarianPerms.includes(PERMISSIONS.FEES_READ), false);

  const inventoryPerms = getDefaultPermissionsForRole("INVENTORY_STAFF");
  assert.deepEqual(inventoryPerms.sort(), [
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_WRITE,
  ].sort());
  assert.equal(inventoryPerms.includes(PERMISSIONS.LIBRARY_READ), false);

  const principalEff = resolveEffectivePermissions("PRINCIPAL", []);
  assert.equal(principalEff.permissions.includes(PERMISSIONS.ADMIN_ALL), false);
  assert.equal(principalEff.permissions.includes(PERMISSIONS.ACADEMICS_WRITE), true);
  assert.equal(principalEff.permissions.includes(PERMISSIONS.POLICIES_WRITE), true);
  assert.equal(principalEff.permissions.includes(PERMISSIONS.APPROVALS_MANAGE), true);
});

test("Landing routes and page authorization enforce strict module isolation for new school roles", () => {
  assert.equal(getRoleLandingRoute("PRINCIPAL"), "/admin");
  assert.equal(getRoleLandingRoute("VICE_PRINCIPAL"), "/admin");
  assert.equal(getRoleLandingRoute("LIBRARIAN"), "/admin/library");
  assert.equal(getRoleLandingRoute("INVENTORY_STAFF"), "/admin/inventory");

  const libPerms = getDefaultPermissionsForRole("LIBRARIAN");
  assert.equal(canAccessAdminPage("LIBRARIAN", libPerms, "/admin/library"), true);
  assert.equal(isAdminPageAuthorized("/admin/library", "LIBRARIAN", libPerms), true);
  assert.equal(canAccessAdminPage("LIBRARIAN", libPerms, "/admin/students"), true);
  assert.equal(canAccessAdminPage("LIBRARIAN", libPerms, "/admin/fees"), false);
  assert.equal(canAccessAdminPage("LIBRARIAN", libPerms, "/admin/inventory"), false);
  assert.equal(canAccessAdminPage("LIBRARIAN", libPerms, "/admin"), false);
  assert.equal(getAuthorizedAdminLandingRoute("LIBRARIAN", libPerms), "/admin/library");

  const invPerms = getDefaultPermissionsForRole("INVENTORY_STAFF");
  assert.equal(canAccessAdminPage("INVENTORY_STAFF", invPerms, "/admin/inventory"), true);
  assert.equal(canAccessAdminPage("INVENTORY_STAFF", invPerms, "/admin/library"), false);
  assert.equal(canAccessAdminPage("INVENTORY_STAFF", invPerms, "/admin/students"), false);
  assert.equal(getAuthorizedAdminLandingRoute("INVENTORY_STAFF", invPerms), "/admin/inventory");

  const prinPerms = getDefaultPermissionsForRole("PRINCIPAL");
  assert.equal(canAccessAdminPage("PRINCIPAL", prinPerms, "/admin"), true);
  assert.equal(canAccessAdminPage("PRINCIPAL", prinPerms, "/admin/settings"), true);
  assert.equal(canAccessAdminPage("PRINCIPAL", prinPerms, "/admin/academics/academic-years"), true);
  assert.equal(canAccessAdminPage("PRINCIPAL", prinPerms, "/admin/approvals"), true);
  assert.equal(canAccessAdminPage("PRINCIPAL", prinPerms, "/admin/roles-permissions"), false);
  assert.equal(canAccessAdminPage("PRINCIPAL", prinPerms, "/admin/subscriptions"), false);

  assert.equal(
    resolveSafeAdminRedirectTarget("/admin/library", "LIBRARIAN", libPerms, "/admin/library"),
    "/admin/library"
  );
  assert.equal(
    resolveSafeAdminRedirectTarget("/admin/fees", "LIBRARIAN", libPerms, "/admin/library"),
    "/admin/library"
  );
  assert.equal(
    resolveSafeAdminRedirectTarget("//evil.example/admin", "PRINCIPAL", prinPerms, "/admin"),
    "/admin"
  );
});

test("Permission catalog registers all Phase 1 permissions without duplicate codes", () => {
  const codes = ASSIGNABLE_PERMISSION_DEFINITIONS.map((d) => d.code.toLowerCase());
  assert.equal(new Set(codes).size, codes.length);

  for (const required of [
    PERMISSIONS.ACADEMICS_READ,
    PERMISSIONS.ACADEMICS_WRITE,
    PERMISSIONS.POLICIES_READ,
    PERMISSIONS.POLICIES_WRITE,
    PERMISSIONS.LIBRARY_READ,
    PERMISSIONS.LIBRARY_WRITE,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_WRITE,
    PERMISSIONS.WELFARE_READ,
    PERMISSIONS.WELFARE_WRITE,
  ]) {
    assert.equal(codes.includes(required.toLowerCase()), true, `Missing catalog entry for ${required}`);
  }

  const fakeUuidPrefix = "00000000-0000-4000-8000-000000000";
  const grouped = groupDbPermissionsByCategory(
    ASSIGNABLE_PERMISSION_DEFINITIONS.map((def, i) => ({
      id: `${fakeUuidPrefix}${String(i + 1).padStart(3, "0")}`,
      code: def.code,
      name: def.name,
      description: def.description,
    }))
  );
  assert.ok(grouped.some((g) => g.id === "cat-academics-policies"));
  assert.ok(grouped.some((g) => g.id === "cat-welfare"));
});

test("All Phase 1 school configuration APIs enforce RBAC, support-access guards, tenant isolation, and audit logs", () => {
  const routeFiles = [
    "app/api/admin/academics/periods/route.ts",
    "app/api/admin/attendance/thresholds/route.ts",
    "app/api/admin/academics/grading-scales/route.ts",
    "app/api/admin/academics/holidays/route.ts",
    "app/api/admin/settings/policies/route.ts",
  ];

  for (const relPath of routeFiles) {
    const src = fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
    assert.match(src, /resolveAdminContext/, `${relPath} must use resolveAdminContext`);
    assert.match(src, /requireActiveSubscription/, `${relPath} must use requireActiveSubscription on mutations`);
    assert.match(src, /requireReadReq/, `${relPath} must call requireReadReq`);
    assert.match(src, /requireWriteReq/, `${relPath} must call requireWriteReq`);
    assert.match(src, /institutionId/, `${relPath} must scope by institutionId`);
    assert.match(src, /recordAuditLog/, `${relPath} must record audit logs`);
  }
});
