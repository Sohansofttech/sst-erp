import { formatShortClassSection } from "@/lib/teacher/timetable-format"
import { parseTimeToMinutes } from "@/lib/time-utils"
import type {
  SubjectAllocation,
  TeacherTimetablePeriod,
  TimetableDay,
  TimetableSlot,
} from "@/types/teacher"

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
