"use server";

import { revalidatePath } from "next/cache";
import { resolveTxt } from "node:dns/promises";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/super-admin/prisma";
import { getInstitutionDeletionUserMessage, permanentlyDeleteInstitution } from "@/lib/super-admin/deletion-workflow";
import { previewApplicationOnlyInstitutionCleanup } from "@/lib/super-admin/institution-cleanup-batch";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { assertInstitutionIsNotProtected } from "@/lib/super-admin/protected-institutions";
import {
  FREE_TRIAL_PLAN_CODE,
  TRIAL_PLAN_CODE,
  getTrialEnd,
  isTrialPlanCode,
} from "@/lib/billing/subscription-period";
import { getInitialSubscriptionStatus, optionalPlanLimit } from "@/lib/billing/subscription-plan";
import { manageInstitutionSubscription } from "@/app/subscriptions/actions";
import { describeInstitutionType, isPlanCompatible } from "@/lib/institution-type-config";
import { SUPPORT_READ, SUPPORT_WRITE, validateDurationMinutes } from "@/lib/security/support-access";
import { availablePlanCodeFilter } from "@/lib/subscriptions/plan-availability";
import { invalidatePlanCatalogueCache } from "@/lib/subscriptions/management-data";
import { resolveInstitutionBranding, saveInstitutionBranding as persistInstitutionBranding } from "@/lib/services/institution-branding.service";
import { deliverPlatformAnnouncement, syncPlatformAnnouncementInAppContent, type DeliverySummary } from "@/lib/super-admin/announcement-delivery";

export type BrandingFormState = {
  success: boolean;
  message: string;
  institutionId: string;
  values: { displayName: string; logoUrl: string; primaryColor: string; secondaryColor: string } | null;
};

async function audited(actorId: string | null, action: string, entity: string, entityId: string | null, change: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  await prisma.$transaction(async (tx) => {
    await change(tx);
    await tx.platformAuditLog.create({ data: { userId: actorId, action, entity, entityId, result: "SUCCESS", requestId: crypto.randomUUID() } });
  });
  revalidatePath("/super-admin");
}

export async function createPlan(formData: FormData) {
  const actor = await requireSuperAdmin();
  const institutionTypes = formData.getAll("institutionTypes").map(String).filter((value): value is "COLLEGE" | "SCHOOL" | "ACADEMY" => ["COLLEGE", "SCHOOL", "ACADEMY"].includes(value));
  const optionalInteger = z.preprocess((value) => value === "" || value === undefined ? undefined : value, z.coerce.number().int().min(1).max(100000000).optional());
  const input = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,40}$/), name: z.string().trim().min(2).max(120), description: z.string().trim().max(500).optional(), price: z.coerce.number().min(0).max(100000000), currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/), billingCycle: z.enum(["MONTHLY", "QUARTERLY", "YEARLY", "CUSTOM"]), customCycleDays: z.preprocess((value) => value === "" || value === undefined ? undefined : value, z.coerce.number().int().min(1).max(3650).optional()), studentLimit: optionalPlanLimit, storageLimitMb: optionalInteger }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error(input.error.issues[0]?.message ?? "Invalid plan fields.");
  const data = input.data;
  if (data.billingCycle === "CUSTOM" && !data.customCycleDays) throw new Error("Custom billing cycles need a cycle length in days.");
  const plan = await prisma.$transaction(async (tx) => {
    const created = await tx.subscriptionPlan.create({ data: { ...data, institutionTypes, description: data.description || null, customCycleDays: data.billingCycle === "CUSTOM" ? data.customCycleDays : null, studentLimit: data.studentLimit ?? null, storageLimitMb: data.storageLimitMb ? BigInt(data.storageLimitMb) : null, createdById: actor.id } });
    await tx.platformAuditLog.create({ data: { userId: actor.id, action: "SUBSCRIPTION_PLAN_CREATED", entity: "SubscriptionPlan", entityId: created.id, result: "SUCCESS" } });
    return created;
  });
  void plan;
  revalidatePath("/super-admin/subscription-plans");
  revalidatePath("/subscriptions");
}

export async function updatePlan(formData: FormData) {
  const actor = await requireSuperAdmin();
  const institutionTypes = formData.getAll("institutionTypes").map(String).filter((value): value is "COLLEGE" | "SCHOOL" | "ACADEMY" => ["COLLEGE", "SCHOOL", "ACADEMY"].includes(value));
  const optionalInteger = z.preprocess((value) => value === "" || value === undefined ? undefined : value, z.coerce.number().int().min(1).max(100000000).optional());
  const input = z.object({ id: z.uuid(), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,40}$/), name: z.string().trim().min(2).max(120), description: z.string().trim().max(500).optional(), price: z.coerce.number().min(0).max(100000000), currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/), billingCycle: z.enum(["MONTHLY", "QUARTERLY", "YEARLY", "CUSTOM"]), customCycleDays: z.preprocess((value) => value === "" || value === undefined ? undefined : value, z.coerce.number().int().min(1).max(3650).optional()), studentLimit: optionalPlanLimit, storageLimitMb: optionalInteger }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error(input.error.issues[0]?.message ?? "Invalid plan details.");
  const prior = await prisma.subscriptionPlan.findUnique({ where: { id: input.data.id }, include: { _count: { select: { subscriptions: true } } } });
  if (!prior || prior.archivedAt) throw new Error("Plan not found or archived.");
  if (input.data.billingCycle === "CUSTOM" && !input.data.customCycleDays) throw new Error("Custom plans need a cycle length in days.");
  const priorStorageLimit = prior.storageLimitMb === null ? null : Number(prior.storageLimitMb);
  const financialChanged = Number(prior.price) !== input.data.price || prior.currency !== input.data.currency || prior.billingCycle !== input.data.billingCycle || prior.customCycleDays !== (input.data.customCycleDays ?? null) || prior.studentLimit !== (input.data.studentLimit ?? null) || priorStorageLimit !== (input.data.storageLimitMb ?? null);
  if (prior._count.subscriptions > 0 && financialChanged) throw new Error("This plan already has subscriptions. To preserve existing subscription terms, create a new plan for future customers and update only its name or description.");
  await prisma.$transaction(async (tx) => {
    await tx.subscriptionPlan.update({ where: { id: prior.id }, data: { code: input.data.code, name: input.data.name, institutionTypes, description: input.data.description || null, price: input.data.price, currency: input.data.currency, billingCycle: input.data.billingCycle, customCycleDays: input.data.billingCycle === "CUSTOM" ? input.data.customCycleDays : null, studentLimit: input.data.studentLimit ?? null, storageLimitMb: input.data.storageLimitMb ? BigInt(input.data.storageLimitMb) : null } });
    await tx.platformAuditLog.create({ data: { userId: actor.id, action: "SUBSCRIPTION_PLAN_UPDATED", entity: "SubscriptionPlan", entityId: prior.id, result: "SUCCESS" } });
  });
  invalidatePlanCatalogueCache();
  revalidatePath("/super-admin/subscription-plans");
  revalidatePath("/subscriptions");
}

export async function archivePlan(formData: FormData) {
  const actor = await requireSuperAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) throw new Error("Invalid plan.");
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "SubscriptionPlan" WHERE id = ${id.data}::uuid FOR UPDATE`;
    const active = await tx.institutionSubscription.findFirst({ where: { planId: id.data, status: { in: ["ACTIVE", "TRIALING"] }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] }, select: { id: true } });
    if (active) throw new Error("Plans with active subscriptions cannot be archived.");
    const plan = await tx.subscriptionPlan.update({ where: { id: id.data, archivedAt: null }, data: { isActive: false, archivedAt: new Date() } });
    await tx.platformAuditLog.create({ data: { userId: actor.id, action: "SUBSCRIPTION_PLAN_ARCHIVED", entity: "SubscriptionPlan", entityId: plan.id, result: "SUCCESS" } });
  });
  invalidatePlanCatalogueCache();
  revalidatePath("/super-admin/subscription-plans");
  revalidatePath("/subscriptions");
}

export async function setPlanActive(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z.object({ id: z.uuid(), active: z.enum(["true", "false"]) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Invalid plan status change.");
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "SubscriptionPlan" WHERE id = ${input.data.id}::uuid FOR UPDATE`;
    if (input.data.active === "false") {
      const active = await tx.institutionSubscription.findFirst({ where: { planId: input.data.id, status: { in: ["ACTIVE", "TRIALING"] }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] }, select: { id: true } });
      if (active) throw new Error("Plans with active subscriptions cannot be disabled.");
    }
    await tx.subscriptionPlan.update({ where: { id: input.data.id, archivedAt: null }, data: { isActive: input.data.active === "true" } });
    await tx.platformAuditLog.create({ data: { userId: actor.id, action: "SUBSCRIPTION_PLAN_STATUS_CHANGED", entity: "SubscriptionPlan", entityId: input.data.id, result: "SUCCESS", metadata: { active: input.data.active === "true" } } });
  });
  invalidatePlanCatalogueCache();
  revalidatePath("/super-admin/subscription-plans");
  revalidatePath("/subscriptions");
}

export async function createInstitutionSubscription(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z.object({ institutionId: z.uuid(), planId: z.uuid(), startsAt: z.string().optional(), endsAt: z.string().optional() }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Select an institution and an active plan.");
  const startsAt = input.data.startsAt ? new Date(`${input.data.startsAt}T00:00:00.000Z`) : new Date();
  const endsAt = input.data.endsAt ? new Date(`${input.data.endsAt}T00:00:00.000Z`) : null;
  if (Number.isNaN(startsAt.getTime()) || (endsAt && Number.isNaN(endsAt.getTime()))) throw new Error("Enter valid subscription dates.");
  if (endsAt && endsAt <= startsAt) throw new Error("Subscription expiry must be after its start date.");
  await prisma.$transaction(async (tx) => {
    const institutions = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Institution" WHERE id = ${input.data.institutionId}::uuid AND "archivedAt" IS NULL FOR UPDATE
    `;
    if (!institutions.length) throw new Error("The institution does not exist or is archived.");
    await tx.$queryRaw`SELECT id FROM "SubscriptionPlan" WHERE id = ${input.data.planId}::uuid FOR UPDATE`;
    const plan = await tx.subscriptionPlan.findFirst({
      where: { id: input.data.planId, isActive: true, archivedAt: null, ...availablePlanCodeFilter() },
      select: { id: true, code: true, price: true, institutionTypes: true },
    });
    if (!plan) throw new Error("The selected plan is not active.");
    const targetInstitution = await tx.platformInstitution.findUnique({ where: { id: input.data.institutionId }, select: { type: true } });
    if (!isPlanCompatible(plan.institutionTypes, targetInstitution?.type)) {
      throw new Error(`The selected plan is not available for ${describeInstitutionType(targetInstitution?.type)} institutions.`);
    }
    if (isTrialPlanCode(plan.code)) {
      const activeSubscription = await tx.institutionSubscription.findFirst({
        where: {
          institutionId: input.data.institutionId,
          status: { in: ["ACTIVE", "TRIALING"] },
        },
        select: { id: true },
      });
      if (activeSubscription) {
        throw new Error("The institution already has an active subscription.");
      }

      const previousTrial = await tx.institutionSubscription.findFirst({
        where: {
          institutionId: input.data.institutionId,
          plan: { is: { code: { in: [TRIAL_PLAN_CODE, FREE_TRIAL_PLAN_CODE] } } },
        },
        select: { id: true },
      });
      if (previousTrial) {
        throw new Error("The institution already has a trial record.");
      }
    }
    const status = getInitialSubscriptionStatus(Number(plan.price));
    const pending = await tx.institutionSubscription.findFirst({
      where: { institutionId: input.data.institutionId, status: "PAST_DUE", OR: [{ endsAt: null }, { endsAt: { gt: startsAt } }] },
      select: { id: true },
    });
    if (pending) throw new Error("This institution already has a pending subscription.");
    const subscriptionEnd = isTrialPlanCode(plan.code)
      ? getTrialEnd(startsAt)
      : endsAt;
    if (status === "ACTIVE") {
      const overlap = await tx.institutionSubscription.findFirst({
        where: {
          institutionId: input.data.institutionId,
          status: { in: ["ACTIVE", "TRIALING"] },
          ...(subscriptionEnd ? { startsAt: { lt: subscriptionEnd } } : {}),
          OR: [{ endsAt: null }, { endsAt: { gt: startsAt } }],
        },
        select: { id: true },
      });
      if (overlap) throw new Error("The selected period overlaps an existing subscription.");
    }
    const subscription = await tx.institutionSubscription.create({
      data: { institutionId: input.data.institutionId, planId: input.data.planId, createdById: actor.id, startsAt, endsAt: subscriptionEnd, status },
      select: { id: true },
    });
    await tx.subscriptionEvent.create({ data: { subscriptionId: subscription.id, actorId: actor.id, action: status === "ACTIVE" ? "ASSIGNED" : "ASSIGNED_PENDING_PAYMENT", details: { planId: input.data.planId, status } } });
    await tx.platformAuditLog.create({ data: { userId: actor.id, institutionId: input.data.institutionId, action: "SUBSCRIPTION_ASSIGNED", entity: "InstitutionSubscription", entityId: subscription.id, result: "SUCCESS", metadata: { status } } });
  });
  revalidatePath("/super-admin/billing");
  revalidatePath("/super-admin");
  revalidatePath("/subscriptions");
  revalidatePath("/subscriptions/institutions");
}

export async function createDraftInvoice(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z.object({ institutionId: z.uuid(), subscriptionId: z.union([z.uuid(), z.literal("")]).optional(), amount: z.coerce.number().min(0).max(100000000), currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Enter a valid amount, currency and institution.");
  if (input.data.subscriptionId) {
    const subscription = await prisma.institutionSubscription.findUnique({ where: { id: input.data.subscriptionId }, select: { institutionId: true } });
    if (!subscription || subscription.institutionId !== input.data.institutionId) throw new Error("The subscription must belong to the selected institution.");
  }
  const invoiceNumber = `DRAFT-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  await prisma.$transaction(async (tx) => {
    const invoice = await tx.invoice.create({
      data: { invoiceNumber, institutionId: input.data.institutionId, subscriptionId: input.data.subscriptionId || null, currency: input.data.currency, subtotal: input.data.amount, tax: 0, total: input.data.amount, status: "DRAFT" },
      select: { id: true, institutionId: true },
    });
    await tx.platformAuditLog.create({ data: { userId: actor.id, institutionId: invoice.institutionId, action: "DRAFT_INVOICE_CREATED", entity: "Invoice", entityId: invoice.id, result: "SUCCESS" } });
  });
  revalidatePath("/super-admin/billing");
}

export async function saveInstitutionBranding(_previous: BrandingFormState, formData: FormData): Promise<BrandingFormState> {
  const actor = await requireSuperAdmin();
  const input = z.object({ institutionId: z.uuid(), displayName: z.string().trim().max(160).optional(), logoUrl: z.union([z.url().refine((v) => v.startsWith("https://") || v.startsWith("http://")), z.literal("")]).optional(), primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/), secondaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return { success: false, message: "Provide a valid institution, HTTP/HTTPS logo URL and six-digit hex colours.", institutionId: "", values: null };
  try {
    const institution = await prisma.platformInstitution.findUnique({ where: { id: input.data.institutionId }, select: { id: true } });
    if (!institution) return { success: false, message: "The selected institution no longer exists.", institutionId: "", values: null };
    await persistInstitutionBranding({
      institutionId: input.data.institutionId,
      displayName: input.data.displayName,
      logoUrl: input.data.logoUrl ?? "",
      primaryColor: input.data.primaryColor,
      secondaryColor: input.data.secondaryColor,
    });
    const saved = await resolveInstitutionBranding(input.data.institutionId);
    await prisma.platformAuditLog.create({ data: { userId: actor.id, institutionId: input.data.institutionId, action: "INSTITUTION_BRANDING_UPDATED", entity: "InstitutionBranding", entityId: input.data.institutionId, result: "SUCCESS" } });
    revalidatePath("/admin");
    revalidatePath("/admin", "layout");
    revalidatePath("/api/auth/me");
    revalidatePath("/super-admin/branding");
    return { success: true, message: "Branding saved and reloaded for the selected institution.", institutionId: saved.institutionId, values: { displayName: saved.displayName, logoUrl: saved.logoUrl ?? "", primaryColor: saved.primaryColor, secondaryColor: saved.secondaryColor } };
  } catch (error) {
    console.error("[SuperAdmin:Branding] Save failed", { name: error instanceof Error ? error.name : "UnknownError" });
    return { success: false, message: error instanceof Error ? error.message : "Branding could not be saved.", institutionId: "", values: null };
  }
}

export async function registerDomain(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z.object({ institutionId: z.uuid(), domain: z.string().trim().toLowerCase().min(4).max(253).regex(/^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Enter a valid hostname and institution.");
  const token = crypto.randomUUID().replaceAll("-", "");
  await prisma.$transaction(async (tx) => {
    const domain = await tx.institutionDomain.create({ data: { institutionId: input.data.institutionId, domain: input.data.domain, verificationToken: token, status: "PENDING_VERIFICATION" } });
    await tx.platformAuditLog.create({ data: { userId: actor.id, institutionId: input.data.institutionId, action: "INSTITUTION_DOMAIN_REGISTERED", entity: "InstitutionDomain", entityId: domain.id, result: "SUCCESS" } });
  });
  revalidatePath("/super-admin/domains");
}

export async function advanceOnboarding(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z.object({ id: z.uuid(), stage: z.enum(["DETAILS", "PLAN", "DOMAIN", "ADMIN", "REVIEW", "COMPLETED"]) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Invalid onboarding stage.");
  const order = ["DETAILS", "PLAN", "DOMAIN", "ADMIN", "REVIEW", "COMPLETED"] as const;
  await prisma.$transaction(async (tx) => {
    const institution = await tx.platformInstitution.findUnique({ where: { id: input.data.id }, select: { id: true, onboardingStage: true, archivedAt: true } });
    if (!institution || institution.archivedAt) throw new Error("Institution was not found or has been archived.");
    const currentIndex = order.indexOf(institution.onboardingStage);
    const nextIndex = order.indexOf(input.data.stage);
    if (Math.abs(nextIndex - currentIndex) !== 1) throw new Error("Onboarding can move only one step forward or backward at a time.");
    if (nextIndex > currentIndex) {
      if (input.data.stage === "DOMAIN" || input.data.stage === "ADMIN" || input.data.stage === "REVIEW" || input.data.stage === "COMPLETED") {
        const activeSubscription = await tx.institutionSubscription.findFirst({ where: { institutionId: institution.id, status: "ACTIVE" }, select: { id: true } });
        if (!activeSubscription) throw new Error("Assign an active subscription before moving past the plan step.");
      }
      if (input.data.stage === "REVIEW" || input.data.stage === "COMPLETED") {
        const verifiedDomainEntry = await tx.institutionDomain.findFirst({ where: { institutionId: institution.id, status: { in: ["VERIFIED", "ACTIVE"] } }, select: { id: true } });
        if (!verifiedDomainEntry) throw new Error("A domain must be verified before review. Pending DNS entries do not count as verified.");
      }
      if (input.data.stage === "COMPLETED") {
        const adminMembership = await tx.institutionMembership.findFirst({ where: { institutionId: institution.id, status: "ACTIVE", roles: { some: { role: { code: { in: ["INSTITUTION_ADMIN", "ADMIN"] } } } } }, select: { id: true } });
        if (!adminMembership) throw new Error("An active institution administrator membership is required to complete onboarding. Invitations are not configured in this environment.");
      }
    }
    await tx.platformInstitution.update({ where: { id: institution.id }, data: { onboardingStage: input.data.stage, ...(input.data.stage === "COMPLETED" ? { status: "ACTIVE" as const } : {}) } });
    await tx.platformAuditLog.create({ data: { userId: actor.id, institutionId: institution.id, action: "INSTITUTION_ONBOARDING_STAGE_CHANGED", entity: "Institution", entityId: institution.id, result: "SUCCESS", metadata: { from: institution.onboardingStage, to: input.data.stage } } });
  });
  revalidatePath("/super-admin/onboarding");
  revalidatePath("/super-admin/institutions");
  revalidatePath("/super-admin");
}

export async function removeDomain(formData: FormData) {
  const actor = await requireSuperAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) throw new Error("Invalid domain.");
  await prisma.$transaction(async (tx) => {
    const domain = await tx.institutionDomain.update({ where: { id: id.data }, data: { status: "REMOVED", removedAt: new Date(), activatedAt: null } });
    await tx.platformAuditLog.create({ data: { userId: actor.id, institutionId: domain.institutionId, action: "INSTITUTION_DOMAIN_REMOVED", entity: "InstitutionDomain", entityId: domain.id, result: "SUCCESS" } });
  });
  revalidatePath("/super-admin/domains");
}

export type DomainActionState = {
  ok: boolean;
  message: string;
};

export async function verifyDomain(
  previousStateOrFormData: DomainActionState | FormData,
  maybeFormData?: FormData
): Promise<DomainActionState> {
  try {
    const formData = maybeFormData ?? (previousStateOrFormData as FormData);
    const actor = await requireSuperAdmin();
    const id = z.uuid().safeParse(formData.get("id"));
    if (!id.success) return { ok: false, message: "Invalid domain." };

    const domain = await prisma.institutionDomain.findUnique({
      where: { id: id.data },
      select: { id: true, domain: true, verificationToken: true, status: true, institutionId: true },
    });
    if (!domain || domain.status === "REMOVED") {
      return { ok: false, message: "Domain not found or already removed." };
    }

    if (domain.status !== "PENDING_VERIFICATION") {
      return { ok: false, message: "This domain is not pending verification." };
    }

    let records: string[][];
    try {
      records = await resolveTxt(`_sst-erp-verification.${domain.domain}`);
    } catch (error: unknown) {
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
      if (code === "ENOTFOUND" || code === "ENODATA") {
        return {
          ok: false,
          message: "The DNS TXT record was not found. Add the exact challenge, allow DNS propagation, then try again.",
        };
      }
      return { ok: false, message: "DNS verification could not be completed. Check the TXT record and try again." };
    }

    if (!records.flat().includes(domain.verificationToken)) {
      return { ok: false, message: "The DNS TXT record does not match this domain's verification token." };
    }

    await prisma.$transaction(async (tx) => {
      await tx.institutionDomain.update({
        where: { id: domain.id, status: "PENDING_VERIFICATION" },
        data: { status: "VERIFIED", verifiedAt: new Date() },
      });
      await tx.platformAuditLog.create({
        data: {
          userId: actor.id,
          institutionId: domain.institutionId,
          action: "INSTITUTION_DOMAIN_VERIFIED",
          entity: "InstitutionDomain",
          entityId: domain.id,
          result: "SUCCESS",
        },
      });
    });
    revalidatePath("/super-admin/domains");
    revalidatePath(`/super-admin/institutions/${domain.institutionId}`);
    return { ok: true, message: "DNS TXT verification succeeded. The domain is now verified and ready to activate." };
  } catch (error) {
    console.error("[SuperAdmin] Domain verification failed", error);
    return { ok: false, message: "Domain verification could not be completed. No status change was made." };
  }
}

// Compatibility wrapper for existing plain forms. The stateful UI uses
// verifyDomain directly through useActionState.
export async function verifyDomainForm(formData: FormData): Promise<void> {
  await verifyDomain(formData);
}

export async function activateDomain(formData: FormData) {
  const actor = await requireSuperAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) throw new Error("Invalid domain.");
  await prisma.$transaction(async (tx) => {
    const domain = await tx.institutionDomain.update({ where: { id: id.data, status: "VERIFIED" }, data: { status: "ACTIVE", activatedAt: new Date() } });
    await tx.platformAuditLog.create({ data: { userId: actor.id, institutionId: domain.institutionId, action: "INSTITUTION_DOMAIN_ACTIVATED", entity: "InstitutionDomain", entityId: domain.id, result: "SUCCESS" } });
  });
  revalidatePath("/super-admin/domains");
}

export async function setFeatureAvailability(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z.object({ id: z.uuid(), enabled: z.enum(["true", "false"]) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Invalid feature change.");
  const enabled = input.data.enabled === "true";
  await audited(actor.id, "PLATFORM_FEATURE_AVAILABILITY_CHANGED", "PlatformFeature", input.data.id, async (tx) => { await tx.platformFeature.update({ where: { id: input.data.id }, data: { isAvailable: enabled } }); });
  revalidatePath("/super-admin/modules");
}

export async function setPlanFeature(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z.object({ planId: z.uuid(), featureId: z.uuid(), enabled: z.enum(["true", "false"]), limitValue: z.union([z.coerce.number().int().min(0), z.literal("")]).optional() }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Select a plan and provide a valid feature quota.");
  await prisma.$transaction(async (tx) => {
    await tx.planFeature.upsert({ where: { planId_featureId: { planId: input.data.planId, featureId: input.data.featureId } }, create: { planId: input.data.planId, featureId: input.data.featureId, enabled: input.data.enabled === "true", limitValue: input.data.limitValue === "" ? null : input.data.limitValue ?? null }, update: { enabled: input.data.enabled === "true", limitValue: input.data.limitValue === "" ? null : input.data.limitValue ?? null } });
    await tx.platformAuditLog.create({ data: { userId: actor.id, action: "PLAN_FEATURE_CHANGED", entity: "PlanFeature", entityId: `${input.data.planId}:${input.data.featureId}`, result: "SUCCESS", metadata: { enabled: input.data.enabled === "true", limit: input.data.limitValue ?? null } } });
  });
  revalidatePath("/super-admin/modules");
}

export async function setSubscriptionStatus(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z.object({ id: z.uuid(), status: z.enum(["ACTIVE", "CANCELED", "SUSPENDED", "EXPIRED"]) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Invalid subscription change.");
  if (input.data.status !== "EXPIRED") {
    const subscription = await prisma.institutionSubscription.findUnique({ where: { id: input.data.id }, select: { institutionId: true } });
    if (!subscription) throw new Error("Subscription not found.");
    if (!subscription.institutionId) throw new Error("This subscription is retained as historical billing data and cannot be changed.");
    const action = input.data.status === "ACTIVE" ? "activate" : input.data.status === "SUSPENDED" ? "suspend" : "cancel";
    const result = await manageInstitutionSubscription({ institutionId: subscription.institutionId, subscriptionId: input.data.id, action });
    if (!result.success) throw new Error(result.message);
    revalidatePath("/super-admin/billing");
    return;
  }
  await prisma.$transaction(async (tx) => {
    const lookup = await tx.institutionSubscription.findUnique({ where: { id: input.data.id }, select: { institutionId: true } });
    if (!lookup) throw new Error("Subscription not found.");
    if (!lookup.institutionId) throw new Error("This subscription is retained as historical billing data and cannot be changed.");
    await tx.$queryRaw`SELECT id FROM "Institution" WHERE id = ${lookup.institutionId}::uuid FOR UPDATE`;
    const existing = await tx.institutionSubscription.findUnique({
      where: { id: input.data.id },
      select: { id: true, institutionId: true, status: true },
    });
    if (!existing) throw new Error("Subscription not found.");
    if (!existing.institutionId) throw new Error("This subscription is retained as historical billing data and cannot be changed.");
    await tx.institutionSubscription.update({
      where: { id: input.data.id },
      data: { status: input.data.status, cancelledAt: null },
      select: { id: true },
    });
    await tx.subscriptionEvent.create({ data: { subscriptionId: input.data.id, actorId: actor.id, action: `STATUS_${input.data.status}`, details: { status: input.data.status } } });
    await tx.platformAuditLog.create({ data: { userId: actor.id, institutionId: existing.institutionId, action: "SUBSCRIPTION_STATUS_CHANGED", entity: "InstitutionSubscription", entityId: input.data.id, result: "SUCCESS", metadata: { previousStatus: existing.status, status: input.data.status } } });
  });
  revalidatePath("/super-admin/billing");
  revalidatePath("/super-admin");
  revalidatePath("/subscriptions");
  revalidatePath("/subscriptions/institutions");
}

class SubscriptionRenewalActionError extends Error {}

async function performSubscriptionRenewal(formData: FormData) {
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) throw new SubscriptionRenewalActionError("Select a valid subscription to renew.");
  const current = await prisma.institutionSubscription.findUnique({
    where: { id: id.data },
    select: { institutionId: true, status: true, plan: { select: { code: true } } },
  });
  if (!current) throw new SubscriptionRenewalActionError("This subscription no longer exists. Refresh the Billing page.");
  if (!current.institutionId) throw new SubscriptionRenewalActionError("Historical billing records cannot be renewed.");
  if (isTrialPlanCode(current.plan.code) || current.status === "TRIALING") {
    throw new SubscriptionRenewalActionError("Trial subscriptions use the dedicated Trial reactivation workflow.");
  }
  const result = await manageInstitutionSubscription({ institutionId: current.institutionId, subscriptionId: id.data, action: "renew" });
  if (!result.success) throw new SubscriptionRenewalActionError(result.message);
  revalidatePath("/super-admin/billing");
  revalidatePath("/super-admin");
  revalidatePath("/subscriptions");
  revalidatePath("/subscriptions/institutions");
  return { success: true, message: "Subscription renewed." } as const;
}

export async function renewSubscription(formData: FormData) {
  await requireSuperAdmin();
  const result = await performSubscriptionRenewal(formData);
  if (!result.success) throw new Error(result.message);
}

export async function renewSubscriptionWithFeedback(
  _previousState: { success: boolean; message: string },
  formData: FormData,
): Promise<{ success: boolean; message: string }> {
  await requireSuperAdmin();
  try {
    return await performSubscriptionRenewal(formData);
  } catch (error) {
    if (error instanceof SubscriptionRenewalActionError) return { success: false, message: error.message };
    const errorName = error && typeof error === "object" && "name" in error && typeof error.name === "string"
      ? error.name
      : "Unknown error";
    console.error("[SuperAdmin] Subscription renewal failed", errorName);
    return { success: false, message: "Renewal could not be completed. Please retry or contact an administrator." };
  }
}

const APPROVED_TRIAL_REACTIVATION = {
  institutionId: "9b16966d-b271-4578-a26b-ecd6a1be51b9",
  institutionCode: "PR101",
  subscriptionId: "3892b497-9961-48ee-b948-9cb2151d107e",
  reason: "Project owner approved complimentary trial extension through 31 January 2027.",
} as const;

class TrialReactivationError extends Error {}

/**
 * One-time, owner-approved complimentary trial extension for SCA (PR101).
 * The exact target IDs are checked again in the transaction; paid plans and
 * billing documents are never queried for update or written by this action.
 */
export async function reactivateApprovedComplimentaryTrial(
  _previousState: { success: boolean; message: string },
  formData: FormData,
): Promise<{ success: boolean; message: string }> {
  const actor = await requireSuperAdmin();
  if (!actor.id) {
    return { success: false, message: "An authenticated Super Admin actor could not be verified." };
  }

  const parsed = z.object({ institutionId: z.uuid(), subscriptionId: z.uuid() }).safeParse({
    institutionId: formData.get("institutionId"),
    subscriptionId: formData.get("subscriptionId"),
  });
  if (!parsed.success) {
    return { success: false, message: "The selected institution or trial subscription is invalid." };
  }
  if (
    parsed.data.institutionId !== APPROVED_TRIAL_REACTIVATION.institutionId ||
    parsed.data.subscriptionId !== APPROVED_TRIAL_REACTIVATION.subscriptionId
  ) {
    return { success: false, message: "This approved reactivation is restricted to SCA (PR101) and its selected Trial subscription." };
  }

  // SST ERP institution dates use India business time. 23:59:59.999 IST on
  // 31 January 2027 is 18:29:59.999Z, keeping access within the approved day.
  const newExpiry = new Date("2027-01-31T18:29:59.999Z");
  const actionAt = new Date();

  try {
    await prisma.$transaction(async (tx) => {
      const institutionRows = await tx.$queryRaw<Array<{ id: string; code: string | null; archivedAt: Date | null }>>`
        SELECT id, code, "archivedAt"
        FROM "Institution"
        WHERE id = ${APPROVED_TRIAL_REACTIVATION.institutionId}::uuid
        FOR UPDATE
      `;
      const institution = institutionRows[0];
      if (!institution || institution.code !== APPROVED_TRIAL_REACTIVATION.institutionCode || institution.archivedAt) {
        throw new TrialReactivationError("SCA (PR101) was not found as an active platform institution. No changes were made.");
      }

      await tx.$queryRaw`
        SELECT id
        FROM "InstitutionSubscription"
        WHERE id = ${APPROVED_TRIAL_REACTIVATION.subscriptionId}::uuid
          AND "institutionId" = ${APPROVED_TRIAL_REACTIVATION.institutionId}::uuid
        FOR UPDATE
      `;
      const subscription = await tx.institutionSubscription.findFirst({
        where: {
          id: APPROVED_TRIAL_REACTIVATION.subscriptionId,
          institutionId: APPROVED_TRIAL_REACTIVATION.institutionId,
        },
        select: {
          id: true,
          institutionId: true,
          status: true,
          startsAt: true,
          endsAt: true,
          cancelledAt: true,
          plan: { select: { code: true, price: true, isActive: true, archivedAt: true } },
        },
      });
      if (!subscription || subscription.institutionId !== institution.id) {
        throw new TrialReactivationError("The selected Trial subscription does not belong to SCA (PR101). No changes were made.");
      }
      if (
        subscription.status !== "EXPIRED" ||
        !subscription.endsAt ||
        subscription.endsAt > actionAt ||
        subscription.startsAt > actionAt ||
        subscription.cancelledAt ||
        !isTrialPlanCode(subscription.plan.code) ||
        Number(subscription.plan.price) !== 0 ||
        !subscription.plan.isActive ||
        subscription.plan.archivedAt
      ) {
        throw new TrialReactivationError("The selected subscription is not an eligible expired complimentary Trial. No changes were made.");
      }
      if (newExpiry <= actionAt) {
        throw new TrialReactivationError("The approved trial expiry is no longer in the future. No changes were made.");
      }

      const overlap = await tx.institutionSubscription.findFirst({
        where: {
          institutionId: APPROVED_TRIAL_REACTIVATION.institutionId,
          id: { not: subscription.id },
          status: { in: ["ACTIVE", "TRIALING"] },
          startsAt: { lt: newExpiry },
          OR: [{ endsAt: null }, { endsAt: { gt: subscription.startsAt } }],
        },
        select: { id: true },
      });
      if (overlap) {
        throw new TrialReactivationError("Another active subscription overlaps the approved Trial period. No changes were made.");
      }

      const previousStatus = subscription.status;
      const previousExpiry = subscription.endsAt.toISOString();
      const newExpiryIso = newExpiry.toISOString();
      await tx.institutionSubscription.update({
        where: { id: subscription.id },
        data: { status: "TRIALING", endsAt: newExpiry, renewsAt: newExpiry, cancelledAt: null },
        select: { id: true },
      });
      const auditDetails = {
        institutionId: institution.id,
        institutionCode: institution.code,
        previousStatus,
        newStatus: "TRIALING",
        previousExpiry,
        newExpiry: newExpiryIso,
        actorId: actor.id,
        actionAt: actionAt.toISOString(),
        reason: APPROVED_TRIAL_REACTIVATION.reason,
      };
      await tx.subscriptionEvent.create({
        data: {
          subscriptionId: subscription.id,
          actorId: actor.id,
          action: "COMPLIMENTARY_TRIAL_REACTIVATED",
          details: auditDetails,
          createdAt: actionAt,
        },
      });
      await tx.platformAuditLog.create({
        data: {
          userId: actor.id,
          institutionId: institution.id,
          action: "COMPLIMENTARY_TRIAL_REACTIVATED",
          entity: "InstitutionSubscription",
          entityId: subscription.id,
          result: "SUCCESS",
          metadata: auditDetails,
          createdAt: actionAt,
        },
      });
    });
  } catch (error) {
    if (error instanceof TrialReactivationError) return { success: false, message: error.message };
    const errorName = error && typeof error === "object" && "name" in error && typeof error.name === "string"
      ? error.name
      : "Unknown error";
    console.error("[SuperAdmin] Complimentary trial reactivation failed", errorName);
    return { success: false, message: "The complimentary Trial could not be reactivated. No changes were confirmed; review the Super Admin server log." };
  }

  revalidatePath("/super-admin/billing");
  revalidatePath("/super-admin");
  revalidatePath("/subscriptions");
  revalidatePath("/subscriptions/institutions");
  revalidatePath("/admin", "layout");
  return { success: true, message: "The complimentary Trial is active through 31 January 2027. The unpaid Test plan and billing records were left unchanged." };
}

export async function updateTicket(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z.object({
    id: z.uuid(),
    status: z.enum(["OPEN", "IN_PROGRESS", "WAITING_FOR_RESPONSE", "RESOLVED", "CLOSED"]),
    priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
    assignedToId: z.union([z.uuid(), z.literal("")]).optional(),
    reply: z.string().trim().max(4000).optional(),
    note: z.string().trim().max(4000).optional(),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Invalid ticket update.");
  if (input.data.assignedToId) {
    const assignee = await prisma.platformUser.findUnique({ where: { id: input.data.assignedToId }, select: { platformRole: true, status: true } });
    if (!assignee || assignee.platformRole !== "SUPER_ADMIN" || assignee.status !== "ACTIVE") throw new Error("Tickets can only be assigned to an active platform Super Admin account.");
  }
  let institutionId = "";
  let ticketNumber = "";
  let ticketSubject = "";

  await prisma.$transaction(async (tx) => {
    const ticket = await tx.supportTicket.update({
      where: { id: input.data.id },
      data: {
        status: input.data.status,
        priority: input.data.priority,
        assignedToId: input.data.assignedToId || null,
        resolvedAt: input.data.status === "RESOLVED" || input.data.status === "CLOSED" ? new Date() : null,
      },
      include: { institution: { select: { name: true, email: true } } },
    });
    institutionId = ticket.institutionId;
    ticketNumber = ticket.ticketNumber;
    ticketSubject = ticket.subject;

    // Public reply to institution
    if (input.data.reply) {
      await tx.supportTicketNote.create({
        data: {
          ticketId: ticket.id,
          authorId: actor.id,
          body: input.data.reply,
          isInternal: false,
        },
      });
    }

    // Private internal note
    if (input.data.note) {
      await tx.supportTicketNote.create({
        data: {
          ticketId: ticket.id,
          authorId: actor.id,
          body: input.data.note,
          isInternal: true,
        },
      });
    }

    await tx.platformAuditLog.create({
      data: {
        userId: actor.id,
        institutionId: ticket.institutionId,
        action: "SUPPORT_TICKET_UPDATED",
        entity: "SupportTicket",
        entityId: ticket.id,
        result: "SUCCESS",
        metadata: {
          status: ticket.status,
          priority: ticket.priority,
          hasReply: !!input.data.reply,
          hasInternalNote: !!input.data.note,
        },
      },
    });
  });

  // Notify Institution Admin if there's a public reply or status change
  try {
    if (input.data.reply || input.data.status) {
      await prisma.notification.create({
        data: {
          institutionId,
          title: `Update on Ticket ${ticketNumber}`,
          message: input.data.reply
            ? `Super Admin replied: "${ticketSubject}"`
            : `Ticket status updated to ${input.data.status}.`,
          category: "ALERT",
          audienceRole: "ADMIN",
        },
      });
    }
  } catch (err: unknown) {
    console.warn("[updateTicket] Non-blocking notification warning:", err instanceof Error ? err.message : "Unknown notification error");
  }

  revalidatePath("/super-admin/support");
}

export type PlatformUserUpdateState = { success: boolean; message: string };

export async function updatePlatformUser(
  _previousState: PlatformUserUpdateState,
  formData: FormData,
): Promise<PlatformUserUpdateState> {
  const actor = await requireSuperAdmin();
  if (!actor.id) return { success: false, message: "A verified Super Admin identity is required to update platform users." };
  const input = z.object({ id: z.uuid(), name: z.string().trim().min(2).max(160), platformRole: z.enum(["NONE", "SUPER_ADMIN"]), status: z.enum(["ACTIVE", "INACTIVE", "LOCKED"]) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return { success: false, message: "Check the account details and choose a valid platform role and status." };
  if (input.data.id === actor.id && (input.data.platformRole !== "SUPER_ADMIN" || input.data.status !== "ACTIVE")) {
    return { success: false, message: "You cannot remove your own active Super Admin access." };
  }

  try {
    await prisma.$transaction(async (tx) => {
      const current = await tx.platformUser.findUniqueOrThrow({ where: { id: input.data.id }, select: { platformRole: true, status: true } });
      if (current.platformRole === "SUPER_ADMIN" && current.status === "ACTIVE" && (input.data.platformRole !== "SUPER_ADMIN" || input.data.status !== "ACTIVE")) {
        const otherAdmins = await tx.platformUser.count({ where: { id: { not: input.data.id }, platformRole: "SUPER_ADMIN", status: "ACTIVE" } });
        if (otherAdmins === 0) throw new Error("At least one other active Super Admin must remain before this account can be changed.");
      }
      const user = await tx.platformUser.update({ where: { id: input.data.id }, data: { name: input.data.name, platformRole: input.data.platformRole, status: input.data.status } });
      await tx.platformAuditLog.create({ data: { userId: actor.id, action: "PLATFORM_USER_UPDATED", entity: "User", entityId: user.id, result: "SUCCESS", metadata: { previousRole: current.platformRole, platformRole: user.platformRole, previousStatus: current.status, status: user.status } } });
    }, { isolationLevel: "Serializable" });
    revalidatePath("/super-admin/users");
    revalidatePath("/super-admin/platform-users");
    return { success: true, message: "Platform user role and status were updated." };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The platform user update failed for an unknown reason.";
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : undefined;
    console.error("[SuperAdmin:PlatformUsers] Update failed", { code, name: error instanceof Error ? error.name : "UnknownError" });
    return { success: false, message: message.slice(0, 500) };
  }
}

export async function savePlatformSetting(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z.object({ key: z.string().trim().regex(/^[a-z][a-z0-9_.-]{1,79}$/), value: z.string().trim().min(1).max(500), description: z.string().trim().max(250).optional() }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Invalid setting. Use a lowercase key and a value of up to 500 characters.");
  let value: unknown;
  try { value = JSON.parse(input.data.value); } catch { value = input.data.value; }
  if (/secret|password|token|private.?key|credential/i.test(input.data.key)) throw new Error("Secret values cannot be stored as platform settings.");
  await prisma.$transaction(async (tx) => {
    await tx.platformSetting.upsert({ where: { key: input.data.key }, create: { key: input.data.key, value: value as never, description: input.data.description || null, updatedById: actor.id }, update: { value: value as never, description: input.data.description || null, updatedById: actor.id } });
    await tx.platformAuditLog.create({ data: { userId: actor.id, action: "PLATFORM_SETTING_CHANGED", entity: "PlatformSetting", entityId: input.data.key, result: "SUCCESS" } });
  });
  revalidatePath("/super-admin/settings");
}

export async function createAnnouncement(formData: FormData) {
  const actor = await requireSuperAdmin();
  if (!actor.id) throw new Error("Your Super Admin session is missing an account ID. Sign in again before publishing.");
  const actorId = actor.id;
  const input = z.object({ title: z.string().trim().min(3).max(160), body: z.string().trim().min(5).max(5000), publish: z.enum(["draft", "publish"]), targetMode: z.enum(["all", "selected"]) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Check the announcement title and content.");
  const targetIds = z.array(z.uuid()).safeParse(formData.getAll("targetIds"));
  if (!targetIds.success || (input.data.targetMode === "selected" && targetIds.data.length === 0)) throw new Error("Select at least one target institution, or choose all institutions.");
  if (input.data.targetMode === "selected") {
    const count = await prisma.platformInstitution.count({ where: { id: { in: targetIds.data }, archivedAt: null } });
    if (count !== new Set(targetIds.data).size) throw new Error("One or more selected institutions are unavailable.");
  }
  const publish = input.data.publish === "publish";
  const notice = await prisma.$transaction(async (tx) => {
    const publishedAt = publish ? new Date() : null;
    const created = await tx.platformNotification.create({ data: { title: input.data.title, body: input.data.body, status: publish ? "PUBLISHED" : "DRAFT", targetAll: input.data.targetMode === "all", publishedAt, createdById: actor.id } });
    if (input.data.targetMode === "selected") await tx.platformNotificationTarget.createMany({ data: targetIds.data.map((institutionId) => ({ notificationId: created.id, institutionId })) });
    await tx.platformAuditLog.create({ data: { userId: actor.id, action: publish ? "ANNOUNCEMENT_PUBLISHED" : "ANNOUNCEMENT_DRAFTED", entity: "PlatformNotification", entityId: created.id, result: "SUCCESS", metadata: { targetMode: input.data.targetMode, targetCount: input.data.targetMode === "all" ? null : targetIds.data.length } } });
    return created;
  });
  revalidatePath("/super-admin/notifications");
  if (!publish) return { published: false, summaries: [] as DeliverySummary[], deliveryError: false };
  try {
    const summaries = await deliverPlatformAnnouncement(notice.id, actorId);
    revalidatePath("/super-admin/notifications");
    return { published: true, summaries, deliveryError: false };
  } catch (error) {
    console.error("[SuperAdmin:Announcements] Published announcement delivery processing failed", { announcementId: notice.id, errorName: error instanceof Error ? error.name : "UnknownError" });
    return { published: true, summaries: [] as DeliverySummary[], deliveryError: true };
  }
}

export type AnnouncementActionState = { error: string | null; success: string | null };

export async function submitAnnouncement(_previous: AnnouncementActionState, formData: FormData): Promise<AnnouncementActionState> {
  try {
    const normalized = new FormData();
    for (const [key, value] of formData.entries()) if (key !== "publish" && key !== "publishStatus" && key !== "intent") normalized.append(key, value);
    const publish = formData.get("intent") ?? formData.get("publishStatus") ?? "draft";
    normalized.set("publish", publish === "publish" ? "publish" : "draft");
    const result = await createAnnouncement(normalized);
    if (!result.published) return { error: null, success: "Draft saved. No notifications were sent." };
    if (result.deliveryError) return { error: "The announcement is published, but delivery processing could not be completed. Check delivery history before retrying.", success: null };
    const inApp = result.summaries.reduce((total, item) => total + item.inAppRecipientCount, 0);
    const accepted = result.summaries.reduce((total, item) => total + item.emailAcceptedCount, 0);
    const failed = result.summaries.reduce((total, item) => total + item.emailFailedCount, 0);
    const skipped = result.summaries.filter((item) => item.status === "SKIPPED").length;
    if (inApp + accepted === 0) return { error: "The announcement was published, but no institution recipients received an in-app notice or provider-accepted email. Review delivery details for skipped or failed targets.", success: null };
    return { error: null, success: `Announcement published. ${inApp} in-app notifications are available; the email provider accepted ${accepted} email request(s) and ${failed} failed. ${skipped ? `${skipped} institution(s) were skipped; review delivery details.` : "Provider acceptance does not confirm inbox delivery."}` };
  } catch (error) {
    const isPrismaError = typeof error === "object" && error !== null && ("code" in error || error instanceof Prisma.PrismaClientKnownRequestError);
    const message = isPrismaError
      ? "The announcement could not be saved because the platform database is unavailable or rejected the request. Please retry or contact the administrator."
      : error instanceof Error ? error.message : "The announcement could not be saved. Please try again.";
    return { error: message, success: null };
  }
}

export async function editAnnouncement(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z.object({ id: z.uuid(), title: z.string().trim().min(3).max(160), body: z.string().trim().min(5).max(5000) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Check the announcement title and content.");
  await prisma.$transaction(async (tx) => {
    await tx.platformNotification.update({ where: { id: input.data.id }, data: { title: input.data.title, body: input.data.body } });
    await tx.platformAuditLog.create({ data: { userId: actor.id, action: "ANNOUNCEMENT_UPDATED", entity: "PlatformNotification", entityId: input.data.id, result: "SUCCESS" } });
  });
  await syncPlatformAnnouncementInAppContent(input.data.id);
  revalidatePath("/super-admin/notifications");
}

export type AnnouncementTransitionState = { success: boolean; message: string };

export async function transitionAnnouncement(_previous: AnnouncementTransitionState, formData: FormData): Promise<AnnouncementTransitionState> {
  try {
    const actor = await requireSuperAdmin();
    if (!actor.id) return { success: false, message: "Your Super Admin session is missing an account ID. Sign in again before updating this announcement." };
    const actorId = actor.id;
    const input = z.object({ id: z.uuid(), status: z.enum(["PUBLISHED", "DEACTIVATED"]) }).safeParse(Object.fromEntries(formData.entries()));
    if (!input.success) return { success: false, message: "Choose a valid announcement status." };
    await prisma.$transaction(async (tx) => {
      const notice = await tx.platformNotification.update({ where: { id: input.data.id }, data: { status: input.data.status, publishedAt: input.data.status === "PUBLISHED" ? new Date() : undefined } });
      await tx.platformAuditLog.create({ data: { userId: actor.id, action: input.data.status === "PUBLISHED" ? "ANNOUNCEMENT_PUBLISHED" : "ANNOUNCEMENT_DEACTIVATED", entity: "PlatformNotification", entityId: notice.id, result: "SUCCESS" } });
    });
    if (input.data.status === "PUBLISHED") {
      const summaries = await deliverPlatformAnnouncement(input.data.id, actorId);
      const accepted = summaries.reduce((total, item) => total + item.emailAcceptedCount, 0);
      const failed = summaries.reduce((total, item) => total + item.emailFailedCount, 0);
      const inApp = summaries.reduce((total, item) => total + item.inAppRecipientCount, 0);
      revalidatePath("/super-admin/notifications");
      return { success: inApp + accepted > 0 && failed === 0, message: `Announcement published. ${inApp} in-app notifications are available; the email provider accepted ${accepted} request(s) and ${failed} failed. Provider acceptance does not confirm inbox delivery.` };
    }
    revalidatePath("/super-admin/notifications");
    return { success: true, message: "Announcement deactivated. Its history and recipient read states were preserved." };
  } catch (error) {
    console.error("[SuperAdmin:Announcements] Status update failed", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return { success: false, message: error instanceof Error ? error.message : "The announcement status could not be updated." };
  }
}

export type AnnouncementRetryState = { success: boolean; message: string };

export async function retryAnnouncementEmail(_previous: AnnouncementRetryState, formData: FormData): Promise<AnnouncementRetryState> {
  try {
    const actor = await requireSuperAdmin();
    if (!actor.id) return { success: false, message: "Your Super Admin session is missing an account ID. Sign in again before retrying email." };
    const actorId = actor.id;
    const input = z.object({ announcementId: z.uuid(), institutionId: z.uuid() }).safeParse(Object.fromEntries(formData.entries()));
    if (!input.success) return { success: false, message: "The announcement or institution selection is invalid." };
    const announcement = await prisma.platformNotification.findUnique({ where: { id: input.data.announcementId }, select: { status: true } });
    if (!announcement || announcement.status !== "PUBLISHED") return { success: false, message: "Only a currently published announcement can retry email delivery." };
    const summaries = await deliverPlatformAnnouncement(input.data.announcementId, actorId, input.data.institutionId);
    const summary = summaries[0];
    revalidatePath("/super-admin/notifications");
    if (!summary) return { success: false, message: "No delivery record was found for that institution." };
    const retrySucceeded = summary.emailFailedCount === 0 && summary.emailEligibleCount > 0 && summary.emailAcceptedCount > 0;
    return { success: retrySucceeded, message: retrySucceeded ? `Retry finished for ${summary.institutionName}. Provider accepted ${summary.emailAcceptedCount} email request(s); no failed attempts remain.` : summary.emailFailedCount > 0 ? `Retry finished for ${summary.institutionName}. ${summary.emailFailedCount} email attempt(s) still failed.` : `No retryable email recipients were found for ${summary.institutionName}.` };
  } catch (error) {
    console.error("[SuperAdmin:Announcements] Email retry failed", { errorName: error instanceof Error ? error.name : "UnknownError" });
    return { success: false, message: error instanceof Error ? error.message : "Email retry could not be completed." };
  }
}

export async function issueInvoice(formData: FormData) {
  const actor = await requireSuperAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) throw new Error("Invalid invoice.");
  await prisma.$transaction(async (tx) => {
    const invoice = await tx.invoice.update({
      where: { id: id.data, status: "DRAFT" },
      data: { status: "ISSUED", issuedAt: new Date(), dueAt: new Date(Date.now() + 30 * 86400000) },
      select: { id: true, institutionId: true },
    });
    await tx.platformAuditLog.create({ data: { userId: actor.id, institutionId: invoice.institutionId, action: "INVOICE_ISSUED", entity: "Invoice", entityId: invoice.id, result: "SUCCESS" } });
  });
  revalidatePath("/super-admin/billing");
}

export async function previewInstitutionCleanupBatch() {
  await requireSuperAdmin();
  return previewApplicationOnlyInstitutionCleanup(prisma);
}

export async function deleteInstitution(formData: FormData) {
  const actor = await requireSuperAdmin();
  if (!actor.id) throw new Error("Permanent deletion requires an identified Super Admin.");
  const input = z.object({
    institutionId: z.uuid(),
    institutionName: z.string().min(1).max(200),
    reason: z.string().trim().min(20).max(2000),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Select an institution, type its exact name, and provide a reason of at least 20 characters.");
  assertInstitutionIsNotProtected(input.data.institutionId);
  let result: Awaited<ReturnType<typeof permanentlyDeleteInstitution>>;
  try {
    result = await permanentlyDeleteInstitution(prisma, {
      institutionId: input.data.institutionId,
      reason: input.data.reason,
      actingSuperAdminId: actor.id,
      confirmedInstitutionName: input.data.institutionName,
    });
  } catch (error) {
    console.error("[SuperAdmin:Deletion] Institution deletion rolled back", {
      institutionId: input.data.institutionId,
      actingSuperAdminId: actor.id,
      error: error instanceof Error ? error.message : String(error),
    });
    throw new Error(getInstitutionDeletionUserMessage(error), { cause: error });
  }
  revalidatePath("/super-admin/deletion");
  revalidatePath("/super-admin/institutions");
  revalidatePath("/subscriptions");
  revalidatePath("/super-admin/audit-logs");
  revalidatePath("/super-admin");
  return result;
}

export async function recoverInstitutionArchive(formData: FormData) {
  const actor = await requireSuperAdmin();
  if (!actor.id) throw new Error("Institution recovery requires an identified Super Admin.");
  const actorId = actor.id;
  const input = z.object({ id: z.uuid() }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Invalid institution recovery request.");
  await prisma.$transaction(async (tx) => {
    const request = await tx.institutionDeletionRequest.findUnique({ where: { id: input.data.id } });
    if (!request || request.status !== "ARCHIVED" || !request.retentionUntil || request.retentionUntil <= new Date()) {
      throw new Error("The archive is outside its recovery retention period.");
    }
    const applicationRegistryExists = await tx.institution.findUnique({ where: { id: request.institutionId }, select: { id: true } });
    if (!applicationRegistryExists) throw new Error("The matching application-registry institution was not found. Recovery is blocked.");
    const recovered = await tx.platformInstitution.updateMany({
      where: { id: request.institutionId, status: "ARCHIVED", archivedAt: { not: null } },
      data: { status: "PENDING", archivedAt: null },
    });
    if (recovered.count !== 1) throw new Error("The institution is no longer in a recoverable archived state.");
    const applicationRegistry = await tx.institution.updateMany({
      where: { id: request.institutionId, status: "ARCHIVED" },
      data: { status: "PENDING", isActive: true },
    });
    if (applicationRegistry.count !== 1) throw new Error("The application-registry institution changed during recovery. Recovery was rolled back.");
    const transitioned = await tx.institutionDeletionRequest.updateMany({
      where: { id: request.id, status: "ARCHIVED", retentionUntil: { gt: new Date() } },
      data: { status: "RECOVERED" },
    });
    if (transitioned.count !== 1) throw new Error("The archive recovery period has ended.");
    await tx.platformAuditLog.create({
      data: { userId: actorId, institutionId: request.institutionId, action: "INSTITUTION_ARCHIVE_RECOVERED", entity: "InstitutionDeletionRequest", entityId: request.id, result: "SUCCESS", metadata: { applicationRegistryRowsUpdated: applicationRegistry.count } },
    });
  }, { isolationLevel: "Serializable" });
  revalidatePath("/super-admin/deletion");
  revalidatePath("/super-admin/institutions");
  revalidatePath("/super-admin");
}

export async function requestSupportAccess(formData: FormData) {
  const actor = await requireSuperAdmin();
  if (!actor.id) throw new Error("Support access requests require an identified requester. Sign in with a provisioned Super Admin account.");
  const actorId = actor.id;
  const input = z.object({
    institutionId: z.uuid(),
    ticketId: z.union([z.uuid(), z.literal("")]).optional(),
    reason: z.string().trim().min(20).max(2000),
    requestedDurationMinutes: z.coerce.number().int().min(1).max(480),
    permission: z.enum(["READ_SUPPORT_CONTEXT", "WRITE_SUPPORT_CONTEXT", "BOTH"]),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Provide an institution, a detailed reason, a duration of 1-480 minutes and a permission scope.");
  if (!validateDurationMinutes(input.data.requestedDurationMinutes)) {
    throw new Error("Duration must be between 1 and 480 minutes.");
  }
  if (input.data.ticketId) {
    const ticket = await prisma.supportTicket.findUnique({ where: { id: input.data.ticketId }, select: { institutionId: true } });
    if (!ticket || ticket.institutionId !== input.data.institutionId) throw new Error("The support ticket must belong to the selected institution.");
  }
  const allowedActions =
    input.data.permission === "BOTH"
      ? [SUPPORT_READ, SUPPORT_WRITE]
      : [input.data.permission];
  // REQUESTED rows keep a non-null expiresAt placeholder (schema requires it); the
  // actual approval window starts at approval time using requestedDurationMinutes.
  const placeholderExpiry = new Date(Date.now() + input.data.requestedDurationMinutes * 60 * 1000);
  await prisma.$transaction(async (tx) => {
    const session = await tx.supportAccessSession.create({
      data: {
        institutionId: input.data.institutionId,
        ticketId: input.data.ticketId || null,
        requestedById: actorId,
        reason: input.data.reason,
        allowedActions,
        requestedDurationMinutes: input.data.requestedDurationMinutes,
        status: "REQUESTED",
        expiresAt: placeholderExpiry,
      },
    });
    await tx.platformAuditLog.create({ data: { userId: actor.id, institutionId: input.data.institutionId, action: "SUPPORT_ACCESS_REQUESTED", entity: "SupportAccessSession", entityId: session.id, result: "SUCCESS", metadata: { requestedDurationMinutes: input.data.requestedDurationMinutes, allowedActions } } });
  });
  revalidatePath("/super-admin/support-access");
}

export async function approveSupportAccess(formData: FormData) {
  const actor = await requireSuperAdmin();
  if (!actor.id) throw new Error("Support access approval requires a real Super Admin identity to enforce second-person review.");
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) throw new Error("Invalid support access request.");
  const session = await prisma.supportAccessSession.findUnique({
    where: { id: id.data },
    select: { id: true, requestedById: true, status: true, expiresAt: true, institutionId: true, requestedDurationMinutes: true, allowedActions: true, endedAt: true },
  });
  if (!session || session.status !== "REQUESTED" || session.requestedById === actor.id || session.endedAt) {
    throw new Error("This request is not eligible for approval. A different Super Admin must approve it.");
  }
  const approverId = actor.id;
  // Concurrency-safe: conditional update guarded on REQUESTED + not self + not ended.
  const now = new Date();
  const newExpiry = new Date(now.getTime() + session.requestedDurationMinutes * 60 * 1000);
  await prisma.$transaction(async (tx) => {
    const updated = await tx.supportAccessSession.updateMany({
      where: { id: id.data, status: "REQUESTED", requestedById: { not: approverId }, endedAt: null },
      data: { status: "APPROVED", approvedById: approverId, startsAt: now, expiresAt: newExpiry },
    });
    if (updated.count !== 1) throw new Error("This request was already processed or is no longer eligible for approval.");
    await tx.platformAuditLog.create({ data: { userId: actor.id, institutionId: session.institutionId, action: "SUPPORT_ACCESS_APPROVED", entity: "SupportAccessSession", entityId: session.id, result: "SUCCESS", metadata: { startsAt: now.toISOString(), expiresAt: newExpiry.toISOString(), allowedActions: session.allowedActions } } });
  });
  revalidatePath("/super-admin/support-access");
}

export async function closeSupportAccess(formData: FormData) {
  const actor = await requireSuperAdmin();
  if (!actor.id) throw new Error("Support access decisions require an identified Super Admin for audit attribution.");
  const input = z.object({ id: z.uuid(), decision: z.enum(["deny", "revoke"]) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Invalid support access action.");
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const current = await tx.supportAccessSession.findUnique({ where: { id: input.data.id }, select: { institutionId: true, status: true, expiresAt: true, endedAt: true } });
    const eligible = input.data.decision === "deny"
      ? current?.status === "REQUESTED"
      : current?.status === "APPROVED" || current?.status === "ACTIVE";
    if (!current || !eligible || current.endedAt) throw new Error("This support access request is no longer eligible for that action.");
    const updated = await tx.supportAccessSession.updateMany({
      where: input.data.decision === "deny"
        ? { id: input.data.id, status: "REQUESTED", endedAt: null }
        : { id: input.data.id, status: { in: ["APPROVED", "ACTIVE"] }, endedAt: null },
      data: { status: input.data.decision === "deny" ? "DENIED" : "REVOKED", endedAt: now },
    });
    if (updated.count !== 1) throw new Error("This support access request was already processed.");
    await tx.platformAuditLog.create({ data: { userId: actor.id, institutionId: current.institutionId, action: input.data.decision === "deny" ? "SUPPORT_ACCESS_DENIED" : "SUPPORT_ACCESS_REVOKED", entity: "SupportAccessSession", entityId: input.data.id, result: "SUCCESS" } });
  });
  revalidatePath("/super-admin/support-access");
}
