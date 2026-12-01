import type { ClientSessionUser } from "@/lib/auth/client-session";
import { getPortalBrandingSnapshot } from "@/lib/auth/portal-branding";
import { resolveInstitutionBranding } from "@/lib/services/institution-branding.service";

export async function resolvePortalBrandingSnapshot(
  session: Pick<
    ClientSessionUser,
    "userId" | "email" | "role" | "fullName" | "institutionId" | "institutionName" |
      "institutionCode" | "institutionSlug" | "jti" | "iat" | "exp" | "permissions"
  >,
) {
  if (!session.institutionId) return null;

  const branding = await resolveInstitutionBranding(
    session.institutionId,
    session.institutionName,
  );
  return getPortalBrandingSnapshot({
    success: true,
    data: {
      session: {
        ...session,
        institutionName: session.institutionName || branding.displayName,
      },
      branding,
    },
  });
}
