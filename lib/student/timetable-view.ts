import { parseTimeToMinutes } from "@/lib/time-utils";

export interface StudentTimetablePeriodConfig {
  id: string;
  periodNumber: number;
  label: string;
  startTime: string;
  endTime: string;
  type?: string | null;
  isBreak?: boolean;
  isActive?: boolean;
}

export interface StudentTimetablePeriodRow {
  id: string;
  periodNumber: number;
  period: string;
  label: string;
  startTime: string;
  endTime: string;
}

export interface StudentTimetableSlotScope {
  institutionId: string;
  academicYearId: string;
  courseId: string;
  semester: number;
  sectionId: string | null;
  section: string;
}

export function buildStudentTimetableSlotWhere(scope: StudentTimetableSlotScope) {
  const rawSection = scope.section.trim();
  const sectionWithoutPrefix = rawSection.replace(/^section\s+/i, "").trim();
  const sectionLabels = [...new Set([rawSection, sectionWithoutPrefix].filter(Boolean))];

  return {
    institutionId: scope.institutionId,
    academicYearId: scope.academicYearId,
    courseId: scope.courseId,
    semester: scope.semester,
    OR: [
      ...(scope.sectionId ? [{ sectionId: scope.sectionId }] : []),
      ...sectionLabels.map((section) => ({ sectionId: null, section })),
    ],
  };
}

function isBreakConfig(period: StudentTimetablePeriodConfig): boolean {
  return Boolean(
    period.isBreak ||
      period.type?.toUpperCase() === "BREAK" ||
      /\b(?:break|lunch|recess)\b/i.test(period.label)
  );
}

function displayPeriodLabel(period: StudentTimetablePeriodConfig): string {
  const label = period.label.trim();
  const match = label.match(/^(?:period\s*|p\s*-?\s*)(\d+)$/i);
  if (match) return `P${match[1]}`;
  return label || `P${period.periodNumber}`;
}

export function buildStudentTimetablePeriodRows(
  periodConfigs: StudentTimetablePeriodConfig[]
): StudentTimetablePeriodRow[] {
  return periodConfigs
    .filter((period) => period.isActive !== false && period.periodNumber > 0 && !isBreakConfig(period))
    .slice()
    .sort((a, b) => {
      if (a.periodNumber !== b.periodNumber) return a.periodNumber - b.periodNumber;
      return (parseTimeToMinutes(a.startTime) ?? 0) - (parseTimeToMinutes(b.startTime) ?? 0);
    })
    .map((period) => ({
      id: period.id,
      periodNumber: period.periodNumber,
      period: displayPeriodLabel(period),
      label: period.label,
      startTime: period.startTime,
      endTime: period.endTime,
    }));
}

export interface StudentTimetableSlotPeriodMatch {
  periodConfigId?: string | null;
  startTime?: string | null;
  endTime?: string | null;
}

export function resolveStudentTimetablePeriod(
  slot: StudentTimetableSlotPeriodMatch,
  periods: StudentTimetablePeriodRow[]
): StudentTimetablePeriodRow | null {
  if (slot.periodConfigId) {
    const byId = periods.find((period) => period.id === slot.periodConfigId);
    if (byId) return byId;
  }

  const slotStart = slot.startTime ? parseTimeToMinutes(slot.startTime) : null;
  const slotEnd = slot.endTime ? parseTimeToMinutes(slot.endTime) : null;
  const hasUsableTimes = slotStart !== null && slotEnd !== null && slotEnd > slotStart;
  if (!hasUsableTimes) return null;

  const byExactRange = periods.find(
    (period) =>
      parseTimeToMinutes(period.startTime) === slotStart &&
      parseTimeToMinutes(period.endTime) === slotEnd
  );
  if (byExactRange) return byExactRange;

  const byExactStart = periods.find((period) => parseTimeToMinutes(period.startTime) === slotStart);
  if (byExactStart) return byExactStart;

  let greatestOverlap = 0;
  let greatestOverlapPeriod: StudentTimetablePeriodRow | null = null;
  let hasTiedGreatestOverlap = false;
  for (const period of periods) {
    const periodStart = parseTimeToMinutes(period.startTime);
    const periodEnd = parseTimeToMinutes(period.endTime);
    if (periodStart === null || periodEnd === null || periodEnd <= periodStart) continue;

    const overlap = Math.min(slotEnd, periodEnd) - Math.max(slotStart, periodStart);
    if (overlap > greatestOverlap) {
      greatestOverlap = overlap;
      greatestOverlapPeriod = period;
      hasTiedGreatestOverlap = false;
    } else if (overlap > 0 && overlap === greatestOverlap) {
      hasTiedGreatestOverlap = true;
    }
  }

  return greatestOverlap > 0 && !hasTiedGreatestOverlap ? greatestOverlapPeriod : null;
}

export function hasUsableStudentTimetableData(data: {
  weeklySchedule?: Record<string, unknown> | null;
  periodConfigs?: StudentTimetablePeriodConfig[] | null;
} | null | undefined): boolean {
  if (!data) return false;
  const hasSlots = Object.values(data.weeklySchedule || {}).some(
    (daySlots) => Array.isArray(daySlots) && daySlots.length > 0
  );
  const hasTeachingPeriods = buildStudentTimetablePeriodRows(data.periodConfigs || []).length > 0;
  return hasSlots || hasTeachingPeriods;
}

export function selectStudentTimetableData<T>(
  liveData: T | null | undefined,
  demoData: T,
  hasUsableLiveData: (data: T | null | undefined) => boolean
): { data: T; isDemo: boolean } {
  return hasUsableLiveData(liveData)
    ? { data: liveData as T, isDemo: false }
    : { data: demoData, isDemo: true };
}
