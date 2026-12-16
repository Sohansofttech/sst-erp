import assert from "node:assert/strict";
import { test } from "node:test";
import { isKnownPortalRole, portalRoleAllows } from "../lib/auth/portal-roles";
import {
  PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_LABELS,
  getRoleLandingRoute,
  getDefaultPermissionsForRole,
  isDepartmentalRole,
  isAdminPortalRole,
  isFullAdminRole,
} from "../lib/security/rbac";
import {
  ASSIGNABLE_PERMISSION_DEFINITIONS,
  isPermissionBackendEnforced,
  PERMISSION_CATEGORY_META,
} from "../lib/security/permission-catalog";
import { resolvePostSetupLoginRedirect } from "../lib/security/onboarding-redirect";

// ----------------------------------------------------
// Role Mapping (portal-roles.ts)
// ----------------------------------------------------

test("SECURITY portal allows SECURITY_GUARD and SECURITY_SUPERVISOR only", () => {
  assert.equal(portalRoleAllows("SECURITY", "SECURITY_GUARD"), true);
  assert.equal(portalRoleAllows("SECURITY", "SECURITY_SUPERVISOR"), true);
  assert.equal(portalRoleAllows("SECURITY", "ADMIN"), false);
  assert.equal(portalRoleAllows("SECURITY", "STUDENT"), false);
  assert.equal(portalRoleAllows("SECURITY", "TEACHER"), false);
});

test("SECURITY_GUARD and SECURITY_SUPERVISOR cannot access STUDENT/TEACHER/SUPER_ADMIN portals", () => {
  assert.equal(portalRoleAllows("ADMIN", "SECURITY_GUARD"), true);
  assert.equal(portalRoleAllows("ADMIN", "SECURITY_SUPERVISOR"), true);
  assert.equal(portalRoleAllows("STUDENT", "SECURITY_GUARD"), false);
  assert.equal(portalRoleAllows("TEACHER", "SECURITY_SUPERVISOR"), false);
  assert.equal(portalRoleAllows("SUPER_ADMIN", "SECURITY_GUARD"), false);
});

test("SECURITY is a known portal role", () => {
  assert.equal(isKnownPortalRole("SECURITY"), true);
  assert.equal(isKnownPortalRole("security"), true);
  assert.equal(isKnownPortalRole("SECURITY_GUARD"), false);
  assert.equal(isKnownPortalRole("SECURITY_SUPERVISOR"), false);
});

// ----------------------------------------------------
// Permissions (rbac.ts)
// ----------------------------------------------------

test("security permission constants are defined", () => {
  assert.equal(PERMISSIONS.SECURITY_GATE_READ, "security:gate:read");
  assert.equal(PERMISSIONS.SECURITY_GATE_WRITE, "security:gate:write");
  assert.equal(PERMISSIONS.SECURITY_VISITOR_READ, "security:visitor:read");
  assert.equal(PERMISSIONS.SECURITY_VISITOR_WRITE, "security:visitor:write");
  assert.equal(PERMISSIONS.SECURITY_CAMPUS_READ, "security:campus:read");
});

test("security guard default permissions are least-privilege", () => {
  const guardPerms = DEFAULT_ROLE_PERMISSIONS["SECURITY_GUARD"];
  assert.ok(Array.isArray(guardPerms));
  assert.equal(guardPerms.length, 2);
  assert.ok(guardPerms.includes(PERMISSIONS.SECURITY_GATE_READ));
  assert.ok(guardPerms.includes(PERMISSIONS.SECURITY_VISITOR_READ));
  assert.equal(guardPerms.includes(PERMISSIONS.SECURITY_GATE_WRITE), false);
  assert.equal(guardPerms.includes(PERMISSIONS.SECURITY_VISITOR_WRITE), false);
  assert.equal(guardPerms.includes(PERMISSIONS.ADMIN_ALL), false);
});

test("security supervisor default permissions include guard permissions plus write", () => {
  const supPerms = DEFAULT_ROLE_PERMISSIONS["SECURITY_SUPERVISOR"];
  assert.ok(Array.isArray(supPerms));
  assert.ok(supPerms.includes(PERMISSIONS.SECURITY_GATE_READ));
  assert.ok(supPerms.includes(PERMISSIONS.SECURITY_GATE_WRITE));
  assert.ok(supPerms.includes(PERMISSIONS.SECURITY_VISITOR_READ));
  assert.ok(supPerms.includes(PERMISSIONS.SECURITY_VISITOR_WRITE));
  assert.ok(supPerms.includes(PERMISSIONS.SECURITY_CAMPUS_READ));
  assert.equal(supPerms.includes(PERMISSIONS.ADMIN_ALL), false);
});

test("security roles are not admin or departmental roles", () => {
  assert.equal(isAdminPortalRole("SECURITY_GUARD"), false);
  assert.equal(isAdminPortalRole("SECURITY_SUPERVISOR"), false);
  assert.equal(isDepartmentalRole("SECURITY_GUARD"), false);
  assert.equal(isDepartmentalRole("SECURITY_SUPERVISOR"), false);
  assert.equal(isFullAdminRole("SECURITY_GUARD"), false);
  assert.equal(isFullAdminRole("SECURITY_SUPERVISOR"), false);
});

test("security role landing route is /security/dashboard", () => {
  assert.equal(getRoleLandingRoute("SECURITY_GUARD"), "/security/dashboard");
  assert.equal(getRoleLandingRoute("SECURITY_SUPERVISOR"), "/security/dashboard");
});

test("security role labels are defined", () => {
  assert.equal(ROLE_LABELS["SECURITY_GUARD"], "Security Guard");
  assert.equal(ROLE_LABELS["SECURITY_SUPERVISOR"], "Security Supervisor");
});

test("getDefaultPermissionsForRole returns security permissions", () => {
  const guardPerms = getDefaultPermissionsForRole("SECURITY_GUARD");
  assert.ok(guardPerms.includes(PERMISSIONS.SECURITY_GATE_READ));
  assert.ok(guardPerms.includes(PERMISSIONS.SECURITY_VISITOR_READ));
  assert.equal(guardPerms.includes(PERMISSIONS.ADMIN_ALL), false);

  const supPerms = getDefaultPermissionsForRole("SECURITY_SUPERVISOR");
  assert.ok(supPerms.includes(PERMISSIONS.SECURITY_GATE_WRITE));
  assert.ok(supPerms.includes(PERMISSIONS.SECURITY_VISITOR_WRITE));
  assert.ok(supPerms.includes(PERMISSIONS.SECURITY_CAMPUS_READ));
  assert.equal(supPerms.includes(PERMISSIONS.ADMIN_ALL), false);
});

// ----------------------------------------------------
// Permission Catalog
// ----------------------------------------------------

test("security operations category is registered", () => {
  const securityCat = PERMISSION_CATEGORY_META.find((c) => c.id === "cat-security");
  assert.ok(securityCat, "cat-security category should exist");
  assert.equal(securityCat?.name, "Security Operations");
});

test("all security permissions have catalog definitions", () => {
  const securityCodes = [
    PERMISSIONS.SECURITY_GATE_READ,
    PERMISSIONS.SECURITY_GATE_WRITE,
    PERMISSIONS.SECURITY_VISITOR_READ,
    PERMISSIONS.SECURITY_VISITOR_WRITE,
    PERMISSIONS.SECURITY_CAMPUS_READ,
  ];
  for (const code of securityCodes) {
    const def = ASSIGNABLE_PERMISSION_DEFINITIONS.find((d) => d.code === code);
    assert.ok(def, `Missing catalog definition for ${code}`);
    assert.equal(def.categoryId, "cat-security");
  }
});

test("only permissions with verified API enforcement are assignable", () => {
  const enforcedCodes = [
    PERMISSIONS.FEES_IMPORT,
    PERMISSIONS.EXPENSE_READ,
    PERMISSIONS.EXPENSE_WRITE,
    PERMISSIONS.EXPENSE_APPROVE,
    PERMISSIONS.EXPENSE_PAY,
    PERMISSIONS.EXPENSE_ARCHIVE,
    PERMISSIONS.EXPENSE_REPORT,
    PERMISSIONS.SECURITY_GATE_READ,
  ];
  for (const code of enforcedCodes) {
    assert.equal(isPermissionBackendEnforced(code), true, `${code} is enforced by an API`);
  }
  for (const code of enforcedCodes.filter((permission) => permission.startsWith("expense:"))) {
    assert.equal(
      ASSIGNABLE_PERMISSION_DEFINITIONS.find((definition) => definition.code === code)?.categoryId,
      "cat-finance"
    );
  }

  const unenforcedSecurityCodes = [
    PERMISSIONS.SECURITY_GATE_WRITE,
    PERMISSIONS.SECURITY_VISITOR_READ,
    PERMISSIONS.SECURITY_VISITOR_WRITE,
    PERMISSIONS.SECURITY_CAMPUS_READ,
  ];
  for (const code of unenforcedSecurityCodes) {
    assert.equal(isPermissionBackendEnforced(code), false, `${code} must remain unavailable without API enforcement`);
  }
  assert.equal(isPermissionBackendEnforced("unknown:permission"), false);
});

test("no duplicate permission codes in catalog", () => {
  const codes = ASSIGNABLE_PERMISSION_DEFINITIONS.map((d) => d.code);
  const unique = new Set(codes);
  assert.equal(codes.length, unique.size, "Duplicate permission codes found");
});

test("security roles redirect to shared /login after password setup while admin/staff preserve /admin/login", () => {
  assert.equal(resolvePostSetupLoginRedirect("SECURITY_GUARD"), "/login");
  assert.equal(resolvePostSetupLoginRedirect("SECURITY_SUPERVISOR"), "/login");
  assert.equal(resolvePostSetupLoginRedirect("ADMIN"), "/admin/login");
  assert.equal(resolvePostSetupLoginRedirect("ACCOUNTANT"), "/admin/login");
  assert.equal(resolvePostSetupLoginRedirect("HOSTEL_WARDEN"), "/admin/login");
  assert.equal(resolvePostSetupLoginRedirect("TRANSPORT_OFFICER"), "/admin/login");
  assert.equal(resolvePostSetupLoginRedirect("ADMISSIONS_OFFICER"), "/admin/login");
});

// ----------------------------------------------------
// No database or migration operations were performed.
// All tests are pure unit tests of exported functions.
// ----------------------------------------------------
