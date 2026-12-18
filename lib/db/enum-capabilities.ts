import db from "@/lib/db";

export class EnumMigrationPendingError extends Error {
  statusCode = 503;
  code = "SCHEMA_MIGRATION_PENDING";

  constructor(message: string) {
    super(message);
    this.name = "EnumMigrationPendingError";
  }
}

export class InvalidEnumValueError extends Error {
  statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = "InvalidEnumValueError";
  }
}

export type LiveEnumLabelMap = Record<string, Set<string>>;

const TRACKED_ENUMS = [
  "PromotionBatchStatus",
  "PromotionDecision",
  "PromotionRecordStatus",
  "CertificateType",
  "CertificateApplicationStatus",
  "IssuedCertificateStatus",
  "DepartmentStatus",
  "SectionStatus",
] as const;

let cachedLabels: LiveEnumLabelMap | null = null;
let pendingProbe: Promise<LiveEnumLabelMap> | null = null;

export function resetEnumCapabilitiesForTests(mockLabels?: LiveEnumLabelMap | null) {
  cachedLabels = mockLabels ?? null;
  pendingProbe = null;
}

export async function getLiveEnumLabels(): Promise<LiveEnumLabelMap> {
  if (cachedLabels) return cachedLabels;
  if (pendingProbe) return pendingProbe;

  pendingProbe = (async () => {
    try {
      const rows = await db.$queryRawUnsafe<Array<{ enum_name: string; enumlabel: string }>>(
        `SELECT t.typname AS enum_name, e.enumlabel
         FROM pg_type t
         JOIN pg_enum e ON t.oid = e.enumtypid
         JOIN pg_namespace n ON n.oid = t.typnamespace
         WHERE n.nspname = 'public' AND t.typname = ANY($1)
         ORDER BY t.typname, e.enumsortorder`,
        [...TRACKED_ENUMS],
      );

      const map: LiveEnumLabelMap = {};
      for (const name of TRACKED_ENUMS) map[name] = new Set();
      for (const row of rows) {
        (map[row.enum_name] ??= new Set()).add(row.enumlabel);
      }
      cachedLabels = map;
      return map;
    } finally {
      pendingProbe = null;
    }
  })();

  return pendingProbe;
}

const PROMOTION_BATCH_STATUS_ALL = new Set([
  "DRAFT",
  "IN_REVIEW",
  "ELIGIBILITY_CHECKED",
  "UNDER_REVIEW",
  "APPROVED",
  "EXECUTING",
  "COMPLETED",
  "EXECUTED",
  "REJECTED",
  "CANCELLED",
]);

const PROMOTION_BATCH_SYNONYMS: Record<string, string[]> = {
  UNDER_REVIEW: ["IN_REVIEW"],
  IN_REVIEW: ["UNDER_REVIEW"],
};

const CERTIFICATE_TYPE_ALL = new Set([
  "BONAFIDE",
  "BONAFIDE_CERTIFICATE",
  "TRANSFER_CERTIFICATE",
  "TRANSFER_CERTIFICATE_TC",
  "CHARACTER",
  "CHARACTER_CERTIFICATE",
  "COURSE_COMPLETION",
  "COURSE_COMPLETION_CERTIFICATE",
  "DEGREE",
  "PROVISIONAL_DEGREE",
  "PROVISIONAL_DEGREE_CERTIFICATE",
  "DEGREE_CERTIFICATE",
  "MIGRATION_CERTIFICATE",
  "RANK_CERTIFICATE",
  "TRANSCRIPT",
  "TRANSCRIPT_SUMMARY",
  "TRANSCRIPT_ACADEMIC_RECORD",
  "STUDY_CERTIFICATE",
  "MEDIUM_OF_INSTRUCTION_CERTIFICATE",
  "SEMESTER_GRADE_CARD",
  "STUDENT_CONDUCT_CERTIFICATE",
  "FEE_CLEARANCE_CERTIFICATE",
  "HOSTEL_CLEARANCE_CERTIFICATE",
  "CUSTOM_CERTIFICATE",
  "CUSTOM",
  "OTHER",
]);

const CERTIFICATE_TYPE_SYNONYMS: Record<string, string[]> = {
  BONAFIDE_CERTIFICATE: ["BONAFIDE"],
  TRANSFER_CERTIFICATE_TC: ["TRANSFER_CERTIFICATE"],
  CHARACTER_CERTIFICATE: ["CHARACTER"],
  CHARACTER: ["CHARACTER_CERTIFICATE"],
  COURSE_COMPLETION_CERTIFICATE: ["COURSE_COMPLETION"],
  PROVISIONAL_DEGREE_CERTIFICATE: ["PROVISIONAL_DEGREE"],
  DEGREE_CERTIFICATE: ["DEGREE"],
  DEGREE: ["DEGREE_CERTIFICATE"],
  TRANSCRIPT_SUMMARY: ["TRANSCRIPT"],
  TRANSCRIPT_ACADEMIC_RECORD: ["TRANSCRIPT"],
  STUDY_CERTIFICATE: ["CUSTOM"],
  MEDIUM_OF_INSTRUCTION_CERTIFICATE: ["CUSTOM"],
  SEMESTER_GRADE_CARD: ["TRANSCRIPT", "CUSTOM"],
  STUDENT_CONDUCT_CERTIFICATE: ["CHARACTER", "CUSTOM"],
  FEE_CLEARANCE_CERTIFICATE: ["CUSTOM"],
  HOSTEL_CLEARANCE_CERTIFICATE: ["CUSTOM"],
  CUSTOM_CERTIFICATE: ["CUSTOM"],
  TRANSCRIPT: ["TRANSCRIPT_SUMMARY"],
  OTHER: ["CUSTOM"],
  CUSTOM: ["OTHER"],
};

const ISSUED_CERTIFICATE_STATUS_ALL = new Set([
  "ACTIVE",
  "REISSUED",
  "SUPERSEDED",
  "REVOKED",
  "EXPIRED",
]);

const ISSUED_CERTIFICATE_STATUS_SYNONYMS: Record<string, string[]> = {
  REISSUED: ["SUPERSEDED"],
  SUPERSEDED: ["REISSUED"],
};

export function resolveCompatibleEnumLabel(params: {
  enumName: string;
  rawValue: string;
  allowedValues: Set<string>;
  synonyms: Record<string, string[]>;
  liveLabels: LiveEnumLabelMap;
  migrationMessage: string;
}): string {
  const normalized = String(params.rawValue || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");

  if (!normalized || !params.allowedValues.has(normalized)) {
    throw new InvalidEnumValueError(
      `Invalid value "${params.rawValue}" for ${params.enumName}.`,
    );
  }

  const liveSet = params.liveLabels[params.enumName];
  if (!liveSet || liveSet.size === 0 || liveSet.has(normalized)) {
    return normalized;
  }

  for (const synonym of params.synonyms[normalized] ?? []) {
    if (liveSet.has(synonym)) {
      return synonym;
    }
  }

  throw new EnumMigrationPendingError(params.migrationMessage);
}

export async function resolvePromotionBatchStatusForDb(value: string): Promise<string> {
  const liveLabels = await getLiveEnumLabels();
  return resolveCompatibleEnumLabel({
    enumName: "PromotionBatchStatus",
    rawValue: value,
    allowedValues: PROMOTION_BATCH_STATUS_ALL,
    synonyms: PROMOTION_BATCH_SYNONYMS,
    liveLabels,
    migrationMessage: `Promotion batch status "${value}" requires pending database enum migration.`,
  });
}

export async function resolveCertificateTypeForDb(value: string): Promise<string> {
  const liveLabels = await getLiveEnumLabels();
  return resolveCompatibleEnumLabel({
    enumName: "CertificateType",
    rawValue: value,
    allowedValues: CERTIFICATE_TYPE_ALL,
    synonyms: CERTIFICATE_TYPE_SYNONYMS,
    liveLabels,
    migrationMessage: `Certificate type "${value}" requires pending database enum migration.`,
  });
}

export async function resolveIssuedCertificateStatusForDb(value: string): Promise<string> {
  const liveLabels = await getLiveEnumLabels();
  return resolveCompatibleEnumLabel({
    enumName: "IssuedCertificateStatus",
    rawValue: value,
    allowedValues: ISSUED_CERTIFICATE_STATUS_ALL,
    synonyms: ISSUED_CERTIFICATE_STATUS_SYNONYMS,
    liveLabels,
    migrationMessage: `Certificate status "${value}" requires pending database enum migration.`,
  });
}
