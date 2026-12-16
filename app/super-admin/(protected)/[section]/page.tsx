import { notFound } from "next/navigation";
import { connection } from "next/server";
import Link from "next/link";
import { Search } from "lucide-react";
import { superAdminNavigation, type SuperAdminSection } from "@/components/super-admin/navigation-items";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { describeInstitutionType } from "@/lib/institution-type-config";
import { prisma } from "@/lib/super-admin/prisma";
import { activateDomain, advanceOnboarding, approveSupportAccess, archivePlan, closeSupportAccess, createAnnouncement, createDraftInvoice, createInstitutionSubscription, createPlan, editAnnouncement, updatePlan, issueInvoice, registerDomain, removeDomain, requestDeletion, requestSupportAccess, reviewDeletionRequest, saveInstitutionBranding, savePlatformSetting, setFeatureAvailability, setPlanActive, setPlanFeature, setSubscriptionStatus, renewSubscription, transitionAnnouncement, updatePlatformUser, updateTicket, verifyDomainForm as verifyDomain } from "./actions";
import { DomainVerificationAction } from "@/components/super-admin/domain-verification-actions";
import { UsageAnalyticsDashboard } from "@/components/super-admin/usage-analytics-dashboard";
import { randomUUID } from "node:crypto";
import { measureSuperAdminDb, scheduleSuperAdminPageTiming, startSuperAdminTimer } from "@/lib/super-admin/performance";
import { resolveDashboardDateRange } from "@/lib/super-admin/date-range";
import { getSuperAdminUsageAnalytics } from "@/lib/super-admin/usage-analytics";
import { getManagedPlatformAdmins, primaryPlatformAdminEmail } from "@/lib/super-admin/platform-users";
import { AddPlatformAdminForm } from "@/app/super-admin/(protected)/platform-users/add-platform-admin-form";
import { availablePlanCodeFilter } from "@/lib/subscriptions/plan-availability";

type Row = Record<string, string | number | null>;
export const instant = false;
const money = (amount: unknown, currency: string) => `${currency} ${Number(amount).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const onboardingOrder = ["DETAILS", "PLAN", "DOMAIN", "ADMIN", "REVIEW", "COMPLETED"] as const;
function adjacentStages(stage: string) {
  const index = onboardingOrder.indexOf(stage as (typeof onboardingOrder)[number]);
  return [onboardingOrder[index - 1], onboardingOrder[index + 1]].filter(Boolean);
}

export function generateStaticParams() {
  return superAdminNavigation.filter((item) => item.section !== null).map(({ section }) => ({ section }));
}

export default async function SuperAdminModulePage({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<{ q?: string | string[]; page?: string | string[]; institutionId?: string | string[]; academicYearId?: string | string[]; from?: string | string[]; to?: string | string[]; sort?: string | string[]; direction?: string | string[] }> }) {
  await connection();
  const correlationId = randomUUID();
  const pageStartedAt = startSuperAdminTimer();
  await requireSuperAdmin();
  const { section } = await params;
  const query = await searchParams;
  const search = (Array.isArray(query.q) ? query.q[0] : query.q)?.trim().slice(0, 100) ?? "";
  const auditPage = Math.max(1, Number(Array.isArray(query.page) ? query.page[0] : query.page) || 1);
  let auditTotal = 0;
  const moduleItem = superAdminNavigation.find((item) => item.section === section);
  if (!moduleItem || !moduleItem.section) notFound();
  scheduleSuperAdminPageTiming(correlationId, `module.${moduleItem.section}`, pageStartedAt);

  if (section === "usage") {
    const firstValue = (value?: string | string[]) => Array.isArray(value) ? value[0] : value;
    const uuidValue = (value?: string) =>
      value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
        ? value
        : undefined;
    const rawFrom = firstValue(query.from);
    const rawTo = firstValue(query.to);
    const requestedRange = resolveDashboardDateRange({ range: "custom", from: rawFrom, to: rawTo });
    const dateRange = requestedRange.valid
      ? requestedRange
      : resolveDashboardDateRange({ range: "12m" });
    const studentRange = resolveDashboardDateRange({ range: "12m" });
    if (!dateRange.valid || !studentRange.valid) {
      throw new Error("Unable to resolve the Super Admin usage analytics date range.");
    }
    const rawPage = Number(firstValue(query.page));
    const rawSort = firstValue(query.sort);
    const rawDirection = firstValue(query.direction);
    const usage = await getSuperAdminUsageAnalytics(
      {
        institutionId: uuidValue(firstValue(query.institutionId)),
        academicYearId: uuidValue(firstValue(query.academicYearId)),
        search,
        page: Number.isSafeInteger(rawPage) && rawPage > 0 ? Math.min(rawPage, 100000) : 1,
        sort: rawSort === "institution" || rawSort === "capacity" || rawSort === "utilization" ? rawSort : "students",
        direction: rawDirection === "asc" ? "asc" : "desc",
        from: dateRange.from,
        until: dateRange.until,
        studentTrendFrom: studentRange.from,
        studentTrendUntil: studentRange.until,
        correlationId,
      },
      dateRange,
    );
    return <UsageAnalyticsDashboard
      usage={usage}
      filters={{
        institutionId: uuidValue(firstValue(query.institutionId)) ?? "",
        academicYearId: uuidValue(firstValue(query.academicYearId)) ?? "",
        from: rawFrom || dateRange.fromStr,
        to: rawTo || dateRange.toStr,
        search,
      }}
      filterError={requestedRange.valid ? null : requestedRange.error}
    />;
  }

  let headers: string[] = [];
  let rows: Row[] = [];
  let institutions: { id: string; name: string }[] = [];
  let plans: { id: string; name: string }[] = [];
  let invoices: { id: string; invoiceNumber: string; institution: { name: string }; total: unknown; currency: string; status: string; createdAt: Date }[] = [];
  let payments: { id: string; invoice: { invoiceNumber: string; institution: { name: string } }; amount: unknown; currency: string; status: string; provider: string | null; providerOrderId: string | null; providerReference: string | null; createdAt: Date }[] = [];
  let supportStaff: { id: string; name: string; email: string }[] = [];
  let emptyMessage = "There are no records to display.";
  let error = false;
  const institutionOptionsPromise = ["deletion", "support-access", "billing", "branding", "domains", "notifications"].includes(section)
    ? measureSuperAdminDb(correlationId, "module.institution_options", () => prisma.platformInstitution.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 }))
        .catch(() => { error = true; return []; })
    : Promise.resolve([] as { id: string; name: string }[]);
  const planOptionsPromise = ["billing", "modules"].includes(section)
    ? measureSuperAdminDb(correlationId, "module.plan_options", () => prisma.subscriptionPlan.findMany({ where: { ...(section === "billing" ? { isActive: true } : {}), archivedAt: null, ...availablePlanCodeFilter() }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 100 }))
        .catch(() => { error = true; return []; })
    : Promise.resolve([] as { id: string; name: string }[]);
  function measureDb<T>(operation: string, run: () => Promise<T>): Promise<T> {
    return measureSuperAdminDb(correlationId, operation, run);
  }
  try {
    switch (section as SuperAdminSection) {
      case "subscription-plans": {
        headers = ["Plan", "Code", "Billing cycle", "Price", "Limits", "Status", "Subscriptions"];
        const data = await prisma.subscriptionPlan.findMany({ where: { archivedAt: null, ...availablePlanCodeFilter() }, orderBy: { createdAt: "desc" }, take: 100, include: { _count: { select: { subscriptions: true } } } });
        rows = data.map((plan) => ({ __id: plan.id, __active: plan.isActive ? "true" : "false", __name: plan.name, __code: plan.code, __description: plan.description, __price: Number(plan.price), __currency: plan.currency, __billingCycle: plan.billingCycle, __customCycleDays: plan.customCycleDays, __studentLimit: plan.studentLimit, __storageLimitMb: plan.storageLimitMb?.toString() ?? "", __institutionTypes: plan.institutionTypes.join(","), __hasSubscriptions: plan._count.subscriptions > 0 ? "true" : "false", Plan: plan.name, Code: plan.code, "Billing cycle": plan.billingCycle, Price: money(plan.price, plan.currency), Limits: `${plan.studentLimit === null ? "Unlimited students" : `${plan.studentLimit} students`} · ${plan.storageLimitMb?.toString() ?? "Unspecified"} MB storage`, Status: plan.isActive ? "Active" : "Inactive", Subscriptions: plan._count.subscriptions }));
        emptyMessage = "No plans have been created."; break;
      }
      case "billing": {
        headers = ["Institution", "Plan", "Status", "Start", "Expiry"];
        const [data, invoiceRows, paymentRows] = await Promise.all([
          measureDb("module.billing.subscriptions", () => prisma.institutionSubscription.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { institution: { select: { name: true } }, plan: { select: { name: true, price: true } } } })),
          measureDb("module.billing.invoices", () => prisma.invoice.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { institution: { select: { name: true } } } })),
          measureDb("module.billing.payments", () => prisma.payment.findMany({ where: search ? { OR: [
            { providerOrderId: { contains: search, mode: "insensitive" } },
            { providerReference: { contains: search, mode: "insensitive" } },
            { invoice: { invoiceNumber: { contains: search, mode: "insensitive" } } },
          ] } : undefined, orderBy: { createdAt: "desc" }, take: 100, include: { invoice: { select: { invoiceNumber: true, institution: { select: { name: true } } } } } })),
        ]);
        rows = data.map((item) => ({ __id: item.id, __status: item.status, __planPrice: Number(item.plan.price), Institution: item.institution.name, Plan: item.plan.name, Status: item.status, Start: item.startsAt.toLocaleDateString("en-IN"), Expiry: item.endsAt?.toLocaleDateString("en-IN") ?? "No expiry" }));
        invoices = invoiceRows;
        payments = paymentRows;
        emptyMessage = "No subscription records are available."; break;
      }
      case "branding": {
        headers = ["Institution", "Display name", "Primary colour", "Secondary colour", "Updated"];
        const data = await prisma.institutionBranding.findMany({ orderBy: { updatedAt: "desc" }, take: 100, include: { institution: { select: { name: true } } } });
        rows = data.map((item) => ({ Institution: item.institution.name, "Display name": item.displayName ?? "Default", "Primary colour": item.primaryColor, "Secondary colour": item.secondaryColor, Updated: item.updatedAt.toLocaleDateString("en-IN") }));
        emptyMessage = "No institution branding has been configured. Image upload needs a configured storage bucket."; break;
      }
      case "domains": {
        headers = ["Domain", "Institution", "Status", "DNS challenge", "Added"];
        const data = await prisma.institutionDomain.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { institution: { select: { name: true } } } });
        rows = data.map((item) => ({ __id: item.id, __status: item.status, Domain: item.domain, Institution: item.institution.name, Status: item.status, "DNS challenge": `TXT _sst-erp-verification.${item.domain} = ${item.verificationToken}`, Added: item.createdAt.toLocaleDateString("en-IN") }));
        emptyMessage = "No domains have been registered. Adding a domain does not verify DNS; verification must be checked against the actual DNS record."; break;
      }
      case "onboarding": {
        headers = ["Institution", "Type", "Registration status", "Onboarding stage", "Registered"];
        const data = await prisma.platformInstitution.findMany({ where: { archivedAt: null }, orderBy: { createdAt: "desc" }, take: 100 });
        rows = data.map((item) => ({ __id: item.id, __stage: item.onboardingStage, Institution: item.name, Type: describeInstitutionType(item.type), "Registration status": item.status, "Onboarding stage": item.onboardingStage, Registered: item.createdAt.toLocaleDateString("en-IN") }));
        emptyMessage = "No institutions are in the onboarding workflow yet."; break;
      }
      case "modules": {
        headers = ["Feature", "Code", "Category", "Available"];
        const data = await prisma.platformFeature.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }], take: 200 });
        rows = data.map((item) => ({ __id: item.id, __enabled: item.isAvailable ? "true" : "false", Feature: item.name, Code: item.code, Category: item.category, Available: item.isAvailable ? "Yes" : "No" }));
        emptyMessage = "No platform features are registered."; break;
      }
      case "users":
      case "platform-users": {
        headers = ["Name", "Email", "Platform role", "Status", "Created"];
        const users = await getManagedPlatformAdmins();
        rows = users.map((user) => ({ __id: user.id, __name: user.name, __role: user.platformRole, __status: user.status, Name: user.name, Email: user.email, "Platform role": user.platformRole, Status: user.status, Created: user.createdAt.toLocaleDateString("en-IN") }));
        emptyMessage = `The account ${primaryPlatformAdminEmail} was not found and no additional platform admins have been invited through this page.`; break;
      }
      case "support": {
        headers = ["Ticket", "Subject", "Institution", "Assignee", "Priority", "Status", "Created"];
        const [data, staff] = await Promise.all([prisma.supportTicket.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { institution: { select: { name: true } }, assignedTo: { select: { name: true, email: true } } } }), prisma.platformUser.findMany({ where: { platformRole: "SUPER_ADMIN", status: "ACTIVE" }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" }, take: 100 })]);
        supportStaff = staff;
        rows = data.map((ticket) => ({ __id: ticket.id, __status: ticket.status, __priority: ticket.priority, __assignee: ticket.assignedTo?.email ?? "", Ticket: ticket.ticketNumber, Subject: ticket.subject, Institution: ticket.institution.name, Assignee: ticket.assignedTo?.name ?? "Unassigned", Priority: ticket.priority, Status: ticket.status, Created: ticket.createdAt.toLocaleDateString("en-IN") }));
        emptyMessage = "No support tickets are recorded."; break;
      }
      case "support-access": {
        headers = ["Institution", "Ticket", "Purpose", "Requested by", "Status", "Expires"];
        const data = await prisma.supportAccessSession.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { institution: { select: { name: true } }, ticket: { select: { ticketNumber: true } }, requestedBy: { select: { email: true } } } });
        rows = data.map((item) => ({ __id: item.id, __requestedById: item.requestedById, __expiresAt: item.expiresAt.toISOString(), Institution: item.institution.name, Ticket: item.ticket?.ticketNumber ?? "No linked ticket", Purpose: item.reason, "Requested by": item.requestedBy.email, Status: item.expiresAt <= new Date() && ["REQUESTED", "APPROVED", "ACTIVE"].includes(item.status) ? "EXPIRED" : item.status, Expires: item.expiresAt.toLocaleString("en-IN") }));
        emptyMessage = "No support access requests exist. Access is not granted by request; a different Super Admin must approve it."; break;
      }
      case "notifications": {
        headers = ["Title", "Status", "Target", "Created", "Published"];
        const data = await prisma.platformNotification.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
        rows = data.map((item) => ({ __id: item.id, __title: item.title, __body: item.body, __status: item.status, Title: item.title, Status: item.status, Target: item.targetAll ? "All institutions" : "Selected institutions", Created: item.createdAt.toLocaleDateString("en-IN"), Published: item.publishedAt?.toLocaleDateString("en-IN") ?? "Not published" }));
        emptyMessage = "No platform announcements have been created."; break;
      }
      case "deletion": {
        headers = ["Institution", "Reason", "Requested by", "Status", "Retention until"];
        const data = await prisma.institutionDeletionRequest.findMany({ orderBy: { requestedAt: "desc" }, take: 100, include: { institution: { select: { name: true } }, requestedBy: { select: { email: true } } } });
        rows = data.map((item) => ({ __id: item.id, __scheduledFor: item.scheduledFor?.toISOString() ?? "", __retentionUntil: item.retentionUntil?.toISOString() ?? "", Institution: item.institution.name, Reason: item.reason, "Requested by": item.requestedBy.email, Status: item.status, "Scheduled for": item.scheduledFor?.toLocaleDateString("en-IN") ?? "Not scheduled", "Retention until": item.retentionUntil?.toLocaleDateString("en-IN") ?? "Not scheduled" }));
        emptyMessage = "No deletion requests exist. Institutions are only archived; this portal never permanently deletes their data."; break;
      }
      case "audit-logs": {
        headers = ["Time", "Actor", "Action", "Entity", "Result", "Request"];
        const where = search ? { OR: [{ action: { contains: search, mode: "insensitive" as const } }, { entity: { contains: search, mode: "insensitive" as const } }, { entityId: { contains: search, mode: "insensitive" as const } }, { requestId: { contains: search, mode: "insensitive" as const } }, { user: { email: { contains: search, mode: "insensitive" as const } } }] } : {};
        const [data, count] = await Promise.all([prisma.platformAuditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (auditPage - 1) * 50, take: 50, include: { user: { select: { email: true } } } }), prisma.platformAuditLog.count({ where })]);
        auditTotal = count;
        rows = data.map((entry) => ({ Time: entry.createdAt.toLocaleString("en-IN"), Actor: entry.user?.email ?? "System", Action: entry.action, Entity: `${entry.entity} ${entry.entityId ?? ""}`.trim(), Result: entry.result ?? "Recorded", Request: entry.requestId ?? "—" }));
        emptyMessage = "No audit events have been recorded."; break;
      }
      case "settings": {
        headers = ["Setting", "Description", "Value", "Updated"];
        const data = await prisma.platformSetting.findMany({ orderBy: { key: "asc" }, take: 100 });
        rows = data.map((item) => ({ Setting: item.key, Description: item.description ?? "—", Value: JSON.stringify(item.value), Updated: item.updatedAt.toLocaleDateString("en-IN") }));
        emptyMessage = "No platform settings have been configured."; break;
      }
      default:
        headers = ["Status"];
        rows = [{ Status: "This module has no database records yet." }];
    }
  } catch {
    error = true;
  }

  [institutions, plans] = await Promise.all([institutionOptionsPromise, planOptionsPromise]);

  return <div className="sa-module-page"><div className="sa-page-intro"><div><h2>{moduleItem.label}</h2><p>{moduleItem.description}</p></div>{(section === "users" || section === "platform-users") && <AddPlatformAdminForm />}</div>
    {section === "subscription-plans" && <form className="sa-card sa-form-card sa-form-grid" action={createPlan}><h3 className="sa-form-title">Create a subscription plan</h3><label>Plan name<input name="name" required minLength={2} maxLength={120} /></label><label>Unique code<input name="code" required pattern="[A-Za-z0-9_-]{2,40}" /></label><label>Description<input name="description" maxLength={500} /></label><label>Price<input name="price" type="number" min="0" step="0.01" required /></label><label>Currency<input name="currency" defaultValue="INR" pattern="[A-Za-z]{3}" required /></label><label>Billing cycle<select name="billingCycle"><option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="YEARLY">Yearly</option><option value="CUSTOM">Custom</option></select></label><label>Custom cycle days<input name="customCycleDays" type="number" min="1" /></label><label>Student limit<input name="studentLimit" type="number" min="1" /></label><label>Storage limit (MB)<input name="storageLimitMb" type="number" min="1" /></label><fieldset className="sa-form-wide"><legend>Compatible institution types</legend><label><input type="checkbox" name="institutionTypes" value="COLLEGE" /> College</label> <label><input type="checkbox" name="institutionTypes" value="SCHOOL" /> School / Montessori</label> <label><input type="checkbox" name="institutionTypes" value="ACADEMY" /> Academy</label><small>No selection applies to all institution types.</small></fieldset><button className="sa-button sa-button-primary">Save plan</button></form>}
    {section === "billing" && <><form className="sa-card sa-form-card sa-form-grid" action={createInstitutionSubscription}><h3 className="sa-form-title">Assign a subscription</h3><label>Institution<select name="institutionId" required defaultValue=""><option value="" disabled>Select institution</option>{institutions.map((i) => <option value={i.id} key={i.id}>{i.name}</option>)}</select></label><label>Active plan<select name="planId" required defaultValue=""><option value="" disabled>Select plan</option>{plans.map((plan) => <option value={plan.id} key={plan.id}>{plan.name}</option>)}</select></label><label>Start date<input name="startsAt" type="date" /></label><label>Expiry date (optional)<input name="endsAt" type="date" /></label><p className="sa-form-help">Zero-price plans activate immediately. Paid plans remain PAST_DUE until verified checkout payment.</p><button className="sa-button sa-button-primary">Assign subscription</button></form><form className="sa-card sa-form-card sa-form-grid" action={createDraftInvoice}><h3 className="sa-form-title">Create a draft invoice</h3><label>Institution<select name="institutionId" required defaultValue=""><option value="" disabled>Select institution</option>{institutions.map((i) => <option value={i.id} key={i.id}>{i.name}</option>)}</select></label><label>Subscription (optional)<input name="subscriptionId" /></label><label>Amount<input name="amount" type="number" min="0" step="0.01" required /></label><label>Currency<input name="currency" defaultValue="INR" pattern="[A-Za-z]{3}" required /></label><button className="sa-button sa-button-secondary">Save draft invoice</button></form></>}
    {section === "branding" && <><form className="sa-card sa-form-card sa-form-grid" action={saveInstitutionBranding}><h3 className="sa-form-title">Save institution branding</h3><label>Institution<select name="institutionId" required defaultValue=""><option value="" disabled>Select institution</option>{institutions.map((i) => <option value={i.id} key={i.id}>{i.name}</option>)}</select></label><label>Display name<input name="displayName" maxLength={160} /></label><label>Logo URL (optional)<input name="logoUrl" type="url" placeholder="https://..." /></label><label>Primary colour<input name="primaryColor" type="color" defaultValue="#123B5A" required /></label><label>Secondary colour<input name="secondaryColor" type="color" defaultValue="#F5A000" required /></label><p className="sa-form-help">Only an HTTPS/HTTP URL is stored. Uploads need an approved storage bucket.</p><button className="sa-button sa-button-primary">Save branding</button></form><div className="sa-card sa-domain-shortcut"><div><strong>Domain management</strong><p>Register domains and verify their DNS challenges.</p></div><Link href="/super-admin/domains" className="sa-button sa-button-secondary">Manage domains</Link></div></>}
    {section === "domains" && <form className="sa-card sa-form-card sa-form-grid" action={registerDomain}><h3 className="sa-form-title">Register a domain for verification</h3><label>Institution<select name="institutionId" required defaultValue=""><option value="" disabled>Select institution</option>{institutions.map((i) => <option value={i.id} key={i.id}>{i.name}</option>)}</select></label><label>Domain<input name="domain" type="text" required placeholder="portal.example.com" /></label><p className="sa-form-help">This creates a pending DNS challenge only. Verification cannot be claimed until the DNS record is checked.</p><button className="sa-button sa-button-primary">Create pending verification</button></form>}
    {section === "domains" && rows.filter((row) => row.__status === "PENDING_VERIFICATION").map((row) => (
      <div className="sa-card sa-module-panel" key={String(row.__id)}>
        <h3 className="sa-section-title" style={{ marginTop: 0 }}>Verify {String(row.Domain)}</h3>
        <DomainVerificationAction id={String(row.__id)} />
      </div>
    ))}
    {section === "notifications" && <form className="sa-card sa-form-card sa-form-grid" action={createAnnouncement}><h3 className="sa-form-title">Create platform announcement</h3><label>Title<input name="title" required minLength={3} maxLength={160} /></label><label className="sa-form-wide">Message<textarea name="body" required minLength={5} maxLength={5000} rows={4} /></label><label>Publish status<select name="publish"><option value="draft">Save draft</option><option value="publish">Publish in platform</option></select></label><label>Target audience<select name="targetMode"><option value="all">All institutions</option><option value="selected">Selected institutions</option></select></label><label className="sa-form-wide">Selected institutions (required when selected)<select name="targetIds" multiple size={Math.min(6,Math.max(2,institutions.length))}>{institutions.map((i)=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label><p className="sa-form-help">Publishing records the announcement in the platform. Email and push delivery are not configured.</p><button className="sa-button sa-button-primary">Save announcement</button></form>}
    {section === "deletion" && <form className="sa-card sa-form-card sa-form-grid" action={requestDeletion}><h3 className="sa-form-title">Request institution deletion review</h3><label>Institution<select name="institutionId" required defaultValue=""><option value="" disabled>Select institution</option>{institutions.map((i) => <option value={i.id} key={i.id}>{i.name}</option>)}</select></label><label className="sa-form-wide">Reason (minimum 20 characters)<textarea name="reason" required minLength={20} maxLength={2000} rows={3} /></label><p className="sa-form-help">Requests require review. This workflow does not permanently delete institutional records.</p><button className="sa-button sa-button-secondary">Create review request</button></form>}
    {section === "support-access" && <form className="sa-card sa-form-card sa-form-grid" action={requestSupportAccess}><h3 className="sa-form-title">Request controlled support access</h3><label>Institution<select name="institutionId" required defaultValue=""><option value="" disabled>Select institution</option>{institutions.map((i) => <option value={i.id} key={i.id}>{i.name}</option>)}</select></label><label>Related ticket ID (optional)<input name="ticketId" /></label><label>Permission scope<select name="permission" defaultValue="READ_SUPPORT_CONTEXT"><option value="READ_SUPPORT_CONTEXT">Read only (READ_SUPPORT_CONTEXT)</option><option value="WRITE_SUPPORT_CONTEXT">Write only (WRITE_SUPPORT_CONTEXT)</option><option value="BOTH">Read and Write (both)</option></select></label><label>Duration (minutes, 1-480)<input name="requestedDurationMinutes" type="number" min={1} max={480} defaultValue={60} required /></label><label className="sa-form-wide">Purpose (minimum 20 characters)<textarea name="reason" required minLength={20} maxLength={2000} rows={3} /></label><p className="sa-form-help">A different Super Admin must approve; the access window (start and expiry) begins only at approval and is recorded. READ does not grant WRITE and WRITE does not grant READ &mdash; select both only if the task needs both. No impersonation feature is provided.</p><button className="sa-button sa-button-secondary">Submit access request</button></form>}
    <section className="sa-card sa-module-panel"><h3>{moduleItem.label} records</h3>
      {error ? <p className="sa-form-message sa-form-error" role="alert">Data could not be loaded. Confirm the database connection and approved migrations are available.</p> : rows.length === 0 ? <div className="sa-empty-state"><strong>{section === "users" || section === "platform-users" ? "Primary Super Admin not found" : "Nothing here yet"}</strong><span>{emptyMessage}</span></div> : <div className="sa-table-wrap"><table className="sa-table"><thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}{["modules", "billing", "support", "support-access", "subscription-plans", "domains", "onboarding", "deletion", "users", "platform-users", "notifications"].includes(section) && <th>Action</th>}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{headers.map((header) => {
        const val = row[header];
        const displayVal = val !== undefined && val !== null ? String(val) : "—";
        const isLong = displayVal.length > 28;
        return (
          <td key={header} title={isLong ? displayVal : undefined}>
            {isLong ? <span className="sa-cell-truncate">{displayVal}</span> : displayVal}
          </td>
        );
      })}{section === "modules" && <td><form className="sa-feature-mapping" action={setPlanFeature}><input type="hidden" name="featureId" value={row.__id ?? ""} /><select name="planId" required defaultValue=""><option value="" disabled>Choose plan</option>{plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select><select name="enabled" defaultValue="true"><option value="true">Enabled</option><option value="false">Disabled</option></select><input name="limitValue" type="number" min="0" placeholder="Quota" /><button className="sa-small-link">Save plan feature</button></form><form action={setFeatureAvailability}><input type="hidden" name="id" value={row.__id ?? ""} /><input type="hidden" name="enabled" value={row.__enabled === "true" ? "false" : "true"} /><button className="sa-small-link">{row.__enabled === "true" ? "Disable globally" : "Enable globally"}</button></form></td>}{section === "subscription-plans" && <td><details><summary className="sa-small-link">Edit plan</summary><form className="sa-row-edit-form" action={updatePlan}><input type="hidden" name="id" value={row.__id ?? ""} /><input name="name" defaultValue={String(row.__name ?? "")} required minLength={2} /><input name="code" defaultValue={String(row.__code ?? "")} required /><input name="description" defaultValue={String(row.__description ?? "")} /><input name="price" type="number" min="0" step="0.01" defaultValue={String(row.__price ?? 0)} required /><input name="currency" defaultValue={String(row.__currency ?? "INR")} required /><select name="billingCycle" defaultValue={String(row.__billingCycle)}><option>MONTHLY</option><option>QUARTERLY</option><option>YEARLY</option><option>CUSTOM</option></select><input name="customCycleDays" type="number" min="1" defaultValue={String(row.__customCycleDays ?? "")} /><input name="studentLimit" type="number" min="1" defaultValue={String(row.__studentLimit ?? "")} /><input name="storageLimitMb" type="number" min="1" defaultValue={String(row.__storageLimitMb ?? "")} /><label><input type="checkbox" name="institutionTypes" value="COLLEGE" defaultChecked={String(row.__institutionTypes ?? "").split(",").includes("COLLEGE")} /> College</label><label><input type="checkbox" name="institutionTypes" value="SCHOOL" defaultChecked={String(row.__institutionTypes ?? "").split(",").includes("SCHOOL")} /> School / Montessori</label><label><input type="checkbox" name="institutionTypes" value="ACADEMY" defaultChecked={String(row.__institutionTypes ?? "").split(",").includes("ACADEMY")} /> Academy</label><button className="sa-small-link">Save edits</button></form></details><form action={setPlanActive}><input type="hidden" name="id" value={row.__id ?? ""} /><input type="hidden" name="active" value={row.__active === "true" ? "false" : "true"} /><button className="sa-small-link">{row.__active === "true" ? "Deactivate" : "Activate"}</button></form><form action={archivePlan}><input type="hidden" name="id" value={row.__id ?? ""} /><button className="sa-small-link">Archive</button></form></td>}{section === "billing" && <td><div className="sa-row-action-form"><form action={setSubscriptionStatus}><input type="hidden" name="id" value={row.__id ?? ""} /><select name="status" defaultValue={row.__status === "ACTIVE" ? "SUSPENDED" : "ACTIVE"}><option value="ACTIVE">Set active</option><option value="SUSPENDED">Suspend</option><option value="CANCELED">Cancel</option><option value="EXPIRED">Expire</option></select><button className="sa-small-link">Update</button></form><form action={renewSubscription}><input type="hidden" name="id" value={row.__id ?? ""} /><button className="sa-small-link">Renew</button></form></div></td>}{section === "support" && <td><form className="sa-row-action-form" action={updateTicket}><input type="hidden" name="id" value={row.__id ?? ""} /><select name="assignedToId" defaultValue={String(row.__assignee)}><option value="">Unassigned</option>{supportStaff.map((staff)=><option key={staff.id} value={staff.id}>{staff.name} ({staff.email})</option>)}</select><select name="status" defaultValue={String(row.__status)}><option>OPEN</option><option>IN_PROGRESS</option><option>WAITING_FOR_RESPONSE</option><option>RESOLVED</option><option>CLOSED</option></select><select name="priority" defaultValue={String(row.__priority)}><option>LOW</option><option>NORMAL</option><option>HIGH</option><option>URGENT</option></select><input name="reply" placeholder="Reply to institution" maxLength={4000} /><input name="note" placeholder="Internal note" maxLength={4000} /><button className="sa-small-link">Save</button></form></td>}{section === "domains" && <td><div className="sa-row-action-form">{row.__status === "PENDING_VERIFICATION" && <form action={verifyDomain}><input type="hidden" name="id" value={row.__id ?? ""} /><button className="sa-small-link">Verify DNS</button></form>}{row.__status === "VERIFIED" && <form action={activateDomain}><input type="hidden" name="id" value={row.__id ?? ""} /><button className="sa-small-link">Activate</button></form>}{row.__status !== "REMOVED" && <form action={removeDomain}><input type="hidden" name="id" value={row.__id ?? ""} /><button className="sa-small-link">Remove</button></form>}</div></td>}{section === "onboarding" && <td><form className="sa-row-action-form" action={advanceOnboarding}><input type="hidden" name="id" value={row.__id ?? ""} /><select name="stage" defaultValue={String(row.__stage)}>{adjacentStages(String(row.__stage)).map((stage) => <option value={stage} key={stage}>{stage}</option>)}</select><button className="sa-small-link">Save step</button></form></td>}{(section === "users" || section === "platform-users") && <td><form className="sa-row-action-form" action={updatePlatformUser}><input type="hidden" name="id" value={row.__id ?? ""} /><input name="name" defaultValue={String(row.__name ?? "")} required minLength={2} maxLength={160} /><select name="platformRole" defaultValue={String(row.__role)}><option value="NONE">No platform role</option><option value="SUPER_ADMIN">Super Admin</option></select><select name="status" defaultValue={String(row.__status)}><option>ACTIVE</option><option>INACTIVE</option><option>LOCKED</option></select><button className="sa-small-link">Save user</button></form></td>}{section === "notifications" && <td><details><summary className="sa-small-link">Edit notice</summary><form className="sa-row-edit-form" action={editAnnouncement}><input type="hidden" name="id" value={row.__id ?? ""} /><input name="title" defaultValue={String(row.__title ?? "")} required minLength={3} maxLength={160} /><textarea name="body" defaultValue={String(row.__body ?? "")} required minLength={5} maxLength={5000} rows={3} /><button className="sa-small-link">Save changes</button></form></details><form action={transitionAnnouncement}><input type="hidden" name="id" value={row.__id ?? ""} /><input type="hidden" name="status" value={row.__status === "PUBLISHED" ? "DEACTIVATED" : "PUBLISHED"} /><button className="sa-small-link">{row.__status === "PUBLISHED" ? "Deactivate" : "Publish"}</button></form></td>}{section === "support-access" && row.__requestedById !== undefined && <td><div className="sa-row-action-form">{row.Status === "REQUESTED" && <><form action={approveSupportAccess}><input type="hidden" name="id" value={row.__id ?? ""} /><button className="sa-small-link">Approve (second admin)</button></form><form action={closeSupportAccess}><input type="hidden" name="id" value={row.__id ?? ""} /><button name="decision" value="deny" className="sa-small-link">Deny</button></form></>}{(row.Status === "APPROVED" || row.Status === "ACTIVE") && <form action={closeSupportAccess}><input type="hidden" name="id" value={row.__id ?? ""} /><button name="decision" value="revoke" className="sa-small-link">Revoke</button></form>}</div></td>}{section === "deletion" && <td><form action={reviewDeletionRequest}><input type="hidden" name="id" value={row.__id ?? ""} />{row.Status === "REQUESTED" && <><button name="decision" value="approve" className="sa-small-link">Approve (second admin)</button><button name="decision" value="reject" className="sa-small-link">Reject</button></>}{row.Status === "APPROVED" && <button name="decision" value="archive" className="sa-small-link" disabled={!row.__scheduledFor || new Date(String(row.__scheduledFor)) > new Date()}>Archive after grace period</button>}{row.Status === "ARCHIVED" && <button name="decision" value="recover" className="sa-small-link" disabled={!row.__retentionUntil || new Date(String(row.__retentionUntil)) <= new Date()}>Recover (returns to pending)</button>}</form></td>}</tr>)}</tbody></table></div>}
      {section === "billing" && !error && <><h3 className="sa-section-title sa-subsection-title">Invoices</h3>{invoices.length === 0 ? <p className="sa-muted-copy">No invoices. Draft invoices do not represent payment.</p> : <div className="sa-table-wrap"><table className="sa-table"><thead><tr><th>Invoice</th><th>Institution</th><th>Amount</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead><tbody>{invoices.map((invoice) => <tr key={invoice.id}><td>{invoice.invoiceNumber}</td><td>{invoice.institution.name}</td><td>{money(invoice.total, invoice.currency)}</td><td>{invoice.status}</td><td>{invoice.createdAt.toLocaleDateString("en-IN")}</td><td><a className="sa-small-link" href={"/super-admin/invoices/" + invoice.id}>View / print</a>{invoice.status === "DRAFT" && <form action={issueInvoice}><input type="hidden" name="id" value={invoice.id} /><button className="sa-small-link">Issue invoice</button></form>}</td></tr>)}</tbody></table></div>}<h3 className="sa-section-title sa-subsection-title">Payment records</h3><form className="sa-search-form" action="/super-admin/billing"><label className="sa-search-box"><Search size={16} /><input name="q" defaultValue={search} placeholder="Search invoice, order or payment reference" aria-label="Search payment records" /></label><button className="sa-button sa-button-secondary">Search</button></form>{payments.length === 0 ? <p className="sa-muted-copy">{search ? "No payment records match this search." : "No payment records are stored."}</p> : <div className="sa-table-wrap"><table className="sa-table"><thead><tr><th>Invoice</th><th>Institution</th><th>Amount</th><th>Status</th><th>Provider</th><th>Razorpay order</th><th>Payment reference</th><th>Recorded</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id}><td>{payment.invoice.invoiceNumber}</td><td>{payment.invoice.institution.name}</td><td>{money(payment.amount, payment.currency)}</td><td>{payment.status}</td><td>{payment.provider ?? "Not recorded"}</td><td>{payment.providerOrderId ?? "—"}</td><td>{payment.providerReference ?? "—"}</td><td>{payment.createdAt.toLocaleDateString("en-IN")}</td></tr>)}</tbody></table></div>}</>}
    </section>
    {(section === "branding" || section === "billing") && <p className="sa-muted-copy">{section === "branding" ? "Logo file upload is unavailable until the team configures an approved Supabase Storage bucket." : "Subscription payments use Razorpay test mode and are marked paid only after server-side payment verification or a valid webhook. Refund processing is not implemented."}</p>}
    {section === "settings" && <form className="sa-card sa-form-card sa-form-grid" action={savePlatformSetting}><h3 className="sa-form-title">Add or update a setting</h3><label>Setting key<input name="key" required pattern="[a-z][a-z0-9_.-]{1,79}" placeholder="platform.timezone" /></label><label>Value<input name="value" required maxLength={500} /></label><label>Description<input name="description" maxLength={250} /></label><p className="sa-form-help">Secret-like keys are rejected. Store only non-sensitive platform preferences.</p><button className="sa-button sa-button-primary">Save setting</button></form>}
    {section === "audit-logs" && <><form className="sa-search-form" action="/super-admin/audit-logs"><label className="sa-search-box"><Search size={16} /><input name="q" defaultValue={search} placeholder="Search actor, action, entity or request ID" aria-label="Search audit logs" /></label><button className="sa-button sa-button-secondary">Search</button></form>{auditTotal > 50 && <div className="sa-pagination"><span>{auditTotal} events · page {auditPage} of {Math.ceil(auditTotal / 50)}</span><div>{auditPage > 1 && <Link href={`/super-admin/audit-logs?q=${encodeURIComponent(search)}&page=${auditPage - 1}`} className="sa-button sa-button-secondary">Previous</Link>}{auditPage < Math.ceil(auditTotal / 50) && <Link href={`/super-admin/audit-logs?q=${encodeURIComponent(search)}&page=${auditPage + 1}`} className="sa-button sa-button-secondary">Next</Link>}</div></div>}</>}
  </div>;
}
