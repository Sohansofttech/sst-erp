import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { isSuperAdminNavigationItemActive, superAdminNavigation } from "../components/super-admin/navigation-items";
import { subscriptionInvoiceHref } from "../lib/subscriptions/billing-navigation";

const root = process.cwd();
const visible = superAdminNavigation.filter((item) => !("showInSidebar" in item && item.showInSidebar === false));

test("Super Admin sidebar has the requested order and four distinct groups", () => {
  assert.deepEqual(visible.map((item) => item.label), [
    "Dashboard", "Institution Onboarding", "Institution Management",
    "Subscription Center", "Module & Feature Management", "Branding & Domains",
    "Usage Monitoring", "Platform User Management", "Support Management", "Global Notifications",
    "Security Control Centre", "Platform Audit Logs", "Safe Deletion", "Global Settings",
  ]);
  assert.deepEqual([...new Set(visible.map((item) => "group" in item ? item.group : undefined))], [
    "Platform overview", "Subscriptions & configuration", "Platform operations", "Security & governance",
  ]);
  assert.equal(new Set(visible.map((item) => item.href)).size, 14, "visible links must not duplicate");
});

test("visible sidebar links resolve to implemented routes", () => {
  for (const item of visible) {
    const routeExists = item.href === "/super-admin"
      ? existsSync(resolve(root, "app/super-admin/(protected)/page.tsx"))
      : item.href === "/subscriptions"
        ? existsSync(resolve(root, "app/subscriptions/page.tsx"))
        : item.href === "/super-admin/institutions"
          ? existsSync(resolve(root, "app/super-admin/(protected)/institutions/page.tsx"))
          : item.href === "/super-admin/security"
            ? existsSync(resolve(root, "app/super-admin/(protected)/security/page.tsx"))
            : existsSync(resolve(root, "app/super-admin/(protected)/[section]/page.tsx")) &&
              superAdminNavigation.some((entry) => entry.section === item.section);
    assert.ok(routeExists, `${item.label} (${item.href}) must have an implementation`);
  }
});

test("institution onboarding has one active destination and billing documents stay in their workspace", () => {
  assert.equal(isSuperAdminNavigationItemActive("/super-admin/onboarding", "/super-admin/onboarding"), true);
  assert.equal(isSuperAdminNavigationItemActive("/super-admin/onboarding", "/super-admin/institutions"), false);
  const billingLinks = readFileSync(resolve(root, "components/admin/InstitutionSubscriptions.tsx"), "utf8");
  assert.equal(billingLinks.includes("/admin/subscriptions/invoices/"), false);
  assert.match(billingLinks, /\/subscriptions\/invoices\//);
  assert.equal(subscriptionInvoiceHref("invoice-123"), "/subscriptions/invoices/invoice-123");
  assert.equal(subscriptionInvoiceHref("invoice-123").startsWith("/admin"), false);
  const invoicePage = readFileSync(resolve(root, "app/subscriptions/invoices/[id]/page.tsx"), "utf8");
  assert.match(invoicePage, /scope\.role === "INSTITUTION_ADMIN" \? \{ institutionId: scope\.institutionId \}/);
  const register = readFileSync(resolve(root, "components/subscriptions/SubscriptionSection.tsx"), "utf8");
  assert.match(register, /className="sc-institution-open" onClick=\{\(\) => setSelected\(item\)\}/);
  const portalShell = readFileSync(resolve(root, "components/subscriptions/SubscriptionPortalShell.tsx"), "utf8");
  assert.match(portalShell, /pathname\.startsWith\(`\$\{href\}\/`\)/);
});
