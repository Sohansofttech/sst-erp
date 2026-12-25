import { formatShortPeriodName } from "@/lib/teacher/timetable-format"
import {
  DAYS_OF_WEEK,
  type PeriodRowMeta,
  type TimetableCalendarConfig,
  getDateForWeekday,
  getPrimarySubjectLabel,
  getSlotLocationInfo,
  isoDateString,
  resolveDayHolidayInfo,
} from "@/lib/teacher/timetable-view"
import { formatTimeRange12h } from "@/lib/time-utils"
import type { TimetableDay } from "@/types/teacher"

export interface ExportableTimetableCellEntry {
  id: string
  day: TimetableDay
  periodNumber: number
  subjectName: string
  subjectCode?: string
  secondaryLine?: string
  room?: string | null
  isLab?: boolean
  status?: "active" | "cancelled" | "rescheduled"
}

export interface ExportTimetableOptions {
  heading?: string
  subtitle: string
  weekStart: Date
  periodRows: PeriodRowMeta[]
  entries: ExportableTimetableCellEntry[]
  calendarConfig?: TimetableCalendarConfig | null
  fileName?: string
  subView?: "weekly" | "day"
  selectedDay?: TimetableDay
}

function pdfText(value: string): string {
  return value.normalize("NFKD").replace(/[^\x20-\x7E]/g, "").replace(/[\\()]/g, "\\$&")
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/**
 * Generates a downloadable landscape PDF for the Weekly Class Timetable without
 * Short Break rows and with explicit HOLIDAY cells on configured non-working days.
 */
export function buildWeeklyTimetablePdfBytes(options: ExportTimetableOptions): Uint8Array {
  const {
    heading = "Weekly Class Timetable",
    subtitle,
    weekStart,
    periodRows,
    entries,
    calendarConfig,
    subView,
    selectedDay,
  } = options

  const isDailyView = subView === "day" && selectedDay
  const activeDays = isDailyView ? [selectedDay] : DAYS_OF_WEEK

  const teachingRows = periodRows.filter((row) => !row.isBreak)
  const slotMap = new Map<string, ExportableTimetableCellEntry[]>()
  for (const entry of entries) {
    const key = `${entry.day}-${entry.periodNumber}`
    const list = slotMap.get(key) ?? []
    list.push(entry)
    slotMap.set(key, list)
  }

  const pageWidth = 842
  const margin = 24
  const tableWidth = pageWidth - margin * 2
  const periodWidth = 48
  const timeWidth = 76
  const dayCount = activeDays.length
  const dayWidth = (tableWidth - periodWidth - timeWidth) / dayCount
  const headerHeight = 24
  const rowHeight = Math.max(28, Math.min(44, 420 / Math.max(teachingRows.length, 1)))
  const top = 516
  const commands: string[] = []
  const drawText = (text: string, x: number, y: number, size = 8) => {
    commands.push(`BT /F1 ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${pdfText(text)}) Tj ET`)
  }

  const finalHeading = isDailyView ? "Daily Timetable" : heading
  drawText(finalHeading, margin, 565, 18)
  const weekEnd = getDateForWeekday(weekStart, "Sunday")
  const dayDate = getDateForWeekday(weekStart, selectedDay ?? "Monday")
  const dayLabel = isDailyView
    ? `${selectedDay}, ${isoDateString(dayDate)}`
    : `${isoDateString(weekStart)} - ${isoDateString(weekEnd)}`
  drawText(`${subtitle}  |  ${dayLabel}`, margin, 547, 9)

  const xPositions = [margin, margin + periodWidth, margin + periodWidth + timeWidth]
  for (let i = 0; i <= dayCount; i++) xPositions.push(margin + periodWidth + timeWidth + dayWidth * i)
  const tableBottom = top - headerHeight - rowHeight * Math.max(teachingRows.length, 1)
  commands.push("0.84 G 0.6 w")
  commands.push(`${margin} ${top} m ${margin + tableWidth} ${top} l S`)
  commands.push(`${margin} ${top - headerHeight} m ${margin + tableWidth} ${top - headerHeight} l S`)
  commands.push(`${margin} ${tableBottom} m ${margin + tableWidth} ${tableBottom} l S`)
  for (const x of xPositions) {
    commands.push(`${x.toFixed(2)} ${top} m ${x.toFixed(2)} ${tableBottom} l S`)
  }

  drawText("Period", margin + 4, top - 16, 7)
  drawText("Time", margin + periodWidth + 4, top - 16, 7)
  activeDays.forEach((day, index) => {
    const cellX = margin + periodWidth + timeWidth + dayWidth * index + 4
    const dayDate = getDateForWeekday(weekStart, day)
    const holiday = resolveDayHolidayInfo(day, dayDate, calendarConfig)
    drawText(holiday.isHoliday ? `${day.slice(0, 3)} (HOLIDAY)` : day, cellX, top - 16, 6.8)
  })

  if (teachingRows.length === 0) {
    drawText("No timetable periods scheduled.", margin + 8, top - headerHeight - 16, 9)
  } else {
    teachingRows.forEach((row, rowIndex) => {
      const rowTop = top - headerHeight - rowHeight * rowIndex
      const rowBottom = rowTop - rowHeight
      commands.push(`${margin} ${rowBottom} m ${margin + tableWidth} ${rowBottom} l S`)
      drawText(formatShortPeriodName(row.name, row.periodNumber).slice(0, 10), margin + 4, rowTop - 15, 7)
      drawText(
        row.startTime && row.endTime
          ? formatTimeRange12h(row.startTime, row.endTime)
          : "Not set",
        margin + periodWidth + 3,
        rowTop - 15,
        5.8
      )

      activeDays.forEach((day, dayIndex) => {
        const cellLeft = margin + periodWidth + timeWidth + dayWidth * dayIndex
        const cellX = cellLeft + 4
        const dayDate = getDateForWeekday(weekStart, day)
        const holiday = resolveDayHolidayInfo(day, dayDate, calendarConfig)
        if (holiday.isHoliday) {
          commands.push(
            `0.96 g ${cellLeft.toFixed(2)} ${rowBottom.toFixed(2)} ${dayWidth.toFixed(2)} ${rowHeight.toFixed(2)} re f 0 g 0.84 G`
          )
          drawText("HOLIDAY", cellX + 8, rowTop - rowHeight / 2 - 2, 6.8)
          return
        }

        const cellEntries = slotMap.get(`${day}-${row.periodNumber}`) ?? []
        if (cellEntries.length === 0) {
          drawText("Free", cellX, rowTop - 15, 6.5)
          return
        }

        const entry = cellEntries[0]
        const suffix = cellEntries.length > 1 ? ` (Conflict +${cellEntries.length - 1})` : ""
        const primarySubject = getPrimarySubjectLabel(entry.subjectCode, entry.subjectName)
        const titleLine = `${primarySubject}${suffix}`
        const { roomLabel } = getSlotLocationInfo({
          room: entry.room,
          isLab: entry.isLab,
          subject: entry.subjectName,
        })
        const locationParts = [
          roomLabel || null,
          entry.status === "cancelled"
            ? "CANCELLED"
            : entry.status === "rescheduled"
              ? "RESCHEDULED"
              : null,
        ].filter(Boolean)

        drawText(titleLine.slice(0, 21), cellX, rowTop - 10, 6.1)
        if (entry.secondaryLine) {
          drawText(entry.secondaryLine.slice(0, 21), cellX, rowTop - 18, 5.7)
        }
        if (locationParts.length > 0) {
          drawText(locationParts.join(" | ").slice(0, 23), cellX, rowTop - 26, 5.3)
        }
      })
    })
  }

  const stream = commands.join("\n")
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ]
  let pdf = "%PDF-1.4\n"
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xrefOffset = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`

  return new TextEncoder().encode(pdf)
}

export function downloadWeeklyTimetablePdf(options: ExportTimetableOptions) {
  const bytes = buildWeeklyTimetablePdfBytes(options)
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  const url = URL.createObjectURL(new Blob([buffer], { type: "application/pdf" }))
  const link = document.createElement("a")
  link.href = url
  link.download = options.fileName || `weekly-class-timetable-${isoDateString(options.weekStart)}.pdf`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Generates clean landscape print HTML for the 9-column Weekly Class Timetable
 * (Periods as rows, Monday–Sunday as columns, no Short Break row, Holiday cells shown).
 */
export function buildWeeklyTimetablePrintHtml(options: ExportTimetableOptions): string {
  const {
    heading = "Weekly Class Timetable",
    subtitle,
    weekStart,
    periodRows,
    entries,
    calendarConfig,
    subView,
    selectedDay,
  } = options

  const isDailyView = subView === "day" && selectedDay
  const activeDays = isDailyView ? [selectedDay] : DAYS_OF_WEEK

  const teachingRows = periodRows.filter((row) => !row.isBreak)
  const weekEnd = getDateForWeekday(weekStart, "Sunday")

  const slotMap = new Map<string, ExportableTimetableCellEntry[]>()
  for (const entry of entries) {
    const key = `${entry.day}-${entry.periodNumber}`
    const list = slotMap.get(key) ?? []
    list.push(entry)
    slotMap.set(key, list)
  }

  const finalHeading = isDailyView ? "Daily Timetable" : heading
  const dayDate = getDateForWeekday(weekStart, selectedDay ?? "Monday")
  const dayLabel = isDailyView
    ? `${selectedDay}, ${isoDateString(dayDate)}`
    : `${isoDateString(weekStart)} – ${isoDateString(weekEnd)}`

  const headerCells = activeDays.map((day) => {
    const dayDate = getDateForWeekday(weekStart, day)
    const holiday = resolveDayHolidayInfo(day, dayDate, calendarConfig)
    return `<th>${escapeHtml(day)}${holiday.isHoliday ? '<div class="sub-hol">HOLIDAY</div>' : ""}</th>`
  }).join("")

  const bodyRows =
    teachingRows.length === 0
      ? `<tr><td colspan="${2 + activeDays.length}" class="empty">No timetable periods scheduled.</td></tr>`
      : teachingRows
          .map((row) => {
            const periodLabel = escapeHtml(formatShortPeriodName(row.name, row.periodNumber))
            const timeRange =
              row.startTime && row.endTime
                ? escapeHtml(formatTimeRange12h(row.startTime, row.endTime))
                : "Time not set"

            const dayCells = activeDays.map((day) => {
              const dayDate = getDateForWeekday(weekStart, day)
              const holiday = resolveDayHolidayInfo(day, dayDate, calendarConfig)
              if (holiday.isHoliday) {
                return `<td class="holiday-cell"><span class="holiday-badge">HOLIDAY</span></td>`
              }
              const cellEntries = slotMap.get(`${day}-${row.periodNumber}`) ?? []
              if (cellEntries.length === 0) {
                return `<td class="free-cell">Free</td>`
              }
              const conflictHeader =
                cellEntries.length > 1
                  ? `<div class="conflict-note">Conflict (${cellEntries.length})</div>`
                  : ""
              const inner =
                conflictHeader +
                cellEntries
                  .map((entry) => {
                    const { roomLabel } = getSlotLocationInfo({
                      room: entry.room,
                      isLab: entry.isLab,
                      subject: entry.subjectName,
                    })
                    const primarySubject = getPrimarySubjectLabel(
                      entry.subjectCode,
                      entry.subjectName
                    )
                    return `<div class="slot-card">
                    <div class="subj">${escapeHtml(primarySubject)}</div>
                    ${entry.secondaryLine ? `<div class="meta">${escapeHtml(entry.secondaryLine)}</div>` : ""}
                    ${roomLabel ? `<div class="room">${escapeHtml(roomLabel)}</div>` : ""}
                  </div>`
                  })
                  .join("")
              return `<td>${inner}</td>`
            }).join("")

            return `<tr><th class="period-col">${periodLabel}</th><td class="time-col">${timeRange}</td>${dayCells}</tr>`
          })
          .join("")

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(finalHeading)}</title>
  <style>
    @page { size: landscape; margin: 10mm; }
    body { font-family: Arial, Helvetica, sans-serif; margin: 0; padding: 16px; color: #0f172a; }
    .hdr { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 8px; margin-bottom: 12px; }
    h1 { margin: 0; font-size: 18px; color: #123B5A; }
    .sub { margin: 3px 0 0; font-size: 11px; color: #475569; }
    .wk { font-size: 11px; font-weight: 600; color: #334155; }
    table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 10px; }
    th, td { border: 1px solid #cbd5e1; padding: 5px; vertical-align: top; word-break: break-word; }
    thead th { background: #f1f5f9; font-weight: 700; text-align: center; }
    .period-col { width: 7%; text-align: center; background: #f8fafc; font-weight: 700; color: #123B5A; vertical-align: middle; }
    .time-col { width: 12%; text-align: center; color: #475569; vertical-align: middle; }
    .free-cell { text-align: center; color: #94a3b8; vertical-align: middle; }
    .holiday-cell { background: #f8fafc; text-align: center; vertical-align: middle; }
    .holiday-badge { display: inline-block; padding: 2px 6px; border-radius: 999px; background: #f1f5f9; border: 1px solid #cbd5e1; color: #475569; font-size: 9px; font-weight: 700; letter-spacing: 0.04em; }
    .sub-hol { font-size: 8px; color: #64748b; font-weight: 700; margin-top: 2px; }
    .slot-card { margin-bottom: 4px; }
    .slot-card:last-child { margin-bottom: 0; }
    .conflict-note { font-size: 8.5px; font-weight: 700; color: #b91c1c; background: #fef2f2; border: 1px solid #fecaca; border-radius: 4px; padding: 1px 4px; margin-bottom: 3px; display: inline-block; }
    .subj { font-weight: 700; color: #1e293b; }
    .code { font-weight: 600; color: #475569; font-size: 9px; }
    .meta { color: #123B5A; margin-top: 2px; font-weight: 600; }
    .room { color: #64748b; margin-top: 1px; font-size: 9px; }
    .empty { text-align: center; padding: 20px; color: #64748b; }
    .actions { margin-top: 12px; text-align: right; }
    @media print { .actions { display: none; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h1>${escapeHtml(finalHeading)}</h1>
      <p class="sub">${escapeHtml(subtitle)}</p>
    </div>
    <div class="wk">${escapeHtml(dayLabel)}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th class="period-col">Period</th>
        <th class="time-col">Time</th>
        ${headerCells}
      </tr>
    </thead>
    <tbody>
      ${bodyRows}
    </tbody>
  </table>
  <div class="actions">
    <button onclick="window.print()" style="padding:7px 14px;background:#123B5A;color:#fff;border:none;border-radius:6px;cursor:pointer;font-weight:600;">Print / Save PDF</button>
  </div>
</body>
</html>`
}

export function openWeeklyTimetablePrintWindow(options: ExportTimetableOptions) {
  if (typeof window === "undefined") return
  const html = buildWeeklyTimetablePrintHtml(options)
  const popup = window.open("", "_blank", "width=1120,height=760")
  if (!popup) return
  popup.document.open()
  popup.document.write(html)
  popup.document.close()
  popup.focus()
  window.setTimeout(() => {
    try {
      popup.print()
    } catch {
      // Allow manual print click inside popup
    }
  }, 250)
}
