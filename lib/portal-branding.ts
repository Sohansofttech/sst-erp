import type { InstitutionThemeConfig } from "@/lib/theme-utils";

export interface PortalBrandingSnapshot {
  institutionId: string;
  fullName: string;
  email: string;
  role: "STUDENT" | "PARENT" | "SECURITY_GUARD" | "SECURITY_SUPERVISOR";
  institutionName: string;
  institutionType?: string | null;
  institutionCode: string | null;
  institutionLogo: string | null;
  avatarUrl?: string | null;
  themeConfig: InstitutionThemeConfig;
  sessionIdentity: string | null;
}

export function getPortalBrandingProviderKey(
  branding: PortalBrandingSnapshot | null
): string {
  return JSON.stringify([
    branding?.sessionIdentity ?? null,
    branding?.institutionId ?? null,
    branding?.fullName ?? null,
    branding?.email ?? null,
    branding?.role ?? null,
    branding?.institutionName ?? null,
    branding?.institutionType ?? null,
    branding?.institutionCode ?? null,
    branding?.institutionLogo ?? null,
    branding?.avatarUrl ?? null,
    branding?.themeConfig ?? null,
  ]);
}
export function isPortalBrandingSnapshotForSession(
  branding: PortalBrandingSnapshot,
  expectedSessionIdentity: string | null,
  expectedInstitutionId: string | null
): boolean {
  return (
    (!expectedSessionIdentity ||
      branding.sessionIdentity === expectedSessionIdentity) &&
    (!expectedInstitutionId || branding.institutionId === expectedInstitutionId)
  );
}
