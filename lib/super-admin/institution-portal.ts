import { resolveAppBaseUrl } from "@/lib/security/canonical-domain";

export interface InstitutionPortalRecord {
  id: string;
  name: string;
  code: string | null;
  slug: string;
  type: string;
  website?: string | null;
  domains?: Array<{
    domain: string;
    status: string;
  }>;
}

export function getInstitutionPortalIdentifier(institution: Pick<InstitutionPortalRecord, "code" | "slug">): string {
  return institution.code?.trim() || institution.slug.trim();
}

export function getInstitutionPortalUrl(institution: InstitutionPortalRecord): string {
  const baseUrl = resolveAppBaseUrl();
  if (!baseUrl) return "";
  const identifier = getInstitutionPortalIdentifier(institution);
  return `${baseUrl}/login?${new URLSearchParams({ role: "admin", institutionCode: identifier }).toString()}`;
}
