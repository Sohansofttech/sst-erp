import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { resolveAdminGateViewState } from "../lib/admin/admin-layout-state";
import { isAdminPathAllowed, isGatedAdminPath } from "../lib/institution-type-config";
import {
  ADMIN_PORTAL_ROLES,
  FULL_ADMIN_ROLES,
  SCHOOL_ONLY_ROLES,
  canAccessAdminPage,
  getRoleLandingRoute,
  isAdminPortalRole,
  isAdminRouteRoleAllowed,
  isRoleAllowedForInstitutionType,
  PERMISSIONS,
} from "../lib/security/rbac";

test("renders loading state while institution profile is loading on a gated path", () => {
  const state = resolveAdminGateViewState({
    gatedPath: true,
    isProfileLoading: true,
    profileStatus: "loading",
    profileError: null,
    institutionKind: null,
    pathAllowed: false,
  });
  assert.equal(state, "loading");
});

test("distinguishes 401 authentication failure from missing institution type", () => {
  const state = resolveAdminGateViewState({
    gatedPath: true,
    isProfileLoading: false,
    profileStatus: "unauthenticated",
    profileError: "Your session has expired or is not authenticated. Please log in again.",
    institutionKind: null,
    pathAllowed: false,
  });
  assert.equal(state, "auth_required");
});

test("distinguishes 403 forbidden / temporary password enforcement from missing institution type", () => {
  const state = resolveAdminGateViewState({
    gatedPath: true,
    isProfileLoading: false,
    profileStatus: "forbidden",
    profileError:
      "Password change required: You must change your temporary password before accessing admin features.",
    institutionKind: null,
    pathAllowed: false,
  });
  assert.equal(state, "forbidden");
});

test("distinguishes 500 or network API failure from missing institution type", () => {
  const state = resolveAdminGateViewState({
    gatedPath: true,
    isProfileLoading: false,
    profileStatus: "error",
    profileError: "Failed to load institution settings from server.",
    institutionKind: null,
    pathAllowed: false,
  });
  assert.equal(state, "api_error");
});

test("shows missing_institution_type only when profile loaded cleanly without a type", () => {
  const state = resolveAdminGateViewState({
    gatedPath: true,
    isProfileLoading: false,
    profileStatus: "ready",
    profileError: null,
    institutionKind: null,
    pathAllowed: false,
  });
  assert.equal(state, "missing_institution_type");
});

test("allows Hostel Warden on /admin/hostel when institution type is COLLEGE", () => {
  const gatedPath = isGatedAdminPath("/admin/hostel");
  const pathAllowed = isAdminPathAllowed("COLLEGE", "/admin/hostel");
  assert.equal(gatedPath, true);
  assert.equal(pathAllowed, true);
  assert.equal(isAdminPortalRole("HOSTEL_WARDEN"), true);
  assert.equal(canAccessAdminPage("HOSTEL_WARDEN", [PERMISSIONS.HOSTEL_READ], "/admin/hostel"), true);

  const state = resolveAdminGateViewState({
    gatedPath,
    isProfileLoading: false,
    profileStatus: "ready",
    profileError: null,
    institutionKind: "COLLEGE",
    pathAllowed,
  });
  assert.equal(state, "render_children");
});

test("blocks /admin/hostel for ACADEMY institution type", () => {
  const gatedPath = isGatedAdminPath("/admin/hostel");
  const pathAllowed = isAdminPathAllowed("ACADEMY", "/admin/hostel");
  assert.equal(gatedPath, true);
  assert.equal(pathAllowed, false);

  const state = resolveAdminGateViewState({
    gatedPath,
    isProfileLoading: false,
    profileStatus: "ready",
    profileError: null,
    institutionKind: "ACADEMY",
    pathAllowed,
  });
  assert.equal(state, "module_not_allowed");
});

test("non-gated admin routes render children without waiting on gated institution type", () => {
  const state = resolveAdminGateViewState({
    gatedPath: false,
    isProfileLoading: false,
    profileStatus: "ready",
    profileError: null,
    institutionKind: null,
    pathAllowed: true,
  });
  assert.equal(state, "render_children");
});

test("store.tsx fetches institution profile on both /admin and /admin/* and tracks profileStatus", () => {
  const storePath = path.join(process.cwd(), "lib/store.tsx");
  const storeSrc = fs.readFileSync(storePath, "utf8");
  assert.match(storeSrc, /pathname === "\/admin" \|\| pathname\.startsWith\("\/admin\/"\)/);
  assert.match(storeSrc, /res\.status === 403/);
  assert.match(storeSrc, /setProfileStatus\("forbidden"\)/);
  assert.match(storeSrc, /setProfileStatus\("unauthenticated"\)/);
  assert.match(storeSrc, /setProfileStatus\("error"\)/);
  assert.match(storeSrc, /setProfileStatus\("ready"\)/);
});

test("AdminLayout passes server-verified institutionType to InstitutionProvider so gated instant routes render immediately", () => {
  const layoutSrc = fs.readFileSync(path.join(process.cwd(), "components/layout/AdminLayout.tsx"), "utf8");
  const storeSrc = fs.readFileSync(path.join(process.cwd(), "lib/store.tsx"), "utf8");
  assert.match(layoutSrc, /institutionType:\s*initialAuth\.institutionType/);
  assert.match(storeSrc, /hasInitialInstitutionType\s*=\s*Boolean\(initialProfile\?\.institutionType\)/);
  assert.match(storeSrc, /useRef\(hasInitialInstitutionType\)/);
});

test("admin route role policy allows departmental settings reads and denies departmental writes", () => {
  assert.equal(isAdminRouteRoleAllowed("HOSTEL_WARDEN", ["HOSTEL_WARDEN"], ADMIN_PORTAL_ROLES), true);
  assert.equal(isAdminRouteRoleAllowed("HOSTEL_WARDEN", ["HOSTEL_WARDEN"], FULL_ADMIN_ROLES), false);
  assert.equal(isAdminRouteRoleAllowed("INSTITUTION_ADMIN", ["INSTITUTION_ADMIN"], FULL_ADMIN_ROLES), true);
  assert.equal(isAdminRouteRoleAllowed("ACCOUNTANT", ["ACCOUNTANT"], undefined), false);

  const settingsRoutePath = path.join(process.cwd(), "app/api/admin/settings/route.ts");
  const settingsSrc = fs.readFileSync(settingsRoutePath, "utf8");
  const getSection = settingsSrc.slice(
    settingsSrc.indexOf("export async function GET"),
    settingsSrc.indexOf("export async function POST"),
  );
  const postSection = settingsSrc.slice(settingsSrc.indexOf("export async function POST"));

  assert.match(getSection, /allowedRoles:\s*\[\.\.\.ADMIN_PORTAL_ROLES\]/);
  assert.match(postSection, /allowedRoles:\s*\[\.\.\.FULL_ADMIN_ROLES\]/);
});

test("School-only ERP roles and paths are gated to SCHOOL and blocked for COLLEGE and ACADEMY", () => {
  for (const role of SCHOOL_ONLY_ROLES) {
    assert.equal(isRoleAllowedForInstitutionType(role, "SCHOOL"), true);
    assert.equal(isRoleAllowedForInstitutionType(role, "COLLEGE"), false);
    assert.equal(isRoleAllowedForInstitutionType(role, "ACADEMY"), false);
  }
  assert.equal(canAccessAdminPage("LIBRARIAN", [PERMISSIONS.LIBRARY_READ], "/admin/library", "COLLEGE"), false);
  assert.equal(canAccessAdminPage("LIBRARIAN", [PERMISSIONS.LIBRARY_READ], "/admin/library", "SCHOOL"), true);
  assert.equal(canAccessAdminPage("INVENTORY_STAFF", [PERMISSIONS.INVENTORY_READ], "/admin/inventory", "ACADEMY"), false);
  assert.equal(canAccessAdminPage("INVENTORY_STAFF", [PERMISSIONS.INVENTORY_READ], "/admin/inventory", "SCHOOL"), true);
  assert.equal(getRoleLandingRoute("LIBRARIAN", "COLLEGE"), "/admin");
  assert.equal(getRoleLandingRoute("LIBRARIAN", "SCHOOL"), "/admin/library");
  assert.equal(getRoleLandingRoute("INVENTORY_STAFF", "ACADEMY"), "/admin");
  assert.equal(getRoleLandingRoute("INVENTORY_STAFF", "SCHOOL"), "/admin/inventory");

  for (const pathItem of ["/admin/library", "/admin/inventory", "/admin/welfare"]) {
    assert.equal(isAdminPathAllowed("COLLEGE", pathItem), false);
    assert.equal(isAdminPathAllowed("ACADEMY", pathItem), false);
    assert.equal(isAdminPathAllowed("SCHOOL", pathItem), true);
  }
});
