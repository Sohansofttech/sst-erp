# SST-ERP Application-Wide UI Overlap Audit

Date: 2026-12-09
Base: `origin/main` at `884d65b0073768d2dc5db6fd91bc128d48bd6862`
Branch: `fix/ui-all-portals-overlap`

## Audit scope

An exhaustive route-file inventory found the following active route families:

- Institution Admin, Accountant, and departmental Admin portal: 39 `app/admin/**/page.tsx` routes. Reviewed dashboards, academics, admissions, approvals, attendance, audit logs, certificates, communication, divisions, events, examinations, expenses, feedback, fees, gate management, guardians, hostel, internal assessment/marks entry, promotions, reports, results, permissions, settings, staff, students/import, subscriptions/invoices, support, timetable, and transport.
- Student portal: 14 routes covering dashboard, academic history, assessments, attendance, campus services, examinations, feedback, fees, internal assessment, LMS, mentoring, profile, and timetable.
- Tenant Teacher portal: 28 routes under `app/campus/[slug]/teacher/**`, covering dashboard, assessments, assignments, attendance/history, class teacher tools, classes, communication, duties, HOD tools, leave, LMS, logbook, mentoring, profile, quizzes, results, and timetable. The `/teacher` entry route was included in the route inventory.
- Parent portal: 8 routes covering dashboard, attendance, fees, mentoring, requests, results, and timetable.
- Security portal: 9 routes covering dashboard, campus logs, duty shifts, gate-pass verification, incidents, reports, student movement, visitors, and the portal entry route.
- Super Admin: 12 routes covering protected dashboard, institutions/details, invoices, support/details, management sections, login, password recovery, and MFA.
- Subscription portal: 9 routes covering institutions, invoices, payments, plans, renewals, reports, and settings. Its role-aware shell serves Institution Admin and Super Admin.
- Public, login, activation, billing, and policy routes were included in the overall route inventory.

A source scan covered 259 TSX files across `app` and `components`. Shared styles and components inspected included `app/globals.css`, the shared `Button` and `Tabs` components, portal shells, headers, sidebars, modal actions, notifications, Accountant fee collection, subscription controls, and Super Admin actions.

## Confirmed issues and fixes

### Shared icon-only selector

The global rule `button:has(> svg:only-child)` assigned a 2.5rem square and zero padding to any button whose only element child was an SVG. CSS `:only-child` ignores text nodes, so the rule also matched labeled buttons. The source scan found 72 such text/expression-bearing button matches among 102 eligible direct-icon buttons.

The rule now requires `data-icon-only="true"`. All 30 true icon-only native controls found by the source scan are explicitly marked; no marked control has text or a text expression. Existing sizing for those icon-only controls is preserved. Labeled controls keep their existing content-based sizing. This fixes the shared cause across Admin/Accountant, Student, Teacher/shared, subscriptions, and Super Admin code without changing handlers or button colors.

### Narrow tab and action groups

- Events, Gate Management, Institution Settings, Student Profile modal, and Academic Classes tabs now use horizontal scrolling with non-shrinking, non-wrapping labels.
- Timetable view selectors and Admin Dashboard chart filters can wrap while preserving each control's label.
- Gate Management and Guardians header actions, Staff quick status controls, Division dialog actions, and the Accountant receipt dialog footer can wrap at narrow widths.

The audited table action strips already sit in horizontally scrollable tables or intentionally preserve compact one-row actions; no additional changes were made to them.

## Files changed

- `app/globals.css`
- `app/admin/academics/academic-years/page.tsx`
- `app/admin/academics/classes/page.tsx`
- `app/admin/admissions/page.tsx`
- `app/admin/certificates/page.tsx`
- `app/admin/divisions/page.tsx`
- `app/admin/events/page.tsx`
- `app/admin/gate-management/page.tsx`
- `app/admin/guardians/page.tsx`
- `app/admin/settings/page.tsx`
- `app/admin/staff/page.tsx`
- `app/admin/students/page.tsx`
- `app/admin/timetable/page.tsx`
- `components/admin/AdminDashboard.tsx`
- `components/admin/EmailDispatchModal.tsx`
- `components/admin/FeeCollectionWorkspace.tsx`
- `components/layout/AccountantSidebar.tsx`
- `components/layout/AdminHeader.tsx`
- `components/layout/DivisionSwitcher.tsx`
- `components/layout/Header.tsx`
- `components/layout/Sidebar.tsx`
- `components/shared/ChangePasswordModal.tsx`
- `components/shared/Modal.tsx`
- `components/shared/NotificationDropdown.tsx`
- `components/subscriptions/SubscriptionSection.tsx`
- `components/super-admin/destructive-action-dialog.tsx`
- `components/super-admin/super-admin-shell.tsx`
- `components/ui/modal.tsx`

## Verification

- TypeScript: `tsc --noEmit` passed.
- ESLint on changed TSX/CSS: passed with 0 errors and 212 warnings from existing rules/code in the audited files.
- Tests: 42 passed, 0 failed across Accountant portal navigation, portal branding initial render, portal role access, and security portal role tests. Node needed a temporary test-runner shim for its `os.userInfo()` ENOMEM issue; the shim was removed after the run.
- `git diff --check`: passed.
- Production build: Prisma Client generation succeeded. Next.js compilation stopped because network access to Google Fonts was denied (`next/font`: failed to fetch `Inter`).
- Browser visual verification and screenshots at 1920px, 1440px, 1024px, 768px, and 390px were not available. No authenticated browser session or supported local browser runner was available. Responsive changes were source-reviewed only; visual confirmation remains pending.

No database, authentication, permissions, API, route, or business-logic changes were made.
