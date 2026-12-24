import crypto from "node:crypto";
import { DivisionStatus, DivisionType } from "@prisma/client";
import db from "@/lib/db";
import {
  DIVISION_TYPE_LABELS,
  getDefaultDivisionTypeForInstitution,
  isDivisionTypeAllowedForInstitution,
  validateInstitutionDivisionCombination,
  type AuthoritativeDivisionType,
} from "@/lib/institution-type-config";

type DivisionDbClient = Omit<
  typeof db,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends"
>;

export interface DefaultInstitutionDivisionSummary {
  id: string;
  code: string;
  name: string;
  type: DivisionType;
  status: DivisionStatus;
  isDefault: boolean;
}

const DIVISION_DISPLAY_NAMES: Record<AuthoritativeDivisionType, string> = {
  MONTESSORI: "Montessori Wing",
  SCHOOL: "School Wing",
  HIGHER_SECONDARY: "Higher Secondary Wing",
  COLLEGE: "College Wing",
  ACADEMY: "Academy Wing",
};

const DIVISION_CODE_PREFIX: Record<AuthoritativeDivisionType, string> = {
  MONTESSORI: "MONT",
  SCHOOL: "SCH",
  HIGHER_SECONDARY: "HSEC",
  COLLEGE: "COL",
  ACADEMY: "ACAD",
};

function sanitizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

/**
 * Resolves the authoritative active default educational division for an institution
 * directly from PostgreSQL (never trusting client cookies or query parameters).
 */
export async function getDefaultInstitutionDivisionSummary(
  institutionId: string,
  client: DivisionDbClient = db
): Promise<DefaultInstitutionDivisionSummary | null> {
  if (!institutionId) return null;
  try {
    const row = await client.institutionDivision.findFirst({
      where: { institutionId, status: DivisionStatus.ACTIVE },
      select: {
        id: true,
        code: true,
        name: true,
        type: true,
        status: true,
        isDefault: true,
      },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    });
    return row ?? null;
  } catch {
    return null;
  }
}

/**
 * Ensures the institution has an authoritative default educational division matching
 * the Super-Admin-selected (institutionType, divisionType) combination without
 * destroying any existing historical records on other divisions.
 */
export async function ensureAuthoritativeInstitutionDivision(
  params: {
    institutionId: string;
    institutionName: string;
    institutionSlug?: string | null;
    institutionType?: string | null;
    divisionType?: string | null;
    category?: string | null;
  },
  client: DivisionDbClient = db
): Promise<DefaultInstitutionDivisionSummary> {
  const validation = validateInstitutionDivisionCombination(
    params.institutionType,
    params.divisionType,
    params.category
  );
  if (!validation.valid) {
    throw new Error(validation.error || "Unsupported institution and educational division combination.");
  }

  const targetType = validation.divisionType as DivisionType;
  const existingDivisions = await client.institutionDivision.findMany({
    where: { institutionId: params.institutionId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });

  // 1. If an active division already has the target type, promote it to default cleanly.
  const matchingActive = existingDivisions.find(
    (d) => d.type === targetType && d.status === DivisionStatus.ACTIVE
  );
  if (matchingActive) {
    if (!matchingActive.isDefault) {
      await client.institutionDivision.updateMany({
        where: { institutionId: params.institutionId, isDefault: true, NOT: { id: matchingActive.id } },
        data: { isDefault: false },
      });
      await client.institutionDivision.update({
        where: { id: matchingActive.id },
        data: { isDefault: true },
      });
    }
    return {
      id: matchingActive.id,
      code: matchingActive.code,
      name: matchingActive.name,
      type: matchingActive.type,
      status: matchingActive.status,
      isDefault: true,
    };
  }

  // 2. If there is a single empty default division (e.g., freshly created/unpopulated), update its type in place.
  const currentDefault = existingDivisions.find(
    (d) => d.isDefault && d.status !== DivisionStatus.ARCHIVED
  );
  if (currentDefault) {
    const classCount = await client.class.count({
      where: { institutionId: params.institutionId, divisionId: currentDefault.id },
    });
    const deptCount = await client.department.count({
      where: { institutionId: params.institutionId, divisionId: currentDefault.id },
    });
    const courseCount = await client.course.count({
      where: { institutionId: params.institutionId, divisionId: currentDefault.id },
    });
    const studentCount = await client.student.count({
      where: { institutionId: params.institutionId, currentDivisionId: currentDefault.id },
    });

    if (classCount + deptCount + courseCount + studentCount === 0) {
      const updated = await client.institutionDivision.update({
        where: { id: currentDefault.id },
        data: {
          type: targetType,
          status: DivisionStatus.ACTIVE,
          isDefault: true,
          description: `Configured centrally by Super Admin (${DIVISION_TYPE_LABELS[validation.divisionType]})`,
        },
        select: {
          id: true,
          code: true,
          name: true,
          type: true,
          status: true,
          isDefault: true,
        },
      });
      return updated;
    }

    // Preserve linked data on the old division, just unset isDefault (and deactivate if incompatible with new institution type)
    const oldStillAllowed = isDivisionTypeAllowedForInstitution(
      params.institutionType,
      currentDefault.type
    );
    await client.institutionDivision.updateMany({
      where: { institutionId: params.institutionId, isDefault: true },
      data: {
        isDefault: false,
        ...(!oldStillAllowed ? { status: DivisionStatus.INACTIVE } : {}),
      },
    });
  } else {
    // Unset any remaining defaults before creating the authoritative default division
    await client.institutionDivision.updateMany({
      where: { institutionId: params.institutionId, isDefault: true },
      data: { isDefault: false },
    });
  }

  // 3. Create a fresh authoritative default division for the institution
  const prefix = DIVISION_CODE_PREFIX[validation.divisionType] || "DIV";
  const usedCodes = new Set(existingDivisions.map((d) => d.code.toUpperCase()));
  let code = `${prefix}-MAIN`;
  if (usedCodes.has(code)) {
    code = `${prefix}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  }

  const baseSlug = sanitizeSlug(
    `${params.institutionSlug || params.institutionName || "campus"}-${validation.divisionType.toLowerCase()}`
  );
  const usedSlugs = new Set(existingDivisions.map((d) => d.slug.toLowerCase()));
  let slug = baseSlug || `div-${crypto.randomBytes(2).toString("hex")}`;
  if (usedSlugs.has(slug)) {
    slug = `${slug}-${crypto.randomBytes(2).toString("hex")}`;
  }

  const created = await client.institutionDivision.create({
    data: {
      institutionId: params.institutionId,
      name: `${DIVISION_DISPLAY_NAMES[validation.divisionType]}`,
      code,
      slug,
      type: targetType,
      status: DivisionStatus.ACTIVE,
      isDefault: true,
      description: `Configured centrally by Super Admin (${DIVISION_TYPE_LABELS[validation.divisionType]})`,
    },
    select: {
      id: true,
      code: true,
      name: true,
      type: true,
      status: true,
      isDefault: true,
    },
  });

  return created;
}

/**
 * Normalizes a requested category/division pair cleanly during Super Admin updates.
 */
export function resolveCategoryForDivision(
  institutionType: string,
  divisionType?: string | null,
  currentCategory?: string | null
): string | null {
  const effectiveDivision =
    divisionType || getDefaultDivisionTypeForInstitution(institutionType, currentCategory);
  if (institutionType === "SCHOOL") {
    if (effectiveDivision === "MONTESSORI") return "Montessori";
    if (effectiveDivision === "SCHOOL") return currentCategory === "School / Montessori" ? "School / Montessori" : "School";
    if (effectiveDivision === "HIGHER_SECONDARY") return "School";
  }
  return currentCategory?.trim() || null;
}
