# Subscription Center – New-Tab Navigation, Multi-Institution Tenant Isolation & Post-Merge Verification Report

- **Date:** 2026-12-24
- **Repository:** `C:\SST-ERP-Isolated\Institution-Admin-Audit`
- **Branch:** `feat/institution-admin-bugs-1-6`
- **Reconciled Baseline HEAD:** `923bfc27` (`origin/main`)
- **Status:** Implemented, reconciled against `origin/main`, and verified against local PGlite (`127.0.0.1:5434/sst_erp_test`)

---

## 1. Root Cause of New-Tab Navigation Behaviour

Institution Admin links pointing to the Subscription Center (`/admin/subscriptions`, which hands off into `/subscriptions/plans`) previously rendered standard same-tab Next.js `<Link>` transitions or lacked new-tab attributes (`target="_blank"` and `rel="noopener noreferrer"`):

1. [components/layout/AdminSidebar.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/components/layout/AdminSidebar.tsx) rendered all navigation entries through `<Link href={...}>` without checking `item.openInNewTab`, replacing the active Institution Admin portal tab whenever **Subscription Center** was clicked.
2. [components/admin/TrialSubscriptionBanner.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/components/admin/TrialSubscriptionBanner.tsx) rendered four subscription CTAs (`Renew / Upgrade Subscription`, `Upgrade / Activate Subscription`, `Select Plan & Pay Now`, `Manage Subscription`) as same-tab `<Link href="/admin/subscriptions">`.
3. [app/admin/divisions/page.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/admin/divisions/page.tsx) rendered its `402` quota-exceeded `Subscription Center` alert action without new-tab attributes.
4. [components/shared/NotificationDropdown.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/components/shared/NotificationDropdown.tsx) intercepted `actionUrl` clicks via `e.preventDefault()` + `router.push(...)`, preventing native new-tab navigation for subscription notifications (`/admin/subscriptions` and `/subscriptions*`).
5. [components/admin/InstitutionSubscriptions.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/components/admin/InstitutionSubscriptions.tsx) submitted the transaction search `<form>` to `/subscriptions` instead of `/subscriptions/plans`.

---

## 2. Navigation Files Changed & Exact New-Tab Implementation

- [components/layout/AdminSidebar.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/components/layout/AdminSidebar.tsx):
  - Marked `{ href: "/admin/subscriptions", label: "Subscription Center", icon: CreditCard, openInNewTab: true }` on `campusServiceLinks`.
  - Updated `<Link>` props for items with `openInNewTab` to set `target="_blank"` and `rel="noopener noreferrer"`, keeping all other sidebar links in the same tab.
- [components/admin/TrialSubscriptionBanner.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/components/admin/TrialSubscriptionBanner.tsx):
  - Added `target="_blank" rel="noopener noreferrer"` to all four `<Link href="/admin/subscriptions">` CTA links.
- [app/admin/divisions/page.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/admin/divisions/page.tsx):
  - Added `target="_blank" rel="noopener noreferrer"` on the `Subscription Center` `<Link href="/admin/subscriptions">` shown in subscription error banners.
- [components/shared/NotificationDropdown.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/components/shared/NotificationDropdown.tsx):
  - Set `target="_blank"` and `rel="noopener noreferrer"` when `item.actionUrl === "/admin/subscriptions" || item.actionUrl.startsWith("/subscriptions")`, marking the notification read and closing the dropdown without calling `e.preventDefault()` or `router.push(...)`. Unrelated notifications keep existing same-tab routing.
- [components/admin/InstitutionSubscriptions.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/components/admin/InstitutionSubscriptions.tsx):
  - Updated the Payment Transactions search form `action` from `"/subscriptions"` to `"/subscriptions/plans"`.

---

## 3. Subscription Architecture, Cross-Tab Session Isolation & Reconciled Portal Shell

### Authentication & Session Continuity Across Tabs
- Opening `/admin/subscriptions` in a new tab executes `issueBillingHandoff` (`/api/subscription/handoff`), redirects via short-lived one-time token consumption (`/api/subscription/handoff/consume`) to `/subscriptions/plans`, and keeps cookies same-origin/host-only without exposing session credentials in persistent URLs.
- [lib/auth/session.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/lib/auth/session.ts) (`resolveSessionUncached`):
  - Resolves `billingToken` (`BILLING_SESSION_COOKIE_NAME`) and `erpCookieToken` (`AUTH_COOKIE_NAME` / `sst_session`) independently.
  - On billing portal paths, if a `BILLING_SESSION_COOKIE_NAME` token exists alongside a valid `erpCookieToken` whose non-`SUPER_ADMIN` `userId` or `institutionId` differs, the stale billing cookie is rejected in favor of `erpSession`, preventing an old tab's billing cookie from leaking another institution's session after account switching.
- [app/api/auth/me/route.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/api/auth/me/route.ts) (`POST` logout), [app/api/auth/login/route.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/api/auth/login/route.ts) (`POST` login), and [lib/super-admin/session-actions.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/lib/super-admin/session-actions.ts) (`signOut`):
  - Explicitly expire/delete `BILLING_SESSION_COOKIE_NAME` on login and logout so stale billing sessions never survive across tabs.
- [app/subscriptions/layout.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/subscriptions/layout.tsx):
  - Queries live `db.platformInstitution.findUnique({ where: { id: adminSession.institutionId }, select: { name: true } })` so the Subscription Center header always displays the persisted institution name rather than potentially stale JWT claims.

---

## 4. Tenant Isolation, Student Capacity, Invoice/Payment Scoping & Cache Control

### Least-Privilege Tenant Database Client Routing
- [lib/subscriptions/management-data.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/lib/subscriptions/management-data.ts):
  - Added optional `client = prisma` parameter to `hasInvoiceInstitutionSnapshotColumn`, `hasStudentLimitColumn`, `hasBillingDocumentColumns`, and `getInvoiceRegister` (defaulting to Super Admin Prisma when omitted).
- [lib/subscriptions/institution-billing-data.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/lib/subscriptions/institution-billing-data.ts):
  - Passes tenant `db` (`@/lib/db`) to `hasStudentLimitColumn(db)` inside `getInstitutionBillingData`.
  - Scopes `institution`, `plans` (`planCompatibilityWhere(institution.type)`), `subscriptions` (`institutionId`), `student.count({ where: { institutionId: institution.id } })`, and `invoice` records strictly to the authenticated `institutionId`.
- [app/subscriptions/invoices/page.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/subscriptions/invoices/page.tsx) & [app/subscriptions/invoices/[id]/page.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/subscriptions/invoices/[id]/page.tsx):
  - Routes `INSTITUTION_ADMIN` queries through `@/lib/db` (`db`) instead of `superAdminDb`, keeping `institutionId: scope.institutionId` filtering while preserving `origin/main` invoice UI updates (`sc-document-action-link` and `<InvoiceDocumentActions disabled={!documentsAvailable} invoiceId={invoice.id} />`).
- [app/admin/subscriptions/invoices/[id]/page.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/admin/subscriptions/invoices/[id]/page.tsx):
  - Enforces `z.uuid()` validation on both `params.id` and `session.institutionId` before querying `db.invoice.findFirst({ where: { id, institutionId: session.institutionId } })`.

### API Spoofing Protection & Private Cache Headers
- [app/api/admin/subscription/route.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/api/admin/subscription/route.ts):
  - Uses server-verified `institutionId` from `resolveAdminContext(req)`.
  - Sets `Cache-Control: private, no-store, max-age=0` and `Vary: Cookie, Authorization`.
- [app/api/subscription/route.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/api/subscription/route.ts):
  - Rejects cross-institution `?institutionId=` or `x-institution-id` overrides from non-`SUPER_ADMIN` callers with HTTP `403`.
  - Resolves live `institutionRecord.name` for the verified `institutionId`.
  - Sets `Cache-Control: private, no-store, max-age=0` and `Vary: Cookie, Authorization`.

### PGlite Connection Stability
- Sequentialized concurrent `Promise.all` / `Promise.allSettled` DB bursts in [lib/subscriptions/institution-billing-data.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/lib/subscriptions/institution-billing-data.ts), [lib/subscriptions/management-data.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/lib/subscriptions/management-data.ts), [lib/subscriptions/portal-data.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/lib/subscriptions/portal-data.ts) (`getPortalInstitutionList`, `getPortalOverview`), [app/subscriptions/invoices/page.tsx](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/app/subscriptions/invoices/page.tsx), and [lib/security/admin-auth.ts](file:///C:/SST-ERP-Isolated/Institution-Admin-Audit/lib/security/admin-auth.ts) while preserving `origin/main` revenue report aggregation in `getPortalRevenueReport`.

---

## 5. Modified & Added Files (Subscription Center Scope)

Modified:
- `app/admin/divisions/page.tsx`
- `app/admin/subscriptions/invoices/[id]/page.tsx`
- `app/api/admin/subscription/route.ts`
- `app/api/auth/login/route.ts`
- `app/api/auth/me/route.ts`
- `app/api/subscription/route.ts`
- `app/subscriptions/invoices/[id]/page.tsx` *(reconciled with `origin/main`)*
- `app/subscriptions/invoices/page.tsx` *(reconciled with `origin/main`)*
- `app/subscriptions/layout.tsx`
- `components/admin/InstitutionSubscriptions.tsx`
- `components/admin/TrialSubscriptionBanner.tsx`
- `components/layout/AdminSidebar.tsx`
- `components/shared/NotificationDropdown.tsx`
- `lib/auth/session.ts`
- `lib/security/admin-auth.ts`
- `lib/subscriptions/institution-billing-data.ts`
- `lib/subscriptions/management-data.ts`
- `lib/subscriptions/portal-data.ts` *(reconciled with `origin/main`)*
- `lib/super-admin/session-actions.ts`

Created:
- `tests/subscription-center-navigation-isolation.test.ts`
- `SUBSCRIPTION_CENTER_NAVIGATION_AND_TENANT_ISOLATION_REPORT.md`

---

## 6. Verification Results (Post-Reconciliation, Local PGlite `127.0.0.1:5434/sst_erp_test`)

| Suite / Command | Pass | Fail | Exit |
| --- | ---: | ---: | ---: |
| `npx tsc --noEmit` | — | 0 | 0 |
| `npx prisma validate` | — | 0 | 0 |
| `npx eslint` (50 intended modified/new TS/TSX files) | — | 0 errors (624 warnings) | 0 |
| `git diff --check` | — | 0 | 0 |
| `tests/subscription-center-navigation-isolation.test.ts` (`NAV-1`, `NAV-2 & AUTH`, `MULTI-TENANT ISOLATION`) | 3 | 0 | 0 |
| `tests/subscription-billing-documents.test.ts` | 8 | 0 | 0 |
| `tests/subscription-portal-data.test.ts` | 19 | 0 | 0 |
| `tests/billing-handoff-checkout.test.ts` | 5 | 0 | 0 |
| `tests/initial-subscription.test.ts` | 6 | 0 | 0 |
| `tests/institution-subscription-actions.test.ts` | 4 | 0 | 0 |
| `tests/razorpay-subscriptions.test.ts` | 18 | 0 | 0 |
| `tests/subscription-billing-security.test.ts` | 11 | 0 | 0 |
| `tests/subscription-buy-now.test.ts` | 7 | 0 | 0 |
| `tests/subscription-plan.test.ts` | 2 | 0 | 0 |
| `tests/subscription-tenant-validation.test.ts` | 3 | 0 | 0 |
| `tests/subscription-current-selection.test.tsx` | 18 | 0 | 0 |
| `tests/super-admin-navigation-order.test.ts` | 4 | 0 | 0 |
| `tests/super-admin-subscription-distribution.test.ts` | 5 | 0 | 0 |
| `tests/plan-management-regression.test.ts` | 17 | 0 | 0 |

---

## 7. Known Limitations

1. Live Razorpay checkout callbacks and real email dispatches were not triggered (verified via unit/integration tests and mocks).
2. Interactive multi-tab browser clicking was not automated in Playwright (authenticated browser login/session requires a seeded platform/institution administrator flow); `NAV-1` and `NAV-2 & AUTH` verify source markup (`target="_blank"` + `rel="noopener noreferrer"`), server billing handoff issue/consume, and cross-tab session invalidation directly.
3. In PGlite E2E runs inside `portal-data.ts`, `getPortalInstitutionList`'s raw legacy table query (`FROM institutions WHERE id = ...::uuid`) logs a caught Postgres `42883` (`operator does not exist: text = uuid`) because PGlite maps `institutions.id` as `text`, which `capture(...)` catches cleanly without breaking Subscription Center or invoice isolation.
