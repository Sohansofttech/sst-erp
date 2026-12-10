export type DashboardPresetRange = "7d" | "30d" | "90d" | "12m" | "custom";
export type TimelineGranularity = "day" | "week" | "month";

export type DateRangeResolution =
  | {
      valid: true;
      range: DashboardPresetRange;
      fromStr: string;
      toStr: string;
      from: Date;
      until: Date;
      granularity: TimelineGranularity;
    }
  | {
      valid: false;
      range: DashboardPresetRange;
      fromStr: string;
      toStr: string;
      error: string;
    };

export type TimelineBucket = {
  idx: number;
  label: string;
  start: Date;
  end: Date;
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export function toUtcDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function parseStrictUtcDate(value: string): Date | null {
  if (!DATE_PATTERN.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  if (toUtcDateString(parsed) !== value) return null;
  return parsed;
}

export function getDefaultPresetBounds(
  range: Exclude<DashboardPresetRange, "custom">,
  now: Date = new Date()
): { fromStr: string; toStr: string } {
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const toStr = toUtcDateString(todayUtc);

  let fromUtc: Date;
  if (range === "7d") {
    fromUtc = new Date(todayUtc.getTime() - 6 * DAY_MS);
  } else if (range === "30d") {
    fromUtc = new Date(todayUtc.getTime() - 29 * DAY_MS);
  } else if (range === "90d") {
    fromUtc = new Date(todayUtc.getTime() - 89 * DAY_MS);
  } else {
    fromUtc = new Date(Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth() - 11, 1));
  }

  return {
    fromStr: toUtcDateString(fromUtc),
    toStr,
  };
}

export function determineTimelineGranularity(from: Date, until: Date): TimelineGranularity {
  const spanDays = Math.max(1, Math.round((until.getTime() - from.getTime()) / DAY_MS));
  if (spanDays <= 35) return "day";
  if (spanDays <= 120) return "week";
  return "month";
}

export function resolveDashboardDateRange(
  input?: {
    range?: string | null;
    from?: string | null;
    to?: string | null;
    now?: Date;
  }
): DateRangeResolution {
  const now = input?.now ?? new Date();
  const todayStr = toUtcDateString(now);
  const rawRange = (input?.range ?? "").trim();
  const normalizedRange: DashboardPresetRange =
    rawRange === "7d" || rawRange === "30d" || rawRange === "90d" || rawRange === "12m" || rawRange === "custom"
      ? rawRange
      : input?.from || input?.to
        ? "custom"
        : "12m";

  const trimmedFrom = (input?.from ?? "").trim();
  const trimmedTo = (input?.to ?? "").trim();

  if (normalizedRange !== "custom" && !trimmedFrom && !trimmedTo) {
    const bounds = getDefaultPresetBounds(normalizedRange, now);
    const from = parseStrictUtcDate(bounds.fromStr)!;
    const toDate = parseStrictUtcDate(bounds.toStr)!;
    const until = new Date(toDate.getTime() + DAY_MS);
    return {
      valid: true,
      range: normalizedRange,
      fromStr: bounds.fromStr,
      toStr: bounds.toStr,
      from,
      until,
      granularity: determineTimelineGranularity(from, until),
    };
  }

  const defaults = getDefaultPresetBounds("12m", now);
  const fromStr = trimmedFrom || defaults.fromStr;
  const toStr = trimmedTo || todayStr;

  const fromDate = parseStrictUtcDate(fromStr);
  if (!fromDate) {
    return {
      valid: false,
      range: normalizedRange,
      fromStr,
      toStr,
      error: "Enter a valid From date (YYYY-MM-DD).",
    };
  }

  const toDate = parseStrictUtcDate(toStr);
  if (!toDate) {
    return {
      valid: false,
      range: normalizedRange,
      fromStr,
      toStr,
      error: "Enter a valid To date (YYYY-MM-DD).",
    };
  }

  if (fromStr > todayStr || toStr > todayStr) {
    return {
      valid: false,
      range: normalizedRange,
      fromStr,
      toStr,
      error: "Future dates are not allowed for historical analytics.",
    };
  }

  if (fromDate.getTime() > toDate.getTime()) {
    return {
      valid: false,
      range: normalizedRange,
      fromStr,
      toStr,
      error: "From date cannot be later than To date.",
    };
  }

  const maxSpanDays = 366 * 3;
  const spanDays = Math.round((toDate.getTime() - fromDate.getTime()) / DAY_MS) + 1;
  if (spanDays > maxSpanDays) {
    return {
      valid: false,
      range: normalizedRange,
      fromStr,
      toStr,
      error: "Date range cannot exceed 3 years.",
    };
  }

  const until = new Date(toDate.getTime() + DAY_MS);
  return {
    valid: true,
    range: normalizedRange,
    fromStr,
    toStr,
    from: fromDate,
    until,
    granularity: determineTimelineGranularity(fromDate, until),
  };
}

function formatShortDayUtc(date: Date): string {
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
}

function formatShortMonthUtc(date: Date): string {
  return date.toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
}

export function buildTimelineBuckets(from: Date, until: Date): {
  granularity: TimelineGranularity;
  buckets: TimelineBucket[];
} {
  const granularity = determineTimelineGranularity(from, until);
  const buckets: TimelineBucket[] = [];

  if (granularity === "day") {
    let cursor = new Date(from.getTime());
    let idx = 0;
    while (cursor.getTime() < until.getTime() && idx < 45) {
      const next = new Date(Math.min(cursor.getTime() + DAY_MS, until.getTime()));
      buckets.push({
        idx,
        label: formatShortDayUtc(cursor),
        start: cursor,
        end: next,
      });
      cursor = next;
      idx += 1;
    }
  } else if (granularity === "week") {
    let cursor = new Date(from.getTime());
    let idx = 0;
    while (cursor.getTime() < until.getTime() && idx < 24) {
      const next = new Date(Math.min(cursor.getTime() + 7 * DAY_MS, until.getTime()));
      buckets.push({
        idx,
        label: formatShortDayUtc(cursor),
        start: cursor,
        end: next,
      });
      cursor = next;
      idx += 1;
    }
  } else {
    const firstMonth = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
    const lastInstant = new Date(until.getTime() - 1);
    const endMonthBound = new Date(Date.UTC(lastInstant.getUTCFullYear(), lastInstant.getUTCMonth() + 1, 1));
    let cursor = firstMonth;
    let idx = 0;
    while (cursor.getTime() < endMonthBound.getTime() && idx < 36) {
      const nextMonth = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
      const start = new Date(Math.max(cursor.getTime(), from.getTime()));
      const end = new Date(Math.min(nextMonth.getTime(), until.getTime()));
      if (start.getTime() < end.getTime()) {
        buckets.push({
          idx,
          label: formatShortMonthUtc(cursor),
          start,
          end,
        });
        idx += 1;
      }
      cursor = nextMonth;
    }
  }

  if (buckets.length === 0) {
    buckets.push({
      idx: 0,
      label: formatShortDayUtc(from),
      start: from,
      end: until,
    });
  }

  return { granularity, buckets };
}
