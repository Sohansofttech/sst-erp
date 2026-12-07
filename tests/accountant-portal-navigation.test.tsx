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
  PERMISSIONS,
} from "../lib/security/rbac";
import { DEFAULT_INSTITUTION_THEME } from "../lib/theme-utils";
import type { VerifiedAdminPageAuth } from "../lib/security/admin-page-guard";

const testRouter: AppRouterInstance = {
  back: () => {},
  forward: () => {},
  refresh: () => {},
  push: () => {},
  replace: () => {},
  prefetch: () => {},
  bfcacheId: "accountant-nav-test",
};

function renderWithRoute(
  pathname: string,
  search: string,
  initialAuth: VerifiedAdminPageAuth,
) {
  return renderToStaticMarkup(
    <AppRouterContext.Provider value={testRouter}>
      <PathnameContext.Provider value={pathname}>
        <SearchParamsContext.Provider value={new URLSearchParams(search)}>
          <AdminLayout initialAuth={initialAuth}>
            <div data-testid="page-body">Content</div>
          </AdminLayout>
        </SearchParamsContext.Provider>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>,
  );
}

const accountantAuth: VerifiedAdminPageAuth = {
  userId: "acc-1",
  sessionIdentity: '["acc-1",null,null,null,"inst-1","ACCOUNTANT",["fees:read"]]',
  role: "ACCOUNTANT",
  permissions: getDefaultPermissionsForRole("ACCOUNTANT"),
  fullName: "Kiran Rao",
  email: "kiran@institution.edu",
  institutionName: "Aarohan Institute",
  branding: {
    institutionId: "inst-1",
    displayName: "Aarohan Institute",
    code: "AIT2026",
    slug: "aarohan",
    logoUrl: null,
    primaryColor: DEFAULT_INSTITUTION_THEME.sidebarBackground,
    secondaryColor: DEFAULT_INSTITUTION_THEME.primaryButtonColor,
    themeConfig: DEFAULT_INSTITUTION_THEME,
  },
};

test("Accountant client RBAC helper allows authorized Accountant pages and blocks admin-only routes", () => {
  const perms = getDefaultPermissionsForRole("ACCOUNTANT");

  for (const allowedPath of [
    "/admin/fees",
    "/admin/expenses",
    "/admin/reports",
    "/admin/students",
  ]) {
    assert.equal(canAccessAdminPage("ACCOUNTANT", perms, allowedPath), true);
  }

  for (const blockedPath of [
    "/admin",
    "/admin/settings",
    "/admin/roles-permissions",
    "/admin/admissions",
    "/admin/staff",
  ]) {
    assert.equal(canAccessAdminPage("ACCOUNTANT", perms, blockedPath), false);
  }
});

test("AccountantSidebar renders screenshot-aligned groups, dynamic branding, and distinguishes Fee Collection vs Offline Fee Counter", () => {
  const collectionMarkup = renderWithRoute(
    "/admin/fees",
    "tab=collection",
    accountantAuth,
  );
  assert.match(collectionMarkup, /Accountant Portal Navigation/);
  assert.match(collectionMarkup, /Finance &amp; Accounts/);
  assert.match(collectionMarkup, /Fee Collection/);
  assert.match(collectionMarkup, /Offline Fee Counter/);
  assert.match(collectionMarkup, /\/admin\/fees\?tab=collection&amp;view=counter/);
  assert.match(collectionMarkup, /\/admin\/reports\?type=finance/);
  assert.match(collectionMarkup, /\/admin\/reports\?type=expenses/);
  assert.match(collectionMarkup, /\/admin\/expenses/);
  assert.match(collectionMarkup, /Main Portal/);
  assert.match(collectionMarkup, /Kiran Rao/);
  assert.match(collectionMarkup, /Accountant/);

  // Financial Reports appears only once (no duplicate under Reports)
  const finReportMatches = collectionMarkup.match(/href="\/admin\/reports\?type=finance"/g) || [];
  assert.equal(finReportMatches.length, 1);

  // Dashboard (/admin/fees) vs Finance & Accounts -> Overview (/admin/fees?tab=overview)
  const dashboardMarkup = renderWithRoute("/admin/fees", "", accountantAuth);
  const dashLink =
    dashboardMarkup.match(/<a[^>]*href="\/admin\/fees"[^>]*><svg/)?.[0] || "";
  const overviewLinkOnDash =
    dashboardMarkup.match(/<a[^>]*href="\/admin\/fees\?tab=overview"[^>]*>/)?.[0] || "";
  assert.match(dashLink, /bg-\[#166FE5\]/);
  assert.doesNotMatch(overviewLinkOnDash, /bg-\[#166FE5\]/);

  const overviewMarkup = renderWithRoute("/admin/fees", "tab=overview", accountantAuth);
  const dashLinkOnOverview =
    overviewMarkup.match(/<a[^>]*href="\/admin\/fees"[^>]*><svg/)?.[0] || "";
  const overviewLinkOnOverview =
    overviewMarkup.match(/<a[^>]*href="\/admin\/fees\?tab=overview"[^>]*>/)?.[0] || "";
  assert.match(overviewLinkOnOverview, /bg-\[#166FE5\]/);
  assert.doesNotMatch(dashLinkOnOverview, /bg-\[#166FE5\]/);

  // Fee Collection active pill vs Offline Fee Counter inactive
  const feeCollectionLink = collectionMarkup.match(
    /<a[^>]*href="\/admin\/fees\?tab=collection"[^>]*>/,
  )?.[0] || "";
  const counterLinkInCollection = collectionMarkup.match(
    /<a[^>]*href="\/admin\/fees\?tab=collection&amp;view=counter"[^>]*>/,
  )?.[0] || "";
  assert.match(feeCollectionLink, /bg-\[#166FE5\]/);
  assert.doesNotMatch(counterLinkInCollection, /bg-\[#166FE5\]/);

  const counterMarkup = renderWithRoute(
    "/admin/fees",
    "tab=collection&view=counter",
    accountantAuth,
  );
  const feeCollectionLinkInCounter = counterMarkup.match(
    /<a[^>]*href="\/admin\/fees\?tab=collection"[^>]*>/,
  )?.[0] || "";
  const counterLinkInCounter = counterMarkup.match(
    /<a[^>]*href="\/admin\/fees\?tab=collection&amp;view=counter"[^>]*>/,
  )?.[0] || "";
  assert.match(counterLinkInCounter, /bg-\[#166FE5\]/);
  assert.doesNotMatch(feeCollectionLinkInCounter, /bg-\[#166FE5\]/);
});

test("Institution Admin continues to render full AdminSidebar unchanged", () => {
  const adminAuth: VerifiedAdminPageAuth = {
    ...accountantAuth,
    userId: "admin-1",
    role: "ADMIN",
    permissions: [PERMISSIONS.ADMIN_ALL],
    fullName: "Ada Lovelace",
  };
  const adminMarkup = renderWithRoute("/admin", "", adminAuth);
  assert.match(adminMarkup, /Main Administration/);
  assert.doesNotMatch(adminMarkup, /Accountant Portal Navigation/);
});
