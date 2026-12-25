import { formatShortClassSection } from "@/lib/teacher/timetable-format"
import { parseTimeToMinutes } from "@/lib/time-utils"
import type {
  SubjectAllocation,
  TeacherTimetablePeriod,
  TimetableDay,
  TimetableSlot,
} from "@/types/teacher"
import type {
  PeriodConfig,
  TimetableSlot as AdminTimetableSlot,
} from "@/types/institution"

export const DAYS_OF_WEEK: TimetableDay[] = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
]

export interface PeriodRowMeta {
  periodNumber: number
  config?: TeacherTimetablePeriod
  slot?: TimetableSlot
  startTime: string
  endTime: string
  name: string
  isBreak: boolean
}

export interface SlotLocationInfo {
  roomLabel: string | null
  isLab: boolean
}

export interface TimetableCalendarConfig {
  workingDays?: string[]
  weekendDays?: string[]
  holidayDates?: string[]
  holidayTitlesByDate?: Record<string, string>
}

export interface DayHolidayInfo {
  isHoliday: boolean
  reason: "WEEKEND" | "ACADEMIC_HOLIDAY" | null
  label: string | null
}

const BREAK_NAME_REGEX = /\b(?:short\s+)?break\b|\blunch(?:\s+break)?\b|\brecess\b/i

/**
 * Identifies configured break periods/slots (e.g., Short Break, Lunch Break) so
 * view helpers can exclude them from the timetable grid without mutating
 * underlying PeriodConfig records or shifting teaching period numbers/timings.
 */
export function isBreakTimetableEntry(entry: {
  isBreak?: boolean
  type?: string
  periodType?: string
  name?: string | null
  periodName?: string | null
}): boolean {
  const label = (entry.name || entry.periodName || "").trim()
  return Boolean(
    entry.isBreak ||
      entry.type?.toLowerCase() === "break" ||
      entry.periodType?.toLowerCase() === "break" ||
      (label && BREAK_NAME_REGEX.test(label))
  )
}

/**
 * Builds ordered teaching period rows from configured periods and scheduled slots,
 * excluding Short Break / break rows while keeping every teaching period's exact
 * periodNumber, startTime, and endTime intact.
 */
export function buildWeeklyPeriodRows(
  periods: TeacherTimetablePeriod[],
  slots: TimetableSlot[]
): PeriodRowMeta[] {
  const periodMap = new Map(periods.map((p) => [p.periodNumber, p]))
  const slotByPeriod = new Map<number, TimetableSlot>()
  for (const s of slots) {
    if (!slotByPeriod.has(s.period)) slotByPeriod.set(s.period, s)
  }

  const numbers = Array.from(
    new Set([...periods.map((p) => p.periodNumber), ...slots.map((s) => s.period)])
  )

  return numbers
    .map((periodNumber): PeriodRowMeta => {
      const config = periodMap.get(periodNumber)
      const slot = slotByPeriod.get(periodNumber)
      const startTime = config?.startTime || slot?.startTime || ""
      const endTime = config?.endTime || slot?.endTime || ""
      const name = config?.name || slot?.periodName || `Period ${periodNumber}`
      const isBreak = isBreakTimetableEntry({
        isBreak: config?.isBreak ?? slot?.isBreak,
        type: config?.type,
        periodType: slot?.periodType,
        name,
      })
      return {
        periodNumber,
        config,
        slot,
        startTime,
        endTime,
        name,
        isBreak,
      }
    })
    .filter((row) => !row.isBreak)
    .sort((a, b) => {
      const aMin = parseTimeToMinutes(a.startTime)
      const bMin = parseTimeToMinutes(b.startTime)
      if (aMin !== null && bMin !== null && aMin !== bMin) return aMin - bMin
      return a.periodNumber - b.periodNumber
    })
}

/**
 * Filters out break slots from Daily View and teaching metrics without touching
 * configured teaching, lab, or mentoring slots.
 */
export function filterTeachingSlots(slots: TimetableSlot[]): TimetableSlot[] {
  return slots.filter((slot) => !isBreakTimetableEntry(slot))
}

/**
 * Determines whether a weekday / calendar date is configured as a holiday for the
 * authenticated institution. Never hardcodes Saturday/Sunday globally: only marks
 * a day as HOLIDAY when the institution's workingDays/weekendDays or AcademicHoliday
 * configuration specifies it.
 */
export function resolveDayHolidayInfo(
  day: TimetableDay,
  date: Date,
  calendar?: TimetableCalendarConfig | null
): DayHolidayInfo {
  if (!calendar) {
    return { isHoliday: false, reason: null, label: null }
  }

  const dateKey = isoDateString(date)
  const holidayTitle = calendar.holidayTitlesByDate?.[dateKey]
  if (holidayTitle || (calendar.holidayDates || []).includes(dateKey)) {
    return {
      isHoliday: true,
      reason: "ACADEMIC_HOLIDAY",
      label: holidayTitle || "Academic Holiday",
    }
  }

  const upperDay = day.toUpperCase()
  const weekendSet = new Set(
    (calendar.weekendDays || []).map((w) => w.trim().toUpperCase()).filter(Boolean)
  )
  const workingList = (calendar.workingDays || [])
    .map((w) => w.trim().toUpperCase())
    .filter(Boolean)

  const isWeeklyOff =
    weekendSet.has(upperDay) ||
    (workingList.length > 0 && !workingList.includes(upperDay))

  if (isWeeklyOff) {
    return {
      isHoliday: true,
      reason: "WEEKEND",
      label: "Weekly Holiday",
    }
  }

  return { isHoliday: false, reason: null, label: null }
}

/**
 * Returns the canonical single primary label for a timetable card: prefers the
 * actual database subject code when present, otherwise falls back to the actual
 * subject name. Never combines or fabricates both.
 */
export function getPrimarySubjectLabel(
  subjectCode?: string | null,
  subjectName?: string | null,
  fallback = "Subject"
): string {
  const code = (subjectCode || "").trim()
  if (code) return code
  const name = (subjectName || "").trim()
  if (name) return name
  return fallback
}

/**
 * Resolves displayable classroom/room number and lab indicator strictly from actual
 * slot values without fabricating missing rooms.
 */
export function getSlotLocationInfo(slot: {
  room?: string | null
  isLab?: boolean
  periodType?: string
  subject?: string | null
}): SlotLocationInfo {
  const rawRoom = (slot.room || "").replace(/\s+/g, " ").trim()
  let roomLabel: string | null = null
  if (rawRoom) {
    roomLabel = /^[A-Za-z]?-?\d+[A-Za-z]?$/.test(rawRoom) ? `Room ${rawRoom}` : rawRoom
  }

  const isLab = Boolean(
    slot.isLab ||
      slot.periodType?.toLowerCase() === "lab" ||
      /\blab(?:oratory)?\b/i.test(`${slot.subject || ""} ${rawRoom}`)
  )

  return { roomLabel, isLab }
}

/**
 * Builds class & section summary text from actual allocations or fallback slots.
 */
export function buildClassSectionSummary(
  allocations: SubjectAllocation[],
  slots: TimetableSlot[]
): string | null {
  const fromAllocs = Array.from(
    new Set(
      allocations
        .map((a) => formatShortClassSection(a.className, a.section))
        .filter((label) => Boolean(label) && label !== "—")
    )
  )
  const items =
    fromAllocs.length > 0
      ? fromAllocs
      : Array.from(
          new Set(
            slots
              .map((s) => formatShortClassSection(s.className, s.section))
              .filter((label) => Boolean(label) && label !== "—")
          )
        )

  if (items.length === 0) return null
  if (items.length <= 4) return items.join(", ")
  return `${items.slice(0, 4).join(", ")} +${items.length - 4} more`
}

export function getDefaultDay(referenceDate: Date = new Date()): TimetableDay {
  const idx = referenceDate.getDay()
  return DAYS_OF_WEEK[idx === 0 ? 6 : idx - 1]
}

export function getWeekStartMonday(date: Date): Date {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  return monday
}

export function getDateForWeekday(weekStart: Date, day: TimetableDay): Date {
  const dayOffset = Math.max(0, DAYS_OF_WEEK.indexOf(day))
  return new Date(
    weekStart.getFullYear(),
    weekStart.getMonth(),
    weekStart.getDate() + dayOffset
  )
}

export function shiftWeekDate(weekStart: Date, deltaWeeks: number): Date {
  return new Date(
    weekStart.getFullYear(),
    weekStart.getMonth(),
    weekStart.getDate() + deltaWeeks * 7
  )
}

export function shiftDaySelection(
  weekStart: Date,
  selectedDay: TimetableDay,
  deltaDays: number
): { weekStart: Date; selectedDay: TimetableDay } {
  const currentDate = getDateForWeekday(weekStart, selectedDay)
  const nextDate = new Date(
    currentDate.getFullYear(),
    currentDate.getMonth(),
    currentDate.getDate() + deltaDays
  )
  return {
    weekStart: getWeekStartMonday(nextDate),
    selectedDay: getDefaultDay(nextDate),
  }
}

export function formatShortMonthDay(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(date)
}

export function formatWeekRangeLabel(weekStart: Date): string {
  const weekEnd = new Date(
    weekStart.getFullYear(),
    weekStart.getMonth(),
    weekStart.getDate() + 6
  )
  const sameMonth =
    weekStart.getMonth() === weekEnd.getMonth() &&
    weekStart.getFullYear() === weekEnd.getFullYear()
  const startDay = String(weekStart.getDate()).padStart(2, "0")
  const endDay = String(weekEnd.getDate()).padStart(2, "0")
  const endMonthYear = new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
  }).format(weekEnd)

  if (sameMonth) {
    return `${startDay}–${endDay} ${endMonthYear}`
  }
  const startMonth = new Intl.DateTimeFormat("en-US", { month: "short" }).format(
    weekStart
  )
  return `${startDay} ${startMonth} – ${endDay} ${endMonthYear}`
}

export function isoDateString(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

export type AdminPeriodRow = PeriodRowMeta & { sourceConfig?: PeriodConfig }
export const UNMATCHED_ADMIN_PERIOD_NUMBER = 0

export function buildAdminTeachingPeriodRows(
  periodConfigs: PeriodConfig[],
  slots: AdminTimetableSlot[],
  options?: {
    hasDbPeriodConfig?: boolean
    institutionSlots?: AdminTimetableSlot[]
  }
): AdminPeriodRow[] {
  // Always derive period definitions from periodConfigs (DB configs or defaults).
  // Do not derive institution-wide period definitions from raw timetable slot windows.
  const byNumber = new Map<number, PeriodConfig>()
  for (const pc of periodConfigs) {
    if (!byNumber.has(pc.periodNumber)) byNumber.set(pc.periodNumber, pc)
  }

  const rows: AdminPeriodRow[] = Array.from(byNumber.values())
    .map((cfg) => {
      // Use DB period configuration times as the authoritative source.
      // Do not substitute times from unrelated timetable slots.
      const startTime = cfg.startTime && cfg.startTime.trim() !== "" ? cfg.startTime : "";
      const endTime = cfg.endTime && cfg.endTime.trim() !== "" ? cfg.endTime : "";
      return {
        periodNumber: cfg.periodNumber,
        name: cfg.label || `Period ${cfg.periodNumber}`,
        startTime,
        endTime,
        isBreak: isBreakTimetableEntry({
          isBreak: cfg.isBreak,
          type: cfg.type,
          name: cfg.label,
        }),
        sourceConfig: cfg,
      };
    })
    .filter((row) => !row.isBreak)
    .sort((a, b) => {
      const aMin = parseTimeToMinutes(a.startTime)
      const bMin = parseTimeToMinutes(b.startTime)
      if (aMin !== null && bMin !== null && aMin !== bMin) return aMin - bMin
      return a.periodNumber - b.periodNumber
    })

  return rows.sort((a, b) => {
    const aMin = parseTimeToMinutes(a.startTime)
    const bMin = parseTimeToMinutes(b.startTime)
    if (aMin !== null && bMin !== null && aMin !== bMin) return aMin - bMin
    return a.periodNumber - b.periodNumber
  })
}

export function resolveAdminSlotPeriodNumber(
  slot: Pick<AdminTimetableSlot, "periodConfigId" | "periodNumber" | "startTime" | "endTime">,
  periodRows: AdminPeriodRow[]
): number {
  const teachingRows = periodRows.filter(
    (row) =>
      row.periodNumber > 0 &&
      !isBreakTimetableEntry({
        isBreak: row.isBreak,
        type: row.sourceConfig?.type,
        name: row.name,
      })
  )
  if (teachingRows.length === 0) return UNMATCHED_ADMIN_PERIOD_NUMBER

  const byConfig = teachingRows.find(
    (r) => r.sourceConfig?.id && slot.periodConfigId && slot.periodConfigId === r.sourceConfig.id
  )
  if (byConfig) return byConfig.periodNumber

  const sStart = parseTimeToMinutes(slot.startTime)
  const sEnd = parseTimeToMinutes(slot.endTime)
  const hasUsableSessionTimes = sStart !== null && sEnd !== null && sEnd > sStart

  if (hasUsableSessionTimes) {
    const byExactTime = teachingRows.find(
      (row) =>
        parseTimeToMinutes(row.startTime) === sStart &&
        parseTimeToMinutes(row.endTime) === sEnd
    )
    if (byExactTime) return byExactTime.periodNumber

    const byExactStart = teachingRows.find((row) => parseTimeToMinutes(row.startTime) === sStart)
    if (byExactStart) return byExactStart.periodNumber

    let greatestOverlap = 0
    let greatestOverlapPeriod = UNMATCHED_ADMIN_PERIOD_NUMBER
    let hasTiedGreatestOverlap = false
    for (const row of teachingRows) {
      const rowStart = parseTimeToMinutes(row.startTime)
      const rowEnd = parseTimeToMinutes(row.endTime)
      if (rowStart === null || rowEnd === null || rowEnd <= rowStart) continue

      const overlap = Math.min(sEnd, rowEnd) - Math.max(sStart, rowStart)
      if (overlap > greatestOverlap) {
        greatestOverlap = overlap
        greatestOverlapPeriod = row.periodNumber
        hasTiedGreatestOverlap = false
      } else if (overlap > 0 && overlap === greatestOverlap) {
        hasTiedGreatestOverlap = true
      }
    }
    if (greatestOverlap > 0 && !hasTiedGreatestOverlap) return greatestOverlapPeriod

    // A usable time range that does not map uniquely must remain explicitly unmatched.
    return UNMATCHED_ADMIN_PERIOD_NUMBER
  }

  if (slot.periodNumber > 0) {
    const byNumber = teachingRows.find((r) => r.periodNumber === slot.periodNumber)
    if (byNumber) return byNumber.periodNumber
  }

  return UNMATCHED_ADMIN_PERIOD_NUMBER
}
