const SUBJECT_SHORT_MAP: Record<string, string> = {
  physics: "Phy",
  chemistry: "Chem",
  mathematics: "Math",
  math: "Math",
  maths: "Math",
  biology: "Bio",
  botany: "Bot",
  zoology: "Zoo",
  english: "Eng",
  hindi: "Hin",
  kannada: "Kan",
  sanskrit: "San",
  tamil: "Tam",
  telugu: "Tel",
  malayalam: "Mal",
  marathi: "Mar",
  bengali: "Ben",
  french: "Fre",
  german: "Ger",
  spanish: "Spa",
  "computer science": "CS",
  "computer applications": "CA",
  computers: "CS",
  "information technology": "IT",
  "informatics practices": "IP",
  "artificial intelligence": "AI",
  "data science": "DS",
  electronics: "Elec",
  statistics: "Stat",
  economics: "Econ",
  accountancy: "Acc",
  accounts: "Acc",
  "business studies": "BSt",
  commerce: "Comm",
  history: "Hist",
  geography: "Geo",
  "political science": "Pol Sci",
  sociology: "Soc",
  psychology: "Psy",
  philosophy: "Phil",
  "physical education": "PE",
  "environmental studies": "EVS",
  "environmental science": "EVS",
  "general knowledge": "GK",
  "social science": "SST",
  "social studies": "SST",
  science: "Sci",
  "moral science": "Moral",
  "value education": "VEd",
  mentoring: "Ment",
  mentorship: "Ment",
  library: "Lib",
}

function lookupSubjectBase(base: string): string | null {
  const key = base.trim().toLowerCase().replace(/\s+/g, " ")
  if (!key) return null
  if (SUBJECT_SHORT_MAP[key]) return SUBJECT_SHORT_MAP[key]
  // Handle prefix matches like "Mathematics I" or "Physics Paper 1"
  for (const [full, short] of Object.entries(SUBJECT_SHORT_MAP)) {
    if (key.startsWith(`${full} `)) {
      const rest = base.trim().slice(full.length).trim()
      return `${short} ${rest}`.trim()
    }
  }
  return null
}

/**
 * Formats a subject name to a compact timetable short form (e.g., "Physics" -> "Phy").
 */
export function formatShortSubject(
  subject?: string | null,
  subjectCode?: string | null
): string {
  const raw = (subject || "").replace(/\s+/g, " ").trim()
  if (!raw) return (subjectCode || "").trim() || "—"

  let suffix = ""
  let base = raw
  const suffixMatch = raw.match(/\s+(Lab|Practical|Prac|Tutorial|Tut|Theory)$/i)
  if (suffixMatch) {
    base = raw.slice(0, suffixMatch.index).trim()
    const tag = suffixMatch[1].toLowerCase()
    if (tag === "lab") suffix = " Lab"
    else if (tag === "practical" || tag === "prac") suffix = " Prac"
    else if (tag === "tutorial" || tag === "tut") suffix = " Tut"
  }

  const mapped = lookupSubjectBase(base)
  if (mapped) return `${mapped}${suffix}`.trim()

  const cleanCode = (subjectCode || "").trim()
  if (/^[A-Za-z]{2,5}$/.test(cleanCode) && !suffix) {
    return cleanCode.length <= 3
      ? cleanCode.toUpperCase()
      : cleanCode.charAt(0).toUpperCase() + cleanCode.slice(1).toLowerCase()
  }

  const words = base.split(/\s+/).filter(Boolean)
  if (words.length >= 2) {
    const abbr = words
      .map((w) => (w.length <= 3 ? w : w.slice(0, 3)))
      .join(" ")
    if (abbr.length <= 10) return `${abbr}${suffix}`.trim()
    return `${words.map((w) => w[0]?.toUpperCase() || "").join("")}${suffix}`.trim()
  }

  const shortWord = base.length <= 5 ? base : base.slice(0, 4)
  return `${shortWord}${suffix}`.trim()
}

/**
 * Formats class and section into compact timetable label (e.g., "1st PUC", "Section A" -> "1st PUC-A").
 */
export function formatShortClassSection(
  className?: string | null,
  section?: string | null
): string {
  const cls = (className || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:Class|Grade|Standard|Std\.?)\s+/i, "")
    .replace(/^Semester\s+/i, "Sem ")
  const sec = (section || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:Section|Sec\.?)\s+/i, "")

  if (cls && sec) return `${cls}-${sec}`
  return cls || sec || "—"
}

/**
 * Formats room strings concisely using "R" for Room (e.g., "PUC Block - Room 101" -> "R-101").
 */
export function formatShortRoom(room?: string | null): string {
  const raw = (room || "").replace(/\s+/g, " ").trim()
  if (!raw) return "R TBD"

  // Extract explicit "Room <identifier>" (even when prefixed by block/building, e.g. "PUC Block - Room 101")
  const roomMatch = raw.match(/\bRooms?\s*[-:]?\s*([A-Za-z0-9-]+)\b/i)
  if (roomMatch?.[1]) {
    return `R-${roomMatch[1]}`
  }

  // Pure alphanumeric room number/code like "101" or "A-204"
  if (/^[A-Za-z]?-?\d+[A-Za-z]?$/.test(raw)) {
    return `R-${raw}`
  }

  // Labs or named halls: shorten subject prefix & remove spaced dashes ("Physics Lab - 2" -> "Phy Lab-2")
  let shortened = raw
  for (const [full, short] of Object.entries(SUBJECT_SHORT_MAP)) {
    const pattern = new RegExp(`\\b${full}\\b`, "gi")
    shortened = shortened.replace(pattern, short)
  }

  return shortened
    .replace(/\bBuilding\b/gi, "Bldg")
    .replace(/\bBlock\b/gi, "Blk")
    .replace(/\bFloor\b/gi, "Flr")
    .replace(/\bAuditorium\b/gi, "Audi")
    .replace(/\bLaboratory\b/gi, "Lab")
    .replace(/\s+-\s+/g, "-")
    .trim()
}

/**
 * Formats period name compactly for table rows ("Period 1" -> "P1").
 */
export function formatShortPeriodName(
  name?: string | null,
  periodNumber?: number
): string {
  const raw = (name || "").replace(/\s+/g, " ").trim()
  if (!raw) return periodNumber ? `P${periodNumber}` : "P"
  const periodMatch = raw.match(/^Period\s*(\d+)$/i)
  if (periodMatch) return `P${periodMatch[1]}`
  if (/^Short\s+Break$/i.test(raw)) return "Break"
  if (/^Lunch\s+Break$/i.test(raw)) return "Lunch"
  return raw
}

/**
 * Formats a compact 12-hour time range ("9:00 AM", "9:45 AM" -> "9:00–9:45 AM").
 */
export function formatCompactTimeRange(
  formattedRange: string
): string {
  const match = formattedRange.match(
    /^(\d{1,2}:\d{2})\s*(AM|PM)\s*[–-]\s*(\d{1,2}:\d{2})\s*(AM|PM)$/i
  )
  if (!match) return formattedRange
  const [, sTime, sMer, eTime, eMer] = match
  if (sMer.toUpperCase() === eMer.toUpperCase()) {
    return `${sTime}–${eTime} ${eMer.toUpperCase()}`
  }
  return `${sTime} ${sMer.toUpperCase()}–${eTime} ${eMer.toUpperCase()}`
}
