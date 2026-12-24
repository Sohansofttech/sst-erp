import db from "@/lib/db";
import { ForbiddenError, UnauthorizedError } from "@/lib/auth/session";
import { setBoundedMap } from "@/lib/cache/bounded-cache";
import type { TenantActorType } from "@/lib/security/tenant-als";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ASSIGNMENTS_CACHE_TTL_MS = 30_000;

export interface ResolvedTeacherAssignments {
  roles: Array<"teacher" | "class_teacher" | "hod">;
  homeroomClass?: string;
  department?: string;
  isClassTeacher: boolean;
  isHod: boolean;
}

const teacherAssignmentsCache = new Map<
  string,
  { data: ResolvedTeacherAssignments; institutionId: string; userId: string; timestamp: number }
>();
const inFlightTeacherAssignments = new Map<string, Promise<ResolvedTeacherAssignments>>();

export function invalidateTeacherAssignmentsCache(institutionId?: string, userId?: string): void {
  if (!institutionId && !userId) {
    teacherAssignmentsCache.clear();
    return;
  }
  for (const [key, entry] of teacherAssignmentsCache.entries()) {
    if (
      (!institutionId || entry.institutionId === institutionId) &&
      (!userId || entry.userId === userId)
    ) {
      teacherAssignmentsCache.delete(key);
    }
  }
}

export interface PreparedTenantContextParams {
  institutionId: string;
  userId?: string | null;
  actorType?: TenantActorType;
}

/**
 * Preparation-layer tenant transaction boundary for Stage E/F.
 *
 * Security Invariants (Stage C.7.2):
 *   - Does NOT accept caller-controlled `verifyAuthorization` callbacks or `dbClient` overrides.
 *   - Does NOT trust caller-supplied institutionIds or set bare PostgreSQL GUCs.
 *   - Always fails closed until the Stage E database-side HMAC & membership verifier is provisioned.
 */
export async function withPreparedTenantContext<T>(
  params: PreparedTenantContextParams,
  _fn: (tx: any) => Promise<T>
): Promise<T> {
  const cleanInstId =
    typeof params?.institutionId === "string" ? params.institutionId.trim() : "";
  if (!cleanInstId) {
    throw new ForbiddenError(
      "Tenant context violation: A valid institutionId is required for database operations."
    );
  }

  throw new ForbiddenError(
    "Tenant context unavailable: Stage E database authorization verifier is not yet provisioned."
  );
}

/**
 * Legacy-signature wrapper kept fail-closed until Stage E database HMAC
 * verification is provisioned.
 */
export async function withTenantContext<T>(
  institutionId: string,
  fn: (tx: any) => Promise<T>
): Promise<T> {
  return withPreparedTenantContext({ institutionId }, fn);
}

/**
 * Verifies that the target institution matches the authenticated user's institution.
 * Prevents cross-institution IDOR and data manipulation.
 */
export function enforceTenantBoundary(
  userInstitutionId: string | null | undefined,
  targetInstitutionId: string | null | undefined,
  operationName = "Operation"
): void {
  if (!userInstitutionId) {
    throw new UnauthorizedError(`${operationName} denied: User account is not assigned to an institution.`);
  }

  if (targetInstitutionId && targetInstitutionId !== userInstitutionId) {
    throw new ForbiddenError(
      `Cross-tenant access violation: ${operationName} across institution boundaries is strictly forbidden.`
    );
  }
}

/**
 * Resolves teacher HoD and Class Teacher assignments dynamically from the database.
 * Never relies on hardcoded flags or untrusted frontend inputs.
 */
export async function resolveTeacherAssignmentsFromDb(
  teacherId: string,
  userId: string,
  institutionId: string,
  departmentName?: string,
  designation?: string
): Promise<ResolvedTeacherAssignments> {
  const cacheKey = `${institutionId}:${teacherId}:${userId}:${departmentName || ""}:${designation || ""}`;
  const cached = teacherAssignmentsCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < ASSIGNMENTS_CACHE_TTL_MS) {
    return {
      ...cached.data,
      roles: [...cached.data.roles],
    };
  }

  const existingPromise = inFlightTeacherAssignments.get(cacheKey);
  if (existingPromise) {
    const res = await existingPromise;
    return { ...res, roles: [...res.roles] };
  }

  const fetchPromise = (async (): Promise<ResolvedTeacherAssignments> => {
    try {
      const roles: Array<"teacher" | "class_teacher" | "hod"> = ["teacher"];
      let homeroomClass: string | undefined = undefined;
      let isClassTeacher = false;
      let isHod = false;

      // Resolve Department (HoD) and Section (Class Teacher) checks concurrently.
      // Validate UUID parameters cleanly so PostgreSQL uses B-tree indexes without ::text column casts.
      const candidateIds = Array.from(new Set([teacherId, userId].filter(Boolean) as string[]));
      const isInstUuid = UUID_REGEX.test(institutionId);
      const uuidCandidateIds = candidateIds.filter((id) => UUID_REGEX.test(id));

      const [hodDept, classSection] =
        isInstUuid && uuidCandidateIds.length > 0
          ? await Promise.all([
              db.$queryRaw<any[]>`
                SELECT id, name, code
                FROM "Department"
                WHERE "institutionId" = ${institutionId}::uuid
                  AND "hodStaffId" = ANY(${uuidCandidateIds}::uuid[])
                LIMIT 1
              `.catch(() => [] as any[]),
              db.$queryRaw<any[]>`
                SELECT s.id, s.name as section_name, c.name as class_name
                FROM "Section" s
                LEFT JOIN "Class" c ON c.id = s."classId"
                WHERE s."institutionId" = ${institutionId}::uuid
                  AND s."classTeacherStaffId" = ANY(${uuidCandidateIds}::uuid[])
                LIMIT 1
              `.catch(() => [] as any[]),
            ])
          : ([[] as any[], [] as any[]] as const);

      if (hodDept && hodDept.length > 0) {
        isHod = true;
        if (!roles.includes("hod")) roles.push("hod");
      } else if (designation && (/hod/i.test(designation) || /head of department/i.test(designation))) {
        isHod = true;
        if (!roles.includes("hod")) roles.push("hod");
      }

      if (classSection && classSection.length > 0) {
        isClassTeacher = true;
        const rawSec = String(classSection[0].section_name || "A").trim();
        const secDisplay = /^section\s+/i.test(rawSec) ? rawSec : `Section ${rawSec}`;
        homeroomClass = `${classSection[0].class_name || "Class"} - ${secDisplay}`;
        if (!roles.includes("class_teacher")) roles.push("class_teacher");
      } else if (designation && /class teacher/i.test(designation)) {
        isClassTeacher = true;
        if (!roles.includes("class_teacher")) roles.push("class_teacher");
        // Resolve concrete homeroom section from timetable_slots or active students
        // when "Section" metadata rows are not populated.
        try {
          const slotRows = await db.$queryRaw<Array<{ semester: number; section: string }>>`
            SELECT semester, section
            FROM "timetable_slots"
            WHERE "institutionId" = ${institutionId}
              AND "teacherId" = ${teacherId}
            ORDER BY semester ASC, section ASC
            LIMIT 1
          `;
          const fallbackRow =
            slotRows[0] ??
            (
              await db.$queryRaw<Array<{ semester: number; section: string }>>`
                SELECT "currentSemester" as semester, "currentSection" as section
                FROM "students"
                WHERE "institutionId" = ${institutionId}
                  AND status = 'ACTIVE'
                ORDER BY "currentSemester" ASC, "currentSection" ASC
                LIMIT 1
              `
            )[0];
          if (fallbackRow) {
            const sem = Number(fallbackRow.semester ?? 1);
            const sec = String(fallbackRow.section || "A").toUpperCase();
            const label = sem === 1 ? "Class 10" : sem === 2 ? "Class 11" : `Semester ${sem}`;
            homeroomClass = `${label} - ${sec}`;
          }
        } catch {}
      }

      const result: ResolvedTeacherAssignments = {
        roles,
        homeroomClass,
        department: departmentName,
        isClassTeacher,
        isHod,
      };

      setBoundedMap(
        teacherAssignmentsCache,
        cacheKey,
        { data: result, institutionId, userId, timestamp: Date.now() },
        2000,
        (v, now) => now - v.timestamp >= ASSIGNMENTS_CACHE_TTL_MS
      );
      return result;
    } finally {
      inFlightTeacherAssignments.delete(cacheKey);
    }
  })();

  inFlightTeacherAssignments.set(cacheKey, fetchPromise);
  const res = await fetchPromise;
  return { ...res, roles: [...res.roles] };
}
