import db from "@/lib/db";

/**
 * Optional fee columns introduced by the forward-only migration
 * `20261208_accountant_fee_entry_receipts`.
 *
 * The Prisma schema declares these columns, but production databases that have
 * not yet had the migration applied legitimately lack them. Prisma selects every
 * declared scalar field when a query uses `include` (or omits `select`), so an
 * unapplied migration would otherwise turn ordinary fee reads/writes into
 * `P2022 column does not exist` failures.
 *
 * Callers must therefore:
 *   - always use explicit `select`/`data` that lists only legacy columns, and
 *   - gate the extended columns behind these capability flags.
 *
 * The probe runs at most once per process. Unit-test mocks that do not expose
 * `$queryRaw` are treated as fully migrated (matching the receipt engine).
 */
export interface FeeSchemaCapabilities {
  /** Extended `fee_payments` columns (paymentDate, particularsJson, collectedBy*, …). */
  feePaymentExtended: boolean;
  /** Extended `fee_receipts` snapshot columns (amountInWords, copyMode, …). */
  feeReceiptExtended: boolean;
  /** `fee_invoices.academicYearId` + relation. */
  feeInvoiceAcademicYear: boolean;
  /** `fee_payments.voidedAt` marker. */
  feePaymentVoiding: boolean;
  /** Tables `fee_receipt_configs` / `fee_receipt_sequences` / `fee_signature_assets`. */
  receiptConfigTables: boolean;
}

const ALL_SUPPORTED: FeeSchemaCapabilities = {
  feePaymentExtended: true,
  feeReceiptExtended: true,
  feeInvoiceAcademicYear: true,
  feePaymentVoiding: true,
  receiptConfigTables: true,
};

let cached: FeeSchemaCapabilities | null = null;

/**
 * Legacy-safe `select` for fee payments. Never add a column here unless it
 * exists on the pre-migration database.
 */
export const LEGACY_FEE_PAYMENT_SELECT = {
  id: true,
  institutionId: true,
  invoiceId: true,
  studentId: true,
  amount: true,
  paymentMethod: true,
  transactionRef: true,
  gatewayOrderId: true,
  gatewaySignature: true,
  status: true,
  verifiedAt: true,
  backendVerified: true,
  createdAt: true,
} as const;

/**
 * Legacy-safe `select` for fee receipts (before the snapshot columns exist).
 */
export const LEGACY_FEE_RECEIPT_SELECT = {
  id: true,
  institutionId: true,
  feePaymentId: true,
  receiptNumber: true,
  issuedDate: true,
  amountPaid: true,
  paymentMode: true,
  pdfUrl: true,
} as const;

/** Reset the cached probe. Only intended for tests. */
export function resetFeeSchemaCapabilitiesForTests(): void {
  cached = null;
}

export async function detectFeeSchemaCapabilities(
  client: any = db
): Promise<FeeSchemaCapabilities> {
  if (cached) return cached;

  if (typeof client?.$queryRaw !== "function") {
    // Unit-test mock: emulate a fully migrated Prisma client.
    cached = { ...ALL_SUPPORTED };
    return cached;
  }

  try {
    const rows = (await client.$queryRaw`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND (
          (table_name = 'fee_payments' AND column_name IN (
            'paymentDate', 'referenceDate', 'referenceBank', 'paymentSource',
            'collectedByUserId', 'collectedByName', 'remarks', 'particularsJson',
            'signatureAssetId', 'voidedAt', 'voidedByUserId', 'voidReason'
          ))
          OR (table_name = 'fee_receipts' AND column_name IN (
            'copyMode', 'generatedByName', 'amountInWords', 'signatureAssetId'
          ))
          OR (table_name = 'fee_invoices' AND column_name IN ('academicYearId'))
        )
    `) as Array<{ table_name: string; column_name: string }>;

    const present = new Set(
      (Array.isArray(rows) ? rows : []).map(
        (row) => `${row.table_name}.${row.column_name}`
      )
    );

    const tableRows = (await client.$queryRaw`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = current_schema()
        AND table_name IN (
          'fee_receipt_configs', 'fee_receipt_sequences', 'fee_signature_assets'
        )
    `) as Array<{ table_name: string }>;

    const tables = new Set(
      (Array.isArray(tableRows) ? tableRows : []).map((row) => row.table_name)
    );

    cached = {
      feePaymentExtended:
        present.has("fee_payments.paymentDate") &&
        present.has("fee_payments.particularsJson") &&
        present.has("fee_payments.collectedByUserId"),
      feeReceiptExtended:
        present.has("fee_receipts.amountInWords") &&
        present.has("fee_receipts.copyMode"),
      feeInvoiceAcademicYear: present.has("fee_invoices.academicYearId"),
      feePaymentVoiding: present.has("fee_payments.voidedAt"),
      receiptConfigTables:
        tables.has("fee_receipt_configs") &&
        tables.has("fee_receipt_sequences") &&
        tables.has("fee_signature_assets"),
    };
    return cached;
  } catch {
    cached = {
      feePaymentExtended: false,
      feeReceiptExtended: false,
      feeInvoiceAcademicYear: false,
      feePaymentVoiding: false,
      receiptConfigTables: false,
    };
    return cached;
  }
}
