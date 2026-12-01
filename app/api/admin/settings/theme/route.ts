import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import {
  checkThemeAccessibility,
  normalizeInstitutionThemeConfig,
} from "@/lib/theme-utils";
import {
  resetInstitutionBrandingTheme,
  resolveInstitutionBranding,
  saveInstitutionBranding,
} from "@/lib/services/institution-branding.service";

export async function GET(req: NextRequest) {
  try {
    const { institutionId, institutionName } = await resolveAdminContext(req);
    await requireReadReq(req, institutionId);
    const branding = await resolveInstitutionBranding(institutionId, institutionName);

    return NextResponse.json(
      { success: true, institutionId, theme: branding.themeConfig, source: "DATABASE" },
      { headers: { "Cache-Control": "private, no-store, must-revalidate" } },
    );
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const body: unknown = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, error: "Invalid theme payload: JSON object expected." },
        { status: 400 },
      );
    }

    const payload = body as Record<string, unknown>;
    if (
      payload.themeConfig !== undefined &&
      (!payload.themeConfig || typeof payload.themeConfig !== "object" || Array.isArray(payload.themeConfig))
    ) {
      return NextResponse.json(
        { success: false, error: "themeConfig must be a JSON object." },
        { status: 400 },
      );
    }
    if (payload.action === "RESET") {
      const branding = await resetInstitutionBrandingTheme(institutionId);
      return NextResponse.json({
        success: true,
        message: "Theme reset to default institutional tokens.",
        institutionId,
        theme: branding.themeConfig,
      });
    }

    const current = await resolveInstitutionBranding(institutionId);
    const themeConfig = normalizeInstitutionThemeConfig(payload.themeConfig ?? payload, current.themeConfig);
    const branding = await saveInstitutionBranding({ institutionId, themeConfig });
    const accessibility = checkThemeAccessibility(branding.themeConfig);

    return NextResponse.json({
      success: true,
      message: "Institution theme customization applied successfully.",
      institutionId,
      theme: branding.themeConfig,
      isAccessible: accessibility.isAccessible,
      warnings: accessibility.warnings,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  return POST(req);
}
