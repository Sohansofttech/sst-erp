import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  handleAdminApiError,
  resolveAdminContext,
} from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { detectFeeSchemaCapabilities } from "@/lib/fees/schema-capabilities";
import {
  formatReceiptNumber,
  loadReceiptConfig,
  resolveReceiptPeriodKey,
  saveReceiptConfig,
  type ReceiptConfigUpdate,
} from "@/lib/services/fee-receipt.service";

const MAX_TEXT = 200;

function readString(value: unknown, maxLength = MAX_TEXT): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.trim().slice(0, maxLength);
}

function readNullableString(
  value: unknown,
  maxLength = MAX_TEXT
): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().slice(0, maxLength);
  return trimmed ? trimmed : null;
}

function readBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function buildUpdate(body: Record<string, unknown>): ReceiptConfigUpdate {
  const update: ReceiptConfigUpdate = {};

  const receiptPrefix = readString(body.receiptPrefix, 16);
  if (receiptPrefix !== undefined) update.receiptPrefix = receiptPrefix || "REC";

  const includeAcademicYearInNumber = readBoolean(body.includeAcademicYearInNumber);
  if (includeAcademicYearInNumber !== undefined) {
    update.includeAcademicYearInNumber = includeAcademicYearInNumber;
  }

  const sequencePadding = Number(body.sequencePadding);
  if (Number.isFinite(sequencePadding)) {
    update.sequencePadding = Math.min(10, Math.max(4, Math.floor(sequencePadding)));
  }

  const resetPerAcademicPeriod = readBoolean(body.resetPerAcademicPeriod);
  if (resetPerAcademicPeriod !== undefined) {
    update.resetPerAcademicPeriod = resetPerAcademicPeriod;
  }

  const copyMode = readString(body.defaultCopyMode, 8);
  if (copyMode === "SINGLE" || copyMode === "DUAL") {
    update.defaultCopyMode = copyMode;
  }

  const receiptHeading = readString(body.receiptHeading, 80);
  if (receiptHeading !== undefined) update.receiptHeading = receiptHeading || "Academic Fee";

  const headerSubtitle = readNullableString(body.headerSubtitle);
  if (headerSubtitle !== undefined) update.headerSubtitle = headerSubtitle;

  const copyLabelPrimary = readString(body.copyLabelPrimary, 40);
  if (copyLabelPrimary !== undefined) update.copyLabelPrimary = copyLabelPrimary || "COLLEGE COPY";

  const copyLabelSecondary = readString(body.copyLabelSecondary, 40);
  if (copyLabelSecondary !== undefined) {
    update.copyLabelSecondary = copyLabelSecondary || "STUDENT COPY";
  }

  const singleCopyTopLabel = readString(body.singleCopyTopLabel, 40);
  if (singleCopyTopLabel !== undefined) {
    update.singleCopyTopLabel = singleCopyTopLabel || "STUDENT DUPLICATE COPY";
  }

  const jurisdictionText = readNullableString(body.jurisdictionText, 300);
  if (jurisdictionText !== undefined) update.jurisdictionText = jurisdictionText;

  const legalExemptionNote = readNullableString(body.legalExemptionNote, 300);
  if (legalExemptionNote !== undefined) update.legalExemptionNote = legalExemptionNote;

  const computerGeneratedNote = readNullableString(body.computerGeneratedNote, 300);
  if (computerGeneratedNote !== undefined) update.computerGeneratedNote = computerGeneratedNote;

  const signatoryLabel = readNullableString(body.signatoryLabel, 80);
  if (signatoryLabel !== undefined) update.signatoryLabel = signatoryLabel;

  const showGeneratedBy = readBoolean(body.showGeneratedBy);
  if (showGeneratedBy !== undefined) update.showGeneratedBy = showGeneratedBy;

  const showWatermark = readBoolean(body.showWatermark);
  if (showWatermark !== undefined) update.showWatermark = showWatermark;

  const defaultSignatureAssetId = readNullableString(body.defaultSignatureAssetId, 64);
  if (defaultSignatureAssetId !== undefined) {
    update.defaultSignatureAssetId = defaultSignatureAssetId;
  }

  return update;
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.FEES_READ,
    });
    await requireReadReq(req, institutionId);

    const caps = await detectFeeSchemaCapabilities(db);
    const config = await loadReceiptConfig(institutionId);

    let signatures: Array<{
      id: string;
      label: string | null;
      mimeType: string;
      byteLength: number;
      createdAt: Date;
    }> = [];
    if (caps.receiptConfigTables) {
      try {
        signatures = await db.feeSignatureAsset.findMany({
          where: { institutionId, isActive: true },
          select: {
            id: true,
            label: true,
            mimeType: true,
            byteLength: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: 20,
        });
      } catch {
        signatures = [];
      }
    }

    const now = new Date();
    const periodKey = resolveReceiptPeriodKey(config, now);
    let nextSequence = 1;
    if (caps.receiptConfigTables) {
      try {
        const sequence = await db.feeReceiptSequence.findUnique({
          where: { institutionId_periodKey: { institutionId, periodKey } },
          select: { nextSequence: true },
        });
        if (sequence?.nextSequence) nextSequence = sequence.nextSequence;
      } catch {
        nextSequence = 1;
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        config,
        signatures,
        numberingPreview: formatReceiptNumber(config, periodKey, nextSequence, now),
        periodKey,
        nextSequence,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PATCH(req: NextRequest) {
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
          error: "Receipt template customization requires applying the fee receipt database migration.",
        },
        { status: 503 }
      );
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { success: false, error: "Invalid receipt configuration payload." },
        { status: 400 }
      );
    }

    const update = buildUpdate(body);
    if (Object.keys(update).length === 0) {
      return NextResponse.json(
        { success: false, error: "No supported receipt configuration fields supplied." },
        { status: 400 }
      );
    }

    if (update.defaultSignatureAssetId) {
      const asset = await db.feeSignatureAsset.findFirst({
        where: {
          id: update.defaultSignatureAssetId,
          institutionId,
          isActive: true,
        },
        select: { id: true },
      });
      if (!asset) {
        return NextResponse.json(
          { success: false, error: "Selected signature asset was not found." },
          { status: 400 }
        );
      }
    }

    const config = await saveReceiptConfig(institutionId, update, {
      actorUserId: userId ?? null,
    });

    return NextResponse.json({ success: true, data: { config } });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
