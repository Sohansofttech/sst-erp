import type { ExamConflict } from "@/types/institution";

export interface ComparableExamSlot {
  id?: string;
  examinationId: string;
  subjectId?: string | null;
  subjectCode: string;
  subjectName: string;
  examDate: string;
  startTime: string;
  endTime: string;
  hallId?: string | null;
  hallName?: string | null;
  roomNumber?: string | null;
  invigilatorId?: string | null;
  invigilatorName?: string | null;
  classId?: string | null;
  courseId?: string | null;
}

export interface ConflictCandidateSlot extends ComparableExamSlot {
  excludeSlotId?: string | null;
}

export function normalizeExamDateKey(input: Date | string | null | undefined): string {
  if (!input) return "";
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? "" : input.toISOString().slice(0, 10);
  }
  const str = String(input).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.slice(0, 10);
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
}

export function parseTimeToMinutes(timeStr: string | null | undefined): number | null {
  if (!timeStr) return null;
  const match = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

export function computeDurationMinutes(startTime: string, endTime: string): number {
  const start = parseTimeToMinutes(startTime);
  const end = parseTimeToMinutes(endTime);
  if (start === null || end === null || end <= start) return 180;
  return end - start;
}

function normalizedVenue(slot: Pick<ComparableExamSlot, "hallName" | "roomNumber">): string {
  const venue = String(slot.hallName || slot.roomNumber || "")
    .trim()
    .toLowerCase();
  if (!venue || venue === "unassigned" || venue === "unassigned hall") {
    return "";
  }
  return venue;
}

function isSameHall(a: ComparableExamSlot, b: ComparableExamSlot): boolean {
  const hallA = String(a.hallId || "").trim();
  const hallB = String(b.hallId || "").trim();
  if (hallA && hallB && !hallA.startsWith("hall_") && !hallB.startsWith("hall_")) {
    if (hallA === hallB) return true;
  }
  const venueA = normalizedVenue(a);
  const venueB = normalizedVenue(b);
  return Boolean(venueA && venueB && venueA === venueB);
}

function isSameSubject(a: ComparableExamSlot, b: ComparableExamSlot): boolean {
  const subIdA = String(a.subjectId || "").trim();
  const subIdB = String(b.subjectId || "").trim();
  if (subIdA && subIdB && subIdA === subIdB) return true;
  const codeA = String(a.subjectCode || "").trim().toLowerCase();
  const codeB = String(b.subjectCode || "").trim().toLowerCase();
  return Boolean(codeA && codeB && codeA === codeB);
}

export function detectExamSlotConflicts(
  candidate: ConflictCandidateSlot,
  existingSlots: readonly ComparableExamSlot[]
): ExamConflict[] {
  const conflicts: ExamConflict[] = [];
  const candidateDate = normalizeExamDateKey(candidate.examDate);
  const startMins = parseTimeToMinutes(candidate.startTime);
  const endMins = parseTimeToMinutes(candidate.endTime);

  if (startMins === null || endMins === null || startMins >= endMins) {
    conflicts.push({
      type: "INVALID_TIME",
      severity: "error",
      message: "Start time must be strictly before End time (HH:MM).",
    });
    return conflicts;
  }

  for (const existing of existingSlots) {
    if (candidate.excludeSlotId && existing.id === candidate.excludeSlotId) {
      continue;
    }

    const sameSchedule = existing.examinationId === candidate.examinationId;

    // Prevent scheduling the exact same subject multiple times in the same examination cycle
    if (sameSchedule && isSameSubject(candidate, existing)) {
      conflicts.push({
        type: "DUPLICATE_SUBJECT",
        severity: "error",
        message: `Subject "${existing.subjectName}" (${existing.subjectCode}) is already scheduled in this examination on ${normalizeExamDateKey(existing.examDate)} (${existing.startTime} - ${existing.endTime}).`,
        conflictingSlotId: existing.id,
      });
    }

    const existingDate = normalizeExamDateKey(existing.examDate);
    if (!candidateDate || existingDate !== candidateDate) {
      continue;
    }

    const existStart = parseTimeToMinutes(existing.startTime);
    const existEnd = parseTimeToMinutes(existing.endTime);
    if (existStart === null || existEnd === null) {
      continue;
    }

    const overlaps = Math.max(startMins, existStart) < Math.min(endMins, existEnd);
    if (!overlaps) {
      continue;
    }

    if (isSameHall(candidate, existing)) {
      const venueLabel = candidate.hallName || candidate.roomNumber || existing.hallName || existing.roomNumber || "Selected Hall";
      conflicts.push({
        type: "HALL_DOUBLE_BOOKING",
        severity: "error",
        message: `Timetable conflict: Room "${venueLabel}" is already booked on ${candidateDate} for ${existing.subjectName} (${existing.startTime} - ${existing.endTime}).`,
        conflictingSlotId: existing.id,
      });
    }

    const candInvig = String(candidate.invigilatorId || "").trim();
    const existInvig = String(existing.invigilatorId || "").trim();
    if (candInvig && existInvig && candInvig === existInvig) {
      const invigLabel = candidate.invigilatorName || existing.invigilatorName || "Selected invigilator";
      conflicts.push({
        type: "INVIGILATOR_DOUBLE_BOOKING",
        severity: "error",
        message: `Invigilator conflict: ${invigLabel} is already assigned to ${existing.subjectName} (${existing.startTime} - ${existing.endTime}) on ${candidateDate}.`,
        conflictingSlotId: existing.id,
      });
    }

    const candClassId = String(candidate.classId || "").trim();
    const existClassId = String(existing.classId || "").trim();
    const sameClassCohort = Boolean(candClassId && existClassId && candClassId === existClassId);

    const candCourseId = String(candidate.courseId || "").trim();
    const existCourseId = String(existing.courseId || "").trim();
    const sameCourseCohort = Boolean(
      !sameClassCohort && candCourseId && existCourseId && candCourseId === existCourseId
    );

    if (sameClassCohort) {
      conflicts.push({
        type: "CLASS_SCHEDULE_CLASH",
        severity: "error",
        message: `Class cohort clash: ${existing.subjectName} (${existing.subjectCode}) overlaps on ${candidateDate} (${existing.startTime} - ${existing.endTime}) for the same class.`,
        conflictingSlotId: existing.id,
      });
    } else if (sameCourseCohort) {
      conflicts.push({
        type: "CLASS_SCHEDULE_CLASH",
        severity: "warning",
        message: `Course overlap warning: ${existing.subjectName} (${existing.subjectCode}) is scheduled at ${existing.startTime} - ${existing.endTime} on ${candidateDate} for the same course.`,
        conflictingSlotId: existing.id,
      });
    }
  }

  return conflicts;
}

export function countSlotsWithConflicts(slots: readonly ComparableExamSlot[]): number {
  let conflictingCount = 0;
  for (const slot of slots) {
    const conflicts = detectExamSlotConflicts(
      { ...slot, excludeSlotId: slot.id },
      slots
    );
    if (conflicts.length > 0) {
      conflictingCount += 1;
    }
  }
  return conflictingCount;
}
