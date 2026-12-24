import db from "@/lib/db";
import {
  getDivisionDefaultDepartmentLabel,
  resolveTeacherDivisionType,
  type TeacherDivisionType,
} from "@/lib/staff/division-teacher-config";

export interface TeacherDivisionProfileMeta {
  divisionId?: string | null;
  divisionName?: string | null;
  divisionType?: TeacherDivisionType | null;
  departmentId?: string | null;
  departmentName?: string | null;
  qualification?: string | null;
  specialization?: string | null;
  experienceYears?: number | null;
  courseIds?: string[];
  courseNames?: string[];
  classIds?: string[];
  classNames?: string[];
  sectionIds?: string[];
  sectionNames?: string[];
  subjectIds?: string[];
  subjectNames?: string[];
  classTeacherSectionId?: string | null;
  classTeacherSectionName?: string | null;
  stream?: string | null;
  montessoriQualification?: string | null;
  montessoriLevel?: string | null;
  ageGroupSpecialization?: string | null;
  classroomSectionId?: string | null;
  classroomSectionName?: string | null;
  employmentType?: string | null;
  joiningDate?: string | null;
  gender?: string | null;
  dob?: string | null;
  addressLine?: string | null;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function buildTeacherDivisionProfileKey(institutionId: string, userId: string) {
  return `teacher_division_profile:${institutionId}:${userId}`;
}

function staffValidationError(message: string, statusCode = 400): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

function normalizeIdArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const trimmed = typeof item === "string" ? item.trim() : "";
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

function parseExperienceYears(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const num = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num) || num < 0 || num > 70) {
    throw staffValidationError("Experience must be a valid number between 0 and 70 years.", 400);
  }
  return Math.round(num * 10) / 10;
}

export async function getStoredTeacherDivisionProfilesMap(
  institutionId: string
): Promise<Map<string, TeacherDivisionProfileMeta>> {
  if (typeof db.platformSetting?.findMany !== "function") {
    return new Map<string, TeacherDivisionProfileMeta>();
  }
  const prefix = `teacher_division_profile:${institutionId}:`;
  const rows = await db.platformSetting
    .findMany({
      where: {
        key: { startsWith: prefix },
      },
      select: { key: true, value: true },
    })
    .catch(() => []);

  const map = new Map<string, TeacherDivisionProfileMeta>();
  for (const row of rows) {
    const userId = row.key.slice(prefix.length);
    if (!userId || row.value == null || typeof row.value !== "object") continue;
    map.set(userId, row.value as TeacherDivisionProfileMeta);
  }
  return map;
}

export async function getStoredTeacherDivisionProfile(
  institutionId: string,
  userId: string
): Promise<TeacherDivisionProfileMeta | null> {
  if (typeof db.platformSetting?.findUnique !== "function") {
    return null;
  }
  const row = await db.platformSetting
    .findUnique({
      where: { key: buildTeacherDivisionProfileKey(institutionId, userId) },
      select: { value: true },
    })
    .catch(() => null);
  if (!row?.value || typeof row.value !== "object") return null;
  return row.value as TeacherDivisionProfileMeta;
}

export async function saveTeacherDivisionProfile(
  institutionId: string,
  userId: string,
  profile: TeacherDivisionProfileMeta
): Promise<TeacherDivisionProfileMeta> {
  const cleaned: TeacherDivisionProfileMeta = {
    divisionId: profile.divisionId || null,
    divisionName: profile.divisionName || null,
    divisionType: profile.divisionType || null,
    departmentId: profile.departmentId || null,
    departmentName: profile.departmentName || null,
    qualification: profile.qualification?.trim() || null,
    specialization: profile.specialization?.trim() || null,
    experienceYears:
      typeof profile.experienceYears === "number" && Number.isFinite(profile.experienceYears)
        ? profile.experienceYears
        : null,
    courseIds: normalizeIdArray(profile.courseIds),
    courseNames: Array.isArray(profile.courseNames) ? profile.courseNames : [],
    classIds: normalizeIdArray(profile.classIds),
    classNames: Array.isArray(profile.classNames) ? profile.classNames : [],
    sectionIds: normalizeIdArray(profile.sectionIds),
    sectionNames: Array.isArray(profile.sectionNames) ? profile.sectionNames : [],
    subjectIds: normalizeIdArray(profile.subjectIds),
    subjectNames: Array.isArray(profile.subjectNames) ? profile.subjectNames : [],
    classTeacherSectionId: profile.classTeacherSectionId || null,
    classTeacherSectionName: profile.classTeacherSectionName || null,
    stream: profile.stream?.trim() || null,
    montessoriQualification: profile.montessoriQualification?.trim() || null,
    montessoriLevel: profile.montessoriLevel?.trim() || null,
    ageGroupSpecialization: profile.ageGroupSpecialization?.trim() || null,
    classroomSectionId: profile.classroomSectionId || null,
    classroomSectionName: profile.classroomSectionName || null,
    employmentType: profile.employmentType?.trim() || null,
    joiningDate: profile.joiningDate?.trim() || null,
    gender: profile.gender?.trim() || null,
    dob: profile.dob?.trim() || null,
    addressLine: profile.addressLine?.trim() || null,
  };

  if (typeof db.platformSetting?.upsert !== "function") {
    return cleaned;
  }

  await db.platformSetting.upsert({
    where: { key: buildTeacherDivisionProfileKey(institutionId, userId) },
    create: {
      key: buildTeacherDivisionProfileKey(institutionId, userId),
      value: cleaned as any,
      description: `Division-specific teacher profile and assignments for user ${userId}`,
    },
    update: {
      value: cleaned as any,
    },
  });

  return cleaned;
}

export async function syncTeacherRelationalProfile(params: {
  institutionId: string;
  userId: string;
  profile: TeacherDivisionProfileMeta;
  designation?: string | null;
}) {
  const { institutionId, userId, profile, designation } = params;
  if (typeof (db as any).staff?.findFirst !== "function") return;

  try {
    const existingStaff = await db.staff.findFirst({
      where: { institutionId, userId },
      select: { id: true, departmentId: true },
    });
    if (!existingStaff) return;

    await db.staff
      .update({
        where: { id: existingStaff.id },
        data: {
          ...(designation?.trim() ? { designation: designation.trim() } : {}),
          ...(profile.qualification ? { qualification: profile.qualification } : {}),
          ...(typeof profile.experienceYears === "number"
            ? { experienceYears: profile.experienceYears }
            : {}),
          ...(profile.divisionType === "COLLEGE" && profile.departmentId
            ? { departmentId: profile.departmentId }
            : {}),
        },
      })
      .catch(() => null);

    if (
      profile.divisionId &&
      typeof (db as any).staffDivisionAssignment?.findFirst === "function"
    ) {
      const existingAssign = await (db as any).staffDivisionAssignment.findFirst({
        where: { staffId: existingStaff.id, divisionId: profile.divisionId },
        select: { id: true },
      });
      if (!existingAssign) {
        await (db as any).staffDivisionAssignment
          .create({
            data: {
              institutionId,
              staffId: existingStaff.id,
              divisionId: profile.divisionId,
              designation: designation?.trim() || null,
              isPrimary: true,
            },
          })
          .catch(() => null);
      }
    }

    if (profile.classTeacherSectionId && typeof (db as any).section?.updateMany === "function") {
      await db.section
        .updateMany({
          where: { id: profile.classTeacherSectionId, institutionId },
          data: { classTeacherStaffId: existingStaff.id },
        })
        .catch(() => null);
    }
  } catch {
    // Non-blocking relational enrichment; PlatformSetting holds canonical teacher division state
  }
}

export async function resolveAndValidateTeacherDivisionProfile(params: {
  institutionId: string;
  institutionType?: string | null;
  headerDivisionId?: string | null;
  headerDivisionType?: string | null;
  bodyDivisionId?: string | null;
  bodyDivisionType?: string | null;
  existingProfile?: TeacherDivisionProfileMeta | null;
  role?: string | null;
  designation?: string | null;
  departmentId?: string | null;
  department?: string | null;
  qualification?: string | null;
  specialization?: string | null;
  experienceYears?: unknown;
  courseIds?: unknown;
  classIds?: unknown;
  sectionIds?: unknown;
  subjectIds?: unknown;
  classTeacherSectionId?: string | null;
  stream?: string | null;
  montessoriQualification?: string | null;
  montessoriLevel?: string | null;
  ageGroupSpecialization?: string | null;
  classroomSectionId?: string | null;
  employmentType?: string | null;
  joiningDate?: string | null;
  gender?: string | null;
  dob?: string | null;
  addressLine?: string | null;
}) {
  const { institutionId } = params;
  const headerDivId =
    params.headerDivisionId && params.headerDivisionId !== "__ALL__"
      ? params.headerDivisionId.trim()
      : null;
  const bodyDivId =
    params.bodyDivisionId && params.bodyDivisionId !== "__ALL__"
      ? params.bodyDivisionId.trim()
      : null;

  if (bodyDivId && headerDivId && bodyDivId !== headerDivId) {
    throw staffValidationError(
      "Active division context does not match the submitted teacher division.",
      403
    );
  }

  const candidateDivisionId =
    bodyDivId || headerDivId || params.existingProfile?.divisionId || null;

  let resolvedDivision: { id: string; type: string; name: string } | null = null;
  if (candidateDivisionId && typeof (db as any).institutionDivision?.findFirst === "function") {
    if (!UUID_REGEX.test(candidateDivisionId)) {
      throw staffValidationError(
        "Selected educational division was not found in this institution.",
        404
      );
    }
    resolvedDivision = await (db as any).institutionDivision.findFirst({
      where: { id: candidateDivisionId, institutionId },
      select: { id: true, type: true, name: true },
    });
    if (!resolvedDivision) {
      throw staffValidationError(
        "Selected educational division was not found in this institution.",
        404
      );
    }
  }

  let instType = params.institutionType;
  if (instType === undefined && typeof db.institution?.findUnique === "function") {
    const inst = await db.institution.findUnique({
      where: { id: institutionId },
      select: { type: true },
    });
    instType = inst?.type ?? null;
  }

  const divisionType = resolveTeacherDivisionType(
    resolvedDivision?.type ||
      params.bodyDivisionType ||
      params.headerDivisionType ||
      params.existingProfile?.divisionType,
    instType
  );

  const requestedDepartmentId = params.departmentId?.trim() || null;
  const courseIds = normalizeIdArray(params.courseIds);
  const classIds = normalizeIdArray(params.classIds);
  const sectionIds = normalizeIdArray(params.sectionIds);
  const subjectIds = normalizeIdArray(params.subjectIds);
  const classTeacherSectionId = params.classTeacherSectionId?.trim() || null;
  const classroomSectionId = params.classroomSectionId?.trim() || null;
  const experienceYears = parseExperienceYears(params.experienceYears);
  const stream = params.stream?.trim() || null;
  const montessoriQualification = params.montessoriQualification?.trim() || null;
  const montessoriLevel = params.montessoriLevel?.trim() || null;
  const ageGroupSpecialization = params.ageGroupSpecialization?.trim() || null;

  if (divisionType !== "COLLEGE" && requestedDepartmentId) {
    throw staffValidationError(
      "Departments are only used for College faculty; select division-appropriate assignments instead.",
      400
    );
  }
  if (divisionType !== "MONTESSORI" && (montessoriQualification || montessoriLevel || classroomSectionId)) {
    throw staffValidationError(
      "Montessori fields are only applicable to Montessori division teachers.",
      400
    );
  }
  if (divisionType !== "HIGHER_SECONDARY" && stream) {
    throw staffValidationError(
      "Stream allocation is only applicable to Higher Secondary division teachers.",
      400
    );
  }
  if (divisionType !== "SCHOOL" && classTeacherSectionId) {
    throw staffValidationError(
      "Class teacher section assignment is only applicable to School division teachers.",
      400
    );
  }

  // Validate College department ownership + division boundary
  let resolvedDepartment: { id: string; name: string } | null = null;
  if (divisionType === "COLLEGE" && requestedDepartmentId && typeof db.department?.findFirst === "function") {
    if (!UUID_REGEX.test(requestedDepartmentId)) {
      throw staffValidationError("Selected department does not belong to this institution.", 400);
    }
    const dept = await db.department.findFirst({
      where: { id: requestedDepartmentId, institutionId },
      select: { id: true, name: true, status: true, divisionId: true },
    });
    if (!dept) {
      throw staffValidationError("Selected department does not belong to this institution.", 400);
    }
    if (dept.status !== "ACTIVE") {
      throw staffValidationError("Selected department is inactive.", 400);
    }
    if (resolvedDivision && dept.divisionId && dept.divisionId !== resolvedDivision.id) {
      throw staffValidationError(
        "Selected department does not belong to the active College division.",
        400
      );
    }
    resolvedDepartment = { id: dept.id, name: dept.name };
  }

  // Validate courses handled
  const courseNames: string[] = [];
  if (courseIds.length > 0 && typeof db.course?.findMany === "function") {
    const foundCourses = await db.course.findMany({
      where: { id: { in: courseIds }, institutionId },
      select: { id: true, name: true, divisionId: true },
    });
    if (foundCourses.length !== courseIds.length) {
      throw staffValidationError(
        "One or more selected courses do not belong to this institution.",
        400
      );
    }
    for (const c of foundCourses) {
      if (resolvedDivision && c.divisionId && c.divisionId !== resolvedDivision.id) {
        throw staffValidationError(
          `Course "${c.name}" does not belong to the active division.`,
          400
        );
      }
      courseNames.push(c.name);
    }
  }

  // Validate classes assigned
  const classNames: string[] = [];
  if (classIds.length > 0 && typeof db.class?.findMany === "function") {
    if (!classIds.every((id) => UUID_REGEX.test(id))) {
      throw staffValidationError(
        "One or more selected classes do not belong to this institution.",
        400
      );
    }
    const foundClasses = await db.class.findMany({
      where: { id: { in: classIds }, institutionId },
      select: { id: true, name: true, divisionId: true },
    });
    if (foundClasses.length !== classIds.length) {
      throw staffValidationError(
        "One or more selected classes do not belong to this institution.",
        400
      );
    }
    for (const cl of foundClasses) {
      if (resolvedDivision && cl.divisionId && cl.divisionId !== resolvedDivision.id) {
        throw staffValidationError(
          `Class "${cl.name}" does not belong to the active division.`,
          400
        );
      }
      classNames.push(cl.name);
    }
  }

  // Validate sections + classTeacherSectionId + Montessori classroomSectionId
  const allSectionIdsToCheck = Array.from(
    new Set([
      ...sectionIds,
      ...(classTeacherSectionId ? [classTeacherSectionId] : []),
      ...(classroomSectionId ? [classroomSectionId] : []),
    ])
  );
  const sectionLabelMap = new Map<string, string>();
  if (allSectionIdsToCheck.length > 0 && typeof db.section?.findMany === "function") {
    if (!allSectionIdsToCheck.every((id) => UUID_REGEX.test(id))) {
      throw staffValidationError(
        "One or more selected sections/classrooms do not belong to this institution.",
        400
      );
    }
    const foundSections = await db.section.findMany({
      where: { id: { in: allSectionIdsToCheck }, institutionId },
      select: {
        id: true,
        name: true,
        roomNumber: true,
        class: { select: { id: true, name: true, divisionId: true } },
      },
    });
    if (foundSections.length !== allSectionIdsToCheck.length) {
      throw staffValidationError(
        "One or more selected sections/classrooms do not belong to this institution.",
        400
      );
    }
    for (const sec of foundSections) {
      if (resolvedDivision && sec.class?.divisionId && sec.class.divisionId !== resolvedDivision.id) {
        throw staffValidationError(
          `Section "${sec.class.name} - ${sec.name}" does not belong to the active division.`,
          400
        );
      }
      const roomSuffix = sec.roomNumber ? ` (Room ${sec.roomNumber})` : "";
      sectionLabelMap.set(sec.id, `${sec.class?.name || "Class"} - ${sec.name}${roomSuffix}`);
    }
  }

  // Validate subjects
  const subjectNames: string[] = [];
  if (subjectIds.length > 0 && typeof db.subject?.findMany === "function") {
    const foundSubjects = await db.subject.findMany({
      where: { id: { in: subjectIds }, institutionId },
      select: {
        id: true,
        name: true,
        code: true,
        course: { select: { divisionId: true } },
        department: { select: { divisionId: true } },
      },
    });
    if (foundSubjects.length !== subjectIds.length) {
      throw staffValidationError(
        "One or more selected subjects do not belong to this institution.",
        400
      );
    }
    for (const sub of foundSubjects) {
      const subDivId = sub.course?.divisionId || sub.department?.divisionId || null;
      if (resolvedDivision && subDivId && subDivId !== resolvedDivision.id) {
        throw staffValidationError(
          `Subject "${sub.name}" does not belong to the active division.`,
          400
        );
      }
      subjectNames.push(sub.code ? `${sub.code} - ${sub.name}` : sub.name);
    }
  }

  const normalizedQualification =
    params.qualification?.trim() || montessoriQualification || null;

  const teacherDepartmentText =
    divisionType === "COLLEGE"
      ? resolvedDepartment?.name || params.department?.trim() || "General Academics"
      : getDivisionDefaultDepartmentLabel(divisionType, {
          stream,
          montessoriLevel,
        });

  const meta: TeacherDivisionProfileMeta = {
    divisionId: resolvedDivision?.id || candidateDivisionId || null,
    divisionName: resolvedDivision?.name || params.existingProfile?.divisionName || null,
    divisionType,
    departmentId: divisionType === "COLLEGE" ? resolvedDepartment?.id || null : null,
    departmentName: teacherDepartmentText,
    qualification: normalizedQualification,
    specialization: params.specialization?.trim() || null,
    experienceYears,
    courseIds: divisionType === "COLLEGE" ? courseIds : [],
    courseNames: divisionType === "COLLEGE" ? courseNames : [],
    classIds: divisionType === "SCHOOL" || divisionType === "HIGHER_SECONDARY" ? classIds : [],
    classNames: divisionType === "SCHOOL" || divisionType === "HIGHER_SECONDARY" ? classNames : [],
    sectionIds: divisionType === "SCHOOL" || divisionType === "HIGHER_SECONDARY" ? sectionIds : [],
    sectionNames:
      divisionType === "SCHOOL" || divisionType === "HIGHER_SECONDARY"
        ? sectionIds.map((id) => sectionLabelMap.get(id) || id)
        : [],
    subjectIds:
      divisionType === "COLLEGE" || divisionType === "SCHOOL" || divisionType === "HIGHER_SECONDARY"
        ? subjectIds
        : [],
    subjectNames:
      divisionType === "COLLEGE" || divisionType === "SCHOOL" || divisionType === "HIGHER_SECONDARY"
        ? subjectNames
        : [],
    classTeacherSectionId: divisionType === "SCHOOL" ? classTeacherSectionId : null,
    classTeacherSectionName:
      divisionType === "SCHOOL" && classTeacherSectionId
        ? sectionLabelMap.get(classTeacherSectionId) || null
        : null,
    stream: divisionType === "HIGHER_SECONDARY" ? stream : null,
    montessoriQualification: divisionType === "MONTESSORI" ? montessoriQualification : null,
    montessoriLevel: divisionType === "MONTESSORI" ? montessoriLevel : null,
    ageGroupSpecialization: divisionType === "MONTESSORI" ? ageGroupSpecialization : null,
    classroomSectionId: divisionType === "MONTESSORI" ? classroomSectionId : null,
    classroomSectionName:
      divisionType === "MONTESSORI" && classroomSectionId
        ? sectionLabelMap.get(classroomSectionId) || null
        : null,
    employmentType: params.employmentType?.trim() || null,
    joiningDate: params.joiningDate?.trim() || null,
    gender: params.gender?.trim() || null,
    dob: params.dob?.trim() || null,
    addressLine: params.addressLine?.trim() || null,
  };

  return {
    meta,
    divisionId: meta.divisionId,
    divisionType,
    teacherDepartmentText,
    departmentId: meta.departmentId,
    departmentName: resolvedDepartment?.name || null,
  };
}
