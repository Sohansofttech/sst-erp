import { getReportingDateString } from "../fees/day-boundary";

export interface StudentTimetableSubstitutionRecord {
  timetableSlotId: string;
  date: Date | string;
  status: string;
  notes?: string | null;
  substituteTeacher: {
    user?: { fullName?: string | null; name?: string | null } | null;
  };
}

export interface StudentTimetableSubstitutionDetails {
  substituteTeacherName: string;
  handoverNotes?: string;
}

const WEEKDAY_NAMES = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"] as const;
const TIMETABLE_DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface StudentTimetableWeekDates {
  todayDate: string;
  todayDay: (typeof WEEKDAY_NAMES)[number];
  weekStart: Date;
  weekEnd: Date;
  dateByDay: Map<string, string>;
}

/** Builds IST calendar dates and UTC-midnight Date values for Prisma @db.Date filters. */
export function getStudentTimetableWeekDates(now: Date = new Date()): StudentTimetableWeekDates {
  const todayDate = getReportingDateString(now);
  const todayUtc = new Date(`${todayDate}T00:00:00.000Z`);
  const todayDayIndex = todayUtc.getUTCDay();
  const mondayOffset = (todayDayIndex + 6) % 7;
  const weekStart = new Date(todayUtc.getTime() - mondayOffset * DAY_MS);
  const weekEnd = new Date(weekStart.getTime() + 6 * DAY_MS);

  return {
    todayDate,
    todayDay: WEEKDAY_NAMES[todayDayIndex],
    weekStart,
    weekEnd,
    dateByDay: new Map(
      TIMETABLE_DAYS.map((day, index) => [
        day,
        new Date(weekStart.getTime() + index * DAY_MS).toISOString().slice(0, 10),
      ])
    ),
  };
}

export function studentTimetableSubstitutionKey(timetableSlotId: string, date: Date | string): string {
  const dateKey = date instanceof Date ? date.toISOString().slice(0, 10) : date.slice(0, 10);
  return `${timetableSlotId}|${dateKey}`;
}

export function buildStudentTimetableSubstitutionIndex(
  substitutions: StudentTimetableSubstitutionRecord[]
): Map<string, StudentTimetableSubstitutionDetails> {
  const bySlotDate = new Map<string, StudentTimetableSubstitutionDetails>();
  substitutions.forEach((substitution) => {
    if (substitution.status.toUpperCase() === "CANCELLED") return;

    bySlotDate.set(studentTimetableSubstitutionKey(substitution.timetableSlotId, substitution.date), {
      substituteTeacherName:
        substitution.substituteTeacher.user?.fullName ||
        substitution.substituteTeacher.user?.name ||
        "Faculty",
      handoverNotes: substitution.notes || undefined,
    });
  });
  return bySlotDate;
}

export function resolveStudentTimetableSubstitution(
  timetableSlotId: string,
  date: Date | string,
  substitutions: Map<string, StudentTimetableSubstitutionDetails>
): StudentTimetableSubstitutionDetails | null {
  return substitutions.get(studentTimetableSubstitutionKey(timetableSlotId, date)) || null;
}
