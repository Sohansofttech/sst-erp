import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import {
  PathnameContext,
  SearchParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { AdminLayout } from "../components/layout/AdminLayout";
import {
  canAccessAdminPage,
  getDefaultPermissionsForRole,
  getRoleLandingRoute,
  PERMISSIONS,
} from "../lib/security/rbac";
import { DEFAULT_INSTITUTION_THEME } from "../lib/theme-utils";
import type { VerifiedAdminPageAuth } from "../lib/security/admin-page-guard";

const router: AppRouterInstance = {
  back: () => {},
  forward: () => {},
  push: () => {},
  replace: () => {},
  refresh: () => {},
  prefetch: () => {},
  bfcacheId: "warden-portal-sidebar-test",
};

const wardenAuth: VerifiedAdminPageAuth = {
  userId: "warden-user",
  sessionIdentity: '["warden-user","session-1"]',
  role: "HOSTEL_WARDEN",
  permissions: [
    ...getDefaultPermissionsForRole("HOSTEL_WARDEN"),
    PERMISSIONS.EXPENSE_READ,
    PERMISSIONS.FEES_READ,
  ],
  fullName: "Warden Rao",
  email: "warden@example.edu",
  institutionName: "Aarohan Institute",
  branding: {
    institutionId: "institution-1",
    displayName: "Aarohan Institute",
    code: "AIT",
    slug: "aarohan",
    logoUrl: null,
    primaryColor: DEFAULT_INSTITUTION_THEME.sidebarBackground,
    secondaryColor: DEFAULT_INSTITUTION_THEME.primaryButtonColor,
    themeConfig: DEFAULT_INSTITUTION_THEME,
  },
};

function renderAdmin(pathname: string, auth: VerifiedAdminPageAuth) {
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={router}>
      <PathnameContext.Provider value={pathname}>
        <SearchParamsContext.Provider value={new URLSearchParams()}>
          <AdminLayout initialAuth={auth}>
            <main>Page content</main>
          </AdminLayout>
        </SearchParamsContext.Provider>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>,
  );
}

test("server-authenticated Warden gets only implemented Warden navigation", () => {
  const markup = renderAdmin("/admin/hostel/attendance", wardenAuth);
  for (const expected of [
    "Warden Portal",
    "Hostel Management",
    "Buildings &amp; Rooms",
    "Attendance",
    "Student In/Out",
    "Leave &amp; Outpass",
    "Maintenance Requests",
    "Warden Rao",
    "warden@example.edu",
    "Hostel Warden",
    "Aarohan Institute",
  ]) {
    assert.match(markup, new RegExp(expected));
  }
  for (const forbidden of [
    "Institution Settings",
    "Expenses",
    "Accountant",
    "Financial Reports",
    "Main Administration",
    "Transport Manager",
    "Visitor Management",
    "Rules &amp; Discipline",
    "Inventory &amp; Assets",
    "Department Team",
    "Hostel Reports",
  ]) {
    assert.equal(markup.includes(forbidden), false, "unexpected navigation: " + forbidden);
  }
  const active = [...markup.matchAll(/<a[^>]*aria-current="page"[^>]*href="([^"]+)"/g)]
    .map((match) => match[1]);
  assert.deepEqual(active, ["/admin/hostel/attendance"]);
});

test("Warden page access is limited to hostel routes even with overlapping finance permissions", () => {
  const permissions = wardenAuth.permissions;
  assert.equal(canAccessAdminPage("HOSTEL_WARDEN", permissions, "/admin/hostel"), true);
  assert.equal(canAccessAdminPage("HOSTEL_WARDEN", permissions, "/admin/expenses"), false);
  assert.equal(canAccessAdminPage("HOSTEL_WARDEN", permissions, "/admin/fees"), false);
  assert.equal(canAccessAdminPage("HOSTEL_WARDEN", permissions, "/admin/settings"), false);
  assert.equal(getRoleLandingRoute("HOSTEL_WARDEN"), "/admin/hostel");
});

test("Institution Admin keeps the shared administration sidebar", () => {
  const adminAuth: VerifiedAdminPageAuth = {
    ...wardenAuth,
    userId: "admin-user",
    sessionIdentity: '["admin-user","session-1"]',
    role: "INSTITUTION_ADMIN",
    permissions: [PERMISSIONS.ADMIN_ALL],
  };
  const markup = renderAdmin("/admin/settings", adminAuth);
  assert.match(markup, /Institution Settings/);
  assert.match(markup, /Main Administration/);
  assert.doesNotMatch(markup, /Warden Portal/);
  assert.doesNotMatch(markup, /Buildings &amp; Rooms|Student In\/Out|Leave &amp; Outpass|Maintenance Requests/);
  assert.doesNotMatch(markup, /Warden Portal navigation/);
  assert.match(markup, /Warden Rao/);
  assert.match(markup, /Institution Admin/);
  assert.doesNotMatch(markup, />Darshan</);
});
