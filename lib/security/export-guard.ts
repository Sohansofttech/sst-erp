import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Neutralizes CSV / Excel formula injection by prefixing hazardous leading
 * characters with an apostrophe when the value is not a safe finite number,
 * and properly escapes RFC-4180 quotes.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  if (typeof value === "number" || typeof value === "bigint") {
    return Number.isFinite(Number(value)) ? `"${String(value)}"` : '""';
  }
  if (typeof value === "boolean") {
    return value ? '"true"' : '"false"';
  }
  let text = String(value);
  if (FORMULA_PREFIX_RE.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildSafeCsv(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(sanitizeCsvCell).join(",");
  const rowLines = rows.map((row) => row.map(sanitizeCsvCell).join(","));
  return `\uFEFF${[headerLine, ...rowLines].join("\n")}`;
}

export type OperationalReportExportType =
  | "finance"
  | "daily"
  | "expenses"
  | "library"
  | "academics"
  | "executive"
  | "at-risk"
  | "welfare";

export function assertReportExportAuthorized(
  userPermissions: string[],
  userRole: string | undefined,
  reportType: OperationalReportExportType
): void {
  const role = userRole || "STAFF";
  const perm = (() => {
    switch (reportType) {
      case "finance":
      case "daily":
        return PERMISSIONS.REPORTS_FINANCE;
      case "expenses":
        return hasPermission(userPermissions, PERMISSIONS.EXPENSE_REPORT, role)
          ? PERMISSIONS.EXPENSE_REPORT
          : PERMISSIONS.REPORTS_FINANCE;
      case "library":
        return PERMISSIONS.LIBRARY_READ;
      case "welfare":
        return PERMISSIONS.WELFARE_READ;
      case "academics":
      case "executive":
      case "at-risk":
      default:
        return PERMISSIONS.REPORTS_ACADEMIC;
    }
  })();

  if (!hasPermission(userPermissions, perm, role)) {
    const err: any = new Error(`Forbidden: missing export permission (${perm}) for ${reportType} report.`);
    err.statusCode = 403;
    throw err;
  }
}
