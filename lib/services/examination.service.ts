import crypto from "node:crypto";
import db from "@/lib/db";
import { acquireInstitutionAdvisoryLock } from "@/lib/db/concurrency";

type ExamDbClient = Omit<
  typeof db,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends"
>;
import {
  computeDurationMinutes,
  detectExamSlotConflicts,
  normalizeExamDateKey,
  parseTimeToMinutes,
  type ComparableExamSlot,
} from "@/lib/examinations/conflicts";
import type { ExamConflict } from "@/types/institution";

async function recordAuditLog(
  client: any,
  data: {
    institutionId?: string | null;
    action: string;
    entityType?: string | null;
    entityId?: string | null;
    oldValuesJson?: string | null;
    newValuesJson?: string | null;
  }
) {
  try {
    await client.$executeRaw`
      INSERT INTO audit_logs (
        "id", "institutionId", "userId", "actorUserId", "action", "entityType", "entityId", "newValuesJson", "createdAt"
      ) VALUES (
        ${crypto.randomUUID()},
        ${data.institutionId || null},
        ${null},
        ${null},
        ${data.action},
        ${data.entityType || "SYSTEM"},
        ${data.entityId || crypto.randomUUID()},
        ${data.newValuesJson || null},
        NOW()
      )
    `;
  } catch (err: any) {
    console.warn("[examination.service] Non-fatal audit log warning:", err?.message || err);
  }
}

export class ExaminationServiceError extends Error {
  statusCode: number;
  code: string;
  conflicts?: ExamConflict[];

  constructor(
    message: string,
    statusCode = 400,
    code = "EXAMINATION_ERROR",
    conflicts?: ExamConflict[]
  ) {
    super(message);
    this.name = "ExaminationServiceError";
    this.statusCode = statusCode;
    this.code = code;
    this.conflicts = conflicts;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_EXAM_MODES = new Set(["Theory", "Practical", "Both"]);

interface ScheduleMeta {
  courseId?: string;
  classId?: string;
  sectionId?: string;
  divisionId?: string;
  code?: string;
  description?: string;
}

interface SlotMeta {
  subjectId?: string;
  mode?: string;
  hallId?: string;
  hallName?: string;
  hallCapacity?: number | null;
  invigilatorId?: string;
  invigilatorName?: string;
  invigilatorDepartment?: string;
  maxMarks?: number;
  passingMarks?: number;
  instructions?: string;
  status?: string;
}

function scheduleMetaKey(institutionId: string, scheduleId: string) {
  return `exam_schedule_meta:${institutionId}:${scheduleId}`;
}

function slotMetaKey(institutionId: string, slotId: string) {
  return `exam_slot_meta:${institutionId}:${slotId}`;
}

async function readSettingValue<T>(key: string, client: ExamDbClient = db): Promise<T | null> {
  try {
    const row = await client.platformSetting.findUnique({ where: { key }, select: { value: true } });
    return (row?.value as T) ?? null;
  } catch {
    return null;
  }
}

async function writeSettingValue(tx: any, key: string, value: Record<string, unknown>, description: string) {
  await tx.platformSetting.upsert({
    where: { key },
    create: { key, value, description },
    update: { value, description },
  });
}

async function deleteSettingValue(tx: any, key: string) {
  try {
    await tx.platformSetting.deleteMany({ where: { key } });
  } catch {
    // Safe ignore if key missing
  }
}

async function validateScheduleLinks(
  institutionId: string,
  input: {
    courseId?: string | null;
    classId?: string | null;
    sectionId?: string | null;
    divisionId?: string | null;
  },
  client: ExamDbClient = db
): Promise<ScheduleMeta> {
  const result: ScheduleMeta = {};

  if (input.divisionId && String(input.divisionId).trim()) {
    const division = await client.institutionDivision.findFirst({
      where: { id: String(input.divisionId).trim(), institutionId },
      select: { id: true },
    });
    if (!division) {
      throw new ExaminationServiceError("Selected educational division does not belong to this institution.", 404);
    }
    result.divisionId = division.id;
  }

  if (input.courseId && String(input.courseId).trim()) {
    const course = await client.course.findFirst({
      where: { id: String(input.courseId).trim(), institutionId },
      select: { id: true, divisionId: true },
    });
    if (!course) {
      throw new ExaminationServiceError("Selected course does not belong to this institution.", 404);
    }
    result.courseId = course.id;
    if (!result.divisionId && course.divisionId) {
      result.divisionId = course.divisionId;
    }
  }

  if (input.classId && String(input.classId).trim()) {
    const cls = await client.class.findFirst({
      where: { id: String(input.classId).trim(), institutionId },
      select: { id: true, courseId: true, divisionId: true },
    });
    if (!cls) {
      throw new ExaminationServiceError("Selected class does not belong to this institution.", 404);
    }
    if (result.courseId && cls.courseId && cls.courseId !== result.courseId) {
      throw new ExaminationServiceError("Selected class does not belong to the chosen course.", 400);
    }
    result.classId = cls.id;
    if (!result.courseId && cls.courseId) result.courseId = cls.courseId;
    if (!result.divisionId && cls.divisionId) result.divisionId = cls.divisionId;
  }

  if (input.sectionId && String(input.sectionId).trim() && input.sectionId !== "all") {
    const sec = await client.section.findFirst({
      where: { id: String(input.sectionId).trim(), institutionId },
      select: { id: true, classId: true },
    });
    if (!sec) {
      throw new ExaminationServiceError("Selected section does not belong to this institution.", 404);
    }
    if (result.classId && sec.classId !== result.classId) {
      throw new ExaminationServiceError("Selected section does not belong to the chosen class.", 400);
    }
    result.sectionId = sec.id;
  }

  return result;
}

export async function getExaminations(institutionId: string, client: ExamDbClient = db) {
  const subjects = await client.subject
    .findMany({
      where: { institutionId },
      include: { course: { select: { id: true, name: true, code: true, divisionId: true } } },
    })
    .catch(() => []);
  const courses = await client.course
    .findMany({
      where: { institutionId },
      select: { id: true, name: true, code: true, divisionId: true },
    })
    .catch(() => []);
  const classes = await client.class
    .findMany({
      where: { institutionId },
      select: { id: true, name: true, courseId: true, divisionId: true },
    })
    .catch(() => []);
  const academicYears = await client.academicYear
    .findMany({
      where: { institutionId },
      select: { id: true, name: true },
    })
    .catch(() => []);
  const halls = await getExamHalls(institutionId, client);
  const scheduleMetaRows = await client.platformSetting
    .findMany({
      where: { key: { startsWith: `exam_schedule_meta:${institutionId}:` } },
    })
    .catch(() => []);
  const slotMetaRows = await client.platformSetting
    .findMany({
      where: { key: { startsWith: `exam_slot_meta:${institutionId}:` } },
    })
    .catch(() => []);

  const subjectById = new Map(subjects.map((s: any) => [s.id, s]));
  const subjectByCode = new Map(
    subjects.map((s: any) => [String(s.code || "").trim().toLowerCase(), s])
  );
  const courseById = new Map(courses.map((c: any) => [c.id, c]));
  const classById = new Map(classes.map((c: any) => [c.id, c]));
  const ayById = new Map(academicYears.map((ay: any) => [ay.id, ay]));
  const hallById = new Map(halls.map((h: any) => [h.id, h]));
  const hallByName = new Map(
    halls.map((h: any) => [String(h.name || "").trim().toLowerCase(), h])
  );

  const scheduleMetaById = new Map<string, ScheduleMeta>();
  for (const row of scheduleMetaRows as any[]) {
    const id = row.key.slice(`exam_schedule_meta:${institutionId}:`.length);
    if (id && row.value && typeof row.value === "object") {
      scheduleMetaById.set(id, row.value as ScheduleMeta);
    }
  }

  const slotMetaById = new Map<string, SlotMeta>();
  for (const row of slotMetaRows as any[]) {
    const id = row.key.slice(`exam_slot_meta:${institutionId}:`.length);
    if (id && row.value && typeof row.value === "object") {
      slotMetaById.set(id, row.value as SlotMeta);
    }
  }

  const mappedModern: any[] = [];
  const seenIds = new Set<string>();

  try {
    const exams = await client.examination.findMany({
      where: { institutionId },
      include: {
        academicYear: true,
        academicTerm: true,
        examSubjectSlots: true,
      },
      orderBy: { startDate: "desc" },
    });

    for (const ex of exams || []) {
      seenIds.add(ex.id);
      const distinctCourseIds = new Set<string>();
      const distinctClassIds = new Set<string>();
      const enrichedSlots = (ex.examSubjectSlots || []).map((s: any) => {
        const matchedSubject = s.subjectId ? subjectById.get(s.subjectId) : undefined;
        const matchedClass = s.classId ? classById.get(s.classId) : undefined;
        const matchedHall = s.examHallId ? hallById.get(s.examHallId) : undefined;
        const cid = matchedSubject?.courseId || matchedClass?.courseId;
        if (cid) distinctCourseIds.add(cid);
        if (s.classId) distinctClassIds.add(s.classId);
        return {
          ...s,
          subject: matchedSubject,
          class: matchedClass,
          examHall: matchedHall,
        };
      });
      const derivedCourseId = distinctCourseIds.size === 1 ? Array.from(distinctCourseIds)[0] : "";
      const derivedClassId = distinctClassIds.size === 1 ? Array.from(distinctClassIds)[0] : "";
      const derivedCourse = derivedCourseId ? courseById.get(derivedCourseId) : undefined;
      const derivedClass = derivedClassId ? classById.get(derivedClassId) : undefined;

      mappedModern.push({
        ...ex,
        examSubjectSlots: enrichedSlots,
        courseId: derivedCourse?.id || "",
        course: derivedCourse ? { id: derivedCourse.id, name: derivedCourse.name, code: derivedCourse.code } : undefined,
        classId: derivedClass?.id || "",
        class: derivedClass ? { id: derivedClass.id, name: derivedClass.name } : undefined,
        divisionId: derivedCourse?.divisionId || derivedClass?.divisionId || "",
      });
    }
  } catch {
    // Fallback cleanly when modern Examination tables are unavailable
  }

  const mappedLegacy: any[] = [];
  try {
    const schedules = await client.examSchedule.findMany({
      where: { institutionId },
      orderBy: { startDate: "desc" },
    });

    const scheduleIds = schedules.map((s: any) => s.id);
    const slots =
      scheduleIds.length > 0
        ? await client.examSlot.findMany({
            where: { examScheduleId: { in: scheduleIds } },
            orderBy: [{ examDate: "asc" }, { startTime: "asc" }],
          })
        : [];

    const slotsBySchedule = new Map<string, any[]>();
    for (const slot of slots) {
      const list = slotsBySchedule.get(slot.examScheduleId) || [];
      list.push(slot);
      slotsBySchedule.set(slot.examScheduleId, list);
    }

    for (const s of schedules) {
      if (seenIds.has(s.id)) continue;
      const scheduleSlots = slotsBySchedule.get(s.id) || [];
      const storedMeta = scheduleMetaById.get(s.id) || {};

      // Validate explicit courseId / classId if persisted
      let resolvedCourse =
        storedMeta.courseId && courseById.has(storedMeta.courseId)
          ? courseById.get(storedMeta.courseId)
          : undefined;
      const resolvedClass =
        storedMeta.classId && classById.has(storedMeta.classId)
          ? classById.get(storedMeta.classId)
          : undefined;

      // For legacy exam_schedules without explicit metadata, infer course strictly when
      // all scheduled paper slots unambiguously resolve to one institution Course.
      if (!resolvedCourse && scheduleSlots.length > 0) {
        const matchedCourseIds = new Set<string>();
        for (const slot of scheduleSlots) {
          const meta = slotMetaById.get(slot.id);
          const subj =
            (meta?.subjectId && subjectById.get(meta.subjectId)) ||
            subjectByCode.get(String(slot.subjectCode || "").trim().toLowerCase());
          if (subj?.courseId) {
            matchedCourseIds.add(subj.courseId);
          }
        }
        if (matchedCourseIds.size === 1) {
          const onlyCourseId = Array.from(matchedCourseIds)[0];
          resolvedCourse = courseById.get(onlyCourseId);
        }
      }

      if (!resolvedCourse && resolvedClass?.courseId) {
        resolvedCourse = courseById.get(resolvedClass.courseId);
      }

      const resolvedDivisionId =
        storedMeta.divisionId ||
        resolvedClass?.divisionId ||
        resolvedCourse?.divisionId ||
        "";

      const academicYear = ayById.get(s.academicYearId);

      mappedLegacy.push({
        id: s.id,
        institutionId: s.institutionId,
        name: s.title,
        code: storedMeta.code || `EX-${s.semester}-${s.examType}`,
        type: s.examType,
        status: s.isPublished ? "PUBLISHED" : "SCHEDULED",
        startDate: s.startDate,
        endDate: s.endDate,
        semester: s.semester,
        academicYearId: s.academicYearId,
        academicYear: academicYear ? { id: academicYear.id, name: academicYear.name } : undefined,
        courseId: resolvedCourse?.id || "",
        course: resolvedCourse
          ? { id: resolvedCourse.id, name: resolvedCourse.name, code: resolvedCourse.code }
          : undefined,
        classId: resolvedClass?.id || "",
        class: resolvedClass ? { id: resolvedClass.id, name: resolvedClass.name } : undefined,
        sectionId: storedMeta.sectionId || "",
        divisionId: resolvedDivisionId,
        description: storedMeta.description || "",
        examSubjectSlots: scheduleSlots.map((slot) => {
          const sMeta = slotMetaById.get(slot.id) || {};
          const matchedSubject =
            (sMeta.subjectId && subjectById.get(sMeta.subjectId)) ||
            subjectByCode.get(String(slot.subjectCode || "").trim().toLowerCase()) ||
            null;
          const matchedHall =
            (sMeta.hallId && hallById.get(sMeta.hallId)) ||
            hallByName.get(String(slot.roomNumber || "").trim().toLowerCase()) ||
            null;

          return {
            id: slot.id,
            examScheduleId: slot.examScheduleId,
            subjectId: matchedSubject?.id || sMeta.subjectId || "",
            subjectCode: slot.subjectCode,
            subjectName: slot.subjectName,
            examDate: slot.examDate,
            startTime: slot.startTime,
            endTime: slot.endTime,
            durationMinutes: computeDurationMinutes(slot.startTime, slot.endTime),
            roomNumber: slot.roomNumber,
            examHallId: matchedHall?.id || sMeta.hallId || "",
            examHall: matchedHall
              ? { id: matchedHall.id, name: matchedHall.name, capacity: matchedHall.capacity }
              : { name: slot.roomNumber, capacity: sMeta.hallCapacity ?? 60 },
            invigilatorId: sMeta.invigilatorId || "",
            invigilatorName: sMeta.invigilatorName || "",
            invigilatorDepartment: sMeta.invigilatorDepartment || "",
            maxMarks: sMeta.maxMarks ?? 100,
            passingMarks: sMeta.passingMarks ?? 40,
            mode: sMeta.mode || "Theory",
            instructions: sMeta.instructions || "",
            status: sMeta.status || "SCHEDULED",
          };
        }),
      });
    }
  } catch (err: any) {
    console.warn("getExaminations fallback error:", err?.message || err);
  }

  return [...mappedModern, ...mappedLegacy].sort(
    (a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime()
  );
}

export async function createExamination(
  institutionId: string,
  data: {
    name: string;
    code?: string;
    academicYearId: string;
    academicTermId?: string;
    semester?: number;
    courseId?: string;
    classId?: string;
    sectionId?: string;
    divisionId?: string;
    description?: string;
    type: any;
    startDate: Date;
    endDate: Date;
  }
) {
  let academicYearId = data.academicYearId;
  if (!academicYearId) {
    const ay = await db.academicYear.findFirst({
      where: { institutionId },
      orderBy: { startDate: "desc" },
    });
    academicYearId = ay?.id || "";
  } else {
    const ay = await db.academicYear.findFirst({
      where: { id: academicYearId, institutionId },
      select: { id: true },
    });
    if (!ay) {
      throw new ExaminationServiceError("Academic year does not belong to this institution.", 404);
    }
  }

  if (!academicYearId) {
    throw new ExaminationServiceError("An academic year must exist before creating an examination.", 400);
  }

  const startDate = new Date(data.startDate);
  const endDate = new Date(data.endDate);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    throw new ExaminationServiceError("Valid start and end dates are required.", 400);
  }
  if (startDate.getTime() > endDate.getTime()) {
    throw new ExaminationServiceError("Examination start date cannot be after end date.", 400);
  }

  const validatedLinks = await validateScheduleLinks(institutionId, {
    courseId: data.courseId,
    classId: data.classId,
    sectionId: data.sectionId,
    divisionId: data.divisionId,
  });

  const cleanCode =
    typeof data.code === "string" && data.code.trim()
      ? data.code.trim().toUpperCase().slice(0, 48)
      : undefined;

  const created = await db.$transaction(async (tx) => {
    const schedule = await tx.examSchedule.create({
      data: {
        institutionId,
        academicYearId,
        semester: data.semester || 1,
        title: data.name.trim(),
        examType: String(data.type || "FINAL"),
        startDate,
        endDate,
        isPublished: false,
      },
      include: { slots: true },
    });

    const metaToPersist: ScheduleMeta = {
      ...validatedLinks,
      ...(cleanCode ? { code: cleanCode } : {}),
      ...(data.description?.trim() ? { description: data.description.trim() } : {}),
    };
    if (Object.keys(metaToPersist).length > 0) {
      await writeSettingValue(
        tx,
        scheduleMetaKey(institutionId, schedule.id),
        metaToPersist as Record<string, unknown>,
        `Metadata for exam schedule ${schedule.id}`
      );
    }

    await recordAuditLog(tx, {
      institutionId,
      action: "CREATE_EXAMINATION_SCHEDULE",
      entityType: "EXAM_SCHEDULE",
      entityId: schedule.id,
      newValuesJson: JSON.stringify({
        title: schedule.title,
        semester: schedule.semester,
        startDate,
        endDate,
        ...metaToPersist,
      }),
    });

    return { schedule, meta: metaToPersist };
  });

  return {
    id: created.schedule.id,
    institutionId: created.schedule.institutionId,
    name: created.schedule.title,
    title: created.schedule.title,
    code: created.meta.code || `EX-${created.schedule.semester}-${created.schedule.examType}`,
    type: created.schedule.examType,
    status: created.schedule.isPublished ? "PUBLISHED" : "SCHEDULED",
    startDate: created.schedule.startDate,
    endDate: created.schedule.endDate,
    semester: created.schedule.semester,
    academicYearId: created.schedule.academicYearId,
    courseId: created.meta.courseId || "",
    classId: created.meta.classId || "",
    sectionId: created.meta.sectionId || "",
    divisionId: created.meta.divisionId || "",
    examSubjectSlots: [],
  };
}

export async function updateExamination(
  institutionId: string,
  scheduleId: string,
  data: {
    name?: string;
    code?: string;
    type?: string;
    academicYearId?: string;
    courseId?: string;
    classId?: string;
    sectionId?: string;
    divisionId?: string;
    description?: string;
    startDate?: string | Date;
    endDate?: string | Date;
    status?: string;
  }
) {
  if (!UUID_RE.test(scheduleId) && !scheduleId.trim()) {
    throw new ExaminationServiceError("Examination ID is required.", 400);
  }

  return db.$transaction(async (tx) => {
    await acquireInstitutionAdvisoryLock(tx, institutionId, `exam_schedule:${scheduleId}`);

    const existing = await tx.examSchedule.findFirst({
      where: { id: scheduleId, institutionId },
      select: { id: true, academicYearId: true, startDate: true, endDate: true },
    });
    if (!existing) {
      throw new ExaminationServiceError("Examination schedule not found or access denied.", 404);
    }

    let academicYearId = existing.academicYearId;
    if (data.academicYearId !== undefined && data.academicYearId) {
      const ay = await tx.academicYear.findFirst({
        where: { id: data.academicYearId, institutionId },
        select: { id: true },
      });
      if (!ay) {
        throw new ExaminationServiceError("Academic year does not belong to this institution.", 400);
      }
      academicYearId = ay.id;
    }

    let startDate: Date | undefined;
    let endDate: Date | undefined;
    if (data.startDate !== undefined) {
      startDate = new Date(data.startDate);
      if (Number.isNaN(startDate.getTime())) {
        throw new ExaminationServiceError("Invalid start date.", 400);
      }
    }
    if (data.endDate !== undefined) {
      endDate = new Date(data.endDate);
      if (Number.isNaN(endDate.getTime())) {
        throw new ExaminationServiceError("Invalid end date.", 400);
      }
    }
    const effectiveStart = startDate ?? existing.startDate;
    const effectiveEnd = endDate ?? existing.endDate;
    if (effectiveStart.getTime() > effectiveEnd.getTime()) {
      throw new ExaminationServiceError("Examination start date cannot be after end date.", 400);
    }

    const validatedLinks = await validateScheduleLinks(
      institutionId,
      {
        courseId: data.courseId,
        classId: data.classId,
        sectionId: data.sectionId,
        divisionId: data.divisionId,
      },
      tx
    );

    const existingMeta =
      (await readSettingValue<ScheduleMeta>(scheduleMetaKey(institutionId, scheduleId), tx)) || {};
    const mergedMeta: ScheduleMeta = {
      ...existingMeta,
      ...validatedLinks,
      ...(data.courseId === null || data.courseId === "" ? { courseId: undefined } : {}),
      ...(data.classId === null || data.classId === "" ? { classId: undefined } : {}),
      ...(data.sectionId === "all" || data.sectionId === null || data.sectionId === ""
        ? { sectionId: undefined }
        : {}),
      ...(data.code !== undefined ? { code: data.code.trim().toUpperCase() || undefined } : {}),
      ...(data.description !== undefined ? { description: data.description.trim() || undefined } : {}),
    };

    const isPublished =
      data.status !== undefined
        ? ["PUBLISHED", "SCHEDULED", "ONGOING", "COMPLETED"].includes(String(data.status).toUpperCase())
        : undefined;

    const updated = await tx.examSchedule.updateMany({
      where: { id: scheduleId, institutionId },
      data: {
        ...(data.name !== undefined ? { title: data.name.trim() } : {}),
        ...(data.type !== undefined ? { examType: data.type } : {}),
        ...(data.academicYearId !== undefined ? { academicYearId } : {}),
        ...(startDate !== undefined ? { startDate } : {}),
        ...(endDate !== undefined ? { endDate } : {}),
        ...(isPublished !== undefined ? { isPublished } : {}),
      },
    });
    if (updated.count === 0) {
      throw new ExaminationServiceError("Examination schedule not found or access denied.", 404);
    }

    await writeSettingValue(
      tx,
      scheduleMetaKey(institutionId, scheduleId),
      mergedMeta as Record<string, unknown>,
      `Metadata for exam schedule ${scheduleId}`
    );

    await recordAuditLog(tx, {
      institutionId,
      action: "EXAMINATION_UPDATED",
      entityType: "EXAM_SCHEDULE",
      entityId: scheduleId,
      newValuesJson: JSON.stringify({
        name: data.name,
        type: data.type,
        academicYearId,
        startDate,
        endDate,
        status: data.status,
        ...mergedMeta,
      }),
    });

    return tx.examSchedule.findFirst({
      where: { id: scheduleId, institutionId },
      include: { slots: true },
    });
  });
}

async function resolveValidatedSlotInputs(
  institutionId: string,
  schedule: { id: string },
  scheduleMeta: ScheduleMeta | null,
  data: {
    subjectId?: string;
    subjectCode?: string;
    subjectName?: string;
    examDate: Date | string;
    startTime: string;
    endTime: string;
    mode?: string;
    hallId?: string;
    roomNumber?: string;
    invigilatorId?: string;
    maxMarks?: number;
    passingMarks?: number;
    instructions?: string;
  },
  client: ExamDbClient = db
) {
  const startMins = parseTimeToMinutes(data.startTime);
  const endMins = parseTimeToMinutes(data.endTime);
  if (startMins === null || endMins === null || startMins >= endMins) {
    throw new ExaminationServiceError("Slot start time must be strictly before end time (HH:MM).", 400);
  }

  const dateKey = normalizeExamDateKey(data.examDate);
  if (!dateKey) {
    throw new ExaminationServiceError("A valid examination date is required.", 400);
  }
  const examDate = new Date(`${dateKey}T00:00:00.000Z`);

  const maxMarks = data.maxMarks !== undefined ? Number(data.maxMarks) : 100;
  const passingMarks = data.passingMarks !== undefined ? Number(data.passingMarks) : 40;
  if (!Number.isFinite(maxMarks) || maxMarks < 1 || maxMarks > 1000) {
    throw new ExaminationServiceError("Max marks must be between 1 and 1000.", 400);
  }
  if (!Number.isFinite(passingMarks) || passingMarks < 1 || passingMarks > maxMarks) {
    throw new ExaminationServiceError(
      "Passing marks must be at least 1 and cannot exceed max marks.",
      400
    );
  }

  const mode = typeof data.mode === "string" && VALID_EXAM_MODES.has(data.mode) ? data.mode : "Theory";
  const instructions = typeof data.instructions === "string" ? data.instructions.trim() : "";

  let resolvedSubjectId = "";
  let resolvedSubjectCode = typeof data.subjectCode === "string" ? data.subjectCode.trim() : "";
  let resolvedSubjectName = typeof data.subjectName === "string" ? data.subjectName.trim() : "";

  if (data.subjectId && String(data.subjectId).trim()) {
    const subj = await client.subject.findFirst({
      where: { id: String(data.subjectId).trim(), institutionId },
      select: { id: true, code: true, name: true, courseId: true },
    });
    if (!subj) {
      throw new ExaminationServiceError("Selected subject does not belong to this institution.", 404);
    }
    if (scheduleMeta?.courseId && subj.courseId && subj.courseId !== scheduleMeta.courseId) {
      throw new ExaminationServiceError(
        "Selected subject does not belong to this examination's course.",
        400
      );
    }
    resolvedSubjectId = subj.id;
    resolvedSubjectCode = subj.code || "";
    resolvedSubjectName = subj.name;
  }

  if (!resolvedSubjectCode || !resolvedSubjectName) {
    throw new ExaminationServiceError("Subject code and name (or subjectId) are required.", 400);
  }

  let resolvedHallId = "";
  let resolvedRoomNumber = typeof data.roomNumber === "string" ? data.roomNumber.trim() : "";
  let resolvedHallCapacity: number | null = null;

  if (data.hallId && String(data.hallId).trim() && !String(data.hallId).startsWith("hall_")) {
    const hall = await client.examHall.findFirst({
      where: { id: String(data.hallId).trim(), institutionId },
      select: { id: true, name: true, capacity: true },
    });
    if (!hall) {
      throw new ExaminationServiceError("Selected examination hall does not belong to this institution.", 404);
    }
    resolvedHallId = hall.id;
    resolvedRoomNumber = hall.name;
    resolvedHallCapacity = hall.capacity;
  } else if (data.hallId) {
    resolvedHallId = String(data.hallId).trim();
  }

  if (!resolvedRoomNumber) {
    resolvedRoomNumber = "Unassigned Hall";
  }

  let resolvedInvigilatorId = "";
  let resolvedInvigilatorName = "";
  let resolvedInvigilatorDepartment = "";

  if (data.invigilatorId && String(data.invigilatorId).trim()) {
    const cleanInvigId = String(data.invigilatorId).trim();
    const userMatch = await client.user.findFirst({
      where: { id: cleanInvigId, institutionId },
      select: { id: true, fullName: true, role: true },
    });
    const staffMatch = !userMatch
      ? await client.staff.findFirst({
          where: { id: cleanInvigId, institutionId },
          include: { department: { select: { name: true } } },
        })
      : null;

    if (!userMatch && !staffMatch) {
      throw new ExaminationServiceError(
        "Selected invigilator does not belong to this institution.",
        404
      );
    }
    resolvedInvigilatorId = cleanInvigId;
    resolvedInvigilatorName = userMatch?.fullName || staffMatch?.fullName || "Assigned Faculty";
    resolvedInvigilatorDepartment = staffMatch?.department?.name || "";
  }

  return {
    examDate,
    dateKey,
    startTime: data.startTime.trim(),
    endTime: data.endTime.trim(),
    mode,
    maxMarks,
    passingMarks,
    instructions,
    subjectId: resolvedSubjectId,
    subjectCode: resolvedSubjectCode,
    subjectName: resolvedSubjectName,
    hallId: resolvedHallId,
    roomNumber: resolvedRoomNumber,
    hallCapacity: resolvedHallCapacity,
    invigilatorId: resolvedInvigilatorId,
    invigilatorName: resolvedInvigilatorName,
    invigilatorDepartment: resolvedInvigilatorDepartment,
    scheduleCourseId: scheduleMeta?.courseId || "",
    scheduleClassId: scheduleMeta?.classId || "",
  };
}

async function loadComparableInstitutionSlots(
  institutionId: string,
  client: ExamDbClient = db
): Promise<ComparableExamSlot[]> {
  const exams = await getExaminations(institutionId, client);
  const comparable: ComparableExamSlot[] = [];
  for (const ex of exams) {
    for (const s of ex.examSubjectSlots || []) {
      comparable.push({
        id: s.id,
        examinationId: ex.id,
        subjectId: s.subjectId || "",
        subjectCode: s.subjectCode,
        subjectName: s.subjectName,
        examDate: normalizeExamDateKey(s.examDate),
        startTime: s.startTime,
        endTime: s.endTime,
        hallId: s.examHallId || s.hallId || "",
        hallName: s.examHall?.name || s.roomNumber || "",
        roomNumber: s.roomNumber || s.examHall?.name || "",
        invigilatorId: s.invigilatorId || "",
        invigilatorName: s.invigilatorName || "",
        classId: ex.classId || "",
        courseId: ex.courseId || "",
      });
    }
  }
  return comparable;
}

export async function createExamSlot(
  institutionId: string,
  data: {
    examScheduleId: string;
    subjectId?: string;
    subjectCode: string;
    subjectName: string;
    examDate: Date | string;
    startTime: string;
    endTime: string;
    mode?: string;
    hallId?: string;
    roomNumber: string;
    invigilatorId?: string;
    maxMarks?: number;
    passingMarks?: number;
    instructions?: string;
  }
) {
  return db.$transaction(async (tx) => {
    await acquireInstitutionAdvisoryLock(tx, institutionId, "exam_slot");

    const schedule = await tx.examSchedule.findFirst({
      where: { id: data.examScheduleId, institutionId },
    });
    if (!schedule) {
      throw new ExaminationServiceError(
        "Examination schedule not found or does not belong to this institution.",
        404
      );
    }

    const scheduleMeta = await readSettingValue<ScheduleMeta>(
      scheduleMetaKey(institutionId, schedule.id),
      tx
    );
    const resolved = await resolveValidatedSlotInputs(institutionId, schedule, scheduleMeta, data, tx);

    const comparableSlots = await loadComparableInstitutionSlots(institutionId, tx);
    const conflicts = detectExamSlotConflicts(
      {
        examinationId: schedule.id,
        subjectId: resolved.subjectId,
        subjectCode: resolved.subjectCode,
        subjectName: resolved.subjectName,
        examDate: resolved.dateKey,
        startTime: resolved.startTime,
        endTime: resolved.endTime,
        hallId: resolved.hallId,
        hallName: resolved.roomNumber,
        roomNumber: resolved.roomNumber,
        invigilatorId: resolved.invigilatorId,
        invigilatorName: resolved.invigilatorName,
        classId: resolved.scheduleClassId,
        courseId: resolved.scheduleCourseId,
      },
      comparableSlots
    );

    const blocking = conflicts.filter((c) => c.severity === "error");
    if (blocking.length > 0) {
      throw new ExaminationServiceError(blocking[0].message, 409, "EXAM_SLOT_CONFLICT", blocking);
    }

    const metaToPersist: SlotMeta = {
      subjectId: resolved.subjectId,
      mode: resolved.mode,
      hallId: resolved.hallId,
      hallName: resolved.roomNumber,
      hallCapacity: resolved.hallCapacity,
      invigilatorId: resolved.invigilatorId,
      invigilatorName: resolved.invigilatorName,
      invigilatorDepartment: resolved.invigilatorDepartment,
      maxMarks: resolved.maxMarks,
      passingMarks: resolved.passingMarks,
      instructions: resolved.instructions,
      status: "SCHEDULED",
    };

    const slot = await tx.examSlot.create({
      data: {
        examScheduleId: schedule.id,
        subjectCode: resolved.subjectCode,
        subjectName: resolved.subjectName,
        examDate: resolved.examDate,
        startTime: resolved.startTime,
        endTime: resolved.endTime,
        roomNumber: resolved.roomNumber,
      },
    });

    await writeSettingValue(
      tx,
      slotMetaKey(institutionId, slot.id),
      metaToPersist as Record<string, unknown>,
      `Slot metadata for ${slot.id}`
    );

    await recordAuditLog(tx, {
      institutionId,
      action: "CREATE_EXAM_SLOT",
      entityType: "EXAM_SLOT",
      entityId: slot.id,
      newValuesJson: JSON.stringify({
        examScheduleId: schedule.id,
        subjectCode: resolved.subjectCode,
        subjectName: resolved.subjectName,
        examDate: resolved.dateKey,
        startTime: resolved.startTime,
        endTime: resolved.endTime,
        roomNumber: resolved.roomNumber,
        mode: resolved.mode,
        invigilatorId: resolved.invigilatorId,
        maxMarks: resolved.maxMarks,
        passingMarks: resolved.passingMarks,
      }),
    });

    return {
      ...slot,
      ...metaToPersist,
      examHallId: resolved.hallId,
      durationMinutes: computeDurationMinutes(resolved.startTime, resolved.endTime),
    };
  });
}

export async function updateExamSlot(
  institutionId: string,
  slotId: string,
  data: {
    examScheduleId?: string;
    subjectId?: string;
    subjectCode?: string;
    subjectName?: string;
    examDate?: Date | string;
    startTime?: string;
    endTime?: string;
    mode?: string;
    hallId?: string;
    roomNumber?: string;
    invigilatorId?: string;
    maxMarks?: number;
    passingMarks?: number;
    instructions?: string;
  }
) {
  if (!slotId || !slotId.trim()) {
    throw new ExaminationServiceError("Exam slot ID is required.", 400);
  }

  return db.$transaction(async (tx) => {
    await acquireInstitutionAdvisoryLock(tx, institutionId, "exam_slot");

    const existing = await tx.examSlot.findFirst({
      where: { id: slotId.trim(), examSchedule: { institutionId } },
      include: { examSchedule: true },
    });
    if (!existing) {
      throw new ExaminationServiceError("Exam slot not found or access denied.", 404);
    }

    if (data.examScheduleId && data.examScheduleId !== existing.examScheduleId) {
      const targetSchedule = await tx.examSchedule.findFirst({
        where: { id: data.examScheduleId, institutionId },
        select: { id: true },
      });
      if (!targetSchedule) {
        throw new ExaminationServiceError("Target examination schedule not found or access denied.", 404);
      }
    }

    const existingMeta =
      (await readSettingValue<SlotMeta>(slotMetaKey(institutionId, existing.id), tx)) || {};
    const scheduleMeta = await readSettingValue<ScheduleMeta>(
      scheduleMetaKey(institutionId, existing.examScheduleId),
      tx
    );

    const resolved = await resolveValidatedSlotInputs(
      institutionId,
      existing.examSchedule,
      scheduleMeta,
      {
        subjectId: data.subjectId !== undefined ? data.subjectId : existingMeta.subjectId,
        subjectCode: data.subjectCode !== undefined ? data.subjectCode : existing.subjectCode,
        subjectName: data.subjectName !== undefined ? data.subjectName : existing.subjectName,
        examDate: data.examDate !== undefined ? data.examDate : existing.examDate,
        startTime: data.startTime !== undefined ? data.startTime : existing.startTime,
        endTime: data.endTime !== undefined ? data.endTime : existing.endTime,
        mode: data.mode !== undefined ? data.mode : existingMeta.mode,
        hallId: data.hallId !== undefined ? data.hallId : existingMeta.hallId,
        roomNumber: data.roomNumber !== undefined ? data.roomNumber : existing.roomNumber,
        invigilatorId: data.invigilatorId !== undefined ? data.invigilatorId : existingMeta.invigilatorId,
        maxMarks: data.maxMarks !== undefined ? data.maxMarks : existingMeta.maxMarks,
        passingMarks: data.passingMarks !== undefined ? data.passingMarks : existingMeta.passingMarks,
        instructions: data.instructions !== undefined ? data.instructions : existingMeta.instructions,
      },
      tx
    );

    const comparableSlots = await loadComparableInstitutionSlots(institutionId, tx);
    const conflicts = detectExamSlotConflicts(
      {
        excludeSlotId: existing.id,
        examinationId: existing.examScheduleId,
        subjectId: resolved.subjectId,
        subjectCode: resolved.subjectCode,
        subjectName: resolved.subjectName,
        examDate: resolved.dateKey,
        startTime: resolved.startTime,
        endTime: resolved.endTime,
        hallId: resolved.hallId,
        hallName: resolved.roomNumber,
        roomNumber: resolved.roomNumber,
        invigilatorId: resolved.invigilatorId,
        invigilatorName: resolved.invigilatorName,
        classId: resolved.scheduleClassId,
        courseId: resolved.scheduleCourseId,
      },
      comparableSlots
    );

    const blocking = conflicts.filter((c) => c.severity === "error");
    if (blocking.length > 0) {
      throw new ExaminationServiceError(blocking[0].message, 409, "EXAM_SLOT_CONFLICT", blocking);
    }

    const metaToPersist: SlotMeta = {
      subjectId: resolved.subjectId,
      mode: resolved.mode,
      hallId: resolved.hallId,
      hallName: resolved.roomNumber,
      hallCapacity: resolved.hallCapacity,
      invigilatorId: resolved.invigilatorId,
      invigilatorName: resolved.invigilatorName,
      invigilatorDepartment: resolved.invigilatorDepartment,
      maxMarks: resolved.maxMarks,
      passingMarks: resolved.passingMarks,
      instructions: resolved.instructions,
      status: existingMeta.status || "SCHEDULED",
    };

    const updatedSlot = await tx.examSlot.update({
      where: { id: existing.id },
      data: {
        subjectCode: resolved.subjectCode,
        subjectName: resolved.subjectName,
        examDate: resolved.examDate,
        startTime: resolved.startTime,
        endTime: resolved.endTime,
        roomNumber: resolved.roomNumber,
      },
    });

    await writeSettingValue(
      tx,
      slotMetaKey(institutionId, updatedSlot.id),
      metaToPersist as Record<string, unknown>,
      `Slot metadata for ${updatedSlot.id}`
    );

    await recordAuditLog(tx, {
      institutionId,
      action: "UPDATE_EXAM_SLOT",
      entityType: "EXAM_SLOT",
      entityId: updatedSlot.id,
      oldValuesJson: JSON.stringify({
        subjectCode: existing.subjectCode,
        examDate: normalizeExamDateKey(existing.examDate),
        startTime: existing.startTime,
        endTime: existing.endTime,
        roomNumber: existing.roomNumber,
      }),
      newValuesJson: JSON.stringify({
        subjectCode: resolved.subjectCode,
        subjectName: resolved.subjectName,
        examDate: resolved.dateKey,
        startTime: resolved.startTime,
        endTime: resolved.endTime,
        roomNumber: resolved.roomNumber,
        mode: resolved.mode,
        invigilatorId: resolved.invigilatorId,
        maxMarks: resolved.maxMarks,
        passingMarks: resolved.passingMarks,
      }),
    });

    return {
      ...updatedSlot,
      ...metaToPersist,
      examHallId: resolved.hallId,
      durationMinutes: computeDurationMinutes(resolved.startTime, resolved.endTime),
    };
  });
}

export async function deleteExamSlot(institutionId: string, slotId: string) {
  if (!slotId || !slotId.trim()) {
    throw new ExaminationServiceError("Exam slot ID is required.", 400);
  }

  const existing = await db.examSlot.findFirst({
    where: { id: slotId.trim(), examSchedule: { institutionId } },
    select: {
      id: true,
      examScheduleId: true,
      subjectCode: true,
      subjectName: true,
      examDate: true,
      startTime: true,
      endTime: true,
      roomNumber: true,
    },
  });
  if (!existing) {
    throw new ExaminationServiceError("Exam slot not found or access denied.", 404);
  }

  return db.$transaction(async (tx) => {
    await tx.examSlot.delete({ where: { id: existing.id } });
    await deleteSettingValue(tx, slotMetaKey(institutionId, existing.id));
    await recordAuditLog(tx, {
      institutionId,
      action: "DELETE_EXAM_SLOT",
      entityType: "EXAM_SLOT",
      entityId: existing.id,
      oldValuesJson: JSON.stringify(existing),
    });
    return existing;
  });
}

export async function deleteExaminationSchedule(institutionId: string, scheduleId: string) {
  const existing = await db.examSchedule.findFirst({
    where: { id: scheduleId, institutionId },
    include: { slots: { select: { id: true } } },
  });
  if (!existing) {
    throw new ExaminationServiceError("Examination not found or access denied.", 404);
  }

  return db.$transaction(async (tx) => {
    await tx.examSchedule.deleteMany({ where: { id: scheduleId, institutionId } });
    await deleteSettingValue(tx, scheduleMetaKey(institutionId, scheduleId));
    for (const s of existing.slots || []) {
      await deleteSettingValue(tx, slotMetaKey(institutionId, s.id));
    }
    await recordAuditLog(tx, {
      institutionId,
      action: "DELETE_EXAMINATION_SCHEDULE",
      entityType: "EXAM_SCHEDULE",
      entityId: scheduleId,
      oldValuesJson: JSON.stringify({ title: existing.title }),
    });
    return existing;
  });
}

export async function getExamHalls(institutionId: string, client: ExamDbClient = db) {
  try {
    const halls = await client.examHall.findMany({
      where: { institutionId },
      orderBy: { name: "asc" },
    });
    if (halls && halls.length > 0) return halls;
  } catch {
    // Fallback cleanly if ExamHall table is absent
  }

  try {
    const rooms = await client.timetableSlot.findMany({
      where: { institutionId },
      select: { roomNumber: true },
      distinct: ["roomNumber"],
    });
    return rooms.map((r, i) => ({
      id: `hall_${i + 1}`,
      institutionId,
      code: `HALL-${r.roomNumber}`,
      name: `Exam Hall ${r.roomNumber}`,
      capacity: 60,
      building: "Main Academic Complex",
      floor: "1",
    }));
  } catch {
    return [];
  }
}

export async function createExamHall(
  institutionId: string,
  data: { code?: string; hallCode?: string; name: string; capacity: number; building?: string; floor?: string }
) {
  const code = (data.code || data.hallCode || `HALL-${Date.now().toString().slice(-3)}`)
    .trim()
    .toUpperCase();
  const capacity = Number(data.capacity);
  if (!data.name?.trim() || !Number.isFinite(capacity) || capacity <= 0) {
    throw new ExaminationServiceError("Valid hall name and positive capacity are required.", 400);
  }
  try {
    return await db.examHall.create({
      data: {
        institutionId,
        code,
        name: data.name.trim(),
        capacity,
        building: data.building?.trim() || "Main Academic Complex",
        floor: data.floor?.trim() || "1",
      },
    });
  } catch (err: any) {
    if (err?.code === "P2002") {
      throw new ExaminationServiceError(`An exam hall with code "${code}" already exists.`, 409);
    }
    throw err;
  }
}
