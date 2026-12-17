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

export function buildAdminTeachingPeriodRows(
  periodConfigs: PeriodConfig[],
  slots: AdminTimetableSlot[],
  options?: {
    hasDbPeriodConfig?: boolean
    institutionSlots?: AdminTimetableSlot[]
  }
): AdminPeriodRow[] {
  const slotSource =
    options?.institutionSlots && options.institutionSlots.length > 0
      ? options.institutionSlots
      : slots
  const hasDbPeriodConfig = Boolean(options?.hasDbPeriodConfig)

  const seenWindows = new Map<string, { startTime: string; endTime: string }>()
  for (const s of [...slotSource, ...slots]) {
    if (!s.startTime || !s.endTime) continue
    const startTime = s.startTime.trim()
    const endTime = s.endTime.trim()
    const key = `${startTime}-${endTime}`
    if (!seenWindows.has(key)) {
      seenWindows.set(key, { startTime, endTime })
    }
  }
  const sortedSlotWindows = Array.from(seenWindows.values()).sort((a, b) => {
    const aMin = parseTimeToMinutes(a.startTime) ?? 0
    const bMin = parseTimeToMinutes(b.startTime) ?? 0
    if (aMin !== bMin) return aMin - bMin
    return (parseTimeToMinutes(a.endTime) ?? 0) - (parseTimeToMinutes(b.endTime) ?? 0)
  })

  if (!hasDbPeriodConfig && sortedSlotWindows.length > 0) {
    return sortedSlotWindows.map((win, idx) => {
      const periodNumber = idx + 1
      const startMin = parseTimeToMinutes(win.startTime)
      const endMin = parseTimeToMinutes(win.endTime)
      const durationMinutes =
        startMin !== null && endMin !== null && endMin > startMin ? endMin - startMin : 45
      return {
        periodNumber,
        name: `Period ${periodNumber}`,
        startTime: win.startTime,
        endTime: win.endTime,
        isBreak: false,
        sourceConfig: {
          id: `derived-p-${periodNumber}`,
          periodNumber,
          label: `Period ${periodNumber}`,
          startTime: win.startTime,
          endTime: win.endTime,
          type: "Teaching",
          durationMinutes,
          isBreak: false,
        },
      }
    })
  }

  const byNumber = new Map<number, PeriodConfig>()
  for (const pc of periodConfigs) {
    if (!byNumber.has(pc.periodNumber)) byNumber.set(pc.periodNumber, pc)
  }

  const rows: AdminPeriodRow[] = Array.from(byNumber.values())
    .map((cfg) => ({
      periodNumber: cfg.periodNumber,
      name: cfg.label || `Period ${cfg.periodNumber}`,
      startTime: cfg.startTime || "",
      endTime: cfg.endTime || "",
      isBreak: isBreakTimetableEntry({
        isBreak: cfg.isBreak,
        type: cfg.type,
        name: cfg.label,
      }),
      sourceConfig: cfg,
    }))
    .filter((row) => !row.isBreak)
    .sort((a, b) => {
      const aMin = parseTimeToMinutes(a.startTime)
      const bMin = parseTimeToMinutes(b.startTime)
      if (aMin !== null && bMin !== null && aMin !== bMin) return aMin - bMin
      return a.periodNumber - b.periodNumber
    })

  // Ensure any slot outside all configured bell-schedule windows gets its own time row
  // rather than collapsing into Period 1.
  let nextPeriodNumber = rows.reduce((max, r) => Math.max(max, r.periodNumber), 0) + 1
  for (const s of slots) {
    if (!s.startTime || !s.endTime) continue
    const sStart = parseTimeToMinutes(s.startTime)
    const sEnd = parseTimeToMinutes(s.endTime)
    const matchesExisting = rows.some((r) => {
      if (r.sourceConfig?.id && s.periodConfigId === r.sourceConfig.id) return true
      if (r.startTime === s.startTime && r.endTime === s.endTime) return true
      const rStart = parseTimeToMinutes(r.startTime)
      const rEnd = parseTimeToMinutes(r.endTime)
      if (sStart !== null && rStart !== null) {
        if (sStart === rStart) return true
        if (sEnd !== null && rEnd !== null && Math.min(sEnd, rEnd) - Math.max(sStart, rStart) > 0) {
          return true
        }
      }
      return false
    })
    if (!matchesExisting) {
      const periodNumber = nextPeriodNumber++
      const durationMinutes =
        sStart !== null && sEnd !== null && sEnd > sStart ? sEnd - sStart : 45
      rows.push({
        periodNumber,
        name: `Period ${periodNumber}`,
        startTime: s.startTime,
        endTime: s.endTime,
        isBreak: false,
        sourceConfig: {
          id: `derived-p-${periodNumber}`,
          periodNumber,
          label: `Period ${periodNumber}`,
          startTime: s.startTime,
          endTime: s.endTime,
          type: "Teaching",
          durationMinutes,
          isBreak: false,
        },
      })
    }
  }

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
  if (periodRows.length === 0) return slot.periodNumber > 0 ? slot.periodNumber : 1

  const byConfig = periodRows.find(
    (r) => r.sourceConfig?.id && slot.periodConfigId && slot.periodConfigId === r.sourceConfig.id
  )
  if (byConfig) return byConfig.periodNumber

  const byExactTime = periodRows.find(
    (r) => r.startTime === slot.startTime && r.endTime === slot.endTime
  )
  if (byExactTime) return byExactTime.periodNumber

  const sStart = parseTimeToMinutes(slot.startTime)
  const sEnd = parseTimeToMinutes(slot.endTime)
  if (sStart !== null) {
    const byExactStart = periodRows.find((r) => parseTimeToMinutes(r.startTime) === sStart)
    if (byExactStart) return byExactStart.periodNumber

    if (sEnd !== null && sEnd > sStart) {
      let bestRow: AdminPeriodRow | null = null
      let bestOverlap = 0
      for (const r of periodRows) {
        const rStart = parseTimeToMinutes(r.startTime)
        const rEnd = parseTimeToMinutes(r.endTime)
        if (rStart === null || rEnd === null) continue
        const overlap = Math.min(sEnd, rEnd) - Math.max(sStart, rStart)
        if (overlap > bestOverlap) {
          bestOverlap = overlap
          bestRow = r
        }
      }
      if (bestRow) return bestRow.periodNumber
    }
  }

  if (slot.periodNumber > 0) {
    const byNumber = periodRows.find((r) => r.periodNumber === slot.periodNumber)
    if (byNumber) return byNumber.periodNumber
  }

  return periodRows[0]?.periodNumber ?? (slot.periodNumber > 0 ? slot.periodNumber : 1)
}
