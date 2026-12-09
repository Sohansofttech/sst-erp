import type { Prisma } from "@prisma/client";
import db from "@/lib/db";
import { setBoundedMap } from "@/lib/cache/bounded-cache";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPERATIONAL_CACHE_TTL_MS = 20_000;
const operationalStatusCache = new Map<string, { operational: boolean; timestamp: number }>();
const inFlightOperationalChecks = new Map<string, Promise<boolean>>();

export function invalidateInstitutionOperationalCache(institutionId?: string): void {
  if (!institutionId) {
    operationalStatusCache.clear();
    return;
  }
  operationalStatusCache.delete(institutionId);
}

export function isInstitutionLifecycleOperational(status: string | null | undefined): boolean {
  return status === "ACTIVE" || status === "PENDING";
}

export function toApplicationInstitutionLifecycleData(institution: {
  name: string;
  code: string | null;
  slug: string;
  type: string;
  status: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string;
}) {
  return {
    name: institution.name,
    code: institution.code || institution.slug,
    slug: institution.slug,
    type: institution.type,
    status: institution.status,
    email: institution.email,
    phone: institution.phone,
    address: institution.address,
    city: institution.city,
    state: institution.state,
    country: institution.country,
    isActive: !["SUSPENDED", "ARCHIVED"].includes(institution.status),
  };
}

export async function updateInstitutionLifecycle(
  tx: Prisma.TransactionClient,
  institutionId: string,
  data: Prisma.PlatformInstitutionUpdateInput
) {
  const platformInstitution = await tx.platformInstitution.update({
    where: { id: institutionId },
    data,
  });

  // Keep this mapping aligned with syncInstitutionToAppDb: PENDING remains
  // available for onboarding/recovery; suspension and archival disable access.
  const applicationData = toApplicationInstitutionLifecycleData(platformInstitution);

  await tx.institution.upsert({
    where: { id: institutionId },
    create: { id: institutionId, ...applicationData } as Prisma.InstitutionUncheckedCreateInput,
    update: applicationData as Prisma.InstitutionUncheckedUpdateInput,
  });

  invalidateInstitutionOperationalCache(institutionId);
  return platformInstitution;
}

/**
 * Checks both records so stale application rows cannot preserve tenant access.
 * ACTIVE and PENDING are operational under the existing login/onboarding rules.
 * Both UUID and legacy non-UUID institution IDs are validated against the
 * database records; unknown IDs return false.
 */
export async function isInstitutionOperational(institutionId: string): Promise<boolean> {
  if (!institutionId) return false;

  const cached = operationalStatusCache.get(institutionId);
  if (cached && Date.now() - cached.timestamp < OPERATIONAL_CACHE_TTL_MS) {
    return cached.operational;
  }

  const existingInFlight = inFlightOperationalChecks.get(institutionId);
  if (existingInFlight) {
    return existingInFlight;
  }

  const checkPromise = (async (): Promise<boolean> => {
    try {
      const isUuid = UUID_REGEX.test(institutionId);
      const [platformInst, appInst] = await Promise.all([
        isUuid
          ? db.platformInstitution
              .findUnique({
                where: { id: institutionId },
                select: { status: true, archivedAt: true },
              })
              .catch(() => null)
          : Promise.resolve(null),
        db.institution
          .findUnique({
            where: { id: institutionId },
            select: { status: true, isActive: true },
          })
          .catch(() => null),
      ]);

      let operational = true;
      if (!platformInst && !appInst) {
        operational = false;
      } else if (platformInst?.archivedAt) {
        operational = false;
      } else if (appInst && appInst.isActive === false) {
        operational = false;
      } else if (isUuid && !platformInst?.status) {
        // Platform records are authoritative for UUID institutions.
        operational = false;
      } else if (platformInst?.status && !isInstitutionLifecycleOperational(platformInst.status)) {
        operational = false;
      } else if (appInst?.status && !isInstitutionLifecycleOperational(appInst.status)) {
        operational = false;
      } else {
        operational =
          Boolean(platformInst?.status || appInst?.status) &&
          (!platformInst?.status || isInstitutionLifecycleOperational(platformInst.status)) &&
          (!appInst?.status || isInstitutionLifecycleOperational(appInst.status));
      }

      setBoundedMap(
        operationalStatusCache,
        institutionId,
        { operational, timestamp: Date.now() },
        1000,
        (v, now) => now - v.timestamp >= OPERATIONAL_CACHE_TTL_MS
      );
      return operational;
    } finally {
      inFlightOperationalChecks.delete(institutionId);
    }
  })();

  inFlightOperationalChecks.set(institutionId, checkPromise);
  return checkPromise;
}
