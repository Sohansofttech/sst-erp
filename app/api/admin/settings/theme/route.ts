import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import {
  DEFAULT_INSTITUTION_THEME,
  isValidHex,
  normalizeHex,
  checkThemeAccessibility,
  InstitutionThemeConfig,
} from "@/lib/theme-utils";
import {
  resolveInstitutionBranding,
  resetInstitutionBrandingTheme,
  saveInstitutionBranding,
} from "@/lib/services/institution-branding.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";


export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireReadReq(req, institutionId);

    const branding = await resolveInstitutionBranding(institutionId);

    return NextResponse.json({
      success: true,
      institutionId,
      theme: branding.themeConfig,
      source: "DATABASE",
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req);
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "Invalid theme payload: JSON object expected." },
        { status: 400 }
      );
    }

    // Check Reset Action
    if (body.action === "RESET") {
      const branding = await resetInstitutionBrandingTheme(institutionId);
      return NextResponse.json({
        success: true,
        message: "Theme reset to default institutional tokens.",
        theme: branding.themeConfig,
      });
    }

    // Validate the 9 customizable properties
    const requiredColorFields = [
      "sidebarBackground",
      "primaryButtonColor",
      "activeSidebarNav",
      "workspaceBackground",
      "cardBackground",
      "primaryTextColor",
      "secondaryTextColor",
      "accentColor",
    ] as const;

    for (const field of requiredColorFields) {
      if (body[field] && !isValidHex(body[field])) {
        return NextResponse.json(
          {
            success: false,
            error: `Invalid hex code format for ${field}: "${body[field]}". Must be a valid 3 or 6 digit hex (e.g. #123B5A).`,
          },
          { status: 400 }
        );
      }
    }

    // Validate Chart Palette
    if (body.chartPalette) {
      if (!Array.isArray(body.chartPalette) || body.chartPalette.length === 0) {
        return NextResponse.json(
          { success: false, error: "chartPalette must be an array of valid hex color strings." },
          { status: 400 }
        );
      }
      for (const color of body.chartPalette) {
        if (!isValidHex(color)) {
          return NextResponse.json(
            { success: false, error: `Invalid hex color in chartPalette: "${color}".` },
            { status: 400 }
          );
        }
      }
    }

    // Construct sanitized theme
    const currentBranding = await resolveInstitutionBranding(institutionId);
    const currentTheme = currentBranding.themeConfig || DEFAULT_INSTITUTION_THEME;
    const sanitizedTheme: InstitutionThemeConfig = {
      sidebarBackground: normalizeHex(body.sidebarBackground || currentTheme.sidebarBackground),
      primaryButtonColor: normalizeHex(body.primaryButtonColor || currentTheme.primaryButtonColor),
      activeSidebarNav: normalizeHex(body.activeSidebarNav || currentTheme.activeSidebarNav),
      workspaceBackground: normalizeHex(body.workspaceBackground || currentTheme.workspaceBackground),
      cardBackground: normalizeHex(body.cardBackground || currentTheme.cardBackground),
      primaryTextColor: normalizeHex(body.primaryTextColor || currentTheme.primaryTextColor),
      secondaryTextColor: normalizeHex(body.secondaryTextColor || currentTheme.secondaryTextColor),
      chartPalette: Array.isArray(body.chartPalette) && body.chartPalette.length > 0
        ? body.chartPalette.map((c: string) => normalizeHex(c))
        : currentTheme.chartPalette,
      accentColor: normalizeHex(body.accentColor || currentTheme.accentColor),
    };

    // Calculate Accessibility & Contrast warnings (WCAG 2.1 AA)
    const accessibility = checkThemeAccessibility(sanitizedTheme);

    const branding = await saveInstitutionBranding({
      institutionId,
      themeConfig: sanitizedTheme,
      currentBranding,
    });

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
