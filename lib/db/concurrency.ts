import crypto from "node:crypto";

/**
 * Acquires a PostgreSQL row-level FOR UPDATE lock on a fee_invoices row inside
 * an active Prisma transaction. No-ops safely when mocked in unit tests without $queryRaw.
 */
export async function lockFeeInvoiceForUpdate(
  tx: any,
  invoiceId: string,
  institutionId: string
): Promise<void> {
  if (typeof tx?.$queryRaw === "function") {
    await tx.$queryRaw`
      SELECT id FROM fee_invoices
      WHERE id::text = ${invoiceId} AND "institutionId"::text = ${institutionId}
      FOR UPDATE
    `;
  }
}

/**
 * Acquires a PostgreSQL row-level FOR UPDATE lock on an admission_applications row inside
 * an active Prisma transaction. No-ops safely when mocked in unit tests without $queryRaw.
 */
export async function lockAdmissionForUpdate(
  tx: any,
  applicationId: string,
  institutionId: string
): Promise<void> {
  if (typeof tx?.$queryRaw === "function") {
    await tx.$queryRaw`
      SELECT id FROM admission_applications
      WHERE id::text = ${applicationId} AND "institutionId"::text = ${institutionId}
      FOR UPDATE
    `;
  }
}

/**
 * Acquires a transaction-scoped advisory lock per institution + sequence namespace
 * to prevent count() + 1 sequential number collisions under concurrency.
 */
export async function acquireInstitutionAdvisoryLock(
  tx: any,
  institutionId: string,
  namespace: string
): Promise<void> {
  if (typeof tx?.$executeRaw === "function") {
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtext(${namespace}), hashtext(${institutionId}))
    `;
  }
}

/**
 * Generates a cryptographically random receipt/verification code suffix.
 */
export function generateSecureHexCode(bytes = 6): string {
  return crypto.randomBytes(bytes).toString("hex").toUpperCase();
}
