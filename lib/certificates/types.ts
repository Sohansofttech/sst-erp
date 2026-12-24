export interface CanonicalCertificateTypeMeta {
  type: string;
  label: string;
  defaultCode: string;
  defaultBody: string;
}

export const CANONICAL_CERTIFICATE_TYPES: readonly CanonicalCertificateTypeMeta[] = [
  {
    type: "BONAFIDE",
    label: "Bonafide Certificate",
    defaultCode: "BC",
    defaultBody:
      "This is to certify that {{studentName}} (Roll No: {{rollNumber}}) is a bonafide student of this institution pursuing {{courseName}} during {{academicYear}}.",
  },
  {
    type: "TRANSFER_CERTIFICATE",
    label: "Transfer Certificate (TC)",
    defaultCode: "TC",
    defaultBody:
      "This is to certify that {{studentName}} (Roll No: {{rollNumber}}) was a bonafide student of {{courseName}} and is granted this Transfer Certificate.",
  },
  {
    type: "CHARACTER",
    label: "Character Certificate",
    defaultCode: "CC",
    defaultBody:
      "This is to certify that {{studentName}} (Roll No: {{rollNumber}}) bore a good moral character and conduct during enrollment in {{courseName}}.",
  },
  {
    type: "CHARACTER_CERTIFICATE",
    label: "Character Certificate (Formal)",
    defaultCode: "CHC",
    defaultBody:
      "This is to certify that {{studentName}} (Roll No: {{rollNumber}}) exhibited exemplary conduct and character during the course of study.",
  },
  {
    type: "COURSE_COMPLETION",
    label: "Course Completion Certificate",
    defaultCode: "CCC",
    defaultBody:
      "This is to certify that {{studentName}} (Roll No: {{rollNumber}}) has successfully completed the prescribed curriculum for {{courseName}}.",
  },
  {
    type: "DEGREE",
    label: "Degree Certificate",
    defaultCode: "DEG",
    defaultBody:
      "This is to certify that {{studentName}} (Roll No: {{rollNumber}}) has fulfilled all academic requirements for the award of {{courseName}}.",
  },
  {
    type: "PROVISIONAL_DEGREE",
    label: "Provisional Degree Certificate",
    defaultCode: "PDC",
    defaultBody:
      "This is to certify that {{studentName}} (Roll No: {{rollNumber}}) has provisionally qualified for the award of {{courseName}}.",
  },
  {
    type: "DEGREE_CERTIFICATE",
    label: "Degree Certificate (Convocation)",
    defaultCode: "DEGC",
    defaultBody:
      "This is to certify that {{studentName}} (Roll No: {{rollNumber}}) is conferred the degree for {{courseName}}.",
  },
  {
    type: "MIGRATION_CERTIFICATE",
    label: "Migration Certificate",
    defaultCode: "MIG",
    defaultBody:
      "The institution has no objection to {{studentName}} (Roll No: {{rollNumber}}) migrating to another recognized institution/university.",
  },
  {
    type: "RANK_CERTIFICATE",
    label: "Rank Certificate",
    defaultCode: "RNK",
    defaultBody:
      "This is to certify that {{studentName}} (Roll No: {{rollNumber}}) achieved academic distinction in {{courseName}}.",
  },
  {
    type: "TRANSCRIPT",
    label: "Official Transcript",
    defaultCode: "TRN",
    defaultBody:
      "Official academic transcript certifying the coursework and grades earned by {{studentName}} (Roll No: {{rollNumber}}).",
  },
  {
    type: "TRANSCRIPT_SUMMARY",
    label: "Transcript Summary",
    defaultCode: "TRS",
    defaultBody:
      "Summary academic record for {{studentName}} (Roll No: {{rollNumber}}) in {{courseName}}.",
  },
  {
    type: "CUSTOM",
    label: "Custom Certificate",
    defaultCode: "CUST",
    defaultBody:
      "This is to certify that {{studentName}} (Roll No: {{rollNumber}}) is recorded in good standing for the stated institutional purpose.",
  },
  {
    type: "OTHER",
    label: "Other Certificate",
    defaultCode: "OTH",
    defaultBody:
      "Official certificate issued to {{studentName}} (Roll No: {{rollNumber}}) for verified institutional purposes.",
  },
];

const LABEL_BY_TYPE = new Map(CANONICAL_CERTIFICATE_TYPES.map((item) => [item.type, item.label]));
const META_BY_TYPE = new Map(CANONICAL_CERTIFICATE_TYPES.map((item) => [item.type, item]));

const DISPLAY_LABEL_SYNONYMS: Record<string, string> = {
  "BONAFIDE CERTIFICATE": "BONAFIDE",
  BONAFIDE_CERTIFICATE: "BONAFIDE",
  "STUDY CERTIFICATE": "CUSTOM",
  STUDY_CERTIFICATE: "CUSTOM",
  "TRANSFER CERTIFICATE": "TRANSFER_CERTIFICATE",
  "TRANSFER CERTIFICATE (TC)": "TRANSFER_CERTIFICATE",
  TRANSFER_CERTIFICATE_TC: "TRANSFER_CERTIFICATE",
  "CHARACTER CERTIFICATE": "CHARACTER",
  "COURSE COMPLETION CERTIFICATE": "COURSE_COMPLETION",
  "PROVISIONAL DEGREE CERTIFICATE": "PROVISIONAL_DEGREE",
  "MIGRATION CERTIFICATE": "MIGRATION_CERTIFICATE",
  "TRANSCRIPT / ACADEMIC RECORD": "TRANSCRIPT",
  "CUSTOM CERTIFICATE": "CUSTOM",
};

export function normalizeCertificateTypeKey(rawType: string | null | undefined): string {
  const raw = String(rawType || "").trim();
  if (!raw) return "BONAFIDE";
  const upper = raw.toUpperCase();
  if (META_BY_TYPE.has(upper)) return upper;
  if (DISPLAY_LABEL_SYNONYMS[upper]) return DISPLAY_LABEL_SYNONYMS[upper];
  const underscored = upper
    .replace(/[^A-Z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  if (META_BY_TYPE.has(underscored)) return underscored;
  if (DISPLAY_LABEL_SYNONYMS[underscored]) return DISPLAY_LABEL_SYNONYMS[underscored];
  return underscored || "BONAFIDE";
}

export function getCertificateTypeLabel(rawType: string | null | undefined): string {
  const normalized = normalizeCertificateTypeKey(rawType);
  return LABEL_BY_TYPE.get(normalized) || String(rawType || "Certificate");
}

export function getCertificateTypeDefaultMeta(rawType: string | null | undefined): CanonicalCertificateTypeMeta {
  const normalized = normalizeCertificateTypeKey(rawType);
  return META_BY_TYPE.get(normalized) || CANONICAL_CERTIFICATE_TYPES[0];
}

export type CanonicalApplicationStatus =
  | "SUBMITTED"
  | "UNDER_VERIFICATION"
  | "DOCUMENTS_REQUIRED"
  | "APPROVED"
  | "REJECTED"
  | "GENERATED"
  | "ISSUED"
  | "CANCELLED";

const APPLICATION_STATUS_ALIASES: Record<string, CanonicalApplicationStatus> = {
  SUBMITTED: "SUBMITTED",
  UNDER_REVIEW: "UNDER_VERIFICATION",
  UNDER_VERIFICATION: "UNDER_VERIFICATION",
  "UNDER REVIEW": "UNDER_VERIFICATION",
  DOCUMENTS_REQUIRED: "DOCUMENTS_REQUIRED",
  ADDITIONAL_INFO_REQUIRED: "DOCUMENTS_REQUIRED",
  "ADDITIONAL INFO REQUIRED": "DOCUMENTS_REQUIRED",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
  GENERATED: "GENERATED",
  DISPATCHED: "ISSUED",
  ISSUED: "ISSUED",
  CANCELLED: "CANCELLED",
};

export function normalizeApplicationStatusKey(
  rawStatus: string | null | undefined
): CanonicalApplicationStatus | null {
  const raw = String(rawStatus || "").trim().toUpperCase();
  if (!raw) return null;
  if (APPLICATION_STATUS_ALIASES[raw]) return APPLICATION_STATUS_ALIASES[raw];
  const underscored = raw
    .replace(/[^A-Z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  return APPLICATION_STATUS_ALIASES[underscored] ?? null;
}

const ALLOWED_TRANSITIONS: Record<CanonicalApplicationStatus, ReadonlySet<CanonicalApplicationStatus>> = {
  SUBMITTED: new Set(["UNDER_VERIFICATION", "DOCUMENTS_REQUIRED", "APPROVED", "REJECTED", "CANCELLED"]),
  UNDER_VERIFICATION: new Set(["DOCUMENTS_REQUIRED", "APPROVED", "REJECTED", "CANCELLED"]),
  DOCUMENTS_REQUIRED: new Set(["UNDER_VERIFICATION", "APPROVED", "REJECTED", "CANCELLED"]),
  APPROVED: new Set(["GENERATED", "ISSUED", "REJECTED", "CANCELLED"]),
  GENERATED: new Set(["ISSUED", "CANCELLED"]),
  REJECTED: new Set([]),
  ISSUED: new Set([]),
  CANCELLED: new Set([]),
};

export function isValidApplicationTransition(fromRaw: string, toRaw: string): boolean {
  const from = normalizeApplicationStatusKey(fromRaw);
  const to = normalizeApplicationStatusKey(toRaw);
  if (!from || !to) return false;
  return ALLOWED_TRANSITIONS[from]?.has(to) ?? false;
}

export function getAllowedNextApplicationStatuses(fromRaw: string): CanonicalApplicationStatus[] {
  const from = normalizeApplicationStatusKey(fromRaw);
  if (!from) return [];
  return Array.from(ALLOWED_TRANSITIONS[from] ?? []);
}
