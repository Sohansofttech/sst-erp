import type { Prisma } from "@prisma/client";
import db from "@/lib/db";

export function excludeArchivedAdmissionDepartments<T extends { status: string }>(departments: T[]): T[] {
  return departments.filter((department) => department.status !== "ARCHIVED");
}

export class AdmissionDepartmentMigrationPendingError extends Error {
  statusCode = 503;
  code = "SCHEMA_MIGRATION_PENDING";

  constructor(
    message = "Application department assignment requires pending database migration 20261221_admission_application_department_fk_repair (repairing 20261217_admission_application_department) to be deployed.",
  ) {
    super(message);
    this.name = "AdmissionDepartmentMigrationPendingError";
  }
}

export const LEGACY_ADMISSION_APPLICATION_SCALAR_SELECT = {
  id: true,
  institutionId: true,
  academicYearId: true,
  courseId: true,
  applicationNumber: true,
  firstName: true,
  lastName: true,
  fullName: true,
  email: true,
  phone: true,
  dob: true,
  gender: true,
  addressLine: true,
  city: true,
  state: true,
  postalCode: true,
  guardianName: true,
  guardianRelationship: true,
  guardianPhone: true,
  guardianEmail: true,
  status: true,
  documentStatus: true,
  convertedStudentId: true,
  assessmentDate: true,
  assessmentScore: true,
  assessmentStatus: true,
  assessmentRemarks: true,
  interviewerName: true,
  preferredSectionId: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.AdmissionApplicationSelect;

export const LEGACY_ADMISSION_APPLICATION_SELECT = {
  ...LEGACY_ADMISSION_APPLICATION_SCALAR_SELECT,
  course: true,
  academicYear: true,
} as const satisfies Prisma.AdmissionApplicationSelect;

let cachedHasDepartmentColumn = false;
let testDepartmentColumnOverride: boolean | null = null;
let pendingDepartmentColumnProbe: Promise<boolean> | null = null;

export function resetAdmissionDepartmentCapabilityForTests(override?: boolean | null) {
  testDepartmentColumnOverride = override ?? null;
  cachedHasDepartmentColumn = false;
  pendingDepartmentColumnProbe = null;
}

export async function hasAdmissionApplicationDepartmentColumn(
  client: any = db,
): Promise<boolean> {
  if (testDepartmentColumnOverride !== null) return testDepartmentColumnOverride;
  if (cachedHasDepartmentColumn) return true;
  if (pendingDepartmentColumnProbe) return pendingDepartmentColumnProbe;

  if (typeof client?.$queryRaw !== "function") {
    return true;
  }

  pendingDepartmentColumnProbe = (async () => {
    try {
      const rows = await client.$queryRaw<Array<{ exists: boolean }>>`
        SELECT EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND table_name = 'admission_applications'
            AND column_name = 'departmentId'
        ) AS "exists"
      `;
      const result = Boolean(rows?.[0]?.exists);
      if (result) {
        cachedHasDepartmentColumn = true;
      }
      return result;
    } catch {
      return false;
    } finally {
      pendingDepartmentColumnProbe = null;
    }
  })();

  return pendingDepartmentColumnProbe;
}
