/**
 * Fee reporting day boundaries.
 *
 * The product reports daily collections in the institution's local timezone.
 * For Indian schools that is Asia/Kolkata (UTC+05:30, no DST). The previous
 * implementation used UTC midnight (`T00:00:00.000Z`), which shifted every
 * transaction between 00:00 and 05:30 IST into the previous day.
 *
 * Keep this helper dependency-free so it can be imported from services, routes
 * and tests alike.
 */
export const FEE_REPORTING_TIMEZONE = "Asia/Kolkata";
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Returns today's `YYYY-MM-DD` in the reporting timezone. */
export function getReportingDateString(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Validates a strict `YYYY-MM-DD` calendar date. */
export function isValidReportingDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_ONLY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export interface ReportingDayRange {
  /** Local calendar day, `YYYY-MM-DD`. */
  date: string;
  /** Inclusive UTC instant for local 00:00:00.000. */
  start: Date;
  /** Inclusive UTC instant for local 23:59:59.999. */
  end: Date;
}

/** Builds the inclusive UTC range for a local reporting day. */
export function getReportingDayRange(dateStr?: string, now: Date = new Date()): ReportingDayRange {
  const date = isValidReportingDate(dateStr) ? dateStr : getReportingDateString(now);
  return {
    date,
    start: new Date(`${date}T00:00:00.000+05:30`),
    end: new Date(`${date}T23:59:59.999+05:30`),
  };
}
