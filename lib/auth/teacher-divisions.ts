import db from "@/lib/db";
import { setBoundedMap } from "@/lib/cache/bounded-cache";

export interface TeacherAssignedDivision {
  id: string;
  name: string;
  code: string;
  type: string;
  isPrimary: boolean;
  designation?: string;
}

const DIVISIONS_CACHE_TTL_MS = 60_000;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let staffTableMissing = false;
const divisionsCache = new Map<
  string,
  { divisions: TeacherAssignedDivision[]; institutionId: string; timestamp: number }
>();
const inFlightDivisions = new Map<string, Promise<TeacherAssignedDivision[]>>();

export function invalidateTeacherDivisionsCache(institutionId?: string, userId?: string): void {
  if (!institutionId && !userId) {
    divisionsCache.clear();
    return;
  }
  for (const [key, entry] of divisionsCache.entries()) {
    if (
      (!institutionId || entry.institutionId === institutionId) &&
      (!userId || key.includes(`:${userId}:`))
    ) {
      divisionsCache.delete(key);
    }
  }
}

export async function getTeacherAssignedDivisions(params: {
  institutionId: string;
  userId: string;
  teacherId?: string | null;
  activeCookieDivisionId?: string | null;
}): Promise<{
  divisions: TeacherAssignedDivision[];
  hasMultipleDivisions: boolean;
  activeDivisionId: string | null;
  activeDivision: TeacherAssignedDivision | null;
}> {
  const { institutionId, userId, teacherId, activeCookieDivisionId } = params;
  // InstitutionDivision / DivisionMembership / StaffDivisionAssignment all use @db.Uuid institutionId.
  // Legacy non-UUID IDs (e.g., "inst_apex") cannot have rows in those tables; avoid wasteful P2007 DB errors.
  if (!UUID_REGEX.test(institutionId)) {
    return {
      divisions: [],
      hasMultipleDivisions: false,
      activeDivisionId: null,
      activeDivision: null,
    };
  }
  const cacheKey = `${institutionId}:${userId}:${teacherId || ""}`;

  let assignedDivisions: TeacherAssignedDivision[];
  const cached = divisionsCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < DIVISIONS_CACHE_TTL_MS) {
    assignedDivisions = cached.divisions;
  } else {
    const existing = inFlightDivisions.get(cacheKey);
    if (existing) {
      assignedDivisions = await existing;
    } else {
      const fetchPromise = (async (): Promise<TeacherAssignedDivision[]> => {
        try {
          const [assignments, memberships] = await Promise.all([
            staffTableMissing
              ? Promise.resolve([])
              : db.staffDivisionAssignment
                  .findMany({
                    where: {
                      institutionId,
                      staff: {
                        OR: [
                          { userId },
                          ...(teacherId ? [{ id: teacherId }] : []),
                        ],
                      },
                      status: "ACTIVE",
                    },
                    include: {
                      division: {
                        select: { id: true, name: true, code: true, type: true, status: true },
                      },
                    },
                    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
                  })
                  .catch((err: any) => {
                    const msg = String(err?.message || "");
                    if (err?.code === "P2021" || msg.includes("does not exist")) {
                      staffTableMissing = true;
                      return [];
                    }
                    throw err;
                  }),
            db.divisionMembership.findMany({
              where: {
                institutionId,
                userId,
                status: "ACTIVE",
              },
              include: {
                division: {
                  select: { id: true, name: true, code: true, type: true, status: true },
                },
              },
            }),
          ]);

          const divisionMap = new Map<string, TeacherAssignedDivision>();

          for (const a of assignments) {
            if (a.division && a.division.status === "ACTIVE") {
              divisionMap.set(a.division.id, {
                id: a.division.id,
                name: a.division.name,
                code: a.division.code,
                type: a.division.type,
                isPrimary: a.isPrimary,
                designation: a.designation,
              });
            }
          }

          for (const m of memberships) {
            if (m.division && m.division.status === "ACTIVE" && !divisionMap.has(m.division.id)) {
              divisionMap.set(m.division.id, {
                id: m.division.id,
                name: m.division.name,
                code: m.division.code,
                type: m.division.type,
                isPrimary: false,
                designation: "Division Member",
              });
            }
          }

          let result = Array.from(divisionMap.values());

          if (result.length === 0) {
            const defaultDiv = await db.institutionDivision.findFirst({
              where: { institutionId, status: "ACTIVE" },
              orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
              select: { id: true, name: true, code: true, type: true },
            });
            if (defaultDiv) {
              result = [
                {
                  id: defaultDiv.id,
                  name: defaultDiv.name,
                  code: defaultDiv.code,
                  type: defaultDiv.type,
                  isPrimary: true,
                  designation: "Faculty",
                },
              ];
            }
          }

          setBoundedMap(
            divisionsCache,
            cacheKey,
            { divisions: result, institutionId, timestamp: Date.now() },
            2000,
            (v, now) => now - v.timestamp >= DIVISIONS_CACHE_TTL_MS
          );
          return result;
        } finally {
          inFlightDivisions.delete(cacheKey);
        }
      })();

      inFlightDivisions.set(cacheKey, fetchPromise);
      assignedDivisions = await fetchPromise;
    }
  }

  let activeDivision = activeCookieDivisionId
    ? assignedDivisions.find((d) => d.id === activeCookieDivisionId)
    : undefined;

  if (!activeDivision) {
    activeDivision = assignedDivisions.find((d) => d.isPrimary) || assignedDivisions[0];
  }

  return {
    divisions: assignedDivisions,
    hasMultipleDivisions: assignedDivisions.length > 1,
    activeDivisionId: activeDivision?.id || null,
    activeDivision: activeDivision || null,
  };
}
