"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getAppBaseUrl } from "@/lib/services/email.service";
import { prisma } from "@/lib/super-admin/prisma";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";

export type AddPlatformAdminState = { success: boolean; message: string };

const inviteSchema = z.object({
  fullName: z.string().trim().min(2, "Enter a full name.").max(160, "Name must be 160 characters or fewer."),
  email: z.string().trim().email("Enter a valid email address.").max(254).transform((email) => email.toLowerCase()),
  platformRole: z.literal("SUPER_ADMIN"),
  status: z.enum(["ACTIVE", "INACTIVE", "LOCKED"]),
});

export async function createPlatformAdmin(
  _previousState: AddPlatformAdminState,
  formData: FormData,
): Promise<AddPlatformAdminState> {
  const actor = await requireSuperAdmin();
  if (!actor.id) {
    return { success: false, message: "A verified Super Admin identity is required to invite another administrator." };
  }

  const input = inviteSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    platformRole: formData.get("platformRole"),
    status: formData.get("status"),
  });
  if (!input.success) {
    return { success: false, message: input.error.issues[0]?.message ?? "Check the administrator details." };
  }

  const duplicate = await prisma.platformUser.findFirst({
    where: { email: { equals: input.data.email, mode: "insensitive" } },
    select: { id: true },
  });
  if (duplicate) {
    return { success: false, message: "A platform account with this email already exists." };
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return { success: false, message: "Admin invitations are unavailable because server-side Supabase invitation credentials are not configured." };
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  let invitation: Awaited<ReturnType<typeof supabaseAdmin.auth.admin.inviteUserByEmail>>;
  try {
    const redirectTo = new URL("/super-admin/auth/callback?next=/super-admin", getAppBaseUrl()).toString();
    invitation = await supabaseAdmin.auth.admin.inviteUserByEmail(input.data.email, {
      data: { full_name: input.data.fullName, platform_role: input.data.platformRole },
      redirectTo,
    });
  } catch (error) {
    console.error("[SuperAdmin:PlatformUsers] Invitation request failed:", error instanceof Error ? error.name : "Unknown error");
    return { success: false, message: "The invitation could not be sent. Please check the authentication provider configuration." };
  }
  if (invitation.error) {
    if (invitation.error.status === 409 || invitation.error.status === 422) {
      return { success: false, message: "This email is already registered with the authentication provider." };
    }
    console.error("[SuperAdmin:PlatformUsers] Invitation provider rejected the request:", invitation.error.status ?? "unknown status");
    return { success: false, message: "The invitation could not be sent. Please check the authentication provider configuration." };
  }

  const invitedUser = invitation.data.user;
  if (!invitedUser?.id || !invitedUser.email) {
    console.error("[SuperAdmin:PlatformUsers] Invitation provider returned no user identity.");
    return { success: false, message: "The invitation provider did not return a usable account identity." };
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.platformUser.create({
        data: {
          id: invitedUser.id,
          name: input.data.fullName,
          email: input.data.email,
          platformRole: input.data.platformRole,
          status: input.data.status,
        },
      });
      await tx.platformAuditLog.create({
        data: {
          userId: actor.id,
          action: "PLATFORM_ADMIN_INVITED",
          entity: "User",
          entityId: invitedUser.id,
          result: "SUCCESS",
          metadata: { platformRole: input.data.platformRole, status: input.data.status },
        },
      });
    });
  } catch (error) {
    console.error("[SuperAdmin:PlatformUsers] Invitation was sent but platform account persistence failed:", error instanceof Error ? error.name : "Unknown error");
    return { success: false, message: "The invitation email was sent, but the platform account could not be completed. Contact platform support before retrying." };
  }

  revalidatePath("/super-admin/platform-users");
  revalidatePath("/super-admin/users");
  revalidatePath("/super-admin/support");
  return { success: true, message: `Invitation sent to ${input.data.email}. The account will use the existing Super Admin sign-in and activation flow.` };
}
