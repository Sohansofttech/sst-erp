import type {
  ExistingKeyIndex,
  FeeImportTargetField,
  ImportPlan,
  MappedFeeRow,
  PlannedFeeRow,
  SheetImportConfig,
  ValidatedFeeRow,
} from "./types";
import { deriveImportKeys, normKey } from "./keys";
import { reconcileImportedFee } from "./reconcile";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^\+?[0-9\s\-()]{7,18}$/;

function isValidDate(value: string): boolean {
  if (!value) return true;
  const d = new Date(value);
  return !isNaN(d.getTime()) && d.getFullYear() >= 1950 && d.getFullYear() <= 2100;
}

function norm(value: string): string {
  return value.trim().toLowerCase();
}

export function validateRows(
  config: SheetImportConfig,
  rows: MappedFeeRow[]
): ValidatedFeeRow[] {
  const seenKeys = new Set<string>();
  return rows.map((row) => {
    const errors: string[] = [];

    for (const field of config.requiredFields) {
      const value = (row as any)[field];
      const empty = value === null || value === undefined || String(value).trim() === "";
      if (empty) errors.push(`Missing required field: ${field}.`);
    }

    if (row.email && !EMAIL_REGEX.test(row.email)) errors.push(`Invalid email format.`);
    if (row.phone && !PHONE_REGEX.test(row.phone.trim())) errors.push(`Invalid phone number.`);
    if (!isValidDate(row.dateOfBirth)) errors.push(`Invalid date of birth.`);
    if (!isValidDate(row.refDate)) errors.push(`Invalid reference date.`);
    if (config.target === "STUDENT_FEE") {
      errors.push(...reconcileImportedFee({
        totalAmount: row.academicFee,
        suppliedHistoricalPaid: row.paidAmount,
        suppliedBalance: row.outstandingAmount,
      }).issues);
    }
    if (row.academicFee === 0) errors.push(`Academic fee is zero; row quarantined pending approval.`);
    if (config.target !== "STUDENT_FEE" && row.paidAmount !== null &&
        (!Number.isFinite(row.paidAmount) || row.paidAmount < 0)) {
      errors.push("Paid amount must be a valid non-negative amount.");
    }

    const keyParts = config.keyFields.map((f: FeeImportTargetField) => norm(String((row as any)[f] ?? "")));
    const key = keyParts.join("|");
    let status: ValidatedFeeRow["status"] = "VALID";
    if (errors.length > 0) {
      status = "ERROR";
    } else if (key.replace(/\|/g, "").length > 0 && seenKeys.has(key)) {
      status = "DUPLICATE_IN_FILE";
      errors.push("Duplicate key within uploaded file.");
    }
    if (key.replace(/\|/g, "").length > 0) seenKeys.add(key);

    return { rowNumber: row.rowNumber, status, errors, data: row };
  });
}

export interface StudentMatchIndex {
  byAdmission: Map<string, string>;
  byRoll: Map<string, string>;
  byUniqueId: Map<string, string>;
}

export function buildStudentMatchIndex(
  students: Array<{ id: string; admissionNumber?: string | null; rollNumber?: string | null; studentUniqueId?: string | null }>
): StudentMatchIndex {
  const byAdmission = new Map<string, string>();
  const byRoll = new Map<string, string>();
  const byUniqueId = new Map<string, string>();
  for (const s of students) {
    if (s.admissionNumber) byAdmission.set(norm(s.admissionNumber), s.id);
    if (s.rollNumber) byRoll.set(norm(s.rollNumber), s.id);
    if (s.studentUniqueId) byUniqueId.set(norm(s.studentUniqueId), s.id);
  }
  return { byAdmission, byRoll, byUniqueId };
}

export function resolveStudentId(
  row: MappedFeeRow,
  config: SheetImportConfig,
  index: StudentMatchIndex
): string | undefined {
  for (const id of config.matchIdentifiers) {
    const raw = (row as any)[id];
    if (!raw) continue;
    const map = id === "admissionNumber" ? index.byAdmission : id === "rollNumber" ? index.byRoll : index.byUniqueId;
    const hit = map.get(norm(String(raw)));
    if (hit) return hit;
  }
  return undefined;
}

export function buildPlan(
  config: SheetImportConfig,
  validated: ValidatedFeeRow[],
  existing: ExistingKeyIndex,
  index: StudentMatchIndex,
  institutionId: string
): ImportPlan {
  const rows: PlannedFeeRow[] = [];
  const quarantined: PlannedFeeRow[] = [];
  let create = 0;
  let skip = 0;
  let reject = 0;

  for (const v of validated) {
    if (v.status === "ERROR" || v.status === "DUPLICATE_IN_FILE") {
      reject++;
      const planned: PlannedFeeRow = {
        rowNumber: v.rowNumber,
        action: "REJECT",
        reason: v.errors.join(" "),
        data: v.data,
      };
      rows.push(planned);
      quarantined.push(planned);
      continue;
    }

    const studentId = resolveStudentId(v.data, config, index);
    if (config.target === "STUDENT_FEE" || config.target === "RECEIPT") {
      if (!studentId) {
        reject++;
        const planned: PlannedFeeRow = {
          rowNumber: v.rowNumber,
          action: "REJECT",
          reason: "No matching student found by reliable identifier in this institution.",
          data: v.data,
        };
        rows.push(planned);
        quarantined.push(planned);
        continue;
      }
    }

const keys = deriveImportKeys(v.data, institutionId);

    if (
      (keys.receiptNumber && existing.receiptNumbers.has(normKey(keys.receiptNumber))) ||
      (keys.invoiceNumber && existing.invoiceNumbers.has(normKey(keys.invoiceNumber))) ||
      (keys.transactionRef && existing.transactionRefs.has(normKey(keys.transactionRef)))
    ) {
      skip++;
      rows.push({
        rowNumber: v.rowNumber,
        action: "SKIP",
        reason: "Already imported (idempotent skip).",
        matchedStudentId: studentId,
        data: v.data,
      });
      continue;
    }

    create++;
    rows.push({
      rowNumber: v.rowNumber,
      action: "CREATE",
      reason: "Ready to import.",
      matchedStudentId: studentId,
      data: v.data,
    });
  }

  return { total: validated.length, create, skip, reject, rows, quarantined };
}

export function emptyExistingKeyIndex(): ExistingKeyIndex {
  return {
    admissionNumbers: new Set(),
    rollNumbers: new Set(),
    studentUniqueIds: new Set(),
    receiptNumbers: new Set(),
    invoiceNumbers: new Set(),
    transactionRefs: new Set(),
  };
}