/**
 * Shared time parsing and display helpers to eliminate 12h/24h and
 * hours-vs-periods inconsistencies across Teacher, HoD, and Student portals.
 */

export function parseTimeToMinutes(raw?: string | null): number | null {
  if (!raw) return null
  const clean = String(raw).trim().toUpperCase()
  const match = clean.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/)
  if (!match) return null

  let hours = Number(match[1])
  const minutes = Number(match[2])
  const meridiem = match[3]

  if (Number.isNaN(hours) || Number.isNaN(minutes) || minutes < 0 || minutes >= 60) {
    return null
  }

  if (meridiem === "PM" && hours < 12) hours += 12
  if (meridiem === "AM" && hours === 12) hours = 0
  if (hours < 0 || hours > 23) return null

  return hours * 60 + minutes
}

export function formatTime24h(raw?: string | null): string {
  const mins = parseTimeToMinutes(raw)
  if (mins === null) return String(raw || "")
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`
}

export function formatTime12h(raw?: string | null): string {
  const mins = parseTimeToMinutes(raw)
  if (mins === null) return String(raw || "")
  const h24 = Math.floor(mins / 60)
  const m = mins % 60
  const period = h24 >= 12 ? "PM" : "AM"
  const h12 = h24 % 12 || 12
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`
}

export function formatTimeRange12h(startTime?: string | null, endTime?: string | null): string {
  if (!startTime && !endTime) return "—"
  if (!endTime) return formatTime12h(startTime)
  return `${formatTime12h(startTime)} – ${formatTime12h(endTime)}`
}

export function computeSlotDurationMinutes(startTime?: string | null, endTime?: string | null): number {
  const start = parseTimeToMinutes(startTime)
  const end = parseTimeToMinutes(endTime)
  if (start === null || end === null || end <= start) return 45
  return end - start
}

export function computeWeeklyTeachingHours(
  slots: Array<{ startTime?: string | null; endTime?: string | null }>
): number {
  const totalMinutes = slots.reduce(
    (sum, s) => sum + computeSlotDurationMinutes(s.startTime, s.endTime),
    0
  )
  return Number((totalMinutes / 60).toFixed(1))
}
