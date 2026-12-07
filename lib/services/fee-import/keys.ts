import type { MappedFeeRow } from "./types";

export interface ImportKeys {
  key: string;
  receiptNumber: string;
  invoiceNumber: string;
  transactionRef: string;
}

/**
 * Deterministic, retry-safe keys shared by the planner and the applier so that
 * preview and execution always agree on what "already imported" means.
 * - invoiceNumber is unique per institution.
 * - transactionRef is globally unique (institutionId prefix) and synthetic,
 *   so a historical import can never collide with a live gateway reference.
 */
export function deriveImportKeys(row: MappedFeeRow, institutionId: string): ImportKeys {
  const rn = (row.receiptNumber || "").trim();
  const adm = (row.admissionNumber || "").trim();
  const key = rn || (adm ? `ADM-${adm}` : `ROW-${row.rowNumber}`);
  return {
    key,
    receiptNumber: rn || `IMP-${key}`,
    invoiceNumber: `IMPFEE-${key}`,
    transactionRef: `IMPFEE-${institutionId}-${key}`,
  };
}

export function normKey(value: string): string {
  return (value || "").trim().toLowerCase();
}