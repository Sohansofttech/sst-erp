import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { ADMIN_PORTAL_ROLES, FULL_ADMIN_ROLES } from "@/lib/security/rbac";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { DEFAULT_INSTITUTION_THEME } from "@/lib/theme-utils";
import { InstitutionProfile, InstitutionType } from "@/types/institution";
import {
  applyDatabaseAuthority,
  resolvePortalKindFromConfig,
} from "@/lib/institution-type-config";
import { getDefaultInstitutionDivisionSummary } from "@/lib/super-admin/institution-division";
import db from "@/lib/db";
import {
  getCachedAdminSettingsProfile,
  setCachedAdminSettingsProfile,
} from "@/lib/cache/settings-cache";
import {
  resolveInstitutionBranding,
  saveInstitutionBranding,
  validateBrandingLogoUrl,
} from "@/lib/services/institution-branding.service";

/** Fields that always come from the database; the in-memory cache and request body can never override them. */
const DATABASE_AUTHORITATIVE_KEYS = [
  "id", "name", "code", "type", "institutionType", "institutionCategory",
  "email", "phone", "website", "city", "state", "country",
] as const satisfies ReadonlyArray<keyof InstitutionProfile>;

function mapToInstitutionType(val?: string | null): InstitutionType {
  if (!val) return "Engineering & Technology";
  if (val === "UNIVERSITY") return "University";
  if (val === "SCHOOL" || val === "K12") return "K-12 School";
  if (val === "ACADEMY") return "Academy";
  if (val === "POLYTECHNIC") return "Polytechnic / Diploma";
  if (val === "MEDICAL") return "Medical & Health Sciences";
  if (val === "ARTS_SCIENCE") return "Arts & Science";
  if (
    val === "Engineering & Technology" ||
    val === "Arts & Science" ||
    val === "University" ||
    val === "Polytechnic / Diploma" ||
    val === "Medical & Health Sciences" ||
    val === "K-12 School" ||
    val === "Academy"
  ) {
    return val as InstitutionType;
  }
  return "Engineering & Technology";
}

function createDefaultInstitutionProfile(id: string, name: string, code: string = "INST"): InstitutionProfile {
  return {
    id,
    name: name || "Educational Institution",
    code: code || "INST",
    type: "Engineering & Technology",
    institutionType: "COLLEGE",
    email: "",
    phone: "",
    alternatePhone: "",
    affiliation: "",
    accreditation: "",
    establishedYear: new Date().getFullYear(),
    addressLine1: "",
    addressLine2: "",
    city: "",
    state: "",
    postalCode: "",
    country: "India",
    website: "",
    logoUrl: "",
    primaryColor: "#123B5A",
    accentColor: "#F5A000",
    academicCalendarType: "Semester",
    currencySymbol: "₹",
    themeConfig: DEFAULT_INSTITUTION_THEME,
  };
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId, institutionName, institutionType: resolvedContextType } = await resolveAdminContext(req, {
      allowedRoles: [...ADMIN_PORTAL_ROLES],
    });
    await requireReadReq(req, institutionId);
    const branding = await resolveInstitutionBranding(institutionId, institutionName);
    const defaultDivision = await getDefaultInstitutionDivisionSummary(institutionId);

    // 1. Try finding in table "institutions"
    try {
      const inst = await db.institution.findUnique({
        where: { id: institutionId },
      });
      if (inst) {
        const resolvedKind = resolvePortalKindFromConfig(inst.type, defaultDivision?.type);
        const base = createDefaultInstitutionProfile(inst.id, inst.name, inst.code || "INST");
        const profile: InstitutionProfile = {
          ...base,
          name: inst.name || base.name,
          code: inst.code || base.code,
          type: mapToInstitutionType(defaultDivision?.type || inst.type),
          institutionType: resolvedKind,
          institutionCategory: inst.category || undefined,
          email: inst.email || "",
          phone: inst.phone || "",
          addressLine1: inst.address || "",
          city: inst.city || "",
          state: inst.state || "",
          country: inst.country || "India",
          website: inst.website || "",
        };
        const cached = getCachedAdminSettingsProfile(institutionId);
        const merged = applyDatabaseAuthority(profile, cached, DATABASE_AUTHORITATIVE_KEYS);
        merged.name = branding.displayName;
        merged.logoUrl = branding.logoUrl || "";
        merged.themeConfig = branding.themeConfig;
        merged.primaryColor = branding.primaryColor;
        merged.accentColor = branding.secondaryColor;
        setCachedAdminSettingsProfile(institutionId, merged);

        return NextResponse.json(
          {
            success: true,
            institutionId,
            institutionType: merged.institutionType,
            defaultDivision,
            data: merged,
          },
          { headers: { "Cache-Control": "no-store, max-age=0" } }
        );
      }
    } catch {
      // DB fallback
    }

    // 2. Try finding in table "Institution" (PlatformInstitution)
    try {
      const platformRows: any = await db.$queryRaw`
        SELECT id, name, code, category, slug, type, status, email, phone, address, city, state, "postalCode", country, website
        FROM "Institution"
        WHERE id::text = ${institutionId}
        LIMIT 1
      `;
      if (platformRows && platformRows.length > 0) {
        const row = platformRows[0];
        const resolvedKind = resolvePortalKindFromConfig(row.type, defaultDivision?.type);
        const base = createDefaultInstitutionProfile(row.id, row.name || institutionName || "Educational Institution", row.code || row.slug || "INST");
        const mappedProfile: InstitutionProfile = {
          ...base,
          name: row.name || base.name,
          code: row.code || row.slug || "INST",
          type: mapToInstitutionType(defaultDivision?.type || row.type),
          institutionType: resolvedKind,
          institutionCategory: row.category || undefined,
          email: row.email || "",
          phone: row.phone || "",
          addressLine1: row.address || "",
          city: row.city || "",
          state: row.state || "",
          postalCode: row.postalCode || "",
          country: row.country || "India",
          website: row.website || "",
        };

        const cached = getCachedAdminSettingsProfile(institutionId);
        const merged = applyDatabaseAuthority(mappedProfile, cached, DATABASE_AUTHORITATIVE_KEYS);
        merged.name = branding.displayName;
        merged.logoUrl = branding.logoUrl || "";
        merged.themeConfig = branding.themeConfig;
        merged.primaryColor = branding.primaryColor;
        merged.accentColor = branding.secondaryColor;
        setCachedAdminSettingsProfile(institutionId, merged);

        return NextResponse.json(
          {
            success: true,
            institutionId,
            institutionType: merged.institutionType,
            defaultDivision,
            data: merged,
          },
          { headers: { "Cache-Control": "no-store, max-age=0" } }
        );
      }
    } catch (err) {
      console.warn("Platform institution lookup error in settings GET:", err);
    }

    const cached = getCachedAdminSettingsProfile(institutionId) || createDefaultInstitutionProfile(
      institutionId,
      institutionName || "Educational Institution"
    );
    cached.institutionType = resolvedContextType || cached.institutionType;
    cached.name = branding.displayName;
    cached.logoUrl = branding.logoUrl || "";
    cached.themeConfig = branding.themeConfig;
    cached.primaryColor = branding.primaryColor;
    cached.accentColor = branding.secondaryColor;
    setCachedAdminSettingsProfile(institutionId, cached);

    return NextResponse.json(
      {
        success: true,
        institutionId,
        data: cached,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, institutionName } = await resolveAdminContext(req, {
      allowedRoles: [...FULL_ADMIN_ROLES],
    });
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "Settings payload required." },
        { status: 400 }
      );
    }

    // Protection: reject hardcoded mock template overrides
    if (body.id === "inst-sst-01" && institutionId !== "inst-sst-01") {
      return NextResponse.json(
        { success: false, error: "Mock institution id cannot be assigned to authenticated tenant." },
        { status: 400 }
      );
    }
    if (body.email === "admin@sohansoft.in" && !body.emailVerified) {
      return NextResponse.json(
        { success: false, error: "Mock placeholder contact email cannot be saved as genuine institutional address." },
        { status: 400 }
      );
    }

    const current = getCachedAdminSettingsProfile(institutionId) || createDefaultInstitutionProfile(
      institutionId,
      body.name || institutionName || "Educational Institution"
    );
    // The institution type and code are managed by the platform (Super Admin); never accept them from the browser.
    const {
      type: _ignoredType,
      institutionType: _ignoredKind,
      institutionCategory: _ignoredCategory,
      code: _ignoredCode,
      logoUrl,
      themeConfig: _ignoredTheme,
      ...safeBody
    } = body;
    void _ignoredType; void _ignoredKind; void _ignoredCategory; void _ignoredCode;
    void _ignoredTheme;

    if (logoUrl !== undefined) {
      if (typeof logoUrl !== "string") {
        return NextResponse.json(
          { success: false, error: "Logo URL must be a string." },
          { status: 400 }
        );
      }
      validateBrandingLogoUrl(logoUrl);
    }
    const brandingUpdate: { institutionId: string; displayName?: string; logoUrl?: string } = {
      institutionId,
    };
    if (typeof body.name === "string" && body.name.trim()) {
      brandingUpdate.displayName = body.name.trim();
    }
    if (typeof logoUrl === "string") brandingUpdate.logoUrl = logoUrl;
    const resolvedBranding =
      brandingUpdate.displayName !== undefined || brandingUpdate.logoUrl !== undefined
        ? await saveInstitutionBranding(brandingUpdate)
        : await resolveInstitutionBranding(institutionId, institutionName);
    const updated = {
      ...current,
      ...safeBody,
      id: institutionId,
      logoUrl: resolvedBranding.logoUrl || "",
      themeConfig: resolvedBranding.themeConfig,
      primaryColor: resolvedBranding.primaryColor,
      accentColor: resolvedBranding.secondaryColor,
    };
    setCachedAdminSettingsProfile(institutionId, updated);

    // Update table "institutions"
    try {
      await db.institution.update({
        where: { id: institutionId },
        data: {
          name: body.name || undefined,
          email: body.email || undefined,
          phone: body.phone || undefined,
          website: body.website || undefined,
          city: body.city || undefined,
          state: body.state || undefined,
          country: body.country || undefined,
        },
      });
    } catch {
      // DB fallback
    }

    // Update table "Institution" (PlatformInstitution)
    try {
      await db.$executeRaw`
        UPDATE "Institution"
        SET name = COALESCE(${body.name || null}, name),
            email = COALESCE(${body.email || null}, email),
            phone = COALESCE(${body.phone || null}, phone),
            website = COALESCE(${body.website || null}, website),
            city = COALESCE(${body.city || null}, city),
            state = COALESCE(${body.state || null}, state),
            country = COALESCE(${body.country || null}, country),
            "updatedAt" = NOW()
        WHERE id::text = ${institutionId}
      `;
    } catch {
      // Non-critical mirror update
    }

    return NextResponse.json({
      success: true,
      message: "Institution settings updated successfully.",
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  return POST(req);
}
