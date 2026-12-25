export type StudentPdfPeriod = {
  id: string;
  period: string;
  startTime?: string | null;
  endTime?: string | null;
};

export type StudentPdfSlot = {
  id?: string;
  periodConfigId?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  subjectName?: string | null;
  subjectCode?: string | null;
  roomNumber?: string | null;
  teacherName?: string | null;
  substituteTeacherName?: string | null;
  isSubstituted?: boolean;
};

export type StudentPdfRow = {
  period: string;
  time: string;
  cells: (StudentPdfSlot[] | string[])[];
};

const PAGE = {
  landscape: { width: 842, height: 595 },
  portrait: { width: 595, height: 842 },
};

function safeText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "")
    .trim();
}

function pdfEscape(value: string): string {
  return value.replace(/[\\()]/g, "\\$&");
}

function wrapText(value: unknown, maxChars: number): string[] {
  const text = safeText(value) || "-";
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (word.length > maxChars) {
      if (line) lines.push(line);
      line = "";
      for (let offset = 0; offset < word.length; offset += maxChars) {
        const part = word.slice(offset, offset + maxChars);
        if (part.length === maxChars) lines.push(part);
        else line = part;
      }
      continue;
    }
    const next = line ? `${line} ${word}` : word;
    if (next.length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : ["-"];
}

function slotLines(slot: StudentPdfSlot, maxChars: number): string[] {
  const teacher = slot.isSubstituted
    ? `Sub: ${slot.substituteTeacherName || slot.teacherName || "Faculty"}`
    : slot.teacherName || "Faculty";
  return [
    ...wrapText(`${slot.subjectCode || ""} ${slot.subjectName || ""}`.trim(), maxChars),
    ...wrapText(`Room: ${slot.roomNumber || "TBD"}`, maxChars),
    ...wrapText(`Teacher: ${teacher}`, maxChars),
  ];
}

function makePdf(pages: string[][], width: number, height: number): Blob {
  const objects: string[] = [];
  const pageObjectIds: number[] = [];
  const fontId = 3;
  const boldFontId = 4;
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push("");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
  pages.forEach((commands, index) => {
    const contentId = objects.length + 1;
    const stream = commands.join("\n");
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = objects.length + 1;
    pageObjectIds.push(pageId);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 ${fontId} 0 R /F2 ${boldFontId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    void index;
  });
  objects[1] = `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageObjectIds.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index < offsets.length; index++) {
    pdf += `${String(offsets[index]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Blob([pdf], { type: "application/pdf" });
}

function drawText(commands: string[], text: string, x: number, y: number, size: number, bold = false) {
  commands.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${pdfEscape(safeText(text))}) Tj ET`);
}

function drawCellText(
  commands: string[],
  textLines: string[],
  x: number,
  top: number,
  width: number,
  fontSize: number,
  lineHeight: number,
  color = "0.12 0.18 0.25"
) {
  commands.push(`${color} rg`);
  textLines.forEach((line, index) => {
    drawText(commands, line, x + 4, top - 12 - index * lineHeight, fontSize);
  });
  void width;
}

function drawTablePage(
  commands: string[],
  rows: StudentPdfRow[],
  headers: string[],
  widths: number[],
  pageHeight: number,
  titleLines: string[],
  start: { rowIndex: number; lineOffset: number },
  fontSize: number,
  charsPerColumn: number[],
  maxBottom: number
): { rowIndex: number; lineOffset: number } {
  const margin = 30;
  let y = pageHeight - 32;
  titleLines.forEach((line, index) => {
    drawText(commands, line, margin, y - index * 16, index === 0 ? 15 : 9, index === 0);
  });
  y -= titleLines.length * 16 + 8;
  const tableTop = y;
  const headerHeight = 24;
  const tableWidth = widths.reduce((sum, width) => sum + width, 0);
  commands.push("0.90 0.93 0.96 rg");
  commands.push(`${margin} ${(y - headerHeight).toFixed(2)} ${tableWidth} ${headerHeight} re f`);
  commands.push("0.35 0.42 0.50 RG 0.5 w");
  let x = margin;
  headers.forEach((header, index) => {
    drawText(commands, header, x + 4, y - 16, 8, true);
    x += widths[index];
  });
  commands.push(`${margin} ${y.toFixed(2)} m ${margin + tableWidth} ${y.toFixed(2)} l S`);
  y -= headerHeight;

  let index = start.rowIndex;
  let lineOffset = start.lineOffset;
  while (index < rows.length) {
    const row = rows[index];
    const contentLines = row.cells.map((cell, columnIndex) => {
      const chars = charsPerColumn[columnIndex] || 14;
      if (cell.every((value) => typeof value === "string")) {
        return (cell as string[]).flatMap((value) => wrapText(value, chars));
      }
      return (cell as StudentPdfSlot[]).flatMap((slot) => slotLines(slot, chars));
    });
    const periodLines = wrapText(lineOffset === 0 ? row.period : `${row.period} (cont.)`, Math.max(4, Math.floor((widths[0] - 8) / (fontSize * 0.55))));
    const timeLines = wrapText(row.time, Math.max(7, Math.floor((widths[1] - 8) / (fontSize * 0.52))));
    const lineCount = Math.max(1, ...contentLines.map((lines) => lines.length));
    const remainingLines = Math.max(0, lineCount - lineOffset);
    const availableHeight = y - maxBottom;
    const availableLines = Math.floor((availableHeight - 12) / 9);
    if (availableLines < 1 || availableHeight < 28) {
      if (index !== start.rowIndex || lineOffset !== start.lineOffset) break;
      throw new Error("Timetable PDF page has no printable space for a table row.");
    }
    if (remainingLines > availableLines && index !== start.rowIndex && lineOffset === 0) break;
    const segmentLines = Math.min(remainingLines, availableLines);
    const displayedLines = Math.max(segmentLines, periodLines.length, timeLines.length);
    const rowHeight = Math.max(28, 12 + displayedLines * 9);
    if (rowHeight > availableHeight) {
      if (index !== start.rowIndex || lineOffset !== start.lineOffset) break;
      throw new Error("Timetable PDF row cannot fit in the printable page area.");
    }

    commands.push("0.55 0.62 0.70 RG 0.45 w");
    commands.push(`${margin} ${(y - rowHeight).toFixed(2)} m ${margin + tableWidth} ${(y - rowHeight).toFixed(2)} l S`);
    let columnX = margin;
    drawCellText(commands, periodLines, columnX, y, widths[0], fontSize, 9, "0.08 0.23 0.35");
    columnX += widths[0];
    drawCellText(commands, timeLines, columnX, y, widths[1], fontSize, 9);
    columnX += widths[1];
    contentLines.forEach((lines, cellIndex) => {
      drawCellText(commands, lines.slice(lineOffset, lineOffset + segmentLines), columnX, y, widths[cellIndex + 2], fontSize, 9);
      columnX += widths[cellIndex + 2];
    });
    y -= rowHeight;
    lineOffset += segmentLines;
    if (lineOffset >= lineCount) {
      index++;
      lineOffset = 0;
    }
  }
  commands.push("0.55 0.62 0.70 RG 0.45 w");
  let gridX = margin;
  commands.push(`${gridX} ${tableTop.toFixed(2)} m ${gridX} ${y.toFixed(2)} l S`);
  widths.forEach((width) => {
    gridX += width;
    commands.push(`${gridX.toFixed(2)} ${tableTop.toFixed(2)} m ${gridX.toFixed(2)} ${y.toFixed(2)} l S`);
  });
  return { rowIndex: index, lineOffset };
}

function paginateTable(
  rows: StudentPdfRow[],
  headers: string[],
  widths: number[],
  pageHeight: number,
  titleLines: string[],
  fontSize: number,
  charsPerColumn: number[],
  maxBottom: number
): string[][] {
  const pages: string[][] = [];
  let cursor = { rowIndex: 0, lineOffset: 0 };
  do {
    const commands: string[] = [];
    const next = drawTablePage(
      commands,
      rows,
      headers,
      widths,
      pageHeight,
      titleLines,
      cursor,
      fontSize,
      charsPerColumn,
      maxBottom
    );
    if (rows.length > 0 && next.rowIndex === cursor.rowIndex && next.lineOffset === cursor.lineOffset) {
      throw new Error("Timetable PDF pagination did not advance.");
    }
    pages.push(commands);
    cursor = next;
  } while (cursor.rowIndex < rows.length);
  return pages;
}

function buildRows(
  periods: StudentPdfPeriod[],
  slotsByCell: (periodId: string) => (StudentPdfSlot[] | string[])[]
): StudentPdfRow[] {
  return periods.map((period) => ({
    period: period.period,
    time: period.startTime && period.endTime ? `${period.startTime}-${period.endTime}` : "-",
    cells: slotsByCell(period.id),
  }));
}

export function createWeeklyTimetablePdf(options: {
  titleLines: string[];
  days: string[];
  dayLabels?: string[];
  periods: StudentPdfPeriod[];
  slotsByDayPeriod: Map<string, StudentPdfSlot[]>;
  unmatchedByDay?: Map<string, StudentPdfSlot[]>;
}): Blob {
  const page = PAGE.landscape;
  const widths = [43, 78, ...Array(7).fill((page.width - 60 - 43 - 78) / 7)];
  const rows = buildRows(options.periods, (periodId) =>
    options.days.map((day) => {
      const slots = options.slotsByDayPeriod.get(`${day}|${periodId}`) || [];
      return slots.length ? slots : ["Free"];
    })
  );
  if (options.unmatchedByDay && [...options.unmatchedByDay.values()].some((slots) => slots.length > 0)) {
    rows.push({
      period: "Unmatched",
      time: "Saved session time",
      cells: options.days.map((day) => options.unmatchedByDay?.get(day) || []),
    });
  }
  const pages = paginateTable(
    rows,
    ["Period", "Time", ...(options.dayLabels || options.days)],
    widths,
    page.height,
    options.titleLines,
    6.5,
    Array(7).fill(18),
    28
  );
  return makePdf(pages, page.width, page.height);
}

export function createDailyTimetablePdf(options: {
  titleLines: string[];
  periods: StudentPdfPeriod[];
  slots: StudentPdfSlot[];
  resolvePeriodId: (slot: StudentPdfSlot) => string | null;
}): Blob {
  const page = PAGE.portrait;
  const widths = [48, 78, 112, 70, 75, page.width - 60 - 48 - 78 - 112 - 70 - 75];
  const byPeriod = new Map<string, StudentPdfSlot[]>();
  const unmatched: StudentPdfSlot[] = [];
  options.slots.forEach((slot) => {
    const periodId = options.resolvePeriodId(slot);
    if (!periodId) unmatched.push(slot);
    else byPeriod.set(periodId, [...(byPeriod.get(periodId) || []), slot]);
  });
  const dailyRow = (period: StudentPdfPeriod, slots: StudentPdfSlot[]): StudentPdfRow => ({
    period: period.period,
    time: period.startTime && period.endTime ? `${period.startTime}-${period.endTime}` : "-",
    cells: [
      slots.map((slot) => `${slot.subjectName || "-"}`),
      slots.map((slot) => `${slot.subjectCode || "-"}`),
      slots.map((slot) => `Room: ${slot.roomNumber || "TBD"}`),
      slots.map((slot) => `Teacher: ${slot.isSubstituted ? slot.substituteTeacherName || slot.teacherName || "Faculty" : slot.teacherName || "Faculty"}`),
    ],
  });
  const rows = options.periods.map((period) => dailyRow(period, byPeriod.get(period.id) || []));
  if (unmatched.length) rows.push({ ...dailyRow({ id: "unmatched", period: "Unmatched", startTime: "", endTime: "" }, unmatched), time: "Saved session time" });
  const pages = paginateTable(
    rows,
    ["Period", "Time", "Subject", "Subject Code", "Room", "Teacher"],
    widths,
    page.height,
    options.titleLines,
    7.5,
    [18, 13, 13, 22],
    28
  );
  return makePdf(pages, page.width, page.height);
}
