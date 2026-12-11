import type { Prisma } from "@prisma/client";

export type ProfileCorrectionSection = "PERSONAL" | "FATHER" | "MOTHER" | "GUARDIAN";

export interface ProfileCorrectionFieldDef {
  key: ProfileCorrectionFieldKey;
  label: string;
  section: ProfileCorrectionSection;
  kind: "text" | "email" | "phone" | "bloodGroup";
}

export type ProfileCorrectionFieldKey =
  | "proposedBloodGroup"
  | "proposedEmail"
  | "proposedPhone"
  | "proposedEmergencyPhone"
  | "proposedAddressLine"
  | "proposedCity"
  | "proposedState"
  | "proposedPincode"
  | "proposedCategory"
  | "proposedDepartment"
  | "proposedFatherName"
  | "proposedFatherPhone"
  | "proposedFatherEmail"
  | "proposedFatherOccupation"
  | "proposedFatherAddress"
  | "proposedMotherName"
  | "proposedMotherPhone"
  | "proposedMotherEmail"
  | "proposedMotherOccupation"
  | "proposedMotherAddress"
  | "proposedGuardianName"
  | "proposedGuardianRelationship"
  | "proposedGuardianPhone"
  | "proposedGuardianEmail"
  | "proposedGuardianOccupation";

export const PROFILE_CORRECTION_FIELDS: readonly ProfileCorrectionFieldDef[] = [
  { key: "proposedBloodGroup", label: "Blood Group", section: "PERSONAL", kind: "bloodGroup" },
  { key: "proposedEmail", label: "Email Address", section: "PERSONAL", kind: "email" },
  { key: "proposedPhone", label: "Phone Number", section: "PERSONAL", kind: "phone" },
  { key: "proposedEmergencyPhone", label: "Emergency Phone", section: "PERSONAL", kind: "phone" },
  { key: "proposedAddressLine", label: "Residential Address", section: "PERSONAL", kind: "text" },
  { key: "proposedCity", label: "City / Town", section: "PERSONAL", kind: "text" },
  { key: "proposedState", label: "State", section: "PERSONAL", kind: "text" },
  { key: "proposedPincode", label: "Pincode", section: "PERSONAL", kind: "text" },
  { key: "proposedCategory", label: "Category", section: "PERSONAL", kind: "text" },
  { key: "proposedDepartment", label: "Department", section: "PERSONAL", kind: "text" },
  { key: "proposedFatherName", label: "Father's Name", section: "FATHER", kind: "text" },
  { key: "proposedFatherPhone", label: "Father's Phone Number", section: "FATHER", kind: "phone" },
  { key: "proposedFatherEmail", label: "Father's Email", section: "FATHER", kind: "email" },
  { key: "proposedFatherOccupation", label: "Father's Occupation", section: "FATHER", kind: "text" },
  { key: "proposedFatherAddress", label: "Father's Address", section: "FATHER", kind: "text" },
  { key: "proposedMotherName", label: "Mother's Name", section: "MOTHER", kind: "text" },
  { key: "proposedMotherPhone", label: "Mother's Phone Number", section: "MOTHER", kind: "phone" },
  { key: "proposedMotherEmail", label: "Mother's Email", section: "MOTHER", kind: "email" },
  { key: "proposedMotherOccupation", label: "Mother's Occupation", section: "MOTHER", kind: "text" },
  { key: "proposedMotherAddress", label: "Mother's Address", section: "MOTHER", kind: "text" },
  { key: "proposedGuardianName", label: "Guardian Name", section: "GUARDIAN", kind: "text" },
  { key: "proposedGuardianRelationship", label: "Guardian Relationship", section: "GUARDIAN", kind: "text" },
  { key: "proposedGuardianPhone", label: "Guardian Phone Number", section: "GUARDIAN", kind: "phone" },
  { key: "proposedGuardianEmail", label: "Guardian Email", section: "GUARDIAN", kind: "email" },
  { key: "proposedGuardianOccupation", label: "Guardian Occupation", section: "GUARDIAN", kind: "text" },
] as const;

export const ALLOWED_BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

const FIELD_MAP = new Map<string, ProfileCorrectionFieldDef>(
  PROFILE_CORRECTION_FIELDS.map((f) => [f.key, f]),
);

// Legacy alias support for backward compatibility
const LEGACY_KEY_ALIASES: Record<string, ProfileCorrectionFieldKey> = {
  proposedEmergencyContact: "proposedEmergencyPhone",
};

const ALLOWED_META_KEYS = new Set([
  "reason",
  "supportingDocument",
  "currentValues",
  ...LEGACY_KEY_ALIASES ? Object.keys(LEGACY_KEY_ALIASES) : [],
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_REGEX.test(value);
}

export function isValidPhone(value: string): boolean {
  if (value.length > 25) return false;
  if (!/^[+\d\s()-]+$/.test(value)) return false;
  const digits = value.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

export function normalizeBloodGroup(value: string): string | null {
  const normalized = value.trim().toUpperCase().replace(/\s+/g, "");
  return (ALLOWED_BLOOD_GROUPS as readonly string[]).includes(normalized) ? normalized : null;
}

export interface SupportingDocumentMeta {
  fileName: string;
  fileUrl: string;
  contentType: string;
  fileSize: number;
}

export type ProfileCorrectionProposedValues = Partial<Record<ProfileCorrectionFieldKey, string>>;

export interface ValidatedProfileCorrectionPayload {
  proposedValues: ProfileCorrectionProposedValues;
  reason: string;
  supportingDocument?: SupportingDocumentMeta;
}

export function validateAndNormalizeProfileCorrection(
  rawInput: Record<string, unknown>,
): { ok: true; data: ValidatedProfileCorrectionPayload } | { ok: false; error: string } {
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
    return { ok: false, error: "Invalid request payload." };
  }

  for (const key of Object.keys(rawInput)) {
    if (!FIELD_MAP.has(key) && !ALLOWED_META_KEYS.has(key)) {
      return { ok: false, error: `Unsupported field in correction request: ${key}` };
    }
  }

  const rawReason = typeof rawInput.reason === "string" ? rawInput.reason.trim() : "";
  if (rawReason.length < 3 || rawReason.length > 1000) {
    return {
      ok: false,
      error: "Reason for correction is required (between 3 and 1000 characters).",
    };
  }

  const proposedValues: ProfileCorrectionProposedValues = {};

  const normalizedInput: Record<string, unknown> = { ...rawInput };
  for (const [legacyKey, canonicalKey] of Object.entries(LEGACY_KEY_ALIASES)) {
    if (
      normalizedInput[legacyKey] !== undefined &&
      normalizedInput[canonicalKey] === undefined
    ) {
      normalizedInput[canonicalKey] = normalizedInput[legacyKey];
    }
  }

  for (const field of PROFILE_CORRECTION_FIELDS) {
    const rawVal = normalizedInput[field.key];
    if (rawVal === undefined || rawVal === null) continue;
    if (typeof rawVal !== "string") {
      return { ok: false, error: `${field.label} must be a text value.` };
    }
    const trimmed = rawVal.trim();
    if (!trimmed) continue;

    if (field.kind === "email") {
      if (!isValidEmail(trimmed)) {
        return { ok: false, error: `Invalid email address for ${field.label}.` };
      }
      proposedValues[field.key] = trimmed.toLowerCase();
    } else if (field.kind === "phone") {
      if (!isValidPhone(trimmed)) {
        return {
          ok: false,
          error: `Invalid phone number for ${field.label}. Enter 7 to 15 digits.`,
        };
      }
      proposedValues[field.key] = trimmed;
    } else if (field.kind === "bloodGroup") {
      const normalized = normalizeBloodGroup(trimmed);
      if (!normalized) {
        return {
          ok: false,
          error: `Invalid blood group. Allowed values: ${ALLOWED_BLOOD_GROUPS.join(", ")}.`,
        };
      }
      proposedValues[field.key] = normalized;
    } else {
      if (trimmed.length > 300) {
        return { ok: false, error: `${field.label} must be at most 300 characters.` };
      }
      proposedValues[field.key] = trimmed;
    }
  }

  if (Object.keys(proposedValues).length === 0) {
    return {
      ok: false,
      error: "Please provide at least one field to correct.",
    };
  }

  let supportingDocument: SupportingDocumentMeta | undefined;
  if (rawInput.supportingDocument !== undefined && rawInput.supportingDocument !== null) {
    const doc = rawInput.supportingDocument as Record<string, unknown>;
    if (
      typeof doc !== "object" ||
      typeof doc.fileName !== "string" ||
      typeof doc.fileUrl !== "string" ||
      typeof doc.contentType !== "string" ||
      typeof doc.fileSize !== "number"
    ) {
      return { ok: false, error: "Invalid supporting document metadata." };
    }
    supportingDocument = {
      fileName: doc.fileName.slice(0, 180),
      fileUrl: doc.fileUrl,
      contentType: doc.contentType,
      fileSize: doc.fileSize,
    };
  }

  return {
    ok: true,
    data: {
      proposedValues,
      reason: rawReason,
      ...(supportingDocument ? { supportingDocument } : {}),
    },
  };
}

export interface StudentProfileSnapshotSource {
  bloodGroup?: string | null;
  institutionalEmail?: string | null;
  email?: string | null;
  phone?: string | null;
  emergencyPhone?: string | null;
  emergencyContact?: string | null;
  addressLine?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  postalCode?: string | null;
  category?: string | null;
  currentDepartment?: { name?: string | null } | null;
  user?: { email?: string | null; phone?: string | null } | null;
  guardianLinks?: Array<{
    relationship?: string | null;
    guardianAccount?: {
      fullName?: string | null;
      phone?: string | null;
      relationship?: string | null;
      occupation?: string | null;
      address?: string | null;
      user?: { email?: string | null } | null;
    } | null;
  }>;
}

export function buildStudentCurrentValues(
  student: StudentProfileSnapshotSource | null | undefined,
): ProfileCorrectionProposedValues {
  if (!student) return {};
  const links = Array.isArray(student.guardianLinks) ? student.guardianLinks : [];
  const father = links.find((g) => String(g.relationship || "").toUpperCase() === "FATHER");
  const mother = links.find((g) => String(g.relationship || "").toUpperCase() === "MOTHER");
  const other = links.find(
    (g) => !["FATHER", "MOTHER"].includes(String(g.relationship || "").toUpperCase()),
  );

  return {
    proposedBloodGroup: student.bloodGroup || "",
    proposedEmail: student.institutionalEmail || student.email || student.user?.email || "",
    proposedPhone: student.phone || student.user?.phone || "",
    proposedEmergencyPhone: student.emergencyPhone || student.emergencyContact || "",
    proposedAddressLine: student.addressLine || "",
    proposedCity: student.city || "",
    proposedState: student.state || "",
    proposedPincode: student.pincode || student.postalCode || "",
    proposedCategory: student.category || "",
    proposedDepartment: student.currentDepartment?.name || "",
    proposedFatherName: father?.guardianAccount?.fullName || "",
    proposedFatherPhone: father?.guardianAccount?.phone || "",
    proposedFatherEmail: father?.guardianAccount?.user?.email || "",
    proposedFatherOccupation: father?.guardianAccount?.occupation || "",
    proposedFatherAddress: father?.guardianAccount?.address || "",
    proposedMotherName: mother?.guardianAccount?.fullName || "",
    proposedMotherPhone: mother?.guardianAccount?.phone || "",
    proposedMotherEmail: mother?.guardianAccount?.user?.email || "",
    proposedMotherOccupation: mother?.guardianAccount?.occupation || "",
    proposedMotherAddress: mother?.guardianAccount?.address || "",
    proposedGuardianName: other?.guardianAccount?.fullName || "",
    proposedGuardianRelationship: other?.relationship || other?.guardianAccount?.relationship || "",
    proposedGuardianPhone: other?.guardianAccount?.phone || "",
    proposedGuardianEmail: other?.guardianAccount?.user?.email || "",
    proposedGuardianOccupation: other?.guardianAccount?.occupation || "",
  };
}

export interface ProfileCorrectionChangeItem {
  key: ProfileCorrectionFieldKey;
  label: string;
  section: ProfileCorrectionSection;
  currentValue: string;
  requestedValue: string;
}

export interface ParsedProfileCorrectionSummary {
  reason: string;
  supportingDocument: SupportingDocumentMeta | null;
  changes: ProfileCorrectionChangeItem[];
}

export function parseProfileCorrectionSummary(
  requestedDataJson: string | null | undefined,
): ParsedProfileCorrectionSummary {
  let raw: Record<string, unknown> = {};
  try {
    raw = requestedDataJson ? (JSON.parse(requestedDataJson) as Record<string, unknown>) : {};
  } catch {
    raw = {};
  }

  const currentValues =
    raw.currentValues && typeof raw.currentValues === "object"
      ? (raw.currentValues as Record<string, unknown>)
      : {};

  const normalizedRaw: Record<string, unknown> = { ...raw };
  for (const [legacyKey, canonicalKey] of Object.entries(LEGACY_KEY_ALIASES)) {
    if (normalizedRaw[legacyKey] !== undefined && normalizedRaw[canonicalKey] === undefined) {
      normalizedRaw[canonicalKey] = normalizedRaw[legacyKey];
    }
  }

  const changes: ProfileCorrectionChangeItem[] = [];
  for (const field of PROFILE_CORRECTION_FIELDS) {
    const reqVal = normalizedRaw[field.key];
    if (typeof reqVal === "string" && reqVal.trim()) {
      const curVal = currentValues[field.key];
      changes.push({
        key: field.key,
        label: field.label,
        section: field.section,
        currentValue: typeof curVal === "string" && curVal.trim() ? curVal.trim() : "—",
        requestedValue: reqVal.trim(),
      });
    }
  }

  const doc =
    raw.supportingDocument && typeof raw.supportingDocument === "object"
      ? (raw.supportingDocument as SupportingDocumentMeta)
      : null;

  return {
    reason: typeof raw.reason === "string" ? raw.reason : "",
    supportingDocument: doc,
    changes,
  };
}

export const ONE_TIME_LOCKED_CORRECTION_LABELS = {
  proposedPhone: "Phone Number",
  proposedEmail: "Email Address",
  proposedFatherPhone: "Father's Phone",
  proposedFatherEmail: "Father's Email",
  proposedMotherPhone: "Mother's Phone",
  proposedMotherEmail: "Mother's Email",
} as const;

export type OneTimeLockedCorrectionKey = keyof typeof ONE_TIME_LOCKED_CORRECTION_LABELS;

export type OneTimeLockedCorrectionFields = Record<OneTimeLockedCorrectionKey, boolean>;

export function hasStudentEmailChangeAudit(
  auditRecords: Array<{ newValuesJson?: string | null }>,
): boolean {
  for (const record of auditRecords) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(record.newValuesJson || "{}") as unknown;
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    const raw = parsed as Record<string, unknown>;

    const updatedFields = Array.isArray(raw.updatedFields) ? raw.updatedFields : [];
    if (
      updatedFields.some(
        (field) =>
          field === "email" ||
          field === "institutionalEmail" ||
          field === "proposedEmail",
      ) ||
      ["email", "institutionalEmail", "proposedEmail"].some(
        (field) => typeof raw[field] === "string" && Boolean((raw[field] as string).trim()),
      )
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Student and parent (Father/Mother) phone numbers and emails may each be changed
 * via profile correction at most once (after an APPROVED request). Guardian
 * contacts remain editable across requests.
 */
export function getLockedOneTimeCorrectionFields(
  requests: Array<{ status?: string | null; requestedDataJson?: string | null }>,
): OneTimeLockedCorrectionFields {
  const locked: OneTimeLockedCorrectionFields = {
    proposedPhone: false,
    proposedEmail: false,
    proposedFatherPhone: false,
    proposedFatherEmail: false,
    proposedMotherPhone: false,
    proposedMotherEmail: false,
  };

  const keys = Object.keys(ONE_TIME_LOCKED_CORRECTION_LABELS) as OneTimeLockedCorrectionKey[];

  for (const req of requests) {
    if (String(req.status || "").toUpperCase() !== "APPROVED") continue;
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(req.requestedDataJson || "{}") as Record<string, unknown>;
    } catch {
      continue;
    }

    for (const key of keys) {
      if (!locked[key] && typeof raw[key] === "string" && (raw[key] as string).trim()) {
        locked[key] = true;
      }
    }

    if (keys.every((k) => locked[k])) break;
  }

  return locked;
}

function createConflictError(message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = 409;
  return err;
}

function isPrismaUniqueConstraintError(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === "object" &&
      (err as { code?: unknown }).code === "P2002",
  );
}

async function findUserByEmailInsensitive(
  tx: Prisma.TransactionClient,
  email: string,
) {
  const normalized = email.trim().toLowerCase();
  const userClient = tx.user as unknown as {
    findFirst?: (args: unknown) => Promise<any>;
    findUnique: (args: unknown) => Promise<any>;
  };

  if (typeof userClient.findFirst === "function") {
    return userClient.findFirst({
      where: { email: { equals: normalized, mode: "insensitive" } },
      include: { guardianAccount: true },
    });
  }

  return userClient.findUnique({
    where: { email: normalized },
    include: { guardianAccount: true },
  });
}

async function findGuardianAccountByUserId(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  const gaClient = tx.guardianAccount as unknown as {
    findUnique?: (args: unknown) => Promise<any>;
    findFirst: (args: unknown) => Promise<any>;
  };

  if (typeof gaClient.findUnique === "function") {
    return gaClient.findUnique({
      where: { userId },
    });
  }

  return gaClient.findFirst({
    where: { userId },
  });
}

type ExistingGuardianLinkWithAccount = {
  id: string;
  relationship: string | null;
  guardianAccount: {
    id: string;
    institutionId: string;
    userId: string;
    fullName: string;
    phone: string;
    occupation: string | null;
    address: string | null;
    user: { email: string | null } | null;
  } | null;
};

async function upsertGuardianForStudentInTx(
  tx: Prisma.TransactionClient,
  params: {
    institutionId: string;
    studentId: string;
    targetRelationship: "FATHER" | "MOTHER" | "GUARDIAN";
    fullName?: string;
    phone?: string;
    email?: string;
    occupation?: string;
    address?: string;
    customRelationshipLabel?: string;
    existingLinks?: ExistingGuardianLinkWithAccount[];
  },
) {
  const {
    institutionId,
    studentId,
    targetRelationship,
    fullName,
    phone,
    occupation,
    address,
    customRelationshipLabel,
  } = params;
  const email = typeof params.email === "string" && params.email.trim()
    ? params.email.trim().toLowerCase()
    : undefined;

  if (!fullName && !phone && !email && !occupation && !address && !customRelationshipLabel) {
    return;
  }

  const existingLinks =
    params.existingLinks ??
    (await tx.guardianLink.findMany({
      where: { studentId, institutionId },
      select: {
        id: true,
        relationship: true,
        guardianAccount: {
          select: {
            id: true,
            institutionId: true,
            userId: true,
            fullName: true,
            phone: true,
            occupation: true,
            address: true,
            user: {
              select: {
                email: true,
              },
            },
          },
        },
      },
    }));

  const matchingLink =
    targetRelationship === "GUARDIAN"
      ? existingLinks.find(
          (l) => !["FATHER", "MOTHER"].includes(String(l.relationship || "").toUpperCase()),
        )
      : existingLinks.find(
          (l) => String(l.relationship || "").toUpperCase() === targetRelationship,
        );

  const effectiveRelationLabel =
    targetRelationship === "GUARDIAN"
      ? (customRelationshipLabel || matchingLink?.relationship || "GUARDIAN").trim().toUpperCase()
      : targetRelationship;

  if (matchingLink && matchingLink.guardianAccount) {
    const ga = matchingLink.guardianAccount;
    const nextName = fullName || ga.fullName;
    const nextPhone = phone || ga.phone;

    if (email && email !== String(ga.user?.email || "").trim().toLowerCase()) {
      const emailOwner = await findUserByEmailInsensitive(tx, email);
      if (emailOwner && emailOwner.id !== ga.userId) {
        throw createConflictError(`Email "${email}" is already assigned to another account.`);
      }
      try {
        await tx.user.update({
          where: { id: ga.userId },
          data: {
            email,
            fullName: nextName,
            phone: nextPhone || null,
          },
        });
      } catch (err) {
        if (isPrismaUniqueConstraintError(err)) {
          throw createConflictError(`Email "${email}" is already assigned to another account.`);
        }
        throw err;
      }
    } else if (fullName || phone) {
      await tx.user.update({
        where: { id: ga.userId },
        data: {
          ...(fullName ? { fullName: nextName } : {}),
          ...(phone ? { phone: nextPhone } : {}),
        },
      });
    }

    await tx.guardianAccount.update({
      where: { id: ga.id },
      data: {
        fullName: nextName,
        phone: nextPhone,
        relationship: effectiveRelationLabel,
        ...(occupation ? { occupation } : {}),
        ...(address ? { address } : {}),
      },
    });

    if (targetRelationship === "GUARDIAN" && customRelationshipLabel) {
      await tx.guardianLink.update({
        where: { id: matchingLink.id },
        data: { relationship: effectiveRelationLabel },
      });
    }
    return;
  }

  // No existing link for this relationship: find or create User + GuardianAccount + GuardianLink
  let guardianUser = email
    ? await findUserByEmailInsensitive(tx, email)
    : null;

  if (guardianUser && guardianUser.institutionId && guardianUser.institutionId !== institutionId) {
    throw createConflictError(
      `Cannot link guardian: Account with email "${email}" belongs to another institution.`,
    );
  }

  let guardianAccount = guardianUser?.guardianAccount ?? null;

  if (guardianAccount && guardianAccount.institutionId && guardianAccount.institutionId !== institutionId) {
    throw createConflictError(
      "Cannot link guardian: Guardian account belongs to another institution.",
    );
  }

  if (!guardianUser && phone && fullName) {
    const existingGa = await tx.guardianAccount.findFirst({
      where: {
        institutionId,
        phone,
        fullName: { equals: fullName, mode: "insensitive" },
      },
      include: { user: true },
    });
    if (existingGa) {
      guardianAccount = existingGa;
      guardianUser = existingGa.user ? { ...existingGa.user, guardianAccount: existingGa } : null;
    }
  }

  let createdNewUser = false;
  if (!guardianUser) {
    const safeTag = targetRelationship.toLowerCase();
    const fallbackEmail =
      email ||
      `${safeTag}_${institutionId.slice(0, 8)}_${studentId.slice(0, 8)}_${Date.now().toString(36)}@guardian.internal`;

    try {
      guardianUser = await tx.user.create({
        data: {
          institutionId,
          email: fallbackEmail,
          fullName: fullName || effectiveRelationLabel,
          phone: phone || null,
          role: "PARENT",
          status: "INACTIVE",
          isActive: false,
          passwordHash: null,
        },
        include: { guardianAccount: true },
      });
      createdNewUser = true;
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        throw createConflictError(
          email
            ? `Cannot link guardian: Account with email "${email}" already exists.`
            : "Cannot create guardian account due to a duplicate account conflict.",
        );
      }
      throw err;
    }
  }

  if (!guardianAccount && !createdNewUser) {
    guardianAccount = await findGuardianAccountByUserId(tx, guardianUser.id);
    if (guardianAccount && guardianAccount.institutionId && guardianAccount.institutionId !== institutionId) {
      throw createConflictError(
        "Cannot link guardian: Guardian account belongs to another institution.",
      );
    }
  }

  if (!guardianAccount) {
    try {
      guardianAccount = await tx.guardianAccount.create({
        data: {
          institutionId,
          userId: guardianUser.id,
          fullName: fullName || guardianUser.fullName || effectiveRelationLabel,
          phone: phone || guardianUser.phone || "",
          relationship: effectiveRelationLabel,
          ...(occupation ? { occupation } : {}),
          ...(address ? { address } : {}),
        },
      });
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        throw createConflictError(
          "Cannot create guardian account: A guardian account already exists for this user.",
        );
      }
      throw err;
    }
  }

  await tx.guardianLink.upsert({
    where: {
      guardianAccountId_studentId: {
        guardianAccountId: guardianAccount.id,
        studentId,
      },
    },
    update: {
      relationship: effectiveRelationLabel,
      isVerified: true,
    },
    create: {
      institutionId,
      guardianAccountId: guardianAccount.id,
      studentId,
      relationship: effectiveRelationLabel,
      isVerified: true,
      isPrimary: targetRelationship === "FATHER",
      canAccessPortal: true,
    },
  });
}

export async function applyProfileCorrectionInTransaction(
  tx: Prisma.TransactionClient,
  params: {
    institutionId: string;
    requestUserId: string;
    requestedDataJson: string;
  },
) {
  const { institutionId, requestUserId, requestedDataJson } = params;
  const raw = JSON.parse(requestedDataJson || "{}") as Record<string, unknown>;

  const normalizedRaw: Record<string, unknown> = { ...raw };
  for (const [legacyKey, canonicalKey] of Object.entries(LEGACY_KEY_ALIASES)) {
    if (normalizedRaw[legacyKey] !== undefined && normalizedRaw[canonicalKey] === undefined) {
      normalizedRaw[canonicalKey] = normalizedRaw[legacyKey];
    }
  }

  const student = await tx.student.findFirst({
    where: { userId: requestUserId, institutionId },
    select: { id: true },
  });

  if (!student) {
    throw new Error("Student record not found for profile correction.");
  }

  const studentUpdate: Prisma.StudentUpdateInput = {};
  const userUpdate: Prisma.UserUpdateInput = {};

  if (typeof normalizedRaw.proposedBloodGroup === "string" && normalizedRaw.proposedBloodGroup.trim()) {
    const bg = normalizeBloodGroup(normalizedRaw.proposedBloodGroup);
    if (bg) studentUpdate.bloodGroup = bg;
  }

  if (typeof normalizedRaw.proposedPhone === "string" && normalizedRaw.proposedPhone.trim()) {
    const nextPhone = normalizedRaw.proposedPhone.trim();
    studentUpdate.phone = nextPhone;
    userUpdate.phone = nextPhone;
  }

  if (typeof normalizedRaw.proposedEmergencyPhone === "string" && normalizedRaw.proposedEmergencyPhone.trim()) {
    const phone = normalizedRaw.proposedEmergencyPhone.trim();
    studentUpdate.emergencyPhone = phone;
    studentUpdate.emergencyContact = phone;
  }

  if (typeof normalizedRaw.proposedAddressLine === "string" && normalizedRaw.proposedAddressLine.trim()) {
    studentUpdate.addressLine = normalizedRaw.proposedAddressLine.trim();
  }

  if (typeof normalizedRaw.proposedCategory === "string" && normalizedRaw.proposedCategory.trim()) {
    studentUpdate.category = normalizedRaw.proposedCategory.trim();
  }

  let departmentId: string | undefined;
  if (typeof normalizedRaw.proposedDepartmentId === "string" && normalizedRaw.proposedDepartmentId.trim()) {
    const department = await tx.department.findFirst({
      where: {
        id: normalizedRaw.proposedDepartmentId.trim(),
        institutionId,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    if (!department) {
      throw new Error("Requested department does not exist in this institution.");
    }
    departmentId = department.id;
  } else if (typeof normalizedRaw.proposedDepartment === "string" && normalizedRaw.proposedDepartment.trim()) {
    const departments = await tx.department.findMany({
      where: {
        institutionId,
        status: "ACTIVE",
        name: { equals: normalizedRaw.proposedDepartment.trim(), mode: "insensitive" },
      },
      select: { id: true },
      take: 2,
    });
    if (departments.length !== 1) {
      throw new Error(
        departments.length === 0
          ? "Requested department does not exist in this institution."
          : "Requested department name is ambiguous. Please contact your Institution Admin.",
      );
    }
    departmentId = departments[0].id;
  }
  if (departmentId) {
    studentUpdate.currentDepartment = {
      connect: {
        id_institutionId: {
          id: departmentId,
          institutionId,
        },
      },
    };
  }

  if (typeof normalizedRaw.proposedCity === "string" && normalizedRaw.proposedCity.trim()) {
    studentUpdate.city = normalizedRaw.proposedCity.trim();
  }
  if (typeof normalizedRaw.proposedState === "string" && normalizedRaw.proposedState.trim()) {
    studentUpdate.state = normalizedRaw.proposedState.trim();
  }
  if (typeof normalizedRaw.proposedPincode === "string" && normalizedRaw.proposedPincode.trim()) {
    const pincode = normalizedRaw.proposedPincode.trim();
    studentUpdate.pincode = pincode;
    studentUpdate.postalCode = pincode;
  }

  if (typeof normalizedRaw.proposedEmail === "string" && normalizedRaw.proposedEmail.trim()) {
    const nextEmail = normalizedRaw.proposedEmail.trim().toLowerCase();
    if (!isValidEmail(nextEmail)) {
      throw new Error("Invalid student email address.");
    }
    const existingOwner = await findUserByEmailInsensitive(tx, nextEmail);
    if (existingOwner && existingOwner.id !== requestUserId) {
      throw createConflictError(`Email "${nextEmail}" is already in use by another account.`);
    }
    userUpdate.email = nextEmail;
    studentUpdate.email = nextEmail;
    studentUpdate.institutionalEmail = nextEmail;
  }

  if (Object.keys(userUpdate).length > 0) {
    try {
      await tx.user.update({
        where: { id: requestUserId },
        data: userUpdate,
      });
    } catch (err) {
      if (isPrismaUniqueConstraintError(err)) {
        throw createConflictError("Email is already in use by another account.");
      }
      throw err;
    }
  }

  if (Object.keys(studentUpdate).length > 0) {
    await tx.student.update({
      where: { id: student.id },
      data: studentUpdate,
    });
  }

  const fatherInput = {
    fullName: typeof normalizedRaw.proposedFatherName === "string" ? normalizedRaw.proposedFatherName.trim() : undefined,
    phone: typeof normalizedRaw.proposedFatherPhone === "string" ? normalizedRaw.proposedFatherPhone.trim() : undefined,
    email: typeof normalizedRaw.proposedFatherEmail === "string" ? normalizedRaw.proposedFatherEmail.trim().toLowerCase() : undefined,
    occupation: typeof normalizedRaw.proposedFatherOccupation === "string" ? normalizedRaw.proposedFatherOccupation.trim() : undefined,
    address: typeof normalizedRaw.proposedFatherAddress === "string" ? normalizedRaw.proposedFatherAddress.trim() : undefined,
  };
  const motherInput = {
    fullName: typeof normalizedRaw.proposedMotherName === "string" ? normalizedRaw.proposedMotherName.trim() : undefined,
    phone: typeof normalizedRaw.proposedMotherPhone === "string" ? normalizedRaw.proposedMotherPhone.trim() : undefined,
    email: typeof normalizedRaw.proposedMotherEmail === "string" ? normalizedRaw.proposedMotherEmail.trim().toLowerCase() : undefined,
    occupation: typeof normalizedRaw.proposedMotherOccupation === "string" ? normalizedRaw.proposedMotherOccupation.trim() : undefined,
    address: typeof normalizedRaw.proposedMotherAddress === "string" ? normalizedRaw.proposedMotherAddress.trim() : undefined,
  };
  const guardianInput = {
    fullName: typeof normalizedRaw.proposedGuardianName === "string" ? normalizedRaw.proposedGuardianName.trim() : undefined,
    phone: typeof normalizedRaw.proposedGuardianPhone === "string" ? normalizedRaw.proposedGuardianPhone.trim() : undefined,
    email: typeof normalizedRaw.proposedGuardianEmail === "string" ? normalizedRaw.proposedGuardianEmail.trim().toLowerCase() : undefined,
    occupation: typeof normalizedRaw.proposedGuardianOccupation === "string" ? normalizedRaw.proposedGuardianOccupation.trim() : undefined,
    customRelationshipLabel:
      typeof normalizedRaw.proposedGuardianRelationship === "string"
        ? normalizedRaw.proposedGuardianRelationship.trim()
        : undefined,
  };

  const hasGuardianUpdates =
    Boolean(fatherInput.fullName || fatherInput.phone || fatherInput.email || fatherInput.occupation || fatherInput.address) ||
    Boolean(motherInput.fullName || motherInput.phone || motherInput.email || motherInput.occupation || motherInput.address) ||
    Boolean(
      guardianInput.fullName ||
        guardianInput.phone ||
        guardianInput.email ||
        guardianInput.occupation ||
        guardianInput.customRelationshipLabel,
    );

  // Fetch existing guardian links once per transaction instead of once per parent/guardian section.
  const existingLinks = hasGuardianUpdates
    ? await tx.guardianLink.findMany({
        where: { studentId: student.id, institutionId },
        select: {
          id: true,
          relationship: true,
          guardianAccount: {
            select: {
              id: true,
              institutionId: true,
              userId: true,
              fullName: true,
              phone: true,
              occupation: true,
              address: true,
              user: {
                select: {
                  email: true,
                },
              },
            },
          },
        },
      })
    : undefined;

  await upsertGuardianForStudentInTx(tx, {
    institutionId,
    studentId: student.id,
    targetRelationship: "FATHER",
    ...fatherInput,
    existingLinks,
  });

  await upsertGuardianForStudentInTx(tx, {
    institutionId,
    studentId: student.id,
    targetRelationship: "MOTHER",
    ...motherInput,
    existingLinks,
  });

  await upsertGuardianForStudentInTx(tx, {
    institutionId,
    studentId: student.id,
    targetRelationship: "GUARDIAN",
    ...guardianInput,
    existingLinks,
  });

  return { studentId: student.id, updatedFields: Object.keys(studentUpdate) };
}
