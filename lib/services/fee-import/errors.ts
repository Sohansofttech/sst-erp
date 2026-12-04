import type { QuarantinedRow } from "./types";

function escapeCsv(value: string): string {
  const v = value ?? "";
  if (/[",\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

export function buildErrorReportCsv(rows: QuarantinedRow[]): string {
  const header = ["sheetName", "rowNumber", "reason", "dataJson"];
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push(
      [
        escapeCsv(r.sheetName),
        escapeCsv(String(r.rowNumber)),
        escapeCsv(r.reason),
        escapeCsv(JSON.stringify(r.data)),
      ].join(",")
    );
  }
  return lines.join("\r\n");
}

export function errorReportFileName(institutionId: string, timestamp = new Date()): string {
  const iso = timestamp.toISOString().replace(/[:.]/g, "-");
  return `fee-import-errors-${institutionId}-${iso}.csv`;
}