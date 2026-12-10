import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { FULL_ADMIN_ROLES } from "@/lib/security/rbac";
import { requireWriteReq } from "@/lib/security/support-access";
import {
  deleteInstitutionLogo,
  MAX_LOGO_BYTES,
  uploadAndSaveInstitutionLogo,
  validateBrandingLogoExtension,
} from "@/lib/services/institution-branding.service";

const allowedContentTypes = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function POST(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      allowedRoles: [...FULL_ADMIN_ROLES],
    });
    await requireWriteReq(req, institutionId);

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: "Select a PNG, JPEG, or WebP logo file." },
        { status: 400 }
      );
    }
    if (!allowedContentTypes.has(file.type)) {
      return NextResponse.json(
        { success: false, error: "Only PNG, JPEG, and WebP logo files are supported." },
        { status: 415 }
      );
    }
    validateBrandingLogoExtension(file.name);
    if (file.size === 0 || file.size > MAX_LOGO_BYTES) {
      return NextResponse.json(
        { success: false, error: "Logo file must be between 1 byte and 2 MB." },
        { status: 413 }
      );
    }

    const branding = await uploadAndSaveInstitutionLogo({
      institutionId,
      buffer: Buffer.from(await file.arrayBuffer()),
      filename: file.name,
      mimeType: file.type,
    });

    return NextResponse.json({
      success: true,
      data: {
        logoUrl: branding.logoUrl,
        institutionId: branding.institutionId,
        displayName: branding.displayName,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      allowedRoles: [...FULL_ADMIN_ROLES],
    });
    await requireWriteReq(req, institutionId);
    const branding = await deleteInstitutionLogo({ institutionId });

    return NextResponse.json({
      success: true,
      data: {
        logoUrl: branding.logoUrl,
        institutionId: branding.institutionId,
        displayName: branding.displayName,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
