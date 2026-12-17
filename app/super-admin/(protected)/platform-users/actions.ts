"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { hashPassword } from "@/lib/auth/password-security";
import { signPasswordSetupToken } from "@/lib/auth/jwt";
import {
  getAppBaseUrl,
  sendPlatformAdminInvitation,
  sendPlatformAdminRoleAssignmentNotification,
} from "@/lib/services/email.service";
import { prisma } from "@/lib/super-admin/prisma";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";
import { classifyExistingPlatformAccount, normalizePlatformAdminEmail, type ExistingPlatformAccount } from "@/lib/super-admin/platform-admin-invitations";

export type AddPlatformAdminState = {
  success: boolean;
  message: string;
  existingAccount?: ExistingPlatformAccount;
};

export type AssignPlatformAdminState = { success: boolean; message: string; notificationSent?: boolean };

const inviteSchema = z.object({
  fullName: z.string().trim().min(2, "Enter a full name.").max(160, "Name must be 160 characters or fewer."),
  email: z.string().trim().email("Enter a valid email address.").max(254).transform(normalizePlatformAdminEmail),
  platformRole: z.literal("SUPER_ADMIN"),
  status: z.enum(["ACTIVE", "INACTIVE", "LOCKED"]),
});

const authIdentitySchema = z.object({ id: z.uuid(), email: z.string().email() });

function createSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function invitationFailureMessage(code?: string, providerError?: string) {
  if (code === "SENDER_NOT_CONFIGURED" || code === "PROVIDER_NOT_CONFIGURED") {
    return "Email configuration missing. Configure RESEND_API_KEY or SMTP_HOST and EMAIL_FROM (or INSTITUTION_INVITATION_FROM_EMAIL).";
  }
  if (code === "SENDER_DOMAIN_NOT_VERIFIED") {
    return "Sender domain is not verified. Verify the sender domain and address with the configured email provider.";
  }
  if (code === "PROVIDER_CREDENTIALS_REJECTED") {
    return "Email provider rejected the request. Check the configured provider credentials.";
  }
  if (code === "PROVIDER_REQUEST_REJECTED") {
    return "Email provider rejected the request. Check sender-domain verification and provider permissions.";
  }
  if (providerError && !/(api.?key|secret|token|password|authorization|bearer)/i.test(providerError)) {
    return `Email delivery request failed: ${providerError}`;
  }
  return "Email delivery request failed. Check the server email diagnostics and provider status before retrying.";
}

function isAllowedInvitationUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return true;
    return process.env.NODE_ENV !== "production" && url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

async function findAuthUserByEmail(admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>, email: string) {
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const match = data.users.find((user) => normalizePlatformAdminEmail(user.email ?? "") === email);
    if (match) return match;
    if (data.nextPage == null) return null;
    page = data.nextPage;
  }
}

async function findExistingAccount(email: string): Promise<ExistingPlatformAccount | null> {
  const [platformUsers, applicationUsers, invitation] = await Promise.all([
    prisma.platformUser.findMany({
      where: { email: { equals: email, mode: "insensitive" } },
      select: {
        id: true, name: true, email: true, platformRole: true, status: true, emailVerifiedAt: true,
        memberships: { where: { status: "ACTIVE" }, select: { id: true }, take: 1 },
      },
      take: 2,
    }),
    prisma.user.findMany({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true, name: true, email: true, role: true, platformRole: true, status: true, isActive: true },
      take: 3,
    }),
    prisma.institutionAdminInvitation.findFirst({
      where: { email: { equals: email, mode: "insensitive" }, status: "PENDING" },
      orderBy: { createdAt: "desc" },
      select: { email: true, expiresAt: true, institution: { select: { name: true } }, platformUser: { select: { name: true } } },
    }),
  ]);

  if (platformUsers.length > 1 || applicationUsers.length > 1) {
    return {
      kind: "AUTH_ACCOUNT", id: null, name: "Multiple matching records", email,
      role: "Conflicting account mappings", status: "Review required", canAssignPlatformRole: false,
      message: "Multiple ERP records use this email. No invitation or role change was made; ask a Super Admin to reconcile the identity first.",
    };
  }

  const platformUser = platformUsers[0];
  const applicationUser = applicationUsers[0];
  const priorPlatformInvite = platformUser
    ? await prisma.platformAuditLog.findFirst({
      where: { action: { in: ["PLATFORM_ADMIN_INVITED", "PLATFORM_ADMIN_INVITATION_PENDING"] }, entity: "User", entityId: platformUser.id },
        select: { id: true },
      })
    : null;

  return classifyExistingPlatformAccount({
    platformUser: platformUser ? {
      id: platformUser.id,
      name: platformUser.name,
      email: platformUser.email,
      platformRole: platformUser.platformRole,
      status: platformUser.status,
      hasPendingInvite: Boolean(priorPlatformInvite && !platformUser.emailVerifiedAt),
      hasInstitutionMembership: platformUser.memberships.length > 0,
    } : null,
    applicationUser: applicationUser ? {
      ...applicationUser,
      name: applicationUser.name ?? null,
      email: applicationUser.email ?? null,
      role: applicationUser.role ?? null,
      platformRole: applicationUser.platformRole ?? null,
      status: applicationUser.status ?? null,
    } : null,
    institutionInvitation: invitation ? {
      name: invitation.platformUser.name,
      email: invitation.email,
      role: "Institution administrator",
      status: invitation.expiresAt > new Date() ? "Pending invitation" : "Invitation expired",
    } : null,
    authUser: null,
  });
}

async function classifyAuthProviderAccount(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  email: string,
): Promise<ExistingPlatformAccount | null> {
  const authUser = await findAuthUserByEmail(admin, email);
  if (!authUser) return null;
  const nameValue = authUser.user_metadata.full_name ?? authUser.user_metadata.name;
  return classifyExistingPlatformAccount({
    platformUser: null,
    applicationUser: null,
    institutionInvitation: null,
    authUser: {
      id: authUser.id,
      name: typeof nameValue === "string" ? nameValue : "Authentication account",
      email: authUser.email ?? email,
      status: authUser.invited_at && !authUser.email_confirmed_at ? "Pending invitation" : authUser.email_confirmed_at ? "Email verified" : "Authentication account exists",
    },
  });
}

function toAddAdminFormData(formData: FormData) {
  return {
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    platformRole: formData.get("platformRole"),
    status: formData.get("status"),
  };
}

export async function createPlatformAdmin(
  _previousState: AddPlatformAdminState,
  formData: FormData,
): Promise<AddPlatformAdminState> {
  const actor = await requireSuperAdmin();
  if (!actor.id) {
    return { success: false, message: "A verified Super Admin identity is required to invite another administrator." };
  }

  const input = inviteSchema.safeParse(toAddAdminFormData(formData));
  if (!input.success) {
    return { success: false, message: input.error.issues[0]?.message ?? "Check the administrator details." };
  }

  try {
    const existingAccount = await findExistingAccount(input.data.email);
    if (existingAccount) return { success: false, message: existingAccount.message, existingAccount };
  } catch (error) {
    console.error("[SuperAdmin:PlatformUsers] Existing-account lookup failed:", error instanceof Error ? error.name : "Unknown error");
    return { success: false, message: "Existing accounts could not be verified. No invitation was sent; retry after checking the platform database." };
  }

  let invitedUserId: string;
  let inviteUrl: string;
  let tempPasswordHash: string | null = null;
  let usedNativeToken = false;

  const supabaseAdmin = createSupabaseAdminClient();
  if (supabaseAdmin) {
    let generatedLink;
    try {
      const redirectTo = new URL("/super-admin/auth/callback?next=/super-admin/reset-password", getAppBaseUrl()).toString();
      const result = await supabaseAdmin.auth.admin.generateLink({
        type: "invite",
        email: input.data.email,
        options: { redirectTo, data: { full_name: input.data.fullName, platform_role: input.data.platformRole } },
      });
      if (result.error) {
        const existingAuthAccount = await classifyAuthProviderAccount(supabaseAdmin, input.data.email).catch(() => null);
        if (existingAuthAccount) return { success: false, message: existingAuthAccount.message, existingAccount: existingAuthAccount };
        console.error(`[SuperAdmin:PlatformUsers] Invitation link generation failed: status=${result.error.status ?? "unknown"}; code=${result.error.code ?? "unknown"}; message=${result.error.message || "no provider message"}`);
        return { success: false, message: "A secure invitation link could not be generated. Verify the authentication provider and email configuration." };
      }
      generatedLink = result.data;
    } catch (error) {
      console.error("[SuperAdmin:PlatformUsers] Invitation link generation failed:", error instanceof Error ? error.name : "Unknown error");
      return { success: false, message: "A secure invitation link could not be generated. Verify the authentication provider and application URL configuration." };
    }

    const invitedUser = generatedLink.user;
    inviteUrl = generatedLink.properties.action_link;
    const parsedIdentity = authIdentitySchema.safeParse({ id: invitedUser.id, email: invitedUser.email });
    if (!parsedIdentity.success || normalizePlatformAdminEmail(parsedIdentity.data.email) !== input.data.email || !isAllowedInvitationUrl(inviteUrl)) {
      console.error("[SuperAdmin:PlatformUsers] Invitation provider returned an invalid identity or action link.");
      return { success: false, message: "The invitation provider returned an invalid account identity or secure link." };
    }
    invitedUserId = invitedUser.id;
  } else {
    const baseUrl = getAppBaseUrl();
    if (!baseUrl || !isAllowedInvitationUrl(baseUrl)) {
      console.error("[SuperAdmin:PlatformUsers] Invalid or missing application base URL for platform invitation.");
      return { success: false, message: "Application base URL is missing or invalid. Configure NEXT_PUBLIC_APP_URL or NEXT_PUBLIC_SITE_URL before sending invitations." };
    }
    invitedUserId = randomUUID();
    tempPasswordHash = await hashPassword(randomBytes(32).toString("hex"));
    const setupToken = await signPasswordSetupToken({
      userId: invitedUserId,
      email: input.data.email,
      passwordHash: tempPasswordHash,
    });
    inviteUrl = new URL(`/auth/setup-password?token=${encodeURIComponent(setupToken)}`, baseUrl).toString();
    usedNativeToken = true;
  }

  const inviteAuditId = randomUUID();
  try {
    await prisma.$transaction(async (tx) => {
      const conflictingIdentity = await tx.user.findUnique({ where: { id: invitedUserId }, select: { email: true } });
      if (conflictingIdentity) throw new Error("Authentication identity is already mapped to an ERP account.");
      await tx.platformUser.create({
        data: {
          id: invitedUserId,
          name: input.data.fullName,
          email: input.data.email,
          platformRole: input.data.platformRole,
          status: input.data.status,
          emailVerifiedAt: null,
        },
      });
      if (usedNativeToken && tempPasswordHash) {
        await tx.user.create({
          data: {
            id: invitedUserId,
            email: input.data.email,
            name: input.data.fullName,
            fullName: input.data.fullName,
            passwordHash: tempPasswordHash,
            role: "SUPER_ADMIN",
            platformRole: input.data.platformRole,
            status: input.data.status,
            isActive: input.data.status === "ACTIVE",
            emailVerifiedAt: null,
          },
        });
      }
      await tx.platformAuditLog.create({
        data: {
          id: inviteAuditId,
          userId: actor.id,
          action: "PLATFORM_ADMIN_INVITATION_PENDING",
          entity: "User",
          entityId: invitedUserId,
          result: "PENDING",
          metadata: { email: input.data.email, platformRole: input.data.platformRole, status: input.data.status },
        },
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("already mapped")) {
      return { success: false, message: "This authentication identity is already mapped to an ERP account. No duplicate platform account was created." };
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return { success: false, message: "An account or pending invitation already exists for this email address. No duplicate was created." };
    }
    console.error("[SuperAdmin:PlatformUsers] Platform account preparation failed:", error instanceof Error ? error.name : "Unknown error");
    return { success: false, message: "The platform account could not be prepared. No invitation email was sent." };
  }

  const expiryLabel = usedNativeToken
    ? "24 hours"
    : process.env.SUPABASE_AUTH_EMAIL_EXPIRY_LABEL?.trim()
      || "the configured Supabase Auth email-link lifetime (one hour by default)";
  const supportEmail = process.env.SUPPORT_NOTIFICATION_EMAIL?.trim()
    || process.env.SUPPORT_EMAIL?.trim()
    || "info@sohansoft.in";
  let delivery: Awaited<ReturnType<typeof sendPlatformAdminInvitation>>;
  try {
    delivery = await sendPlatformAdminInvitation(
      { email: input.data.email },
      {
        name: input.data.fullName,
        role: input.data.platformRole,
        inviteUrl,
        expiresIn: expiryLabel,
        supportEmail,
      },
      randomUUID(),
    );
  } catch (error) {
    console.error("[SuperAdmin:PlatformUsers] Invitation delivery threw:", error instanceof Error ? error.name : "Unknown error");
    delivery = { success: false, status: "DELIVERY_FAILED", error: "Invitation provider failed." };
  }

  if (!delivery.success) {
    const failureMessage = invitationFailureMessage(delivery.code, delivery.error);
    let accountLocked = false;
    try {
      await prisma.$transaction(async (tx) => {
        const locked = await tx.platformUser.updateMany({ where: { id: invitedUserId, email: input.data.email }, data: { platformRole: "NONE", status: "LOCKED" } });
        if (locked.count !== 1) throw new Error("The new platform identity could not be locked safely.");
        if (usedNativeToken) {
          await tx.user.updateMany({ where: { id: invitedUserId }, data: { platformRole: "NONE", status: "LOCKED", isActive: false } });
        }
        await tx.platformAuditLog.update({
          where: { id: inviteAuditId },
          data: {
            action: "PLATFORM_ADMIN_INVITATION_FAILED",
            result: "FAILED",
            metadata: { email: input.data.email, platformRole: input.data.platformRole, status: input.data.status, providerCode: delivery.code ?? null },
          },
        });
      });
      accountLocked = true;
    } catch (error) {
      console.error("[SuperAdmin:PlatformUsers] Invitation failure cleanup failed:", error instanceof Error ? error.name : "Unknown error");
      const locked = await prisma.platformUser.updateMany({ where: { id: invitedUserId, email: input.data.email }, data: { platformRole: "NONE", status: "LOCKED" } }).catch(() => ({ count: 0 }));
      if (usedNativeToken) {
        await prisma.user.updateMany({ where: { id: invitedUserId }, data: { platformRole: "NONE", status: "LOCKED", isActive: false } }).catch(() => undefined);
      }
      accountLocked = locked.count === 1;
    }
    return {
      success: false,
      message: accountLocked
        ? `${failureMessage} The prepared identity was locked without a platform role; resolve the issue before retrying.`
        : `${failureMessage} The account could not be locked safely. No success was recorded; contact platform support immediately.`,
    };
  }

  try {
    await prisma.platformAuditLog.update({
      where: { id: inviteAuditId },
      data: {
        action: "PLATFORM_ADMIN_INVITED",
        result: "SUCCESS",
        metadata: { email: input.data.email, platformRole: input.data.platformRole, status: input.data.status, emailProvider: delivery.provider ?? "configured provider" },
      },
    });
  } catch (error) {
    console.error("[SuperAdmin:PlatformUsers] Invitation audit finalization failed:", error instanceof Error ? error.name : "Unknown error");
    return { success: false, message: "The invitation email was accepted by the provider, but its audit record could not be finalized. Contact platform support before retrying." };
  }

  revalidatePath("/super-admin/platform-users");
  revalidatePath("/super-admin/users");
  revalidatePath("/super-admin/support");
  return { success: true, message: `The email provider (${delivery.provider ?? "configured provider"}) accepted the invitation for ${input.data.email}. Inbox delivery is not confirmed; the recipient can use the secure link to set up Super Admin access.` };
}

const assignSchema = z.object({ id: z.uuid(), email: z.string().trim().email().max(254).transform(normalizePlatformAdminEmail) });

export async function assignExistingPlatformAdminRole(
  _previousState: AssignPlatformAdminState,
  formData: FormData,
): Promise<AssignPlatformAdminState> {
  const actor = await requireSuperAdmin();
  if (!actor.id) return { success: false, message: "A verified Super Admin identity is required to assign a platform role." };
  const parsed = assignSchema.safeParse({ id: formData.get("id"), email: formData.get("email") });
  if (!parsed.success) return { success: false, message: "The existing account details are invalid. Refresh the page and retry." };

  let assignedAccount: { id: string; name: string; email: string } | null = null;
  try {
    assignedAccount = await prisma.$transaction(async (tx) => {
      const current = await tx.platformUser.findUnique({ where: { id: parsed.data.id }, select: { id: true, name: true, email: true, platformRole: true, status: true } });
      if (!current || normalizePlatformAdminEmail(current.email) !== parsed.data.email) throw new Error("The existing platform identity could not be verified.");
      if (current.id === actor.id) throw new Error("Your current Super Admin account already has the platform role.");
      if (current.status === "LOCKED") throw new Error("This account is locked. Review its status before assigning a platform role.");
      if (current.platformRole !== "NONE") throw new Error("This account already has a platform role. Use the existing platform user records to manage it.");
      const updated = await tx.platformUser.update({ where: { id: current.id }, data: { platformRole: "SUPER_ADMIN" } });
      // Sync platformRole on the matching ERP user without modifying role, password, institutionId, or memberships.
      await tx.user.updateMany({
        where: { id: current.id },
        data: { platformRole: "SUPER_ADMIN" },
      });
      await tx.platformAuditLog.create({
        data: {
          userId: actor.id,
          action: "PLATFORM_ADMIN_ROLE_ASSIGNED",
          entity: "User",
          entityId: updated.id,
          result: "SUCCESS",
          metadata: { email: current.email, previousRole: current.platformRole, platformRole: updated.platformRole, status: current.status },
        },
      });
      return { id: current.id, name: current.name, email: normalizePlatformAdminEmail(current.email) };
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    console.error("[SuperAdmin:PlatformUsers] Existing role assignment rejected:", error instanceof Error ? error.name : "Unknown error");
    return { success: false, message: error instanceof Error ? error.message : "The platform role could not be assigned." };
  }

  const supportEmail = process.env.SUPPORT_NOTIFICATION_EMAIL?.trim()
    || process.env.SUPPORT_EMAIL?.trim()
    || "info@sohansoft.in";
  const loginUrl = new URL("/super-admin/login", getAppBaseUrl() || "https://ssterp.in").toString();
  let delivery: Awaited<ReturnType<typeof sendPlatformAdminRoleAssignmentNotification>>;
  try {
    delivery = await sendPlatformAdminRoleAssignmentNotification(
      { email: assignedAccount.email },
      {
        name: assignedAccount.name,
        email: assignedAccount.email,
        role: "SUPER_ADMIN",
        loginUrl,
        supportEmail,
      },
      randomUUID(),
    );
  } catch (error) {
    console.error("[SuperAdmin:PlatformUsers] Role-assignment email threw:", error instanceof Error ? error.name : "Unknown error");
    delivery = { success: false, status: "DELIVERY_FAILED", error: "Notification email provider failed." };
  }

  revalidatePath("/super-admin/platform-users");
  revalidatePath("/super-admin/users");
  if (!delivery.success) {
    const failureMessage = invitationFailureMessage(delivery.code, delivery.error);
    return {
      success: true,
      notificationSent: false,
      message: `Account updated successfully. Super Admin role was assigned to ${assignedAccount.email} (existing identity, password, and institution permissions were preserved), but the notification email failed: ${failureMessage}`,
    };
  }
  return {
    success: true,
    notificationSent: true,
    message: `Account updated successfully. Super Admin role assigned to ${assignedAccount.email}; its existing password, identity, and institution permissions were preserved. The email provider (${delivery.provider ?? "configured provider"}) accepted the notification email.`,
  };
}

export type DeletePlatformAdminState = { success: boolean; message: string };

const deletePlatformAdminSchema = z.object({ id: z.uuid(), email: z.string().trim().email().max(254).transform(normalizePlatformAdminEmail) });

export async function deletePlatformAdminAccount(
  _previousState: DeletePlatformAdminState,
  formData: FormData,
): Promise<DeletePlatformAdminState> {
  const actor = await requireSuperAdmin();
  if (!actor.id) return { success: false, message: "A verified Super Admin identity is required." };
  const parsed = deletePlatformAdminSchema.safeParse({ id: formData.get("id"), email: formData.get("email") });
  if (!parsed.success) return { success: false, message: "The selected account could not be verified. Refresh the list and retry." };
  if (parsed.data.id === actor.id) return { success: false, message: "You cannot remove your own Super Admin access." };

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const current = await tx.platformUser.findUnique({
        where: { id: parsed.data.id },
        select: {
          id: true, name: true, email: true, platformRole: true, status: true,
          _count: { select: {
            memberships: true, auditLogs: true, plansCreated: true, subscriptionsCreated: true, subscriptionEvents: true,
            supportTicketsOpened: true, supportTicketsAssigned: true, supportTicketNotes: true,
            supportAccessRequested: true, supportAccessApproved: true, notificationsCreated: true,
            deletionRequestsCreated: true, deletionRequestsApproved: true, platformSettingsUpdated: true,
            primaryAdminInstitutions: true, adminInvitations: true,
          } },
        },
      });
      if (!current || normalizePlatformAdminEmail(current.email) !== parsed.data.email) throw new Error("The selected platform account no longer matches the displayed identity.");
      if (current.platformRole !== "SUPER_ADMIN") throw new Error("This account no longer has the Super Admin role.");
      const activeSuperAdmins = await tx.platformUser.count({ where: { platformRole: "SUPER_ADMIN", status: "ACTIVE" } });
      if (current.status === "ACTIVE" && activeSuperAdmins <= 1) throw new Error("The last active Super Admin cannot be removed.");

      const erpIdentity = await tx.user.findUnique({ where: { id: current.id }, select: { email: true, role: true, platformRole: true } });
      if (erpIdentity && normalizePlatformAdminEmail(erpIdentity.email) !== normalizePlatformAdminEmail(current.email)) {
        throw new Error("The application account with this ID has a different email identity. No access was changed.");
      }
      if (erpIdentity?.role === "SUPER_ADMIN") {
        throw new Error("This identity also has the application Super Admin role. Review that separate role before removing access.");
      }

      const clearMatchingApplicationPlatformRole = async () => {
        if (erpIdentity?.platformRole !== "SUPER_ADMIN") return;
        const updated = await tx.user.updateMany({ where: { id: current.id }, data: { platformRole: "NONE" } });
        if (updated.count !== 1) throw new Error("The matching application identity changed during removal. The transaction was rolled back.");
      };

      const mfaCount = await tx.platformAdminMfa.count({ where: { userId: current.id } });
      const dependencyCount = Object.values(current._count).reduce((total, count) => total + count, 0) + mfaCount;
      if (dependencyCount > 0) {
        await tx.platformUser.update({ where: { id: current.id }, data: { platformRole: "NONE" } });
        await clearMatchingApplicationPlatformRole();
        await tx.platformAuditLog.create({
          data: { userId: actor.id, action: "PLATFORM_ADMIN_ACCESS_REMOVED", entity: "User", entityId: current.id, result: "SUCCESS", metadata: { email: current.email, identityRetained: true, dependentRecordsPreserved: dependencyCount } },
        });
        return { retained: true };
      }

      await clearMatchingApplicationPlatformRole();
      await tx.platformUser.delete({ where: { id: current.id } });
      await tx.platformAuditLog.create({
        data: { userId: actor.id, action: "PLATFORM_ADMIN_ACCOUNT_REMOVED", entity: "User", entityId: current.id, result: "SUCCESS", metadata: { email: current.email, authIdentityRetained: true } },
      });
      return { retained: false };
    }, { isolationLevel: "Serializable" });

    revalidatePath("/super-admin/platform-users");
    revalidatePath("/super-admin/users");
    return outcome.retained
      ? { success: true, message: "Super Admin access removed. The shared account and its memberships, history, and dependent records were preserved." }
      : { success: true, message: "The platform account record was removed. Its authentication identity and audit history were preserved." };
  } catch (error) {
    console.error("[SuperAdmin:PlatformUsers] Account removal failed:", error instanceof Error ? error.name : "Unknown error");
    return { success: false, message: error instanceof Error ? error.message : "The platform account could not be removed safely." };
  }
}
