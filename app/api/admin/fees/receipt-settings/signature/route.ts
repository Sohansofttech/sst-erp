import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  handleAdminApiError,
  resolveAdminContext,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireWriteReq } from "@/lib/security/support-access";
import { detectFeeSchemaCapabilities } from "@/lib/fees/schema-capabilities";

const MAX_SIGNATURE_BYTES = 512 * 1024;
const allowedContentTypes = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.FEES_WRITE,
    });
    await requireWriteReq(req, institutionId);

    const caps = await detectFeeSchemaCapabilities(db);
    if (!caps.receiptConfigTables) {
      return NextResponse.json(
        {
          success: false,
          error: "Receipt signature storage requires applying the fee receipt database migration.",
        },
        { status: 503 }
      );
    }

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: "Select a PNG, JPEG, or WebP signature image." },
        { status: 400 }
      );
    }
    if (!allowedContentTypes.has(file.type)) {
      return NextResponse.json(
        { success: false, error: "Only PNG, JPEG, and WebP signature images are supported." },
        { status: 400 }
      );
    }
    if (file.size <= 0 || file.size > MAX_SIGNATURE_BYTES) {
      return NextResponse.json(
        { success: false, error: "Signature image must be between 1 byte and 512 KB." },
        { status: 400 }
      );
    }

    const labelRaw = formData.get("label");
    const label =
      typeof labelRaw === "string" && labelRaw.trim()
        ? labelRaw.trim().slice(0, 80)
        : "Authorised Signatory";

    const buffer = Buffer.from(await file.arrayBuffer());
    const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");

    let asset = await db.feeSignatureAsset.findFirst({
      where: { institutionId, sha256 },
    });

    if (asset) {
      asset = await db.feeSignatureAsset.update({
        where: { id: asset.id },
        data: {
          isActive: true,
          label,
          mimeType: file.type,
          byteLength: buffer.length,
          storageProvider: "DB_DEDUPLICATED",
          imageBase64: buffer.toString("base64"),
          uploadedByUserId: userId ?? asset.uploadedByUserId ?? null,
        },
      });
    } else {
      asset = await db.feeSignatureAsset.create({
        data: {
          institutionId,
          uploadedByUserId: userId ?? null,
          label,
          mimeType: file.type,
          byteLength: buffer.length,
          sha256,
          storageProvider: "DB_DEDUPLICATED",
          imageBase64: buffer.toString("base64"),
          isActive: true,
        },
      });
    }

    const setDefaultRaw = formData.get("setDefault");
    const setDefault = setDefaultRaw === "1" || setDefaultRaw === "true";
    if (setDefault) {
      await db.feeReceiptConfig.upsert({
        where: { institutionId },
        update: {
          defaultSignatureAssetId: asset.id,
          authorizedSignatureUpdatedAt: new Date(),
          authorizedSignatureUpdatedById: userId ?? null,
        },
        create: {
          institutionId,
          defaultSignatureAssetId: asset.id,
          authorizedSignatureUpdatedAt: new Date(),
          authorizedSignatureUpdatedById: userId ?? null,
        },
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        id: asset.id,
        label: asset.label,
        mimeType: asset.mimeType,
        byteLength: asset.byteLength,
        createdAt: asset.createdAt,
        isDefault: setDefault,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.FEES_WRITE,
    });
    await requireWriteReq(req, institutionId);

    const caps = await detectFeeSchemaCapabilities(db);
    if (!caps.receiptConfigTables) {
      return NextResponse.json(
        {
          success: false,
          error: "Receipt signature storage requires applying the fee receipt database migration.",
        },
        { status: 503 }
      );
    }

    const id = req.nextUrl.searchParams.get("id")?.trim();
    if (!id) {
      return NextResponse.json(
        { success: false, error: "Signature asset ID is required." },
        { status: 400 }
      );
    }

    const asset = await db.feeSignatureAsset.findFirst({
      where: { id, institutionId },
      select: { id: true },
    });
    if (!asset) {
      return NextResponse.json(
        { success: false, error: "Signature asset was not found." },
        { status: 404 }
      );
    }

    await db.feeSignatureAsset.update({
      where: { id: asset.id },
      data: { isActive: false },
    });

    const config = await db.feeReceiptConfig.findUnique({
      where: { institutionId },
      select: { id: true, defaultSignatureAssetId: true },
    });
    if (config?.defaultSignatureAssetId === asset.id) {
      await db.feeReceiptConfig.update({
        where: { institutionId },
        data: { defaultSignatureAssetId: null },
      });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
