export type PeriodKind = "Teaching" | "Break" | "Assembly" | "Lab";
export type DatabasePeriodKind = "TEACHING" | "BREAK" | "ASSEMBLY" | "LAB";

export interface PeriodScheduleEntry {
  id: string;
  periodNumber: number;
  label: string;
  startTime: string;
  endTime: string;
  type: PeriodKind;
  durationMinutes: number;
  isBreak: boolean;
}

export interface PeriodScheduleWrite {
  id?: string;
  periodNumber: number;
  name: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  type: DatabasePeriodKind;
  isBreak: boolean;
}

export interface PeriodScheduleScope {
  institutionId: string;
  academicYearId: string;
}

export interface PeriodScheduleRepository {
  findExisting(scope: PeriodScheduleScope): Promise<Array<{ id: string; periodNumber: number }>>;
  save(scope: PeriodScheduleScope, periods: PeriodScheduleWrite[]): Promise<void>;
}

function timeToMinutes(value: string): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function validatePeriodSchedule(
  periods: PeriodScheduleEntry[]
): { valid: true } | { valid: false; error: string } {
  if (periods.length === 0) {
    return { valid: false, error: "At least one period is required." };
  }

  const seenIds = new Set<string>();
  const intervals: Array<{ start: number; end: number; label: string }> = [];
  for (const period of periods) {
    if (!period.label.trim()) {
      return { valid: false, error: "Every period must have a label." };
    }
    if (seenIds.has(period.id)) {
      return { valid: false, error: "Each period must be unique." };
    }
    seenIds.add(period.id);

    const start = timeToMinutes(period.startTime);
    const end = timeToMinutes(period.endTime);
    if (start === null || end === null || start >= end) {
      return {
        valid: false,
        error: `${period.label} must have valid 24-hour times with an end later than its start.`,
      };
    }
    intervals.push({ start, end, label: period.label });
  }

  intervals.sort((a, b) => a.start - b.start);
  for (let index = 1; index < intervals.length; index++) {
    if (intervals[index].start < intervals[index - 1].end) {
      return {
        valid: false,
        error: `${intervals[index - 1].label} overlaps ${intervals[index].label}.`,
      };
    }
  }
  return { valid: true };
}

export async function persistPeriodSchedule(
  repository: PeriodScheduleRepository,
  scope: PeriodScheduleScope,
  periods: PeriodScheduleEntry[]
): Promise<void> {
  const validation = validatePeriodSchedule(periods);
  if (!validation.valid) throw new Error(validation.error);

  const existing = await repository.findExisting(scope);
  const submittedIds = new Set(periods.map((period) => period.id));
  if (existing.some((period) => !submittedIds.has(period.id))) {
    throw new Error("The submitted schedule is incomplete. Reload the bell schedule and try again.");
  }

  const existingById = new Map(existing.map((period) => [period.id, period]));
  const assignedNumbers = new Set(existing.map((period) => period.periodNumber));
  const writes = periods.map((period, index): PeriodScheduleWrite => {
    const saved = existingById.get(period.id);
    let periodNumber = saved?.periodNumber;
    if (periodNumber === undefined) {
      periodNumber = index + 1;
      while (assignedNumbers.has(periodNumber)) periodNumber++;
      assignedNumbers.add(periodNumber);
    }

    return {
      ...(saved ? { id: saved.id } : {}),
      periodNumber,
      name: period.label.trim(),
      startTime: period.startTime,
      endTime: period.endTime,
      durationMinutes: timeToMinutes(period.endTime)! - timeToMinutes(period.startTime)!,
      type: period.type.toUpperCase() as DatabasePeriodKind,
      isBreak: period.type === "Break",
    };
  });

  await repository.save(scope, writes);
}
