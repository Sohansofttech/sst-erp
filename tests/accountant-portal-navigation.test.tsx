import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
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

test("AccountantSidebar avoids browser-only initial state, uses hydration-safe snapshot, and renders accessible expand/collapse attributes", () => {
  const sidebarSource = readFileSync(
    path.join(process.cwd(), "components", "layout", "AccountantSidebar.tsx"),
    "utf8",
  );
  assert.doesNotMatch(sidebarSource, /suppressHydrationWarning/);
  assert.doesNotMatch(sidebarSource, /useState[^(]*\([^)]*window/);
  assert.match(sidebarSource, /useSyncExternalStore/);
  assert.match(sidebarSource, /getServerGroupPrefsSnapshot/);

  // Simulate sessionStorage already populated in window before SSR/hydration snapshot check
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    sessionStorage: {
      getItem: () => JSON.stringify({ finance: false, reports: true }),
      setItem: () => {},
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };
  try {
    const serverDash = renderToString(
      <AppRouterContext.Provider value={testRouter}>
        <PathnameContext.Provider value="/admin/fees">
          <SearchParamsContext.Provider value={new URLSearchParams("")}>
            <AdminLayout initialAuth={accountantAuth}>
              <div />
            </AdminLayout>
          </SearchParamsContext.Provider>
        </PathnameContext.Provider>
      </AppRouterContext.Provider>,
    );
    // Finance starts expanded with matching aria-expanded="true", grid-rows-[1fr], and tabIndex="0"
    assert.match(
      serverDash,
      /<button[^>]*aria-expanded="true"[^>]*aria-controls="accountant-finance-submenu"/,
    );
    assert.match(
      serverDash,
      /id="accountant-finance-submenu"[^>]*grid-rows-\[1fr\]/,
    );
    assert.match(
      serverDash,
      /href="\/admin\/fees\?tab=overview"[^>]*tabindex="0"|tabindex="0"[^>]*href="\/admin\/fees\?tab=overview"/i,
    );

    // Reports starts collapsed on Dashboard (/admin/fees) with aria-expanded="false", grid-rows-[0fr], tabIndex="-1"
    assert.match(
      serverDash,
      /<button[^>]*aria-expanded="false"[^>]*aria-controls="accountant-reports-submenu"/,
    );
    assert.match(
      serverDash,
      /id="accountant-reports-submenu"[^>]*grid-rows-\[0fr\]/,
    );
    assert.match(
      serverDash,
      /href="\/admin\/expenses"[^>]*tabindex="-1"|tabindex="-1"[^>]*href="\/admin\/expenses"/i,
    );
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }

  // On /admin/expenses, Reports group expands consistently on SSR & initial client render
  const expenseRouteMarkup = renderWithRoute("/admin/expenses", "", accountantAuth);
  assert.match(
    expenseRouteMarkup,
    /<button[^>]*aria-expanded="true"[^>]*aria-controls="accountant-reports-submenu"/,
  );
  assert.match(
    expenseRouteMarkup,
    /id="accountant-reports-submenu"[^>]*grid-rows-\[1fr\]/,
  );
  assert.match(
    expenseRouteMarkup,
    /href="\/admin\/expenses"[^>]*tabindex="0"|tabindex="0"[^>]*href="\/admin\/expenses"/i,
  );
});

test("AccountantSidebar and departmental AdminSidebar highlight strictly one matching item per fee/report route", () => {
  const routes: Array<{ pathname: string; search: string; expectedHref: string }> = [
    { pathname: "/admin/fees", search: "", expectedHref: "/admin/fees" },
    { pathname: "/admin/fees", search: "tab=overview", expectedHref: "/admin/fees?tab=overview" },
    { pathname: "/admin/fees", search: "tab=structures", expectedHref: "/admin/fees?tab=structures" },
    { pathname: "/admin/fees", search: "tab=collection", expectedHref: "/admin/fees?tab=collection" },
    {
      pathname: "/admin/fees",
      search: "tab=collection&view=counter",
      expectedHref: "/admin/fees?tab=collection&amp;view=counter",
    },
    { pathname: "/admin/fees", search: "tab=invoices", expectedHref: "/admin/fees?tab=invoices" },
    { pathname: "/admin/fees", search: "tab=receipts", expectedHref: "/admin/fees?tab=receipts" },
    { pathname: "/admin/fees", search: "tab=concessions", expectedHref: "/admin/fees?tab=concessions" },
    { pathname: "/admin/fees", search: "tab=refunds", expectedHref: "/admin/fees?tab=refunds" },
    { pathname: "/admin/reports", search: "", expectedHref: "/admin/reports?type=finance" },
    { pathname: "/admin/reports", search: "type=finance", expectedHref: "/admin/reports?type=finance" },
    { pathname: "/admin/reports", search: "type=daily", expectedHref: "/admin/reports?type=daily" },
    { pathname: "/admin/reports", search: "type=expenses", expectedHref: "/admin/reports?type=expenses" },
  ];

  // Verify required 6-item hierarchy order + Settings button
  const fullSidebarMarkup = renderWithRoute("/admin/fees", "tab=collection", accountantAuth);
  const idxDash = fullSidebarMarkup.indexOf(">Dashboard<");
  const idxFin = fullSidebarMarkup.indexOf(">Finance &amp; Accounts<");
  const idxDir = fullSidebarMarkup.indexOf(">Student Directory<");
  const idxCounter = fullSidebarMarkup.indexOf(">Offline Fee Counter<");
  const idxReports = fullSidebarMarkup.indexOf(">Reports<");
  const idxSettings = fullSidebarMarkup.indexOf(">Settings<");
  assert.ok(
    idxDash > 0 && idxFin > idxDash && idxDir > idxFin && idxCounter > idxDir && idxReports > idxCounter && idxSettings > idxReports,
    "AccountantSidebar renders exact 6-item hierarchy: Dashboard -> Finance & Accounts -> Student Directory -> Offline Fee Counter -> Reports -> Settings",
  );

  for (const r of routes) {
    const markup = renderWithRoute(r.pathname, r.search, accountantAuth);
    const activeLinks = [...markup.matchAll(/<a[^>]*class="[^"]*bg-\[#166FE5\][^"]*"[^>]*href="([^"]+)"|<a[^>]*href="([^"]+)"[^>]*class="[^"]*bg-\[#166FE5\][^"]*"/g)]
      .map((m) => m[1] || m[2]);
    assert.deepEqual(
      activeLinks,
      [r.expectedHref],
      `Expected only ${r.expectedHref} active for ${r.pathname}?${r.search}, got ${JSON.stringify(activeLinks)}`,
    );
  }

  // Departmental AdminSidebar fallback (non-ACCOUNTANT role granted fees:read) must also never double-highlight Finance & Accounts + Offline Fee Counter on /admin/fees?tab=collection
  const deptFeeAuth: VerifiedAdminPageAuth = {
    ...accountantAuth,
    userId: "dept-fee-1",
    role: "ADMISSIONS_OFFICER",
    permissions: [PERMISSIONS.FEES_READ, PERMISSIONS.STUDENTS_READ, PERMISSIONS.REPORTS_FINANCE],
    fullName: "Dept User",
  };
  const deptCollectionMarkup = renderWithRoute("/admin/fees", "tab=collection", deptFeeAuth);
  assert.doesNotMatch(deptCollectionMarkup, /Accountant Portal Navigation/);
  const deptCounterLinkOnCollection =
    deptCollectionMarkup.match(/<a[^>]*href="\/admin\/fees\?tab=collection&amp;view=counter"[^>]*>/)?.[0] || "";
  const deptFinanceParentOnCollection =
    deptCollectionMarkup.match(/<a[^>]*href="\/admin\/fees"[^>]*>/)?.[0] || "";
  const deptFeeCollectionSubOnCollection =
    deptCollectionMarkup.match(/<a[^>]*href="\/admin\/fees\?tab=collection"[^>]*>/)?.[0] || "";
  assert.doesNotMatch(deptCounterLinkOnCollection, /bg-\[var\(--admin-active-nav/);
  assert.doesNotMatch(deptFinanceParentOnCollection, /bg-\[var\(--admin-active-nav/);
  assert.match(deptFeeCollectionSubOnCollection, /bg-\[var\(--admin-active-nav/);

  const deptCounterMarkup = renderWithRoute("/admin/fees", "tab=collection&view=counter", deptFeeAuth);
  const deptCounterLinkOnCounter =
    deptCounterMarkup.match(/<a[^>]*href="\/admin\/fees\?tab=collection&amp;view=counter"[^>]*>/)?.[0] || "";
  assert.match(deptCounterLinkOnCounter, /bg-\[var\(--admin-active-nav/);
});
