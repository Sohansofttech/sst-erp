import {
  getClientSessionIdentityFromResponse,
  type ClientSessionResponse,
} from "@/lib/auth/client-session";
import {
  DEFAULT_INSTITUTION_THEME,
  normalizeHex,
  normalizeInstitutionThemeConfig,
  isValidHex,
  type InstitutionThemeConfig,
} from "@/lib/theme-utils";

export interface PortalBrandingSnapshot {
  institutionId: string;
  fullName: string;
  email: string;
  role: "STUDENT" | "PARENT" | "GUARDIAN" | "TEACHER" | "ADMIN" | "INSTITUTION_ADMIN";
  institutionName: string;
  institutionCode: string | null;
  institutionLogo: string | null;
  themeConfig: InstitutionThemeConfig;
  sessionIdentity: string | null;
}

export function getPortalBrandingSnapshot(
  response: ClientSessionResponse,
): PortalBrandingSnapshot | null {
  if (!response.success || !response.data?.session) return null;

  const session = response.data.session;
  const branding = response.data.branding || response.data.institution;
  const institution = session.institution;
  const brandingInstitutionId = branding?.institutionId || branding?.id || "";
  const sessionInstitutionId =
    session.institutionId || institution?.institutionId || institution?.id || "";
  if (
    brandingInstitutionId &&
    sessionInstitutionId &&
    brandingInstitutionId !== sessionInstitutionId
  ) {
    return null;
  }

  const institutionId = brandingInstitutionId || sessionInstitutionId;
  const role = session.role.toUpperCase();
  if (
    !institutionId ||
    (role !== "STUDENT" &&
      role !== "PARENT" &&
      role !== "GUARDIAN" &&
      role !== "TEACHER" &&
      role !== "ADMIN" &&
      role !== "INSTITUTION_ADMIN")
  ) {
    return null;
  }

  const primaryColor = branding?.primaryColor || institution?.primaryColor;
  const secondaryColor = branding?.secondaryColor || institution?.secondaryColor;
  const fallbackTheme = {
    ...DEFAULT_INSTITUTION_THEME,
    ...(typeof primaryColor === "string" && isValidHex(primaryColor)
      ? { sidebarBackground: normalizeHex(primaryColor) }
      : {}),
    ...(typeof secondaryColor === "string" && isValidHex(secondaryColor)
      ? {
          primaryButtonColor: normalizeHex(secondaryColor),
          activeSidebarNav: normalizeHex(secondaryColor),
          accentColor: normalizeHex(secondaryColor),
        }
      : {}),
  };

  return {
    institutionId,
    fullName: session.fullName || session.name || "",
    email: session.email || "",
    role,
    institutionName:
      branding?.displayName || institution?.name || session.institutionName || "Campus Portal",
    institutionCode: branding?.code || institution?.code || null,
    institutionLogo: branding?.logoUrl || institution?.logoUrl || null,
    themeConfig: normalizeInstitutionThemeConfig(
      branding?.themeConfig || institution?.themeConfig,
      fallbackTheme,
    ),
    sessionIdentity: getClientSessionIdentityFromResponse(response),
  };
}

export function getPortalBrandingProviderKey(
  branding: PortalBrandingSnapshot | null,
): string {
  return JSON.stringify([
    branding?.sessionIdentity ?? null,
    branding?.institutionId ?? null,
    branding?.fullName ?? null,
    branding?.email ?? null,
    branding?.role ?? null,
    branding?.institutionName ?? null,
    branding?.institutionCode ?? null,
    branding?.institutionLogo ?? null,
    branding?.themeConfig ?? null,
  ]);
}

export function isPortalBrandingSnapshotForSession(
  branding: PortalBrandingSnapshot,
  expectedSessionIdentity: string | null,
  expectedInstitutionId: string | null,
): boolean {
  return (
    (!expectedSessionIdentity || branding.sessionIdentity === expectedSessionIdentity) &&
    (!expectedInstitutionId || branding.institutionId === expectedInstitutionId)
  );
}
