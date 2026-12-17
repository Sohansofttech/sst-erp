import db from "@/lib/db";

const ALL_DAYS = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
] as const;

export interface InstitutionCalendarExclusions {
  holidayDates: string[];
  weekendDays: string[];
  workingDays: string[];
  holidayTitlesByDate: Record<string, string>;
}

export async function loadInstitutionCalendarExclusions(
  institutionId: string,
  academicYearId?: string,
  divisionId?: string | null
): Promise<InstitutionCalendarExclusions> {
  try {
    const isUuid =
      typeof academicYearId === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(academicYearId);
    const hasDivUuid =
      typeof divisionId === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(divisionId);

    const [holidays, policies] = await Promise.all([
      typeof (db as any).academicHoliday?.findMany === "function"
        ? db.academicHoliday
            .findMany({
              where: {
                institutionId,
                ...(isUuid ? { academicYearId } : {}),
                ...(hasDivUuid ? { OR: [{ divisionId }, { divisionId: null }] } : {}),
              },
              select: { title: true, date: true, endDate: true },
              take: 366,
            })
            .catch(() => [])
        : Promise.resolve([]),
      typeof (db as any).schoolPolicy?.findMany === "function"
        ? db.schoolPolicy
            .findMany({
              where: {
                institutionId,
                ...(hasDivUuid ? { OR: [{ divisionId }, { divisionId: null }] } : {}),
              },
              orderBy: [{ divisionId: "asc" }],
              select: { divisionId: true, workingDaysJson: true },
              take: 5,
            })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    const holidayDates: string[] = [];
    const holidayTitlesByDate: Record<string, string> = {};
    for (const h of holidays) {
      const start = new Date(h.date);
      const end = h.endDate ? new Date(h.endDate) : start;
      const startMs = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
      const endMs = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
      const maxSpanDays = 60;
      let count = 0;
      for (let t = startMs; t <= endMs && count < maxSpanDays; t += 86400000) {
        const key = new Date(t).toISOString().slice(0, 10);
        holidayDates.push(key);
        if (h.title && !holidayTitlesByDate[key]) {
          holidayTitlesByDate[key] = h.title;
        }
        count += 1;
      }
    }

    const policy =
      (hasDivUuid ? policies.find((p) => p.divisionId === divisionId) : null) ||
      policies.find((p) => p.divisionId === null) ||
      policies[0] ||
      null;

    let weekendDays: string[] = [];
    let workingDays: string[] = [];
    if (policy?.workingDaysJson) {
      try {
        const working = JSON.parse(policy.workingDaysJson);
        if (Array.isArray(working) && working.length > 0) {
          workingDays = working.map((w: unknown) => String(w).trim().toUpperCase()).filter(Boolean);
          const workingSet = new Set(workingDays);
          weekendDays = ALL_DAYS.filter((d) => !workingSet.has(d));
        }
      } catch {
        weekendDays = [];
        workingDays = [];
      }
    }

    return {
      holidayDates: Array.from(new Set(holidayDates)),
      weekendDays,
      workingDays,
      holidayTitlesByDate,
    };
  } catch (err) {
    console.warn("[loadInstitutionCalendarExclusions] Falling back cleanly:", err);
    return { holidayDates: [], weekendDays: [], workingDays: [], holidayTitlesByDate: {} };
  }
}
