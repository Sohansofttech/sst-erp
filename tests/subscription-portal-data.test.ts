import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { getHistoricalInstitutionName } from "../lib/billing/institution-snapshot";
import {
  countManagedPlatformInstitutions,
  currentInstitutionSubscription,
  expiredSubscriptionWhere,
  isManagedPlatformInstitution,
  isInstitutionAdminPortalRole,
  institutionPaymentWhere,
  institutionSubscriptionStatus,
  institutionSubscriptionWhere,
  summarizePayments,
} from "../lib/subscriptions/portal-metrics";

test("the portal recognizes both institution administrator session roles", () => {
  assert.equal(isInstitutionAdminPortalRole("ADMIN"), true);
  assert.equal(isInstitutionAdminPortalRole("INSTITUTION_ADMIN"), true);
  assert.equal(isInstitutionAdminPortalRole("SUPER_ADMIN"), false);
  assert.equal(isInstitutionAdminPortalRole(undefined), false);
});

test("institution admin query scopes are bound to the verified institution", () => {
  const scope = { role: "INSTITUTION_ADMIN" as const, institutionId: "institution-a" };
  assert.deepEqual(institutionSubscriptionWhere(scope), { institutionId: "institution-a" });
  assert.deepEqual(institutionPaymentWhere(scope), { invoice: { institutionId: "institution-a" } });
  assert.equal(institutionSubscriptionWhere({ role: "SUPER_ADMIN" }), undefined);
  assert.equal(institutionPaymentWhere({ role: "SUPER_ADMIN" }), undefined);
});

test("institutions without subscription records remain explicitly unassigned", () => {
  assert.equal(currentInstitutionSubscription([], new Date("2026-01-01T00:00:00.000Z")), null);
  assert.equal(institutionSubscriptionStatus(null, new Date("2026-01-01T00:00:00.000Z")), "NO_SUBSCRIPTION");
});

test("retained billing snapshots preserve institution identity after the relation is detached", () => {
  const snapshot = { id: "institution-deleted", name: "Historical Academy", code: "HIST1", status: "ACTIVE" };
  assert.equal(getHistoricalInstitutionName(null, snapshot), "Historical Academy");
  assert.equal(getHistoricalInstitutionName(null, null), "Archived institution");
});

test("nullable billing institution references retain restrictive foreign keys", () => {
  const schema = readFileSync(join(process.cwd(), "prisma/schema.prisma"), "utf8");
  const subscriptionModel = schema.slice(schema.indexOf("model InstitutionSubscription"), schema.indexOf("model SubscriptionEvent"));
  const invoiceModel = schema.slice(schema.indexOf("model Invoice"), schema.indexOf("model BillingHandoff"));
  assert.match(subscriptionModel, /institutionId\s+String\?\s+@db\.Uuid/);
  assert.match(subscriptionModel, /onDelete: Restrict/);
  assert.match(invoiceModel, /institutionId\s+String\?\s+@db\.Uuid/);
  assert.match(invoiceModel, /onDelete: Restrict/);

  const migration = readFileSync(join(process.cwd(), "prisma/migrations/20261218_billing_retention_nullable/migration.sql"), "utf8");
  assert.match(migration, /ALTER TABLE public\."InstitutionSubscription"[\s\S]*ALTER COLUMN "institutionId" DROP NOT NULL/);
  assert.match(migration, /ALTER TABLE public\."Invoice"[\s\S]*ALTER COLUMN "institutionId" DROP NOT NULL/);
  assert.doesNotMatch(migration, /\b(?:UPDATE|DELETE)\s+public\.(?:"InstitutionSubscription"|"Invoice")/i);
  assert.doesNotMatch(migration, /DROP CONSTRAINT/i);
});

test("the current active subscription takes precedence over a newer pending assignment", () => {
  const active = { status: "ACTIVE", startsAt: new Date("2026-01-01"), endsAt: new Date("2027-01-01"), createdAt: new Date("2026-01-01") };
  const pending = { status: "PAST_DUE", startsAt: new Date("2026-06-01"), endsAt: null, createdAt: new Date("2026-06-01") };
  assert.equal(currentInstitutionSubscription([pending, active], new Date("2026-07-01")), active);
});

test("verified revenue includes succeeded payments only and groups currencies", () => {
  const summary = summarizePayments([
    { status: "SUCCEEDED", amount: 125, currency: "INR" },
    { status: "SUCCEEDED", amount: 0.1, currency: "USD" },
    { status: "SUCCEEDED", amount: 0.2, currency: "USD" },
    { status: "PENDING", amount: 500, currency: "INR" },
    { status: "FAILED", amount: 800, currency: "INR" },
    { status: "SUCCEEDED", amount: 10, currency: "USD" },
  ]);
  assert.equal(summary.counts.get("PENDING"), 1);
  assert.deepEqual(summary.revenueByCurrency, [
    { currency: "INR", amount: 125 },
    { currency: "USD", amount: 10.3 },
  ]);
});

test("overview and register count managed platform institutions once, independent of related records", async () => {
  const id1 = "11111111-1111-4111-8111-111111111111";
  const id2 = "22222222-2222-4222-8222-222222222222";
  const id3 = "33333333-3333-4333-8333-333333333333";
  const newId = "44444444-4444-4444-8444-444444444444";
  const institutions = [
    { id: id1, status: "ACTIVE", archivedAt: null, subscriptions: ["s1", "s2"], memberships: ["m1", "m2"] },
    { id: id2, status: "ACTIVE", archivedAt: null, subscriptions: [], memberships: [] },
    { id: id3, status: "ACTIVE", archivedAt: null, subscriptions: [], memberships: [] },
    { id: newId, status: "ACTIVE", archivedAt: null, subscriptions: [], memberships: [] },
    { id: "e", status: "ARCHIVED", archivedAt: null, subscriptions: [], memberships: [] },
    { id: "f", status: "ACTIVE", archivedAt: new Date("2025-01-01"), subscriptions: [], memberships: [] },
  ];
  const count = await countManagedPlatformInstitutions({
    count: async ({ where }) => {
      assert.deepEqual(where, {
        archivedAt: null,
        status: { not: "ARCHIVED" },
      });
      return institutions.filter((item) => item.archivedAt === null && item.status !== where.status.not).length;
    },
  });
  const register = [
    ...institutions.map((item) => ({
      id: item.id,
      recordSource: "PLATFORM" as const,
      archived: item.archivedAt !== null || item.status === "ARCHIVED",
    })),
    { id: id1, recordSource: "ERP_ONLY" as const, archived: false },
  ];
  assert.equal(count, 4, "a newly created platform institution must be included in Super Admin totals");
  assert.equal(register.filter(isManagedPlatformInstitution).length, count);
  await assert.rejects(countManagedPlatformInstitutions({
    count: async () => { throw new Error("Database unavailable"); },
  }), /Database unavailable/);
  const portal = readFileSync(join(process.cwd(), "lib/subscriptions/portal-data.ts"), "utf8");
  const ui = readFileSync(join(process.cwd(), "components/subscriptions/SubscriptionSection.tsx"), "utf8");
  const management = readFileSync(join(process.cwd(), "app/super-admin/(protected)/institutions/page.tsx"), "utf8");
  const dashboard = readFileSync(join(process.cwd(), "lib/super-admin/dashboard.ts"), "utf8");
  assert.match(portal, /countManagedPlatformInstitutions\(prisma\.platformInstitution\)/);
  assert.match(portal, /archived: Boolean\(institution\.archivedAt\) \|\| institution\.status === "ARCHIVED"/);
  assert.match(ui, /data\.records\.filter\(isManagedPlatformInstitution\)/);
  assert.match(management, /buildPlatformInstitutionManagementWhere\(\{ search, type, status \}\)/);
  assert.match(dashboard, /where: managedPlatformInstitutionWhere/);
});

test("expired subscription metric includes elapsed trials as well as elapsed active and recorded expired subscriptions", () => {
  const now = new Date("2026-01-01");
  const [recorded, elapsed] = expiredSubscriptionWhere(now).OR;
  assert.ok("endsAt" in elapsed && elapsed.endsAt);
  const subscriptions = [
    { status: "EXPIRED", endsAt: null },
    { status: "ACTIVE", endsAt: new Date("2025-01-01") },
    { status: "TRIALING", endsAt: now },
    { status: "TRIALING", endsAt: new Date("2027-01-01") },
    { status: "PAST_DUE", endsAt: new Date("2025-01-01") },
    { status: "CANCELED", endsAt: new Date("2025-01-01") },
  ];
  assert.equal(subscriptions.filter((subscription) =>
    subscription.status === recorded.status
      || (typeof elapsed.status === "object"
        && elapsed.status.in.some((status) => status === subscription.status)
        && subscription.endsAt !== null
        && subscription.endsAt <= elapsed.endsAt.lte),
  ).length, 3);
});

test("overview uses operational subscription queries and bounded recent activity", () => {
  const source = readFileSync(join(process.cwd(), "lib/subscriptions/portal-data.ts"), "utf8");
  const overview = source.slice(source.indexOf("export async function getPortalOverview"), source.indexOf("function validReportDate"));
  assert.match(overview, /scope\.role === "INSTITUTION_ADMIN"\s*\? queryPayments\(scope, 5\)/);
  assert.doesNotMatch(overview, /payment\.groupBy|SUM\(p\.amount\)|"Payment"/);
  assert.match(overview, /institutionSubscription\.count\(\{ where: \{ \.\.\.operationalSubscriptionScope, \.\.\.current \} \}\)/);
  assert.match(overview, /institutionSubscription\.count\(\{ where: \{ \.\.\.operationalSubscriptionScope, status: "PAST_DUE" \} \}\)/);
  assert.match(overview, /institutionSubscription\.count\(\{ where: \{ \.\.\.operationalSubscriptionScope, \.\.\.expiredSubscriptionWhere\(now\) \} \}\)/);
  assert.match(overview, /where: subscriptionScope, orderBy:.*take: 5/);
});

test("overview cards navigate to real subscription destinations and carry their active filters", () => {
  const component = readFileSync(join(process.cwd(), "components/subscriptions/SubscriptionSection.tsx"), "utf8");
  const institutionsPage = readFileSync(join(process.cwd(), "app/subscriptions/institutions/page.tsx"), "utf8");
  const renewalsPage = readFileSync(join(process.cwd(), "app/subscriptions/renewals/page.tsx"), "utf8");
  assert.match(component, /<Link aria-label=\{`\$\{label\}: \$\{value\}`\} className="sc-stat-card sc-stat-card-link" href=\{href\}>/);
  assert.match(component, /href: "\/subscriptions\/institutions"/);
  assert.match(component, /href: "\/subscriptions\/institutions\?status=ACTIVE"/);
  assert.match(component, /href: "\/subscriptions\/institutions\?status=PAST_DUE"/);
  assert.match(component, /href: "\/subscriptions\/institutions\?status=EXPIRED"/);
  assert.match(component, /href: "\/subscriptions\/renewals\?filter=upcoming"/);
  assert.match(institutionsPage, /initialStatus/);
  assert.match(component, /useState\(initialStatus \|\| "all"\)/);
  assert.match(component, /normalizedStatus === status\.toLowerCase\(\)/);
  assert.match(renewalsPage, /params\.filter === "upcoming"/);
  assert.match(renewalsPage, /upcomingOnly\s*\? \[\["Upcoming renewals", data\.upcomingRenewals\]\]/);
});

test("financial report uses only succeeded payment rows for collected revenue and has an independent layout", () => {
  const source = readFileSync(join(process.cwd(), "lib/subscriptions/portal-data.ts"), "utf8");
  const report = source.slice(source.indexOf("export async function getPortalRevenueReport"));
  const overviewPage = readFileSync(join(process.cwd(), "app/subscriptions/page.tsx"), "utf8");
  const reportsPage = readFileSync(join(process.cwd(), "app/subscriptions/reports/page.tsx"), "utf8");
  const overviewUi = readFileSync(join(process.cwd(), "components/subscriptions/SubscriptionSection.tsx"), "utf8");
  const reportsUi = readFileSync(join(process.cwd(), "components/subscriptions/SubscriptionRevenueReports.tsx"), "utf8");
  assert.match(overviewPage, /getPortalOverview/);
  assert.doesNotMatch(overviewPage, /getPortalRevenueReport/);
  assert.match(reportsPage, /getPortalRevenueReport/);
  assert.doesNotMatch(reportsPage, /getPortalOverview|SubscriptionSection/);
  assert.match(report, /status: "SUCCEEDED", paidAt: \{ gte: startedAt, lt: endedAt \}/);
  assert.match(report, /status: \{ in: \["PENDING", "FAILED", "REFUNDED"\] \},\s*createdAt: \{ gte: startedAt, lt: endedAt \}/);
  assert.match(report, /statusCounts\.set\("SUCCEEDED", successfulPayments\)/);
  assert.match(report, /p\.status = 'SUCCEEDED' AND p\."paidAt" >= \$\{startedAt\} AND p\."paidAt" < \$\{endedAt\}/);
  assert.match(report, /undatedSuccessfulPayments/);
  assert.match(report, /prisma\.payment\.groupBy\([\s\S]*createdAt: \{ gte: startedAt, lt: endedAt \}/);
  assert.doesNotMatch(report, /Invoice[\s\S]{0,120}SUM\(i\.total\)|SUM\(i\.total\)/);
  assert.match(overviewUi, /Subscription lifecycle/);
  assert.doesNotMatch(overviewUi, /Revenue & reports|Verified revenue overview/);
  assert.match(reportsUi, /Revenue &amp; reports/);
  assert.match(reportsUi, /Export CSV/);
});

test("Subscription Center navigation omits Testing while Trial plan category remains recognized", () => {
  const navigation = readFileSync(join(process.cwd(), "components/subscriptions/SubscriptionPortalShell.tsx"), "utf8");
  const routes = readFileSync(join(process.cwd(), "app/subscriptions/reports/page.tsx"), "utf8");
  const planCatalog = readFileSync(join(process.cwd(), "lib/billing/plan-catalog.ts"), "utf8");
  assert.doesNotMatch(navigation, /Testing|\/subscriptions\/testing/i);
  assert.doesNotMatch(routes, /\/subscriptions\/testing/i);
  assert.match(planCatalog, /SUPPORTED_PLAN_CATEGORIES = \["STANDARD", "PREMIUM", "TRIAL"\]/);
  assert.match(planCatalog, /isTrialPlanCode/);
});

test("Subscription Center settings shortcut is removed without removing Super Admin platform settings", () => {
  const portalNavigation = readFileSync(join(process.cwd(), "components/subscriptions/SubscriptionPortalShell.tsx"), "utf8");
  const applicationNavigation = readFileSync(join(process.cwd(), "components/layout/Sidebar.tsx"), "utf8");
  assert.doesNotMatch(portalNavigation, /subscriptions\/settings|\["Settings",/);
  assert.doesNotMatch(applicationNavigation, /subscriptions\/settings|label: "Settings"/);
  assert.equal(existsSync(join(process.cwd(), "app/subscriptions/settings/page.tsx")), false);
  assert.equal(existsSync(join(process.cwd(), "app/super-admin/(protected)/[section]/page.tsx")), true);
});

test("invoice and payment register queries have tenant-scoped pages", () => {
  const source = readFileSync(join(process.cwd(), "lib/subscriptions/management-data.ts"), "utf8");
  const register = source.slice(source.indexOf("export async function getInvoiceRegister"));
  assert.match(register, /invoice\.count\(\{ where \}\)/);
  assert.match(register, /skip: \(page - 1\) \* pageSize/);
  assert.match(register, /take: pageSize/);
  assert.match(register, /invoice: \{ institutionId \}/);
  assert.match(register, /take: 10/);
});

test("dashboard history is aggregated by bounded periods and plan currency", () => {
  const source = readFileSync(join(process.cwd(), "lib/super-admin/dashboard.ts"), "utf8");
  assert.match(source, /points\.length < 24/);
  assert.match(source, /WITH periods\(idx, start_at, end_at\)/);
  assert.match(source, /SELECT revenue\.label, revenue\.currency, sum\(revenue\.amount\) AS value/);
  assert.match(source, /GROUP BY revenue\.label, revenue\.currency/);
  assert.doesNotMatch(source, /findMany\(\{ where: activityPeriod, select: \{ createdAt: true \} \}\)/);
});

test("Super Admin operational subscription metrics exclude detached history while revenue remains historical", () => {
  const source = readFileSync(join(process.cwd(), "lib/super-admin/dashboard.ts"), "utf8");
  assert.match(source, /const activeSubscriptionWhere = \{ institutionId: \{ not: null \}/);
  assert.match(source, /expiredSubscriptionWhere\(now\), institutionId: \{ not: null \}/);
  assert.match(source, /institutionSubscription\.groupBy\(\{ by: \["status"\], where: \{ institutionId: \{ not: null \} \}/);
  assert.match(source, /WHERE pay\.status = 'SUCCEEDED'[\s\S]*GROUP BY revenue\.label, revenue\.currency/);
  assert.doesNotMatch(source, /WHERE pay\.status = 'SUCCEEDED'[^`]*i\."institutionId" IS NOT NULL/);
});

test("Super Admin billing register uses retained subscription and invoice snapshots", () => {
  const source = readFileSync(join(process.cwd(), "app/super-admin/(protected)/[section]/page.tsx"), "utf8");
  const billingCase = source.slice(source.indexOf('case "billing"'), source.indexOf('case "branding"'));
  const billingActions = source.slice(source.indexOf('{section === "billing" && <td>'), source.indexOf('{section === "support" && <td>'));
  assert.match(billingCase, /institutionId: true, institutionSnapshot: true/);
  assert.match(billingCase, /invoiceNumber: true, institutionSnapshot: true/);
  assert.match(billingCase, /getHistoricalInstitutionName\(item\.institution, item\.institutionSnapshot\)/);
  assert.match(billingCase, /__institutionId: item\.institutionId/);
  assert.match(billingCase, /invoices = invoiceRows/);
  assert.match(billingCase, /payments = paymentRows/);
  assert.match(billingActions, /row\.__institutionId === null/);
  assert.match(billingActions, /Historical record – institution detached/);
  assert.match(billingActions, /<form action=\{setSubscriptionStatus\}>/);
  assert.match(billingActions, /<SubscriptionRenewalAction subscriptionId=\{String\(row\.__id\)\} \/>/);
  assert.doesNotMatch(billingActions, /<form action=\{renewSubscription\}/);
  assert.match(source, /getHistoricalInstitutionName\(invoice\.institution, invoice\.institutionSnapshot\)/);
  assert.match(source, /getHistoricalInstitutionName\(payment\.invoice\.institution, payment\.invoice\.institutionSnapshot\)/);
});

test("subscription table rows contain no whitespace-only direct JSX children", () => {
  const files = [
    join(process.cwd(), "app/super-admin/(protected)/[section]/page.tsx"),
    join(process.cwd(), "components/subscriptions/SubscriptionSection.tsx"),
  ];
  const invalidChildren: string[] = [];

  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node: ts.Node) => {
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "tr") {
        for (const child of node.children) {
          if (ts.isJsxText(child) && child.text.trim().length === 0) {
            invalidChildren.push(`${file}:${source.getLineAndCharacterOfPosition(child.getStart(source)).line + 1}`);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }

  assert.deepEqual(invalidChildren, []);
});
