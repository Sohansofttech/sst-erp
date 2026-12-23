import db from "@/lib/db";
import {
  resolveAdmissionDivisionType,
  type AdmissionDivisionType,
} from "@/lib/admissions/division-form-config";

export interface AdmissionApplicationProfileMeta {
  divisionId?: string | null;
  divisionType?: AdmissionDivisionType | null;
  appliedClassId?: string | null;
  classAppliedFor?: string | null;
  stream?: string | null;
  montessoriLevel?: string | null;
  ageGroup?: string | null;
  previousSchoolOrCollege?: string | null;
  previousClassCompleted?: string | null;
  previousBoardOrUniversity?: string | null;
  previousScorePercentage?: number | null;
  passingYear?: number | null;
  qualificationDetails?: string | null;
}

export function buildAdmissionProfileSettingKey(institutionId: string, applicationId: string) {
  return `admission_app_profile:${institutionId}:${applicationId}`;
}

function profileValidationError(message: string, statusCode = 400): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

export async function getStoredAdmissionProfilesMap(
  institutionId: string
): Promise<Map<string, AdmissionApplicationProfileMeta>> {
  const prefix = `admission_app_profile:${institutionId}:`;
  const rows = await db.platformSetting
    .findMany({
      where: {
        key: { startsWith: prefix },
      },
      select: { key: true, value: true },
    })
    .catch(() => []);

  const map = new Map<string, AdmissionApplicationProfileMeta>();
  for (const row of rows) {
    const appId = row.key.slice(prefix.length);
    if (!appId || row.value == null || typeof row.value !== "object") continue;
    map.set(appId, row.value as AdmissionApplicationProfileMeta);
  }
  return map;
}

export async function getStoredAdmissionProfile(
  institutionId: string,
  applicationId: string
): Promise<AdmissionApplicationProfileMeta | null> {
  const row = await db.platformSetting
    .findUnique({
      where: { key: buildAdmissionProfileSettingKey(institutionId, applicationId) },
      select: { value: true },
    })
    .catch(() => null);
  if (!row?.value || typeof row.value !== "object") return null;
  return row.value as AdmissionApplicationProfileMeta;
}

export async function saveAdmissionApplicationProfile(
  institutionId: string,
  applicationId: string,
  profile: AdmissionApplicationProfileMeta
): Promise<AdmissionApplicationProfileMeta> {
  const cleaned: AdmissionApplicationProfileMeta = {
    divisionId: profile.divisionId || null,
    divisionType: profile.divisionType || null,
    appliedClassId: profile.appliedClassId || null,
    classAppliedFor: profile.classAppliedFor?.trim() || null,
    stream: profile.stream?.trim() || null,
    montessoriLevel: profile.montessoriLevel?.trim() || null,
    ageGroup: profile.ageGroup?.trim() || null,
    previousSchoolOrCollege: profile.previousSchoolOrCollege?.trim() || null,
    previousClassCompleted: profile.previousClassCompleted?.trim() || null,
    previousBoardOrUniversity: profile.previousBoardOrUniversity?.trim() || null,
    previousScorePercentage:
      typeof profile.previousScorePercentage === "number" &&
      Number.isFinite(profile.previousScorePercentage)
        ? profile.previousScorePercentage
        : null,
    passingYear:
      typeof profile.passingYear === "number" && Number.isFinite(profile.passingYear)
        ? profile.passingYear
        : null,
    qualificationDetails: profile.qualificationDetails?.trim() || null,
  };

  await db.platformSetting.upsert({
    where: { key: buildAdmissionProfileSettingKey(institutionId, applicationId) },
    create: {
      key: buildAdmissionProfileSettingKey(institutionId, applicationId),
      value: cleaned as any,
      description: `Division-specific academic profile for admission application ${applicationId}`,
    },
    update: {
      value: cleaned as any,
    },
  });

  return cleaned;
}

export async function resolveAndValidateApplicationDivisionScope(params: {
  institutionId: string;
  institutionType?: string | null;
  headerDivisionId?: string | null;
  headerDivisionType?: string | null;
  bodyDivisionId?: string | null;
  bodyDivisionType?: string | null;
  courseId?: string | null;
  departmentId?: string | null;
  appliedClassId?: string | null;
  classAppliedFor?: string | null;
  stream?: string | null;
  montessoriLevel?: string | null;
  requireDivisionProgramOrClass?: boolean;
}) {
  const { institutionId } = params;

  const requestedBodyDivId = params.bodyDivisionId?.trim() || null;
  const headerDivId = params.headerDivisionId?.trim() || null;

  if (requestedBodyDivId && headerDivId && requestedBodyDivId !== headerDivId) {
    throw profileValidationError(
      "Active division context does not match the submitted division.",
      403
    );
  }

  let resolvedDivision: { id: string; type: string; name: string } | null = null;
  const candidateDivisionId = requestedBodyDivId || headerDivId;
  if (candidateDivisionId && typeof (db as any).institutionDivision?.findFirst === "function") {
    resolvedDivision = await (db as any).institutionDivision.findFirst({
      where: { id: candidateDivisionId, institutionId },
      select: { id: true, type: true, name: true },
    });
    if (!resolvedDivision) {
      throw profileValidationError("Selected educational division was not found in this institution.", 404);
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

  let appliedClass: {
    id: string;
    name: string;
    code: string;
    courseId: string | null;
    divisionId: string | null;
    stream: string | null;
    gradeLevel: string | null;
  } | null = null;

  if (params.appliedClassId?.trim() && typeof db.class?.findFirst === "function") {
    appliedClass = await db.class.findFirst({
      where: { id: params.appliedClassId.trim(), institutionId },
      select: {
        id: true,
        name: true,
        code: true,
        courseId: true,
        divisionId: true,
        stream: true,
        gradeLevel: true,
      },
    });
    if (!appliedClass) {
      throw profileValidationError("Selected class/level does not belong to this institution.", 400);
    }
    if (
      resolvedDivision &&
      appliedClass.divisionId &&
      appliedClass.divisionId !== resolvedDivision.id
    ) {
      throw profileValidationError(
        "Selected class/level does not belong to the active division.",
        400
      );
    }
  }

  let effectiveDivisionId: string | null = resolvedDivision?.id || appliedClass?.divisionId || null;
  if (!resolvedDivision && effectiveDivisionId && typeof (db as any).institutionDivision?.findFirst === "function") {
    resolvedDivision = await (db as any).institutionDivision.findFirst({
      where: { id: effectiveDivisionId, institutionId },
      select: { id: true, type: true, name: true },
    });
  }

  let courseRecord: { id: string; name: string; divisionId: string | null } | null = null;
  if (params.courseId?.trim()) {
    courseRecord = await db.course.findFirst({
      where: { id: params.courseId.trim(), institutionId },
      select: { id: true, name: true, divisionId: true },
    });
    if (!courseRecord) {
      throw profileValidationError("Course does not belong to this institution.", 400);
    }
    if (resolvedDivision && courseRecord.divisionId && courseRecord.divisionId !== resolvedDivision.id) {
      throw profileValidationError(
        "Selected program/track does not belong to the active division.",
        400
      );
    }
    if (!resolvedDivision && !effectiveDivisionId && courseRecord.divisionId) {
      effectiveDivisionId = courseRecord.divisionId;
      if (typeof (db as any).institutionDivision?.findFirst === "function") {
        resolvedDivision = await (db as any).institutionDivision.findFirst({
          where: { id: courseRecord.divisionId, institutionId },
          select: { id: true, type: true, name: true },
        });
      }
    }
  }

  const effectiveDivisionType = resolveAdmissionDivisionType(
    resolvedDivision?.type || params.headerDivisionType || params.bodyDivisionType,
    instType
  );

  // Enforce division-specific structural restrictions
  if (effectiveDivisionType !== "COLLEGE") {
    if (params.departmentId?.trim()) {
      throw profileValidationError(
        "Departments are only available for College admissions; schools do not use departments.",
        400
      );
    }
  } else {
    if (params.montessoriLevel?.trim()) {
      throw profileValidationError(
        "Montessori level selection is not applicable to College admissions.",
        400
      );
    }
    if (params.departmentId?.trim()) {
      const department = await db.department.findFirst({
        where: { id: params.departmentId.trim(), institutionId },
        select: { id: true, status: true, divisionId: true },
      });
      if (!department) {
        throw profileValidationError("Department does not belong to this institution.", 400);
      }
      if (department.status !== "ACTIVE") {
        throw profileValidationError(
          "Department is inactive and cannot be assigned to an admission.",
          400
        );
      }
      if (resolvedDivision && department.divisionId && department.divisionId !== resolvedDivision.id) {
        throw profileValidationError(
          "Selected department does not belong to the active College division.",
          400
        );
      }
    }
  }

  // Auto-resolve courseId for non-college divisions when an appliedClassId/level is submitted cleanly
  let resolvedCourseId = courseRecord?.id || "";
  if (!resolvedCourseId && appliedClass?.courseId) {
    const classCourse = await db.course.findFirst({
      where: { id: appliedClass.courseId, institutionId },
      select: { id: true, divisionId: true },
    });
    if (
      classCourse &&
      (!resolvedDivision || !classCourse.divisionId || classCourse.divisionId === resolvedDivision.id)
    ) {
      resolvedCourseId = classCourse.id;
    }
  }
  if (!resolvedCourseId && effectiveDivisionType !== "COLLEGE") {
    const divisionCourse = await db.course.findFirst({
      where: {
        institutionId,
        ...(effectiveDivisionId ? { divisionId: effectiveDivisionId } : {}),
      },
      orderBy: { name: "asc" },
      select: { id: true },
    });
    if (divisionCourse) {
      resolvedCourseId = divisionCourse.id;
    } else if (appliedClass || params.classAppliedFor?.trim() || params.montessoriLevel?.trim()) {
      const divCode = effectiveDivisionType === "MONTESSORI"
        ? "MON"
        : effectiveDivisionType === "HIGHER_SECONDARY"
          ? "HSEC"
          : "SCH";
      const createdTrack = await db.course.create({
        data: {
          institutionId,
          ...(effectiveDivisionId ? { divisionId: effectiveDivisionId } : {}),
          name:
            effectiveDivisionType === "MONTESSORI"
              ? "Montessori Early Years Track"
              : effectiveDivisionType === "HIGHER_SECONDARY"
                ? "Higher Secondary (+1/+2) Track"
                : "School General Curriculum",
          code: `${divCode}-${institutionId.slice(0, 6).toUpperCase()}`,
          durationYears: effectiveDivisionType === "HIGHER_SECONDARY" ? 2 : effectiveDivisionType === "MONTESSORI" ? 3 : 10,
          totalSemesters: effectiveDivisionType === "HIGHER_SECONDARY" ? 2 : effectiveDivisionType === "MONTESSORI" ? 3 : 10,
          status: "ACTIVE",
        },
        select: { id: true },
      });
      resolvedCourseId = createdTrack.id;
    }
  }

  if (params.requireDivisionProgramOrClass) {
    if (effectiveDivisionType === "SCHOOL") {
      if (!appliedClass && !params.classAppliedFor?.trim() && !resolvedCourseId) {
        throw profileValidationError("Please select Class / Grade Applied For.", 400);
      }
    } else if (effectiveDivisionType === "MONTESSORI") {
      if (!appliedClass && !params.montessoriLevel?.trim() && !params.classAppliedFor?.trim() && !resolvedCourseId) {
        throw profileValidationError("Please select Montessori Level / Casa.", 400);
      }
    } else if (effectiveDivisionType === "HIGHER_SECONDARY") {
      if (!appliedClass && !params.classAppliedFor?.trim() && !resolvedCourseId) {
        throw profileValidationError("Please select Higher Secondary Class (11 / 12).", 400);
      }
      const resolvedStream = (params.stream ?? appliedClass?.stream ?? "").trim();
      if (!resolvedStream) {
        throw profileValidationError(
          "Please select an Academic Stream (Science, Commerce, or Arts).",
          400
        );
      }
    } else if (!resolvedCourseId) {
      throw profileValidationError("Please select a Degree Program.", 400);
    }
  }

  const resolvedClassAppliedFor =
    appliedClass?.name ||
    params.classAppliedFor?.trim() ||
    (effectiveDivisionType === "MONTESSORI" ? params.montessoriLevel?.trim() : null) ||
    null;

  const resolvedMontessoriLevel =
    effectiveDivisionType === "MONTESSORI"
      ? params.montessoriLevel?.trim() || appliedClass?.gradeLevel || appliedClass?.name || params.classAppliedFor?.trim() || null
      : null;

  const resolvedStream =
    effectiveDivisionType === "HIGHER_SECONDARY"
      ? params.stream?.trim() || appliedClass?.stream || null
      : null;

  return {
    divisionId: effectiveDivisionId,
    divisionType: effectiveDivisionType,
    courseId: resolvedCourseId,
    appliedClassId: appliedClass?.id || null,
    classAppliedFor: resolvedClassAppliedFor,
    stream: resolvedStream,
    montessoriLevel: resolvedMontessoriLevel,
  };
}
