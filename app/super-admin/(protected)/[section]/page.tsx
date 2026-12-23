import { notFound } from "next/navigation";
import { connection } from "next/server";
import Link from "next/link";
import { Search } from "lucide-react";
import { superAdminNavigation, type SuperAdminSection } from "@/components/super-admin/navigation-items";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { describeInstitutionType } from "@/lib/institution-type-config";
import { prisma } from "@/lib/super-admin/prisma";
import { activateDomain, advanceOnboarding, approveSupportAccess, archivePlan, closeSupportAccess, createDraftInvoice, createInstitutionSubscription, createPlan, updatePlan, issueInvoice, registerDomain, removeDomain, requestSupportAccess, savePlatformSetting, setFeatureAvailability, setPlanActive, setPlanFeature, setSubscriptionStatus, updateTicket, verifyDomainForm as verifyDomain } from "./actions";
import { DomainVerificationAction } from "@/components/super-admin/domain-verification-actions";
import { UsageAnalyticsDashboard } from "@/components/super-admin/usage-analytics-dashboard";
import { randomUUID } from "node:crypto";
import { measureSuperAdminDb, scheduleSuperAdminPageTiming, startSuperAdminTimer } from "@/lib/super-admin/performance";
import { resolveDashboardDateRange } from "@/lib/super-admin/date-range";
import { getSuperAdminUsageAnalytics } from "@/lib/super-admin/usage-analytics";
import { getManagedPlatformAdmins, primaryPlatformAdminEmail } from "@/lib/super-admin/platform-users";
import { AddPlatformAdminForm } from "@/app/super-admin/(protected)/platform-users/add-platform-admin-form";
import { PlatformUserDeleteAction } from "@/app/super-admin/(protected)/platform-users/platform-user-delete-action";
import { PlatformUserUpdateAction } from "@/app/super-admin/(protected)/platform-users/platform-user-update-action";
import { availablePlanCodeFilter } from "@/lib/subscriptions/plan-availability";
import { getDeletionDependencyDiagnostic, getDeletionDependencyFailure } from "@/lib/super-admin/deletion-dependencies";
import { loadDeletionInstitutions } from "@/lib/super-admin/deletion-institutions";
import { AnnouncementForm } from "@/components/super-admin/announcement-form";
import { AnnouncementHistoryActions, type AnnouncementDeliveryDetail } from "@/components/super-admin/announcement-history-actions";
import { SafeDeletionPanel, type SafeDeletionHistoryRecord, type SafeDeletionInstitution } from "@/components/super-admin/safe-deletion-panel";
import { isProtectedApplicationInstitutionId } from "@/lib/super-admin/protected-institutions";
import { InstitutionBrandingForm, type BrandingInstitutionOption } from "@/components/super-admin/institution-branding-form";
import { ApprovedTrialReactivationAction } from "@/components/super-admin/approved-trial-reactivation-action";
import { SubscriptionRenewalAction } from "@/components/super-admin/subscription-renewal-action";
import { getHistoricalInstitutionName } from "@/lib/billing/institution-snapshot";

type Row = Record<string, string | number | null>;
const money = (amount: unknown, currency: string) => `${currency} ${Number(amount).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const onboardingOrder = ["DETAILS", "PLAN", "DOMAIN", "ADMIN", "REVIEW", "COMPLETED"] as const;
function adjacentStages(stage: string) {
  const index = onboardingOrder.indexOf(stage as (typeof onboardingOrder)[number]);
  return [onboardingOrder[index - 1], onboardingOrder[index + 1]].filter((value): value is (typeof onboardingOrder)[number] => Boolean(value));
}

function tableHeaderLabel(section: string, header: string) {
  if (section !== "notifications") return header;
  const labels: Record<string, string> = {
    Title: "Announcement",
    "Target audience": "Target Audience",
    "Target institutions": "Target Institutions",
    "Total recipients": "Total Recipients",
    "In-app notifications": "In-App Notifications",
    "Emails accepted": "Emails Accepted",
    "Failed emails": "Failed Emails",
  };
  return labels[header] ?? header;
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
  let institutions: { id: string; name: string; status: string }[] = [];
  let plans: { id: string; name: string }[] = [];
  let invoices: { id: string; invoiceNumber: string; institution: { name: string } | null; institutionSnapshot: unknown; total: unknown; currency: string; status: string; createdAt: Date }[] = [];
  let payments: { id: string; invoice: { invoiceNumber: string; institution: { name: string } | null; institutionSnapshot: unknown }; amount: unknown; currency: string; status: string; provider: string | null; providerOrderId: string | null; providerReference: string | null; createdAt: Date }[] = [];
  let supportStaff: { id: string; name: string; email: string }[] = [];
  let brandingInstitutions: BrandingInstitutionOption[] = [];
  let deletionInstitutions: Awaited<ReturnType<typeof loadDeletionInstitutions>> = [];
  let deletionHistory: SafeDeletionHistoryRecord[] = [];
  let emptyMessage = "There are no records to display.";
  let error = false;
  let deletionErrorMessage: string | null = null;
  const institutionOptionsPromise = ["support-access", "billing", "branding", "domains", "notifications"].includes(section)
    ? measureSuperAdminDb(correlationId, "module.institution_options", () => prisma.platformInstitution.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, status: true } }))
        .catch(() => { error = true; return []; })
    : Promise.resolve([] as { id: string; name: string; status: string }[]);
  const planOptionsPromise = ["billing", "modules"].includes(section)
    ? measureSuperAdminDb(correlationId, "module.plan_options", () => prisma.subscriptionPlan.findMany({ where: { ...(section === "billing" ? { isActive: true } : {}), archivedAt: null, ...availablePlanCodeFilter() }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 100 }))
        .catch(() => { error = true; return []; })
    : Promise.resolve([] as { id: string; name: string }[]);
  const brandingOptionsPromise = section === "branding"
    ? measureSuperAdminDb(correlationId, "module.branding_institutions", async () => {
        const records = await prisma.platformInstitution.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, branding: { select: { displayName: true, logoUrl: true, primaryColor: true, secondaryColor: true } } }, take: 500 });
        const settings = await prisma.platformSetting.findMany({ where: { key: { in: records.map(({ id }) => `theme:${id}`) } }, select: { key: true, value: true } });
        const themeByInstitution = new Map(settings.map(({ key, value }) => [key.slice("theme:".length), value]));
        const validColor = (value: unknown, fallback: string) => typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
        return records.map((record) => {
          const theme = themeByInstitution.get(record.id);
          const themeRecord = theme && typeof theme === "object" && !Array.isArray(theme) ? theme as Record<string, unknown> : {};
          return {
            id: record.id,
            name: record.name,
            displayName: record.branding?.displayName ?? "",
            logoUrl: record.branding?.logoUrl ?? "",
            primaryColor: validColor(themeRecord.sidebarBackground, record.branding?.primaryColor ?? "#123B5A"),
            secondaryColor: validColor(themeRecord.primaryButtonColor, record.branding?.secondaryColor ?? "#F5A000"),
          };
        });
      }).catch(() => { error = true; return []; })
    : Promise.resolve([] as BrandingInstitutionOption[]);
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
          measureDb("module.billing.subscriptions", () => prisma.institutionSubscription.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, institutionId: true, institutionSnapshot: true, status: true, startsAt: true, endsAt: true, institution: { select: { name: true, code: true, archivedAt: true } }, plan: { select: { name: true, code: true, price: true } } } })),
          measureDb("module.billing.invoices", () => prisma.invoice.findMany({ orderBy: { createdAt: "desc" }, take: 100, select: { id: true, invoiceNumber: true, institutionSnapshot: true, total: true, currency: true, status: true, createdAt: true, institution: { select: { name: true } } } })),
          measureDb("module.billing.payments", () => prisma.payment.findMany({ where: search ? { OR: [
            { providerOrderId: { contains: search, mode: "insensitive" } },
            { providerReference: { contains: search, mode: "insensitive" } },
            { invoice: { invoiceNumber: { contains: search, mode: "insensitive" } } },
          ] } : undefined, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, amount: true, currency: true, status: true, provider: true, providerOrderId: true, providerReference: true, createdAt: true, invoice: { select: { invoiceNumber: true, institutionSnapshot: true, institution: { select: { name: true } } } } } })),
        ]);
        rows = data.map((item) => ({ __id: item.id, __institutionId: item.institutionId, __institutionCode: item.institution?.code ?? "", __status: item.status, __planCode: item.plan.code, __planPrice: Number(item.plan.price), __reactivateApprovedTrial: item.institutionId === "9b16966d-b271-4578-a26b-ecd6a1be51b9" && item.id === "3892b497-9961-48ee-b948-9cb2151d107e" && item.institution?.code === "PR101" && item.institution.archivedAt === null && Number(item.plan.price) === 0 && item.plan.code.toUpperCase().includes("TRIAL") && item.status === "EXPIRED" ? "true" : "false", Institution: getHistoricalInstitutionName(item.institution, item.institutionSnapshot), Plan: item.plan.name, Status: item.status, Start: item.startsAt.toLocaleDateString("en-IN"), Expiry: item.endsAt?.toLocaleDateString("en-IN") ?? "No expiry" }));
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
        rows = users.map((user) => ({ __id: user.id, __name: user.name, __email: user.email, __role: user.platformRole, __status: user.status, Name: user.name, Email: user.email, "Platform role": user.platformRole, Status: user.status, Created: user.createdAt.toLocaleDateString("en-IN") }));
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
        headers = ["Title", "Status", "Target audience", "Target institutions", "Created", "Published", "Total recipients", "In-app notifications", "Emails accepted", "Failed emails"];
        const data = await prisma.platformNotification.findMany({ include: { targets: { select: { institutionId: true } } }, orderBy: { createdAt: "desc" }, take: 100 });
        const deliveryLogs = data.length ? await prisma.platformAuditLog.findMany({
          where: { action: "ANNOUNCEMENT_DELIVERY_RECORDED", entity: "PlatformNotification", entityId: { in: data.map(({ id }) => id) } },
          select: { entityId: true, metadata: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: 5000,
        }) : [];
        const latestDeliveryByAnnouncement = new Map<string, Map<string, AnnouncementDeliveryDetail>>();
        for (const entry of deliveryLogs) {
          if (!entry.entityId || !entry.metadata || typeof entry.metadata !== "object" || Array.isArray(entry.metadata)) continue;
          const metadata = entry.metadata as Record<string, unknown>;
          const institutionId = typeof metadata.platformInstitutionId === "string" ? metadata.platformInstitutionId : "";
          if (!institutionId) continue;
          let institutionMap = latestDeliveryByAnnouncement.get(entry.entityId);
          if (!institutionMap) { institutionMap = new Map(); latestDeliveryByAnnouncement.set(entry.entityId, institutionMap); }
          if (institutionMap.has(institutionId)) continue;
          institutionMap.set(institutionId, {
            platformInstitutionId: institutionId,
            institutionName: typeof metadata.institutionName === "string" ? metadata.institutionName : "Institution",
            status: typeof metadata.status === "string" ? metadata.status : "UNKNOWN",
            skipReason: typeof metadata.skipReason === "string" ? metadata.skipReason : undefined,
            targetRecipients: typeof metadata.targetRecipients === "number" ? metadata.targetRecipients : 0,
            inAppRecipientCount: typeof metadata.inAppRecipientCount === "number" ? metadata.inAppRecipientCount : 0,
            emailEligibleCount: typeof metadata.emailEligibleCount === "number" ? metadata.emailEligibleCount : 0,
            emailAcceptedCount: typeof metadata.emailAcceptedCount === "number" ? metadata.emailAcceptedCount : 0,
            emailFailedCount: typeof metadata.emailFailedCount === "number" ? metadata.emailFailedCount : 0,
            emailPendingCount: typeof metadata.emailPendingCount === "number" ? metadata.emailPendingCount : 0,
          });
        }
        rows = data.map((item) => {
          const deliveries = [...(latestDeliveryByAnnouncement.get(item.id)?.values() ?? [])];
          const targetCount = item.targetAll ? (deliveries.length || institutions.filter((institution) => institution.status === "ACTIVE").length) : item.targets.length;
          return {
            __id: item.id,
            __title: item.title,
            __body: item.body,
            __status: item.status,
            __deliveries: JSON.stringify(deliveries),
            Title: item.title,
            Status: item.status,
            "Target audience": item.targetAll ? "All active institutions" : "Selected institutions",
            "Target institutions": targetCount,
            Created: item.createdAt.toLocaleDateString("en-IN"),
            Published: item.publishedAt?.toLocaleDateString("en-IN") ?? "Not published",
            "Total recipients": deliveries.reduce((total, delivery) => total + delivery.targetRecipients, 0),
            "In-app notifications": deliveries.reduce((total, delivery) => total + delivery.inAppRecipientCount, 0),
            "Emails accepted": deliveries.reduce((total, delivery) => total + delivery.emailAcceptedCount, 0),
            "Failed emails": deliveries.reduce((total, delivery) => total + delivery.emailFailedCount, 0),
          };
        });
        emptyMessage = "No platform announcements have been created."; break;
      }
      case "deletion": {
        deletionInstitutions = await loadDeletionInstitutions(correlationId, prisma);
        const deletionAudit = await prisma.platformAuditLog.findMany({
          where: { action: "INSTITUTION_PERMANENTLY_DELETED" },
          orderBy: { createdAt: "desc" },
          take: 50,
          include: { user: { select: { name: true, email: true } } },
        });
        deletionHistory = deletionAudit.map((entry) => {
          const metadata = entry.metadata && typeof entry.metadata === "object" && !Array.isArray(entry.metadata)
            ? entry.metadata as Record<string, unknown>
            : {};
          const snapshot = metadata.institutionSnapshot && typeof metadata.institutionSnapshot === "object" && !Array.isArray(metadata.institutionSnapshot)
            ? metadata.institutionSnapshot as Record<string, unknown>
            : {};
          return {
            id: entry.id,
            institutionId: typeof snapshot.id === "string" ? snapshot.id : entry.entityId ?? "Unknown",
            institutionName: typeof snapshot.name === "string" ? snapshot.name : typeof metadata.institutionName === "string" ? metadata.institutionName : "Unknown institution",
            actorName: entry.user?.name ?? entry.user?.email ?? entry.userId ?? "Unknown actor",
            reason: typeof metadata.reason === "string" ? metadata.reason : "No reason recorded",
            completedAt: entry.createdAt.toISOString(),
            completedAtLabel: entry.createdAt.toLocaleString("en-IN"),
            outcome: entry.result ?? "Recorded",
          };
        });
        emptyMessage = "No institutions are registered."; break;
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
  } catch (caught) {
    error = true;
    if (section === "deletion") {
      const failure = getDeletionDependencyFailure(caught);
      deletionErrorMessage = failure.message;
      console.error("[SuperAdmin:Deletion] Dependency verification failed", JSON.stringify(getDeletionDependencyDiagnostic(caught, correlationId)));
    }
  }

  [institutions, plans, brandingInstitutions] = await Promise.all([institutionOptionsPromise, planOptionsPromise, brandingOptionsPromise]);

  const safeDeletionRecords: SafeDeletionInstitution[] = deletionInstitutions.map((item) => {
    return {
      id: item.id, name: item.name, code: item.code, status: item.status, archivedAt: item.archivedAt?.toISOString() ?? null,
      mappingStatus: item.mappingStatus,
      applicationId: item.applicationId,
      isProtected: isProtectedApplicationInstitutionId(item.applicationId),
      dependencyError: item.dependencyError,
    };
  });

  const isPlatformUserSection = section === "users" || section === "platform-users";

  return <div className={`sa-module-page${isPlatformUserSection ? " sa-platform-user-management" : ""}`}>{isPlatformUserSection
    ? <AddPlatformAdminForm title={moduleItem.label} description={moduleItem.description} />
    : <div className="sa-page-intro"><div><h2>{moduleItem.label}</h2><p>{moduleItem.description}</p></div></div>}
    {section === "subscription-plans" && <form className="sa-card sa-form-card sa-form-grid" action={createPlan}><h3 className="sa-form-title">Create a subscription plan</h3><label>Plan name<input name="name" required minLength={2} maxLength={120} /></label><label>Unique code<input name="code" required pattern="[A-Za-z0-9_-]{2,40}" /></label><label>Description<input name="description" maxLength={500} /></label><label>Price<input name="price" type="number" min="0" step="0.01" required /></label><label>Currency<input name="currency" defaultValue="INR" pattern="[A-Za-z]{3}" required /></label><label>Billing cycle<select name="billingCycle"><option value="MONTHLY">Monthly</option><option value="QUARTERLY">Quarterly</option><option value="YEARLY">Yearly</option><option value="CUSTOM">Custom</option></select></label><label>Custom cycle days<input name="customCycleDays" type="number" min="1" /></label><label>Student limit<input name="studentLimit" type="number" min="1" /></label><label>Storage limit (MB)<input name="storageLimitMb" type="number" min="1" /></label><fieldset className="sa-form-wide"><legend>Compatible institution types</legend><label><input type="checkbox" name="institutionTypes" value="COLLEGE" /> College</label> <label><input type="checkbox" name="institutionTypes" value="SCHOOL" /> School / Montessori</label> <label><input type="checkbox" name="institutionTypes" value="ACADEMY" /> Academy</label><small>No selection applies to all institution types.</small></fieldset><button className="sa-button sa-button-primary">Save plan</button></form>}
    {section === "billing" && <><form className="sa-card sa-form-card sa-form-grid" action={createInstitutionSubscription}><h3 className="sa-form-title">Assign a subscription</h3><label>Institution<select name="institutionId" required defaultValue=""><option value="" disabled>Select institution</option>{institutions.map((i) => <option value={i.id} key={i.id}>{i.name}</option>)}</select></label><label>Active plan<select name="planId" required defaultValue=""><option value="" disabled>Select plan</option>{plans.map((plan) => <option value={plan.id} key={plan.id}>{plan.name}</option>)}</select></label><label>Start date<input name="startsAt" type="date" /></label><label>Expiry date (optional)<input name="endsAt" type="date" /></label><p className="sa-form-help">Zero-price plans activate immediately. Paid plans remain PAST_DUE until verified checkout payment.</p><button className="sa-button sa-button-primary">Assign subscription</button></form><form className="sa-card sa-form-card sa-form-grid" action={createDraftInvoice}><h3 className="sa-form-title">Create a draft invoice</h3><label>Institution<select name="institutionId" required defaultValue=""><option value="" disabled>Select institution</option>{institutions.map((i) => <option value={i.id} key={i.id}>{i.name}</option>)}</select></label><label>Subscription (optional)<input name="subscriptionId" /></label><label>Amount<input name="amount" type="number" min="0" step="0.01" required /></label><label>Currency<input name="currency" defaultValue="INR" pattern="[A-Za-z]{3}" required /></label><button className="sa-button sa-button-secondary">Save draft invoice</button></form></>}
    {section === "branding" && <><InstitutionBrandingForm institutions={brandingInstitutions} /><div className="sa-card sa-domain-shortcut"><div><strong>Domain management</strong><p>Register domains and verify their DNS challenges.</p></div><Link href="/super-admin/domains" className="sa-button sa-button-secondary">Manage domains</Link></div></>}
    {section === "domains" && <form className="sa-card sa-form-card sa-form-grid" action={registerDomain}><h3 className="sa-form-title">Register a domain for verification</h3><label>Institution<select name="institutionId" required defaultValue=""><option value="" disabled>Select institution</option>{institutions.map((i) => <option value={i.id} key={i.id}>{i.name}</option>)}</select></label><label>Domain<input name="domain" type="text" required placeholder="portal.example.com" /></label><p className="sa-form-help">This creates a pending DNS challenge only. Verification cannot be claimed until the DNS record is checked.</p><button className="sa-button sa-button-primary">Create pending verification</button></form>}
    {section === "domains" && rows.filter((row) => row.__status === "PENDING_VERIFICATION").map((row) => (
      <div className="sa-card sa-module-panel" key={String(row.__id)}>
        <h3 className="sa-section-title" style={{ marginTop: 0 }}>Verify {String(row.Domain)}</h3>
        <DomainVerificationAction id={String(row.__id)} />
      </div>
    ))}
    {section === "notifications" && <AnnouncementForm institutions={institutions} />}
    {section === "deletion" ? (
      <div>
        {error ? <p className="sa-form-message sa-form-error" role="alert">{deletionErrorMessage ?? "Institution records could not be verified. Permanent deletion is blocked until the registry and dependency checks succeed."}</p> : null}
        <SafeDeletionPanel institutions={error ? [] : safeDeletionRecords} history={deletionHistory} />
      </div>
    ) : null}
    {section === "support-access" && <form className="sa-card sa-form-card sa-form-grid" action={requestSupportAccess}><h3 className="sa-form-title">Request controlled support access</h3><label>Institution<select name="institutionId" required defaultValue=""><option value="" disabled>Select institution</option>{institutions.map((i) => <option value={i.id} key={i.id}>{i.name}</option>)}</select></label><label>Related ticket ID (optional)<input name="ticketId" /></label><label>Permission scope<select name="permission" defaultValue="READ_SUPPORT_CONTEXT"><option value="READ_SUPPORT_CONTEXT">Read only (READ_SUPPORT_CONTEXT)</option><option value="WRITE_SUPPORT_CONTEXT">Write only (WRITE_SUPPORT_CONTEXT)</option><option value="BOTH">Read and Write (both)</option></select></label><label>Duration (minutes, 1-480)<input name="requestedDurationMinutes" type="number" min={1} max={480} defaultValue={60} required /></label><label className="sa-form-wide">Purpose (minimum 20 characters)<textarea name="reason" required minLength={20} maxLength={2000} rows={3} /></label><p className="sa-form-help">A different Super Admin must approve; the access window (start and expiry) begins only at approval and is recorded. READ does not grant WRITE and WRITE does not grant READ &mdash; select both only if the task needs both. No impersonation feature is provided.</p><button className="sa-button sa-button-secondary">Submit access request</button></form>}
    {section !== "deletion" && <section className={`sa-card sa-module-panel${isPlatformUserSection ? " sa-platform-users-records" : ""}`}><h3>{section === "notifications" ? "Announcement history" : `${moduleItem.label} records`}</h3>
      {error ? <p className="sa-form-message sa-form-error" role="alert">Data could not be loaded. Confirm the database connection and approved migrations are available.</p> : rows.length === 0 ? <div className="sa-empty-state"><strong>{section === "users" || section === "platform-users" ? "Primary Super Admin not found" : "Nothing here yet"}</strong><span>{emptyMessage}</span></div> : <div className="sa-table-wrap"><table className={`sa-table${isPlatformUserSection ? " sa-platform-users-table" : ""}${section === "notifications" ? " sa-announcement-history-table" : ""}`}><thead><tr>{headers.map((header) => <th key={header}>{tableHeaderLabel(section, header)}</th>)}{["modules", "billing", "support", "support-access", "subscription-plans", "domains", "onboarding", "deletion", "users", "platform-users", "notifications"].includes(section) && <th>{section === "notifications" ? "Actions" : "Action"}</th>}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{headers.map((header) => {
        const val = row[header];
        const displayVal = val !== undefined && val !== null ? String(val) : "—";
        const isLong = displayVal.length > 28;
        return (
          <td key={header} title={isLong ? displayVal : undefined}>
            {section === "notifications" && header === "Status" ? <span className={`sa-announcement-status is-${displayVal.toLowerCase()}`}>{displayVal.toLowerCase()}</span> : isLong ? <span className="sa-cell-truncate">{displayVal}</span> : displayVal}
          </td>
        );
      })}{section === "modules" && <td><form className="sa-feature-mapping" action={setPlanFeature}><input type="hidden" name="featureId" value={row.__id ?? ""} /><select name="planId" required defaultValue=""><option value="" disabled>Choose plan</option>{plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select><select name="enabled" defaultValue="true"><option value="true">Enabled</option><option value="false">Disabled</option></select><input name="limitValue" type="number" min="0" placeholder="Quota" /><button className="sa-small-link">Save plan feature</button></form><form action={setFeatureAvailability}><input type="hidden" name="id" value={row.__id ?? ""} /><input type="hidden" name="enabled" value={row.__enabled === "true" ? "false" : "true"} /><button className="sa-small-link">{row.__enabled === "true" ? "Disable globally" : "Enable globally"}</button></form></td>}{section === "subscription-plans" && <td><details><summary className="sa-small-link">Edit plan</summary><form className="sa-row-edit-form" action={updatePlan}><input type="hidden" name="id" value={row.__id ?? ""} /><input name="name" defaultValue={String(row.__name ?? "")} required minLength={2} /><input name="code" defaultValue={String(row.__code ?? "")} required /><input name="description" defaultValue={String(row.__description ?? "")} /><input name="price" type="number" min="0" step="0.01" defaultValue={String(row.__price ?? 0)} required /><input name="currency" defaultValue={String(row.__currency ?? "INR")} required /><select name="billingCycle" defaultValue={String(row.__billingCycle)}><option>MONTHLY</option><option>QUARTERLY</option><option>YEARLY</option><option>CUSTOM</option></select><input name="customCycleDays" type="number" min="1" defaultValue={String(row.__customCycleDays ?? "")} /><input name="studentLimit" type="number" min="1" defaultValue={String(row.__studentLimit ?? "")} /><input name="storageLimitMb" type="number" min="1" defaultValue={String(row.__storageLimitMb ?? "")} /><label><input type="checkbox" name="institutionTypes" value="COLLEGE" defaultChecked={String(row.__institutionTypes ?? "").split(",").includes("COLLEGE")} /> College</label><label><input type="checkbox" name="institutionTypes" value="SCHOOL" defaultChecked={String(row.__institutionTypes ?? "").split(",").includes("SCHOOL")} /> School / Montessori</label><label><input type="checkbox" name="institutionTypes" value="ACADEMY" defaultChecked={String(row.__institutionTypes ?? "").split(",").includes("ACADEMY")} /> Academy</label><button className="sa-small-link">Save edits</button></form></details><form action={setPlanActive}><input type="hidden" name="id" value={row.__id ?? ""} /><input type="hidden" name="active" value={row.__active === "true" ? "false" : "true"} /><button className="sa-small-link">{row.__active === "true" ? "Deactivate" : "Activate"}</button></form><form action={archivePlan}><input type="hidden" name="id" value={row.__id ?? ""} /><button className="sa-small-link">Archive</button></form></td>}{section === "billing" && <td>{row.__institutionId === null ? <span className="sa-billing-detached-label">Historical record – institution detached</span> : <div className="sa-row-action-form">{row.__reactivateApprovedTrial === "true" ? <ApprovedTrialReactivationAction institutionId={String(row.__institutionId)} subscriptionId={String(row.__id)} /> : <>{["ACTIVE", "TRIALING", "SUSPENDED"].includes(String(row.__status)) && <form action={setSubscriptionStatus}><input type="hidden" name="id" value={row.__id ?? ""} /><select name="status" defaultValue={row.__status === "ACTIVE" ? "SUSPENDED" : "ACTIVE"}><option value="ACTIVE">Set active</option><option value="SUSPENDED">Suspend</option><option value="CANCELED">Cancel</option><option value="EXPIRED">Expire</option></select><button className="sa-small-link">Update</button></form>}{Number(row.__planPrice) > 0 ? <span className="sa-billing-action-note">Paid plans renew through verified institution checkout.</span> : String(row.__planCode ?? "").toUpperCase().includes("TRIAL") ? <span className="sa-billing-action-note">Trial renewals use the approved Trial workflow.</span> : <SubscriptionRenewalAction subscriptionId={String(row.__id)} />}</>}</div>}</td>}{section === "support" && <td><form className="sa-row-action-form" action={updateTicket}><input type="hidden" name="id" value={row.__id ?? ""} /><select name="assignedToId" defaultValue={String(row.__assignee)}><option value="">Unassigned</option>{supportStaff.map((staff)=><option key={staff.id} value={staff.id}>{staff.name} ({staff.email})</option>)}</select><select name="status" defaultValue={String(row.__status)}><option>OPEN</option><option>IN_PROGRESS</option><option>WAITING_FOR_RESPONSE</option><option>RESOLVED</option><option>CLOSED</option></select><select name="priority" defaultValue={String(row.__priority)}><option>LOW</option><option>NORMAL</option><option>HIGH</option><option>URGENT</option></select><input name="reply" placeholder="Reply to institution" maxLength={4000} /><input name="note" placeholder="Internal note" maxLength={4000} /><button className="sa-small-link">Save</button></form></td>}{section === "domains" && <td><div className="sa-row-action-form">{row.__status === "PENDING_VERIFICATION" && <form action={verifyDomain}><input type="hidden" name="id" value={row.__id ?? ""} /><button className="sa-small-link">Verify DNS</button></form>}{row.__status === "VERIFIED" && <form action={activateDomain}><input type="hidden" name="id" value={row.__id ?? ""} /><button className="sa-small-link">Activate</button></form>}{row.__status !== "REMOVED" && <form action={removeDomain}><input type="hidden" name="id" value={row.__id ?? ""} /><button className="sa-small-link">Remove</button></form>}</div></td>}{section === "onboarding" && <td><form className="sa-row-action-form" action={advanceOnboarding}><input type="hidden" name="id" value={row.__id ?? ""} /><select name="stage" defaultValue={String(row.__stage)}>{adjacentStages(String(row.__stage)).map((stage) => <option value={stage} key={stage}>{stage}</option>)}</select><button className="sa-small-link">Save step</button></form></td>}{(section === "users" || section === "platform-users") && <td><div className="sa-platform-user-row-actions"><PlatformUserUpdateAction userId={String(row.__id ?? "")} name={String(row.__name ?? "")} role={String(row.__role ?? "NONE")} status={String(row.__status ?? "ACTIVE")} />{section === "platform-users" && row.__role === "SUPER_ADMIN" && <PlatformUserDeleteAction userId={String(row.__id ?? "")} name={String(row.__name ?? "Platform user")} email={String(row.__email ?? "")} />}</div></td>}{section === "notifications" && <td><AnnouncementHistoryActions id={String(row.__id ?? "")} title={String(row.__title ?? "")} body={String(row.__body ?? "")} status={String(row.__status ?? "DRAFT")} deliveries={JSON.parse(String(row.__deliveries ?? "[]")) as AnnouncementDeliveryDetail[]} /></td>}{section === "support-access" && row.__requestedById !== undefined && <td><div className="sa-row-action-form">{row.Status === "REQUESTED" && <><form action={approveSupportAccess}><input type="hidden" name="id" value={row.__id ?? ""} /><button className="sa-small-link">Approve (second admin)</button></form><form action={closeSupportAccess}><input type="hidden" name="id" value={row.__id ?? ""} /><button name="decision" value="deny" className="sa-small-link">Deny</button></form></>}{(row.Status === "APPROVED" || row.Status === "ACTIVE") && <form action={closeSupportAccess}><input type="hidden" name="id" value={row.__id ?? ""} /><button name="decision" value="revoke" className="sa-small-link">Revoke</button></form>}</div></td>}</tr>)}</tbody></table></div>}
      {section === "billing" && !error && <><h3 className="sa-section-title sa-subsection-title">Invoices</h3>{invoices.length === 0 ? <p className="sa-muted-copy">No invoices. Draft invoices do not represent payment.</p> : <div className="sa-table-wrap"><table className="sa-table"><thead><tr><th>Invoice</th><th>Institution</th><th>Amount</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead><tbody>{invoices.map((invoice) => <tr key={invoice.id}><td>{invoice.invoiceNumber}</td><td>{getHistoricalInstitutionName(invoice.institution, invoice.institutionSnapshot)}</td><td>{money(invoice.total, invoice.currency)}</td><td>{invoice.status}</td><td>{invoice.createdAt.toLocaleDateString("en-IN")}</td><td><a className="sa-small-link" href={"/super-admin/invoices/" + invoice.id}>View / print</a>{invoice.status === "DRAFT" && <form action={issueInvoice}><input type="hidden" name="id" value={invoice.id} /><button className="sa-small-link">Issue invoice</button></form>}</td></tr>)}</tbody></table></div>}<h3 className="sa-section-title sa-subsection-title">Payment records</h3><form className="sa-search-form" action="/super-admin/billing"><label className="sa-search-box"><Search size={16} /><input name="q" defaultValue={search} placeholder="Search invoice, order or payment reference" aria-label="Search payment records" /></label><button className="sa-button sa-button-secondary">Search</button></form>{payments.length === 0 ? <p className="sa-muted-copy">{search ? "No payment records match this search." : "No payment records are stored."}</p> : <div className="sa-table-wrap"><table className="sa-table"><thead><tr><th>Invoice</th><th>Institution</th><th>Amount</th><th>Status</th><th>Provider</th><th>Razorpay order</th><th>Payment reference</th><th>Recorded</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id}><td>{payment.invoice.invoiceNumber}</td><td>{getHistoricalInstitutionName(payment.invoice.institution, payment.invoice.institutionSnapshot)}</td><td>{money(payment.amount, payment.currency)}</td><td>{payment.status}</td><td>{payment.provider ?? "Not recorded"}</td><td>{payment.providerOrderId ?? "—"}</td><td>{payment.providerReference ?? "—"}</td><td>{payment.createdAt.toLocaleDateString("en-IN")}</td></tr>)}</tbody></table></div>}</>}
    </section>}
    {(section === "branding" || section === "billing") && <p className="sa-muted-copy">{section === "branding" ? "Logo file upload is unavailable until the team configures an approved Supabase Storage bucket." : "Subscription payments use Razorpay test mode and are marked paid only after server-side payment verification or a valid webhook. Refund processing is not implemented."}</p>}
    {section === "settings" && <form className="sa-card sa-form-card sa-form-grid" action={savePlatformSetting}><h3 className="sa-form-title">Add or update a setting</h3><label>Setting key<input name="key" required pattern="[a-z][a-z0-9_.-]{1,79}" placeholder="platform.timezone" /></label><label>Value<input name="value" required maxLength={500} /></label><label>Description<input name="description" maxLength={250} /></label><p className="sa-form-help">Secret-like keys are rejected. Store only non-sensitive platform preferences.</p><button className="sa-button sa-button-primary">Save setting</button></form>}
    {section === "audit-logs" && <><form className="sa-search-form" action="/super-admin/audit-logs"><label className="sa-search-box"><Search size={16} /><input name="q" defaultValue={search} placeholder="Search actor, action, entity or request ID" aria-label="Search audit logs" /></label><button className="sa-button sa-button-secondary">Search</button></form>{auditTotal > 50 && <div className="sa-pagination"><span>{auditTotal} events · page {auditPage} of {Math.ceil(auditTotal / 50)}</span><div>{auditPage > 1 && <Link href={`/super-admin/audit-logs?q=${encodeURIComponent(search)}&page=${auditPage - 1}`} className="sa-button sa-button-secondary">Previous</Link>}{auditPage < Math.ceil(auditTotal / 50) && <Link href={`/super-admin/audit-logs?q=${encodeURIComponent(search)}&page=${auditPage + 1}`} className="sa-button sa-button-secondary">Next</Link>}</div></div>}</>}
  </div>;
}
