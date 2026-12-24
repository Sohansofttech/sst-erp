import { z } from "zod";

export type ResendInstitutionInvitationState = { success: boolean; message: string };

type ResendInstitutionInvitationActionDependencies = {
  requireSuperAdmin: () => Promise<{ id: string | null }>;
  resend: (institutionId: string, actorUserId: string) => Promise<ResendInstitutionInvitationState>;
  revalidatePath: (path: string) => void;
};

/** Runs a resend only after the trusted Super Admin guard verifies the actor. */
export async function runResendInstitutionInvitationAction(
  formData: FormData,
  dependencies: ResendInstitutionInvitationActionDependencies,
): Promise<ResendInstitutionInvitationState> {
  let actor: Awaited<ReturnType<typeof dependencies.requireSuperAdmin>>;
  try {
    actor = await dependencies.requireSuperAdmin();
  } catch {
    return { success: false, message: "Super Admin authentication is required to resend institution invitations." };
  }
  if (!actor.id) return { success: false, message: "A verified Super Admin identity is required to audit an invitation resend." };

  const id = z.uuid().safeParse(formData.get("institutionId"));
  if (!id.success) return { success: false, message: "Invalid institution ID." };
  try {
    const result = await dependencies.resend(id.data, actor.id);
    if (result.success) {
      dependencies.revalidatePath(`/super-admin/institutions/${id.data}`);
      dependencies.revalidatePath("/super-admin/institutions");
      dependencies.revalidatePath("/super-admin");
    }
    return result;
  } catch {
    return { success: false, message: "Invitation resend failed. Check the administrator account, email configuration and server logs." };
  }
}
