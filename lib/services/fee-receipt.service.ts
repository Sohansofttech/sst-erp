import crypto from "node:crypto";
import db from "@/lib/db";
import { amountInWords } from "@/lib/fees/amount-in-words";
import { LEGACY_FEE_RECEIPT_SELECT } from "@/lib/fees/schema-capabilities";

/**
 * Centralised institution-scoped fee receipt configuration, numbering and
 * issuance service.
 *
 * Numbering protocol (mirrors the Stage 1 migration contract):
 *   1. caller already holds the invoice row lock (consistent lock ordering)
 *   2. INSERT sequence row for (institutionId, periodKey) ON CONFLICT DO NOTHING
 *   3. SELECT ... FOR UPDATE the sequence row
 *   4. increment nextSequence and insert the receipt with a unique number
 *
 * When the sequence table (or raw SQL support in a unit-test mock) is not
 * available, the service falls back to the legacy random receipt number so
 * receipt issuance never hard-fails before the Stage 1 migration is applied.
 */

export type ReceiptCopyMode = "SINGLE" | "DUAL";

export interface ReceiptConfigView {
  id: string | null;
  institutionId: string;
  receiptPrefix: string;
  includeAcademicYearInNumber: boolean;
  sequencePadding: number;
  resetPerAcademicPeriod: boolean;
  defaultCopyMode: ReceiptCopyMode;
  receiptHeading: string;
  headerSubtitle: string | null;
  copyLabelPrimary: string;
  copyLabelSecondary: string;
  singleCopyTopLabel: string;
  jurisdictionText: string | null;
  legalExemptionNote: string | null;
  computerGeneratedNote: string | null;
  signatoryLabel: string | null;
  showGeneratedBy: boolean;
  showWatermark: boolean;
  defaultSignatureAssetId: string | null;
}

export const DEFAULT_RECEIPT_CONFIG: Omit<ReceiptConfigView, "id" | "institutionId"> = {
  receiptPrefix: "REC",
  includeAcademicYearInNumber: true,
  sequencePadding: 6,
  resetPerAcademicPeriod: false,
  defaultCopyMode: "DUAL",
  receiptHeading: "Academic Fee",
  headerSubtitle: null,
  copyLabelPrimary: "COLLEGE COPY",
  copyLabelSecondary: "STUDENT COPY",
  singleCopyTopLabel: "STUDENT DUPLICATE COPY",
  jurisdictionText: null,
  legalExemptionNote: null,
  computerGeneratedNote:
    "This is a computer-generated fee receipt verified by the institutional finance ledger.",
  signatoryLabel: "Authorised Signatory",
  showGeneratedBy: true,
  showWatermark: true,
  defaultSignatureAssetId: null,
};

export interface AllocatedReceiptNumber {
  receiptNumber: string;
  periodKey: string;
  sequence: number;
  source: "sequence" | "legacy";
}

export function financialYearLabel(date: Date): string {
  const y = date.getFullYear();
  const start = date.getMonth() >= 3 ? y : y - 1;
  return `${start}-${String(start + 1).slice(-2)}`;
}

export function resolveReceiptPeriodKey(
  config: Pick<ReceiptConfigView, "resetPerAcademicPeriod">,
  issuedAt: Date
): string {
  return config.resetPerAcademicPeriod
    ? `AY:${financialYearLabel(issuedAt)}`
    : "GLOBAL";
}

export function formatReceiptNumber(
  config: Pick<
    ReceiptConfigView,
    "receiptPrefix" | "includeAcademicYearInNumber" | "sequencePadding"
  >,
  periodKey: string,
  sequence: number,
  issuedAt: Date
): string {
  const prefix = (config.receiptPrefix || "REC").trim() || "REC";
  const padding = Math.min(10, Math.max(4, Number(config.sequencePadding) || 6));
  const parts = [prefix];

  if (config.includeAcademicYearInNumber) {
    const label = periodKey.startsWith("AY:")
      ? periodKey.slice(3)
      : financialYearLabel(issuedAt);
    parts.push(label);
  }

  parts.push(String(Math.trunc(sequence)).padStart(padding, "0"));
  return parts.join("-");
}

export function buildReceiptPdfUrl(feePaymentId: string): string {
  return `/api/student/fees/receipt?paymentId=${encodeURIComponent(
    feePaymentId
  )}&format=pdf`;
}

function legacyReceiptNumber(issuedAt: Date): string {
  return `REC-${issuedAt.getFullYear()}-${crypto
    .randomBytes(6)
    .toString("hex")
    .toUpperCase()}`;
}

function normaliseConfig(
  institutionId: string,
  row: Record<string, unknown> | null
): ReceiptConfigView {
  const mode = String(row?.defaultCopyMode || "").toUpperCase();
  return {
    id: (row?.id as string | undefined) ?? null,
    institutionId,
    receiptPrefix:
      (row?.receiptPrefix as string | undefined) || DEFAULT_RECEIPT_CONFIG.receiptPrefix,
    includeAcademicYearInNumber:
      row?.includeAcademicYearInNumber === undefined
        ? DEFAULT_RECEIPT_CONFIG.includeAcademicYearInNumber
        : Boolean(row.includeAcademicYearInNumber),
    sequencePadding:
      typeof row?.sequencePadding === "number"
        ? row.sequencePadding
        : DEFAULT_RECEIPT_CONFIG.sequencePadding,
    resetPerAcademicPeriod:
      row?.resetPerAcademicPeriod === undefined
        ? DEFAULT_RECEIPT_CONFIG.resetPerAcademicPeriod
        : Boolean(row.resetPerAcademicPeriod),
    defaultCopyMode: mode === "SINGLE" ? "SINGLE" : "DUAL",
    receiptHeading:
      (row?.receiptHeading as string | undefined) ||
      DEFAULT_RECEIPT_CONFIG.receiptHeading,
    headerSubtitle: (row?.headerSubtitle as string | null | undefined) ?? null,
    copyLabelPrimary:
      (row?.copyLabelPrimary as string | undefined) ||
      DEFAULT_RECEIPT_CONFIG.copyLabelPrimary,
    copyLabelSecondary:
      (row?.copyLabelSecondary as string | undefined) ||
      DEFAULT_RECEIPT_CONFIG.copyLabelSecondary,
    singleCopyTopLabel:
      (row?.singleCopyTopLabel as string | undefined) ||
      DEFAULT_RECEIPT_CONFIG.singleCopyTopLabel,
    jurisdictionText: (row?.jurisdictionText as string | null | undefined) ?? null,
    legalExemptionNote:
      (row?.legalExemptionNote as string | null | undefined) ?? null,
    computerGeneratedNote:
      (row?.computerGeneratedNote as string | null | undefined) ??
      DEFAULT_RECEIPT_CONFIG.computerGeneratedNote,
    signatoryLabel:
      (row?.signatoryLabel as string | undefined) ||
      DEFAULT_RECEIPT_CONFIG.signatoryLabel,
    showGeneratedBy:
      row?.showGeneratedBy === undefined
        ? DEFAULT_RECEIPT_CONFIG.showGeneratedBy
        : Boolean(row.showGeneratedBy),
    showWatermark:
      row?.showWatermark === undefined
        ? DEFAULT_RECEIPT_CONFIG.showWatermark
        : Boolean(row.showWatermark),
    defaultSignatureAssetId:
      (row?.defaultSignatureAssetId as string | null | undefined) ?? null,
  };
}

/** Read-only config resolver; never creates rows. */
export async function loadReceiptConfig(
  institutionId: string
): Promise<ReceiptConfigView> {
  try {
    const row = await db.feeReceiptConfig.findUnique({
      where: { institutionId },
    });
    return normaliseConfig(institutionId, row as unknown as Record<string, unknown> | null);
  } catch {
    return normaliseConfig(institutionId, null);
  }
}

/** Lazily creates the institution config row and returns normalised defaults. */
export async function ensureReceiptConfig(
  tx: any,
  institutionId: string
): Promise<ReceiptConfigView> {
  if (typeof tx?.feeReceiptConfig?.upsert !== "function") {
    return normaliseConfig(institutionId, null);
  }
  try {
    const row = await tx.feeReceiptConfig.upsert({
      where: { institutionId },
      update: {},
      create: { institutionId },
    });
    return normaliseConfig(institutionId, row as Record<string, unknown>);
  } catch {
    return normaliseConfig(institutionId, null);
  }
}

/**
 * Concurrency-safe allocation of the next receipt number. Must be called
 * inside the same transaction that inserts the receipt.
 */
export async function allocateReceiptNumber(
  tx: any,
  institutionId: string,
  issuedAt: Date,
  config?: ReceiptConfigView
): Promise<AllocatedReceiptNumber> {
  const resolved = config ?? (await ensureReceiptConfig(tx, institutionId));
  const periodKey = resolveReceiptPeriodKey(resolved, issuedAt);

  if (
    typeof tx?.$executeRaw === "function" &&
    typeof tx?.$queryRaw === "function"
  ) {
    try {
      const sequenceId = crypto.randomUUID();
      await tx.$executeRaw`
        INSERT INTO "fee_receipt_sequences"
          ("id", "institutionId", "periodKey", "nextSequence", "createdAt", "updatedAt")
        VALUES
          (${sequenceId}, ${institutionId}, ${periodKey}, 1, NOW(), NOW())
        ON CONFLICT ("institutionId", "periodKey") DO NOTHING
      `;

      const rows = await tx.$queryRaw<
        Array<{ nextSequence: number | bigint | string }>
      >`
        SELECT "nextSequence"
        FROM "fee_receipt_sequences"
        WHERE "institutionId" = ${institutionId} AND "periodKey" = ${periodKey}
        FOR UPDATE
      `;

      const sequence = Number(rows?.[0]?.nextSequence);
      if (Number.isFinite(sequence) && sequence >= 1) {
        const receiptNumber = formatReceiptNumber(
          resolved,
          periodKey,
          sequence,
          issuedAt
        );
        await tx.$executeRaw`
          UPDATE "fee_receipt_sequences"
          SET "nextSequence" = ${sequence + 1},
              "lastAllocatedNumber" = ${receiptNumber},
              "lastAllocatedAt" = NOW(),
              "updatedAt" = NOW()
          WHERE "institutionId" = ${institutionId} AND "periodKey" = ${periodKey}
        `;
        return { receiptNumber, periodKey, sequence, source: "sequence" };
      }
    } catch {
      // Sequence table unavailable (migration not yet applied) or mock without
      // raw-SQL support. Fall through to the legacy-safe random number.
    }
  }

  return {
    receiptNumber: legacyReceiptNumber(issuedAt),
    periodKey,
    sequence: 0,
    source: "legacy",
  };
}

export interface IssueReceiptInput {
  institutionId: string;
  feePaymentId: string;
  amountPaid: number;
  paymentMode: string;
  issuedAt?: Date;
  generatedByName?: string | null;
  signatureAssetId?: string | null;
  copyMode?: ReceiptCopyMode | null;
}

/**
 * Snapshot columns on `fee_receipts` and the sequence/config tables are added by
 * the Stage 1 migration. Until that migration is applied we must keep writing
 * legacy-compatible rows, so capability is probed once per process.
 */
let receiptSnapshotColumnsAvailable: boolean | null = null;

async function feeReceiptSnapshotSupported(tx: any): Promise<boolean> {
  if (receiptSnapshotColumnsAvailable !== null) {
    return receiptSnapshotColumnsAvailable;
  }
  if (typeof tx?.$queryRaw !== "function") {
    // Unit-test mocks emulate a current Prisma client; assume supported.
    receiptSnapshotColumnsAvailable = true;
    return true;
  }
  try {
    const rows = await tx.$queryRaw`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'fee_receipts'
        AND column_name IN ('amountInWords', 'copyMode', 'generatedByName', 'signatureAssetId')
    `;
    const supported = Array.isArray(rows) && rows.length >= 4;
    receiptSnapshotColumnsAvailable = supported;
    return supported;
  } catch {
    receiptSnapshotColumnsAvailable = false;
    return false;
  }
}

/**
 * Creates the single receipt for a payment, or returns the existing one when
 * the payment has already been receipted (idempotent across manual, online and
 * webhook settlement paths).
 */
export async function issueReceiptForPayment(
  tx: any,
  input: IssueReceiptInput
): Promise<any> {
  // Probe first so the idempotency lookup never requests Stage-1 snapshot
  // columns on a pre-migration database (which would throw P2022).
  const supportsSnapshot = await feeReceiptSnapshotSupported(tx);

  if (typeof tx?.feeReceipt?.findUnique === "function") {
    const existing = await tx.feeReceipt.findUnique({
      where: { feePaymentId: input.feePaymentId },
      select: supportsSnapshot
        ? {
            ...LEGACY_FEE_RECEIPT_SELECT,
            copyMode: true,
            generatedByName: true,
            amountInWords: true,
            signatureAssetId: true,
          }
        : LEGACY_FEE_RECEIPT_SELECT,
    });
    if (existing) return existing;
  }

  const config = await ensureReceiptConfig(tx, input.institutionId);
  const issuedAt = input.issuedAt ?? new Date();
  const allocated = await allocateReceiptNumber(
    tx,
    input.institutionId,
    issuedAt,
    config
  );

  const baseData = {
    institutionId: input.institutionId,
    feePaymentId: input.feePaymentId,
    receiptNumber: allocated.receiptNumber,
    issuedDate: issuedAt,
    amountPaid: input.amountPaid,
    paymentMode: input.paymentMode,
    pdfUrl: buildReceiptPdfUrl(input.feePaymentId),
  };

  const snapshotData = {
    copyMode: input.copyMode || config.defaultCopyMode,
    generatedByName: input.generatedByName ?? null,
    amountInWords: amountInWords(input.amountPaid),
    signatureAssetId:
      input.signatureAssetId ?? config.defaultSignatureAssetId ?? null,
  };

  return tx.feeReceipt.create({
    data: supportsSnapshot ? { ...baseData, ...snapshotData } : baseData,
    // Keep the RETURNING clause legacy-safe on older databases.
    select: LEGACY_FEE_RECEIPT_SELECT,
  });
}

export interface ReceiptConfigUpdate {
  receiptPrefix?: string;
  includeAcademicYearInNumber?: boolean;
  sequencePadding?: number;
  resetPerAcademicPeriod?: boolean;
  defaultCopyMode?: ReceiptCopyMode;
  receiptHeading?: string;
  headerSubtitle?: string | null;
  copyLabelPrimary?: string;
  copyLabelSecondary?: string;
  singleCopyTopLabel?: string;
  jurisdictionText?: string | null;
  legalExemptionNote?: string | null;
  computerGeneratedNote?: string | null;
  signatoryLabel?: string | null;
  showGeneratedBy?: boolean;
  showWatermark?: boolean;
  defaultSignatureAssetId?: string | null;
}

export async function saveReceiptConfig(
  institutionId: string,
  input: ReceiptConfigUpdate,
  options: { actorUserId?: string | null } = {}
): Promise<ReceiptConfigView> {
  const signatureTouched = Object.prototype.hasOwnProperty.call(
    input,
    "defaultSignatureAssetId"
  );
  const auditFields = signatureTouched
    ? {
        authorizedSignatureUpdatedAt: new Date(),
        authorizedSignatureUpdatedById: options.actorUserId ?? null,
      }
    : {};

  const row = await db.feeReceiptConfig.upsert({
    where: { institutionId },
    update: { ...input, ...auditFields },
    create: { institutionId, ...input, ...auditFields },
  });
  return normaliseConfig(institutionId, row as unknown as Record<string, unknown>);
}
