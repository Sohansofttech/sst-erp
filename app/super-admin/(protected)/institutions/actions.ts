"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/super-admin/prisma";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { provisionInstitutionAdmin, resendManagedInstitutionAdminInvitation, syncInstitutionToAppDb } from "@/lib/services/institution-provisioning.service";
import { createInitialInstitutionSubscription } from "@/lib/billing/initial-subscription";
import { assignInstitutionTrial } from "@/lib/services/subscription.service";
import { isTrialPlanCode } from "@/lib/billing/subscription-period";
import {
  createDivision,
  updateDivision,
  deleteDivision,
} from "@/lib/services/division.service";
import { DivisionType, DivisionStatus } from "@prisma/client";
import {
  describeInstitutionType,
  isPlanCompatible,
  schoolCategories,
  validateInstitutionDivisionCombination,
} from "@/lib/institution-type-config";
import {
  ensureAuthoritativeInstitutionDivision,
  resolveCategoryForDivision,
} from "@/lib/super-admin/institution-division";
import { invalidateAdminSettingsProfileCache } from "@/lib/cache/settings-cache";
import { getInstitutionPortalUrl } from "@/lib/super-admin/institution-portal";
import { getPortalAccessIssue, type PortalAccessIssue } from "@/lib/super-admin/portal-access-message";
import {
  signSuperAdminSupportToken,
  SUPPORT_ACCESS_COOKIE_NAME,
} from "@/lib/auth/jwt";
import { assertSupportAccess, SUPPORT_WRITE } from "@/lib/security/support-access";
import { availablePlanCodeFilter } from "@/lib/subscriptions/plan-availability";
import { isValidInstitutionContactPhone } from "@/lib/institution-phone";
import { runResendInstitutionInvitationAction, type ResendInstitutionInvitationState } from "@/lib/super-admin/resend-institution-invitation-action";

export type { ResendInstitutionInvitationState } from "@/lib/super-admin/resend-institution-invitation-action";

const institutionFields = z.object({
  name: z.string().trim().min(2).max(160),
  code: z.string().trim().max(40).optional(),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens for the slug.").max(80),
  type: z.enum(["SCHOOL", "COLLEGE", "ACADEMY", "OTHER"]),
  divisionType: z.string().trim().optional(),
  category: z.string().trim().max(160).optional(),
  email: z.union([z.email(), z.literal("")]).optional(),
  phone: z.string().trim().max(40).optional(),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  postalCode: z.string().trim().max(20).optional(),
  country: z.string().trim().min(2).max(80),
  website: z.union([z.url().refine((value) => value.startsWith("https://") || value.startsWith("http://")), z.literal("")]).optional(),
  adminName: z.string().trim().min(2).max(160).optional(),
  adminEmail: z.email().optional(),
  adminPassword: z.string().min(6).optional(),
  adminPhone: z.string().trim().max(40).optional(),
});

// Creating an institution also assigns its first subscription plan; creation
// requires a national 10-digit contact number. Editing keeps its existing rule.
const institutionInput = institutionFields.extend({
  phone: z.string().refine(isValidInstitutionContactPhone, "Enter exactly 10 digits for the institution phone, without spaces or a country code."),
  planId: z.uuid(),
});

export type InstitutionFormState = {
  error: string | null;
  success: string | null;
  institutionId?: string;
  institutionName?: string;
  institutionCode?: string | null;
  institutionSlug?: string;
  institutionType?: string;
  portalUrl?: string;
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function readInput(formData: FormData) {
  return institutionInput.safeParse(Object.fromEntries(formData.entries()));
}

function readEditInput(formData: FormData) {
  return institutionFields.safeParse(Object.fromEntries(formData.entries()));
}

function categoryError(type: string, category: string | undefined) {
  if (type === "SCHOOL" && category && !(schoolCategories as readonly string[]).includes(category)) {
    return "Choose School, Montessori, or School / Montessori as the school category.";
  }
  return null;
}

export async function createInstitution(_previous: InstitutionFormState, formData: FormData): Promise<InstitutionFormState> {
  const actor = await requireSuperAdmin();
  const parsed = readInput(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the institution details.", success: null };
  const data = parsed.data;
  const divisionValidation = validateInstitutionDivisionCombination(
    data.type,
    data.divisionType,
    data.category
  );
  if (!divisionValidation.valid) {
    return { error: divisionValidation.error || "Unsupported institution and educational division combination.", success: null };
  }
  const effectiveCategory = resolveCategoryForDivision(
    data.type,
    divisionValidation.divisionType,
    data.category
  );
  const invalidCategory = categoryError(data.type, effectiveCategory ?? undefined);
  if (invalidCategory) return { error: invalidCategory, success: null };
  if (!data.adminName || !data.adminEmail) {
    return { error: "Administrator name and email are required.", success: null };
  }

  const auditUserId = actor.id && UUID_REGEX.test(actor.id) ? actor.id : null;
  if (!actor.developmentMode && !auditUserId) {
    return { error: "A valid Super Admin UUID is required for platform audit attribution.", success: null };
  }

  // Ensure unique College Code is assigned (generate if empty)
  let collegeCode = data.code?.trim().toUpperCase();
  if (!collegeCode) {
    const slugPrefix = data.slug.replace(/[^a-zA-Z0-9]/g, "").slice(0, 4).toUpperCase() || "CC";
    const randNum = Math.floor(1000 + Math.random() * 9000);
    collegeCode = `CC-${slugPrefix}-${randNum}`;
  }

  let newSubscriptionStatus: string | null = null;
  let createdInstitutionId: string | undefined;
  let createdInstitutionName: string | undefined;
  let createdInstitutionCode: string | null = null;
  let createdInstitutionSlug: string | undefined;
  let createdInstitutionType: string | undefined;
  try {
    const created = await prisma.$transaction(
      async (tx) => {
        const institution = await tx.platformInstitution.create({
          data: {
            name: data.name,
            code: collegeCode,
            slug: data.slug,
            type: data.type,
            category: effectiveCategory,
            status: "ACTIVE",
            email: data.email || null,
            phone: data.phone || null,
            address: data.address || null,
            city: data.city || null,
            state: data.state || null,
            postalCode: data.postalCode || null,
            country: data.country,
            website: data.website || null,
          },
        });
        const selectedPlan = await tx.subscriptionPlan.findFirst({
          where: { id: data.planId, isActive: true, archivedAt: null, ...availablePlanCodeFilter() },
          select: { id: true, code: true, institutionTypes: true },
        });
        if (!selectedPlan) throw new Error("Select an active subscription plan.");
        if (!isPlanCompatible(selectedPlan.institutionTypes, data.type)) {
          throw new Error(`The selected subscription plan is not available for ${describeInstitutionType(data.type)} institutions.`);
        }

        let subscriptionAssignment: { planId: string; status: string };
        if (isTrialPlanCode(selectedPlan.code)) {
          const trialAssignment = await assignInstitutionTrial(tx, {
            institutionId: institution.id,
            createdById: auditUserId,
            startsAt: institution.createdAt,
          });
          subscriptionAssignment = {
            planId: trialAssignment.subscription.planId,
            status: trialAssignment.subscription.status,
          };
        } else {
          subscriptionAssignment = await createInitialInstitutionSubscription(tx, {
            institutionId: institution.id,
            planId: selectedPlan.id,
            actorId: auditUserId,
          });
        }

        // Automatically designate newly created institution as the primary active institution in backend
        await tx.platformSetting.upsert({
          where: { key: "primary_institution_id" },
          create: {
            key: "primary_institution_id",
            value: institution.id,
            description: "Default active institution ID for public portal",
            updatedById: auditUserId,
          },
          update: {
            value: institution.id,
            description: "Default active institution ID for public portal",
            updatedById: auditUserId,
          },
        });
        await tx.platformSetting.upsert({
          where: { key: "primary_institution_name" },
          create: {
            key: "primary_institution_name",
            value: institution.name,
            description: "Default active institution name for public portal",
            updatedById: auditUserId,
          },
          update: {
            value: institution.name,
            description: "Default active institution name for public portal",
            updatedById: auditUserId,
          },
        });

        // Preserved transactional audit logging - failure here rolls back the transaction
        if (auditUserId) {
          await tx.platformAuditLog.create({
            data: {
              userId: auditUserId,
              institutionId: institution.id,
              action: "INSTITUTION_CREATED",
              entity: "Institution",
              entityId: institution.id,
              result: "SUCCESS",
              metadata: {
                slug: institution.slug,
                code: collegeCode,
                type: institution.type,
                divisionType: divisionValidation.divisionType,
                planId: subscriptionAssignment.planId,
                subscriptionStatus: subscriptionAssignment.status,
              },
            },
          });
        }
        return {
          institutionId: institution.id,
          institutionName: institution.name,
          institutionCode: institution.code,
          institutionSlug: institution.slug,
          institutionType: institution.type,
          status: subscriptionAssignment.status,
        };
      },
      { maxWait: 15000, timeout: 20000 }
    );
    newSubscriptionStatus = created.status;
    createdInstitutionId = created.institutionId;
    createdInstitutionName = created.institutionName;
    createdInstitutionCode = created.institutionCode;
    createdInstitutionSlug = created.institutionSlug;
    createdInstitutionType = created.institutionType;
    revalidatePath("/super-admin");
    revalidatePath("/super-admin/institutions");
    revalidatePath("/subscriptions");
    revalidatePath("/subscriptions/institutions");

    if (created.institutionId) {
      await syncInstitutionToAppDb(created.institutionId);
      await ensureAuthoritativeInstitutionDivision({
        institutionId: created.institutionId,
        institutionName: created.institutionName || data.name,
        institutionSlug: created.institutionSlug || data.slug,
        institutionType: data.type,
        divisionType: divisionValidation.divisionType,
        category: effectiveCategory,
      });

      const adminName = data.adminName || formData.get("adminName")?.toString().trim() || `${data.name} Administrator`;
      const adminEmail = data.adminEmail || formData.get("adminEmail")?.toString().trim() || data.email || undefined;
      const adminPhone = data.adminPhone;
      const provisionResult = await provisionInstitutionAdmin({
        institutionId: created.institutionId,
        adminName,
        adminEmail,
        adminPassword: data.adminPassword || undefined,
        adminPhone,
        actorUserId: auditUserId ?? undefined,
      });

      if (!provisionResult.success) {
        console.error("[SuperAdmin:createInstitution] Administrator provisioning failed:", provisionResult.error);
        return {
          error: `Institution and subscription saved, but provisioning is incomplete: ${provisionResult.error || "Unknown error"}. Open the institution to retry; do not create it again.`,
          success: null,
          institutionId: created.institutionId,
        };
      }
    }
  } catch (error) {
    console.error("[SuperAdmin:createInstitution] Error creating institution:", error);
    if (createdInstitutionId) {
      return { error: "Institution and subscription saved, but provisioning is incomplete. Open the institution to retry; do not create it again.", success: null, institutionId: createdInstitutionId };
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return { error: "That institution code or slug is already in use. Find the existing institution in the list and retry provisioning there if needed.", success: null };
    }
    const message = error instanceof Error ? error.message : "The institution could not be saved. Check database connection and try again.";
    return { error: `${message} If the result is uncertain, check the institution list before trying again.`, success: null };
  }
  try {
    revalidatePath("/super-admin");
    revalidatePath("/super-admin/institutions");
    revalidatePath("/subscriptions");
    revalidatePath("/subscriptions/institutions");
    revalidatePath("/login");
    revalidatePath("/");
  } catch {}
  const planNotice =
    newSubscriptionStatus === "TRIALING"
      ? "The 14-day Trial plan is active."
      : newSubscriptionStatus === "ACTIVE"
        ? "The selected plan is active."
        : "The selected paid plan remains pending verified payment.";
  const portalUrl = getInstitutionPortalUrl({
    id: createdInstitutionId || "",
    name: createdInstitutionName || data.name,
    code: createdInstitutionCode,
    slug: createdInstitutionSlug || data.slug,
    type: createdInstitutionType || data.type,
  });
  return {
    error: null,
    success: `Institution created successfully. Administrator account created and invitation accepted by the email provider. ${planNotice}`,
    institutionId: createdInstitutionId,
    institutionName: createdInstitutionName || data.name,
    institutionCode: createdInstitutionCode,
    institutionSlug: createdInstitutionSlug || data.slug,
    institutionType: createdInstitutionType || data.type,
    portalUrl,
  };
}

export async function openInstitutionSupportPortal(formData: FormData): Promise<void> {
  const rawId = formData.get("institutionId");
  const id = z.uuid().safeParse(rawId);
  let issue: PortalAccessIssue | null = null;
  let issueInstitutionId: string | null = id.success ? id.data : null;

  try {
    const actor = await requireSuperAdmin();
    if (!actor.id || !id.success) {
      issue = id.success ? "failed" : "not_found";
    } else {
      const institution = await prisma.platformInstitution.findUnique({
        where: { id: id.data },
        select: { id: true, name: true, status: true, archivedAt: true },
      });
      issue = getPortalAccessIssue(institution);

      if (!issue && institution) {
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
        // Session and audit record are written atomically; failure aborts before any cookie is set.
        const supportSession = await prisma.$transaction(async (tx) => {
          const created = await tx.supportAccessSession.create({
            data: {
              institutionId: institution.id,
              requestedById: actor.id!,
              reason: "Super Admin explicitly opened institution portal support access",
              allowedActions: ["READ_SUPPORT_CONTEXT", "OPEN_INSTITUTION_LOGIN"],
              status: "ACTIVE",
              startsAt: new Date(),
              expiresAt,
            },
          });
          await tx.platformAuditLog.create({
            data: {
              userId: actor.id!,
              institutionId: institution.id,
              action: "SUPER_ADMIN_INSTITUTION_PORTAL_OPENED",
              entity: "SupportAccessSession",
              entityId: created.id,
              result: "SUCCESS",
              metadata: { institutionName: institution.name, expiresAt: expiresAt.toISOString() },
            },
          });
          return created;
        });

        const token = await signSuperAdminSupportToken({
          superAdminId: actor.id,
          institutionId: institution.id,
          supportSessionId: supportSession.id,
          expiresAt: expiresAt.getTime(),
        });
        (await cookies()).set(SUPPORT_ACCESS_COOKIE_NAME, token, {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          path: "/",
          expires: expiresAt,
        });
      }
    }
  } catch (error) {
    console.error("[SupportAccess] Could not open institution portal:", error);
    issue = "failed";
  }

  if (issue) {
    const query = new URLSearchParams({ portalIssue: issue });
    if (issueInstitutionId) query.set("portalInstitution", issueInstitutionId);
    redirect(`/super-admin/institutions?${query.toString()}`);
  }
  redirect("/admin");
}

export async function provisionAdminForInstitution(_previous: InstitutionFormState, formData: FormData): Promise<InstitutionFormState> {
  const actor = await requireSuperAdmin();
  const id = z.uuid().safeParse(formData.get("institutionId"));
  if (!id.success) return { error: "Invalid institution ID.", success: null };

  const auditUserId = actor.id && UUID_REGEX.test(actor.id) ? actor.id : null;
  if (!actor.developmentMode && !auditUserId) {
    return { error: "A valid Super Admin UUID is required for platform audit attribution.", success: null };
  }
  await assertSupportAccess({ actorId: actor.id, institutionId: id.data, requiredAction: SUPPORT_WRITE, developmentMode: actor.developmentMode });
  const adminName = formData.get("adminName")?.toString().trim() || undefined;
  const adminEmail = formData.get("adminEmail")?.toString().trim() || undefined;
  const adminPhone = formData.get("adminPhone")?.toString().trim() || undefined;
  const adminPassword = formData.get("adminPassword")?.toString().trim() || undefined;
  if (!adminEmail || !z.email().safeParse(adminEmail).success) return { error: "A valid administrator email is required.", success: null };
  if (adminPassword && adminPassword.length < 6) return { error: "The initial password must contain at least 6 characters.", success: null };

  const result = await provisionInstitutionAdmin({
    institutionId: id.data,
    adminName,
    adminEmail,
    adminPassword,
    adminPhone,
    actorUserId: auditUserId ?? undefined,
    resend: true,
  });

  revalidatePath("/super-admin");
  revalidatePath("/super-admin/institutions");
  revalidatePath(`/super-admin/institutions/${id.data}`);
  if (!result.success) return { error: result.error || "Failed to provision administrator.", success: null };
  return { error: null, success: "Administrator account ready and invitation accepted by the email provider." };
}

export async function revokeInstitutionInvitation(formData: FormData) {
  const actor = await requireSuperAdmin();
  const id = z.uuid().safeParse(formData.get("institutionId"));
  if (!id.success) throw new Error("Invalid institution ID.");
  await assertSupportAccess({ actorId: actor.id, institutionId: id.data, requiredAction: SUPPORT_WRITE, developmentMode: actor.developmentMode });
  await prisma.$transaction(async (tx) => {
    await tx.institutionAdminInvitation.updateMany({
      where: { institutionId: id.data, status: { in: ["PENDING", "SENT", "FAILED"] } },
      data: { status: "REVOKED", revokedAt: new Date(), failedReason: "Revoked by Super Admin." },
    });
    await tx.platformInstitution.update({
      where: { id: id.data },
      data: { provisioningStatus: "FAILED" },
    });
    if (actor.id) {
      await tx.platformAuditLog.create({
        data: {
          userId: actor.id,
          institutionId: id.data,
          action: "INVITATION_REVOKED",
          entity: "InstitutionAdminInvitation",
          entityId: id.data,
          result: "SUCCESS",
        },
      });
    }
  });
  revalidatePath(`/super-admin/institutions/${id.data}`);
}

export async function resendInstitutionInvitationAction(
  _previous: ResendInstitutionInvitationState,
  formData: FormData,
): Promise<ResendInstitutionInvitationState> {
  return runResendInstitutionInvitationAction(formData, {
    requireSuperAdmin,
    resend: resendManagedInstitutionAdminInvitation,
    revalidatePath,
  });
}

export async function editInstitution(_previous: InstitutionFormState, formData: FormData): Promise<InstitutionFormState> {
  const actor = await requireSuperAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  const parsed = readEditInput(formData);
  if (!id.success) return { error: "Invalid institution.", success: null };
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the institution details.", success: null };
  const invalidCategory = categoryError(parsed.data.type, parsed.data.category);
  if (invalidCategory) return { error: invalidCategory, success: null };

  const divisionValidation = validateInstitutionDivisionCombination(
    parsed.data.type,
    parsed.data.divisionType,
    parsed.data.category
  );
  if (!divisionValidation.valid) {
    return {
      error: divisionValidation.error || "Unsupported institution and educational division combination.",
      success: null,
    };
  }
  const effectiveCategory = resolveCategoryForDivision(
    parsed.data.type,
    divisionValidation.divisionType,
    parsed.data.category
  );

  const auditUserId = actor.id && UUID_REGEX.test(actor.id) ? actor.id : null;
  if (!actor.developmentMode && !auditUserId) {
    return { error: "A valid Super Admin UUID is required for platform audit attribution.", success: null };
  }

  try {
    await prisma.$transaction(async (tx) => {
      // A type change must not leave the institution on a plan that is not available for its new type.
      const open = await tx.institutionSubscription.findMany({
        where: {
          institutionId: id.data,
          status: { in: ["ACTIVE", "TRIALING", "PAST_DUE", "SUSPENDED"] },
          OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }],
        },
        select: { plan: { select: { name: true, institutionTypes: true } } },
      });
      const incompatible = open.find((subscription) => !isPlanCompatible(subscription.plan.institutionTypes, parsed.data.type));
      if (incompatible) {
        throw new Error(`The current plan "${incompatible.plan.name}" is not available for ${describeInstitutionType(parsed.data.type)} institutions. Cancel it or move the institution to a plan that supports both types before changing the type.`);
      }
      await tx.platformInstitution.update({ where: { id: id.data, archivedAt: null }, data: {
        name: parsed.data.name, code: parsed.data.code || null, slug: parsed.data.slug,
        type: parsed.data.type, email: parsed.data.email || null, phone: parsed.data.phone || null,
        category: effectiveCategory,
        address: parsed.data.address || null, city: parsed.data.city || null, state: parsed.data.state || null,
        postalCode: parsed.data.postalCode || null, country: parsed.data.country, website: parsed.data.website || null,
      } });
      try {
        await tx.institution.updateMany({
          where: { OR: [{ id: id.data }, { slug: parsed.data.slug }] },
          data: { name: parsed.data.name, slug: parsed.data.slug, type: parsed.data.type, category: effectiveCategory },
        });
      } catch {}

      // Keep platform setting name in sync if this institution is the primary active institution
      try {
        const currentPrimary = await tx.platformSetting.findUnique({
          where: { key: "primary_institution_id" },
        });
        if (currentPrimary?.value === id.data) {
          await tx.platformSetting.upsert({
            where: { key: "primary_institution_name" },
            create: {
              key: "primary_institution_name",
              value: parsed.data.name,
              description: "Default active institution name for public portal",
              updatedById: auditUserId,
            },
            update: {
              value: parsed.data.name,
              description: "Default active institution name for public portal",
              updatedById: auditUserId,
            },
          });
        }
      } catch {}
      await tx.platformAuditLog.create({ data: { userId: auditUserId, institutionId: id.data, action: "INSTITUTION_UPDATED", entity: "Institution", entityId: id.data, result: "SUCCESS" } });
    });
  } catch (error) {
    console.error("[SuperAdmin:editInstitution] Error updating institution:", error);
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return { error: "That institution code or slug is already in use.", success: null };
    const message = error instanceof Error ? error.message : "The institution could not be updated. Check the database and try again.";
    return { error: message, success: null };
  }
  // Keep the tenant (institutions) and authoritative educational division in step immediately.
  await syncInstitutionToAppDb(id.data);
  await ensureAuthoritativeInstitutionDivision({
    institutionId: id.data,
    institutionName: parsed.data.name,
    institutionSlug: parsed.data.slug,
    institutionType: parsed.data.type,
    divisionType: divisionValidation.divisionType,
    category: effectiveCategory,
  });
  invalidateAdminSettingsProfileCache(id.data);
  revalidatePath("/super-admin");
  revalidatePath("/super-admin/institutions");
  revalidatePath(`/super-admin/institutions/${id.data}`);
  revalidatePath("/admin", "layout");
  revalidatePath("/login");
  revalidatePath("/");
  revalidatePath("/subscriptions", "layout");
  return { error: null, success: "Institution details updated." };
}

export async function setPrimaryInstitution(formData: FormData) {
  const actor = await requireSuperAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) throw new Error("Invalid institution ID.");

  const auditUserId = actor.id && UUID_REGEX.test(actor.id) ? actor.id : null;
  const institution = await prisma.platformInstitution.findUnique({
    where: { id: id.data },
    select: { id: true, name: true, code: true, slug: true, status: true, archivedAt: true },
  });
  if (!institution || institution.archivedAt) throw new Error("Institution not found or archived.");

  await prisma.$transaction(async (tx) => {
    await tx.platformSetting.upsert({
      where: { key: "primary_institution_id" },
      create: {
        key: "primary_institution_id",
        value: institution.id,
        description: "Default active institution ID for public portal",
        updatedById: auditUserId,
      },
      update: {
        value: institution.id,
        description: "Default active institution ID for public portal",
        updatedById: auditUserId,
      },
    });
    await tx.platformSetting.upsert({
      where: { key: "primary_institution_name" },
      create: {
        key: "primary_institution_name",
        value: institution.name,
        description: "Default active institution name for public portal",
        updatedById: auditUserId,
      },
      update: {
        value: institution.name,
        description: "Default active institution name for public portal",
        updatedById: auditUserId,
      },
    });
    if (auditUserId) {
      await tx.platformAuditLog.create({
        data: {
          userId: auditUserId,
          institutionId: institution.id,
          action: "PRIMARY_INSTITUTION_SET",
          entity: "Institution",
          entityId: institution.id,
          result: "SUCCESS",
          metadata: { name: institution.name, code: institution.code },
        },
      });
    }
  });

  revalidatePath("/super-admin");
  revalidatePath("/super-admin/institutions");
  revalidatePath(`/super-admin/institutions/${institution.id}`);
  revalidatePath("/login");
  revalidatePath("/");
}

export async function updateInstitutionStatus(formData: FormData) {
  const actor = await requireSuperAdmin();
  const parsed = z.object({ id: z.uuid(), status: z.enum(["ACTIVE", "SUSPENDED"]) }).safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) throw new Error("Invalid institution status request.");
  const institution = await prisma.platformInstitution.findUnique({ where: { id: parsed.data.id }, select: { id: true, status: true, archivedAt: true } });
  if (!institution || institution.archivedAt) throw new Error("Institution not found or archived.");

  const auditUserId = actor.id && UUID_REGEX.test(actor.id) ? actor.id : null;
  await prisma.$transaction(async (tx) => {
    await tx.platformInstitution.update({ where: { id: institution.id }, data: { status: parsed.data.status } });
    await tx.platformAuditLog.create({ data: { userId: auditUserId, institutionId: institution.id, action: parsed.data.status === "ACTIVE" ? "INSTITUTION_ACTIVATED" : "INSTITUTION_SUSPENDED", entity: "Institution", entityId: institution.id, result: "SUCCESS", metadata: { previousStatus: institution.status, status: parsed.data.status } } });
  });
  revalidatePath("/super-admin");
  revalidatePath("/super-admin/institutions");
  revalidatePath(`/super-admin/institutions/${institution.id}`);
}

export async function archiveInstitution(formData: FormData) {
  const actor = await requireSuperAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) throw new Error("Invalid institution request.");
  const institution = await prisma.platformInstitution.findUnique({ where: { id: id.data }, select: { id: true, status: true, archivedAt: true } });
  if (!institution || institution.archivedAt) throw new Error("Institution not found or already archived.");

  const auditUserId = actor.id && UUID_REGEX.test(actor.id) ? actor.id : null;
  await prisma.$transaction(async (tx) => {
    await tx.platformInstitution.update({ where: { id: institution.id }, data: { status: "ARCHIVED", archivedAt: new Date() } });
    await tx.platformAuditLog.create({ data: { userId: auditUserId, institutionId: institution.id, action: "INSTITUTION_ARCHIVED", entity: "Institution", entityId: institution.id, result: "SUCCESS", metadata: { previousStatus: institution.status } } });
  });
  revalidatePath("/super-admin");
  revalidatePath("/super-admin/institutions");
}

export async function setInstitutionFeatureOverride(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z.object({ institutionId: z.uuid(), featureId: z.uuid(), enabled: z.enum(["true", "false"]), reason: z.string().trim().min(5).max(500), expiresAt: z.string().optional() }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) throw new Error("Provide a valid feature override and a reason.");
  const expiresAt = input.data.expiresAt ? new Date(`${input.data.expiresAt}T00:00:00.000Z`) : null;
  if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date())) throw new Error("Override expiry must be a future date.");
  await assertSupportAccess({ actorId: actor.id, institutionId: input.data.institutionId, requiredAction: SUPPORT_WRITE, developmentMode: actor.developmentMode });

  const auditUserId = actor.id && UUID_REGEX.test(actor.id) ? actor.id : null;
  await prisma.$transaction(async (tx) => {
    await tx.institutionFeatureOverride.upsert({ where: { institutionId_featureId: { institutionId: input.data.institutionId, featureId: input.data.featureId } }, create: { institutionId: input.data.institutionId, featureId: input.data.featureId, enabled: input.data.enabled === "true", reason: input.data.reason, expiresAt }, update: { enabled: input.data.enabled === "true", reason: input.data.reason, expiresAt } });
    await tx.platformAuditLog.create({ data: { userId: auditUserId, institutionId: input.data.institutionId, action: "INSTITUTION_FEATURE_OVERRIDE_CHANGED", entity: "InstitutionFeatureOverride", entityId: input.data.featureId, result: "SUCCESS", metadata: { enabled: input.data.enabled === "true", expiresAt: expiresAt?.toISOString() ?? null, reason: input.data.reason } } });
  });
  revalidatePath(`/super-admin/institutions/${input.data.institutionId}`);
  revalidatePath("/super-admin/modules");
}

export async function createInstitutionDivision(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z
    .object({
      institutionId: z.uuid(),
      name: z.string().trim().min(2).max(160),
      code: z.string().trim().max(40).optional(),
      slug: z.string().trim().toLowerCase().max(80).optional(),
      type: z.nativeEnum(DivisionType),
      description: z.string().trim().max(500).optional(),
      logoUrl: z.union([z.url(), z.literal("")]).optional(),
      brandColor: z.string().trim().max(20).optional(),
      isDefault: z.enum(["true", "false"]).optional(),
    })
    .safeParse(Object.fromEntries(formData.entries()));

  if (!input.success) {
    throw new Error(input.error.issues[0]?.message || "Invalid division data.");
  }

  const { institutionId, name, code, slug, type, description, logoUrl, brandColor, isDefault } = input.data;
  const auditUserId = actor.id && UUID_REGEX.test(actor.id) ? actor.id : null;
  await assertSupportAccess({ actorId: actor.id, institutionId, requiredAction: SUPPORT_WRITE, developmentMode: actor.developmentMode });

  const parentInstitution = await prisma.platformInstitution.findUnique({
    where: { id: institutionId },
    select: { id: true, type: true, category: true },
  });
  if (!parentInstitution) {
    throw new Error("Institution not found.");
  }
  const divisionCheck = validateInstitutionDivisionCombination(
    parentInstitution.type,
    type,
    parentInstitution.category
  );
  if (!divisionCheck.valid) {
    throw new Error(divisionCheck.error || "Unsupported institution and educational division combination.");
  }

  const division = await createDivision(institutionId, {
    name,
    code: code || undefined,
    slug: slug || undefined,
    type,
    description: description || null,
    logoUrl: logoUrl || null,
    academicSettings: brandColor ? { brandColor } : undefined,
    isDefault: isDefault === "true",
  });

  if (auditUserId) {
    await prisma.platformAuditLog.create({
      data: {
        userId: auditUserId,
        institutionId,
        action: "INSTITUTION_DIVISION_CREATED",
        entity: "InstitutionDivision",
        entityId: division.id,
        result: "SUCCESS",
        metadata: { name: division.name, code: division.code, type: division.type },
      },
    });
  }

  revalidatePath(`/super-admin/institutions/${institutionId}`);
}

export async function updateInstitutionDivisionStatus(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z
    .object({
      institutionId: z.uuid(),
      divisionId: z.uuid(),
      status: z.nativeEnum(DivisionStatus),
    })
    .safeParse(Object.fromEntries(formData.entries()));

  if (!input.success) {
    throw new Error("Invalid division status update request.");
  }

  const { institutionId, divisionId, status } = input.data;
  const auditUserId = actor.id && UUID_REGEX.test(actor.id) ? actor.id : null;
  await assertSupportAccess({ actorId: actor.id, institutionId, requiredAction: SUPPORT_WRITE, developmentMode: actor.developmentMode });

  const updated = await updateDivision(institutionId, divisionId, { status });

  if (auditUserId) {
    await prisma.platformAuditLog.create({
      data: {
        userId: auditUserId,
        institutionId,
        action: "INSTITUTION_DIVISION_STATUS_CHANGED",
        entity: "InstitutionDivision",
        entityId: divisionId,
        result: "SUCCESS",
        metadata: { status: updated.status, name: updated.name },
      },
    });
  }

  revalidatePath(`/super-admin/institutions/${institutionId}`);
}

export async function setDefaultInstitutionDivision(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z
    .object({
      institutionId: z.uuid(),
      divisionId: z.uuid(),
    })
    .safeParse(Object.fromEntries(formData.entries()));

  if (!input.success) {
    throw new Error("Invalid default division request.");
  }

  const { institutionId, divisionId } = input.data;
  const auditUserId = actor.id && UUID_REGEX.test(actor.id) ? actor.id : null;
  await assertSupportAccess({ actorId: actor.id, institutionId, requiredAction: SUPPORT_WRITE, developmentMode: actor.developmentMode });

  const updated = await updateDivision(institutionId, divisionId, { isDefault: true });

  if (auditUserId) {
    await prisma.platformAuditLog.create({
      data: {
        userId: auditUserId,
        institutionId,
        action: "INSTITUTION_DEFAULT_DIVISION_SET",
        entity: "InstitutionDivision",
        entityId: divisionId,
        result: "SUCCESS",
        metadata: { name: updated.name, code: updated.code },
      },
    });
  }

  revalidatePath(`/super-admin/institutions/${institutionId}`);
}

export async function archiveInstitutionDivision(formData: FormData) {
  const actor = await requireSuperAdmin();
  const input = z
    .object({
      institutionId: z.uuid(),
      divisionId: z.uuid(),
    })
    .safeParse(Object.fromEntries(formData.entries()));

  if (!input.success) {
    throw new Error("Invalid division archive request.");
  }

  const { institutionId, divisionId } = input.data;
  const auditUserId = actor.id && UUID_REGEX.test(actor.id) ? actor.id : null;
  await assertSupportAccess({ actorId: actor.id, institutionId, requiredAction: SUPPORT_WRITE, developmentMode: actor.developmentMode });

  const result = await deleteDivision(institutionId, divisionId, { forceArchive: true });

  if (auditUserId) {
    await prisma.platformAuditLog.create({
      data: {
        userId: auditUserId,
        institutionId,
        action: "INSTITUTION_DIVISION_ARCHIVED",
        entity: "InstitutionDivision",
        entityId: divisionId,
        result: "SUCCESS",
        metadata: { resultAction: result.action },
      },
    });
  }

  revalidatePath(`/super-admin/institutions/${institutionId}`);
}
