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
import { DEFAULT_INSTITUTION_THEME } from "../lib/theme-utils";
import type { VerifiedAdminPageAuth } from "../lib/security/admin-page-guard";

const testRouter: AppRouterInstance = {
  back: () => {},
  forward: () => {},
  refresh: () => {},
  push: () => {},
  replace: () => {},
  prefetch: () => {},
  bfcacheId: "phase1-perf-test",
};

function renderAdminLayout(
  pathname: string,
  initialAuth?: VerifiedAdminPageAuth | null,
) {
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={testRouter}>
      <PathnameContext.Provider value={pathname}>
        <SearchParamsContext.Provider value={new URLSearchParams()}>
          <AdminLayout initialAuth={initialAuth}>
            <div data-testid="admin-child">SSR Admin Content</div>
          </AdminLayout>
        </SearchParamsContext.Provider>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>,
  );
}

test("AdminLayout renders SSR children immediately when initialAuth is verified", () => {
  const initialAuth: VerifiedAdminPageAuth = {
    userId: "admin-1",
    sessionIdentity: '["admin-1",null,null,null,"inst-1","ADMIN",["ADMIN_ALL"]]',
    role: "ADMIN",
    permissions: ["ADMIN_ALL"],
    fullName: "Ada Lovelace",
    email: "ada@example.test",
    institutionName: "Apex Academy",
    branding: {
      institutionId: "inst-1",
      displayName: "Apex Academy",
      code: "APEX",
      slug: "apex",
      logoUrl: null,
      primaryColor: DEFAULT_INSTITUTION_THEME.sidebarBackground,
      secondaryColor: DEFAULT_INSTITUTION_THEME.primaryButtonColor,
      themeConfig: DEFAULT_INSTITUTION_THEME,
    },
  };

  const markup = renderAdminLayout("/admin", initialAuth);
  assert.match(markup, /SSR Admin Content/);
  assert.match(markup, /Ada Lovelace/);
  assert.doesNotMatch(markup, /Verifying Institution Admin access/);
});

test("AdminLayout blocks behind verification fallback when initialAuth is missing", () => {
  const markup = renderAdminLayout("/admin", null);
  assert.match(markup, /Verifying Institution Admin access/);
  assert.doesNotMatch(markup, /SSR Admin Content/);
});

test("AdminLayout blocks unauthorized departmental routes even if initialAuth exists", () => {
  const deptAuth: VerifiedAdminPageAuth = {
    userId: "staff-1",
    sessionIdentity: '["staff-1",null,null,null,"inst-1","ACCOUNTANT",["fees:read"]]',
    role: "ACCOUNTANT",
    permissions: ["fees:read"],
    fullName: "Staff User",
    email: "staff@example.test",
    institutionName: "Apex Academy",
  };

  const blockedMarkup = renderAdminLayout("/admin/settings", deptAuth);
  assert.match(blockedMarkup, /Verifying Institution Admin access/);
  assert.doesNotMatch(blockedMarkup, /SSR Admin Content/);
});
