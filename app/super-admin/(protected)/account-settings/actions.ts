"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/super-admin/prisma";
import { requireSuperAdmin } from "@/lib/super-admin/require-super-admin";

export type ProfileActionState = { success: boolean; message: string };

const profileInput = z.object({
  name: z.string().trim().min(2, "Enter a name with at least 2 characters.").max(120),
  phone: z.string().trim().max(40, "Phone number must be 40 characters or fewer."),
});

export async function updateOwnProfile(
  _previous: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const actor = await requireSuperAdmin();
  if (!actor.id || !actor.email) return { success: false, message: "Your account could not be verified." };
  const actorId = actor.id;
  const actorEmail = actor.email;

  const parsed = profileInput.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone"),
  });
  if (!parsed.success) return { success: false, message: parsed.error.issues[0]?.message ?? "Check your profile details." };

  try {
    await prisma.$transaction(async (tx) => {
      const [platformUser, applicationUser] = await Promise.all([
        tx.platformUser.findUnique({ where: { id: actorId }, select: { id: true, email: true, platformRole: true, status: true } }),
        tx.user.findUnique({ where: { id: actorId }, select: { id: true, email: true, role: true, platformRole: true } }),
      ]);

      const emailMatches = (email: string | null | undefined) => email?.trim().toLowerCase() === actorEmail.trim().toLowerCase();
      if (
        !platformUser || !applicationUser ||
        !emailMatches(platformUser.email) || !emailMatches(applicationUser.email) ||
        platformUser.platformRole !== "SUPER_ADMIN" || platformUser.status !== "ACTIVE" ||
        (applicationUser.role !== "SUPER_ADMIN" && applicationUser.platformRole !== "SUPER_ADMIN")
      ) {
        throw new Error("Your Super Admin account could not be independently verified.");
      }

      await tx.platformUser.update({
        where: { id: actorId },
        data: { name: parsed.data.name, phone: parsed.data.phone || null },
      });
      await tx.user.update({
        where: { id: actorId },
        data: { fullName: parsed.data.name, phone: parsed.data.phone || null },
      });
      await tx.platformAuditLog.create({
        data: {
          userId: actorId,
          action: "SUPER_ADMIN_PROFILE_UPDATED",
          entity: "PlatformUser",
          entityId: actorId,
          result: "SUCCESS",
          metadata: { changedFields: ["name", "phone"] },
        },
      });
    });

    revalidatePath("/super-admin/account-settings");
    return { success: true, message: "Profile updated successfully." };
  } catch (error) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Your profile could not be updated. Please try again.",
    };
  }
}
