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

export async function loadInstitutionCalendarExclusions(
  institutionId: string,
  academicYearId?: string
): Promise<{ holidayDates: string[]; weekendDays: string[] }> {
  try {
    const [holidays, policy] = await Promise.all([
      db.academicHoliday.findMany({
        where: {
          institutionId,
          ...(academicYearId ? { academicYearId } : {}),
        },
        select: { date: true, endDate: true },
        take: 366,
      }),
      db.schoolPolicy.findFirst({
        where: { institutionId },
        orderBy: [{ divisionId: "asc" }],
        select: { workingDaysJson: true },
      }),
    ]);

    const holidayDates: string[] = [];
    for (const h of holidays) {
      const start = new Date(h.date);
      const end = h.endDate ? new Date(h.endDate) : start;
      const startMs = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
      const endMs = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
      const maxSpanDays = 60;
      let count = 0;
      for (let t = startMs; t <= endMs && count < maxSpanDays; t += 86400000) {
        holidayDates.push(new Date(t).toISOString().slice(0, 10));
        count += 1;
      }
    }

    let weekendDays: string[] = [];
    if (policy?.workingDaysJson) {
      try {
        const working = JSON.parse(policy.workingDaysJson);
        if (Array.isArray(working) && working.length > 0) {
          const workingSet = new Set(working.map((w: unknown) => String(w).trim().toUpperCase()));
          weekendDays = ALL_DAYS.filter((d) => !workingSet.has(d));
        }
      } catch {
        weekendDays = [];
      }
    }

    return {
      holidayDates: Array.from(new Set(holidayDates)),
      weekendDays,
    };
  } catch (err) {
    console.warn("[loadInstitutionCalendarExclusions] Falling back cleanly:", err);
    return { holidayDates: [], weekendDays: [] };
  }
}
