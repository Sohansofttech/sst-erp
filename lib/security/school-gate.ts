import db from "@/lib/db";
import { prisma as platformDb } from "@/lib/super-admin/prisma";
import { ForbiddenError } from "@/lib/auth/errors";
import {
  normalizeInstitutionType,
  type InstitutionTypeKey,
} from "@/lib/institution-type-config";

const inFlightInstitutionTypes = new Map<string, Promise<InstitutionTypeKey>>();

/**
 * Resolves the authoritative InstitutionTypeKey for an institution from the database.
 * Checks tenant `db.institution` first and falls back to `platformDb.platformInstitution`.
 */
export async function getInstitutionTypeById(
  institutionId?: string | null
): Promise<InstitutionTypeKey> {
  if (!institutionId) return "COLLEGE";

  const inFlight = inFlightInstitutionTypes.get(institutionId);
  if (inFlight) return inFlight;

  const lookup = (async (): Promise<InstitutionTypeKey> => {
    try {
      if (typeof (db as any)?.institution?.findUnique === "function") {
        const inst = await (db as any).institution
          .findUnique({
            where: { id: institutionId },
            select: { type: true },
          })
          .catch(() => null);
        if (inst?.type !== undefined && inst?.type !== null) {
          return normalizeInstitutionType(inst.type);
        }
      }
    } catch {
      // Unit tests or minimal environments without DATABASE_URL fall through safely
    }

    try {
      if (typeof (platformDb as any)?.platformInstitution?.findUnique === "function") {
        const platInst = await (platformDb as any).platformInstitution
          .findUnique({
            where: { id: institutionId },
            select: { type: true },
          })
          .catch(() => null);
        if (platInst?.type !== undefined && platInst?.type !== null) {
          return normalizeInstitutionType(platInst.type);
        }
      }
    } catch {
      // Unit tests without SUPER_ADMIN_DATABASE_URL fall through safely
    }

    return "COLLEGE";
  })();

  inFlightInstitutionTypes.set(institutionId, lookup);
  try {
    return await lookup;
  } finally {
    if (inFlightInstitutionTypes.get(institutionId) === lookup) {
      inFlightInstitutionTypes.delete(institutionId);
    }
  }
}

export async function isSchoolInstitutionId(
  institutionId?: string | null
): Promise<boolean> {
  if (!institutionId) return false;
  return (await getInstitutionTypeById(institutionId)) === "SCHOOL";
}

/**
 * Server-side gate for School-only ERP endpoints and services.
 * Throws ForbiddenError (HTTP 403) when called for a College, Academy, or non-school institution.
 */
export async function requireSchoolInstitution(
  institutionId?: string | null,
  featureLabel = "This School ERP feature"
): Promise<InstitutionTypeKey> {
  const kind = await getInstitutionTypeById(institutionId);
  if (kind !== "SCHOOL") {
    throw new ForbiddenError(
      `Forbidden: ${featureLabel} is only available for School / Montessori institutions.`
    );
  }
  return kind;
}

/**
 * Uses an already-resolved institutionType when available, falling back to DB lookup.
 */
export async function assertSchoolInstitutionContext(
  institutionType: InstitutionTypeKey | undefined,
  institutionId?: string | null,
  featureLabel = "This School ERP feature"
): Promise<InstitutionTypeKey> {
  if (institutionType !== undefined) {
    if (institutionType !== "SCHOOL") {
      throw new ForbiddenError(
        `Forbidden: ${featureLabel} is only available for School / Montessori institutions.`
      );
    }
    return institutionType;
  }
  return requireSchoolInstitution(institutionId, featureLabel);
}
