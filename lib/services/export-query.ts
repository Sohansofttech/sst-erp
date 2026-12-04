/**
 * Shared export query helpers (institution-scoped, filter-aware, CSV-safe).
 */

export function buildStudentExportWhere(institutionId: string, sp: URLSearchParams): any {
  const search = (sp.get("search") || "").trim();
  const status = sp.get("status");
  const courseId = sp.get("courseId");
  const departmentId = sp.get("departmentId");
  const where: any = { institutionId };
  if (status) where.status = status;
  if (courseId) where.currentCourseId = courseId;
  if (departmentId) where.currentDepartmentId = departmentId;
  if (search) {
    where.OR = [
      { fullName: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
      { phone: { contains: search, mode: "insensitive" } },
    ];
  }
  return where;
}

/** Escapes a CSV cell and neutralizes spreadsheet formula injection. */
export function escapeCsv(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildAdmissionExportWhere(institutionId: string, sp: URLSearchParams): any {
  const search = (sp.get("search") || "").trim();
  const status = sp.get("status");
  const courseId = sp.get("courseId");
  const where: any = { institutionId };
  if (status && status !== "ALL") where.status = status;
  if (courseId) where.courseId = courseId;
  if (search) {
    where.OR = [
      { fullName: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
      { phone: { contains: search, mode: "insensitive" } },
    ];
  }
  return where;
}