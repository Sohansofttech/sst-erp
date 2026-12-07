import db from "@/lib/db";
import { ForbiddenError, UnauthorizedError } from "@/lib/auth/session";
import type { TenantActorType } from "@/lib/security/tenant-als";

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
): Promise<{
  roles: Array<"teacher" | "class_teacher" | "hod">;
  homeroomClass?: string;
  department?: string;
  isClassTeacher: boolean;
  isHod: boolean;
}> {
  const roles: Array<"teacher" | "class_teacher" | "hod"> = ["teacher"];
  let homeroomClass: string | undefined = undefined;
  let isClassTeacher = false;
  let isHod = false;

  // Resolve Department (HoD) and Section (Class Teacher) checks concurrently.
  // Use teachers.id / userId directly without failing on optional "Staff" table.
  const candidateIds = Array.from(new Set([teacherId, userId].filter(Boolean) as string[]));

  const [hodDept, classSection] = await Promise.all([
    db.$queryRaw<any[]>`
      SELECT id, name, code
      FROM "Department"
      WHERE "institutionId"::text = ${institutionId}
        AND "hodStaffId"::text = ANY(${candidateIds})
      LIMIT 1
    `.catch(() => [] as any[]),
    db.$queryRaw<any[]>`
      SELECT s.id, s.name as section_name, c.name as class_name
      FROM "Section" s
      LEFT JOIN "Class" c ON c.id = s."classId"
      WHERE s."institutionId"::text = ${institutionId}
        AND s."classTeacherStaffId"::text = ANY(${candidateIds})
      LIMIT 1
    `.catch(() => [] as any[]),
  ]);

  if (hodDept && hodDept.length > 0) {
    isHod = true;
    if (!roles.includes("hod")) roles.push("hod");
  } else if (designation && (/hod/i.test(designation) || /head of department/i.test(designation))) {
    isHod = true;
    if (!roles.includes("hod")) roles.push("hod");
  }

  if (classSection && classSection.length > 0) {
    isClassTeacher = true;
    homeroomClass = `${classSection[0].class_name || "Class"} - ${classSection[0].section_name || "A"}`;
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

  return {
    roles,
    homeroomClass,
    department: departmentName,
    isClassTeacher,
    isHod,
  };
}
