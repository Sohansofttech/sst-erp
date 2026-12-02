export interface PermissionRecord {
  id: string;
  code: string;
  name: string;
  description?: string | null;
}

export interface PermissionCategoryItem {
  id: string;
  name: string;
  description: string;
  permissions: Array<{
    id: string;
    code: string;
    name: string;
    description: string;
    category: string;
  }>;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CATEGORY_DEFINITIONS = [
  {
    id: "academics",
    name: "Academics & Curriculum",
    description: "Academic years, courses, departments, classes, and subjects.",
    namespaces: new Set(["academic_years", "courses", "departments", "classes", "subjects"]),
  },
  {
    id: "students",
    name: "Admissions & Student Administration",
    description: "Admissions, student records, and student import operations.",
    namespaces: new Set(["admissions", "students"]),
  },
  {
    id: "staff",
    name: "Staff & Role Governance",
    description: "Staff records, role assignments, and permission governance.",
    namespaces: new Set(["staff", "roles", "faculty"]),
  },
  {
    id: "attendance",
    name: "Attendance & Schedules",
    description: "Attendance records and timetable management.",
    namespaces: new Set(["attendance", "timetable"]),
  },
  {
    id: "examinations",
    name: "Examinations & Grading",
    description: "Exam scheduling, assessment, and result publishing.",
    namespaces: new Set(["exams", "grades", "assessment"]),
  },
  {
    id: "finance",
    name: "Fees & Financial Controls",
    description: "Fee operations, financial reporting, and cash controls.",
    namespaces: new Set(["fees", "cash", "reports"]),
  },
  {
    id: "hostel",
    name: "Hostel",
    description: "Hostel operations.",
    namespaces: new Set(["hostel"]),
  },
  {
    id: "transport",
    name: "Transport",
    description: "Transport operations.",
    namespaces: new Set(["transport"]),
  },
  {
    id: "settings",
    name: "Institution Settings & Audit",
    description: "Institution settings, audit access, and administration.",
    namespaces: new Set(["settings", "audit", "admin"]),
  },
  {
    id: "other",
    name: "Other Permissions",
    description: "Additional permission records configured for this institution.",
    namespaces: new Set<string>(),
  },
] as const;

export function isUuidPermissionId(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/** Extract only database permission IDs; permission codes are never valid payload IDs. */
export function getRolePermissionIds(rolePermissions: unknown): string[] {
  if (!Array.isArray(rolePermissions)) return [];

  const ids = rolePermissions
    .map((entry: unknown) => {
      if (isUuidPermissionId(entry)) return entry;
      if (!entry || typeof entry !== "object") return null;

      const record = entry as {
        permissionId?: unknown;
        id?: unknown;
        permission?: { id?: unknown } | null;
      };
      return [record.permissionId, record.permission?.id, record.id].find(isUuidPermissionId) ?? null;
    })
    .filter(isUuidPermissionId);

  return Array.from(new Set(ids));
}

/** Group permission rows returned by GET /api/admin/roles without replacing UUID IDs with codes. */
export function groupPermissionCatalog(records: unknown): PermissionCategoryItem[] {
  if (!Array.isArray(records)) return [];

  const groups = new Map<string, PermissionCategoryItem>();
  for (const item of records as PermissionRecord[]) {
    if (!item || !isUuidPermissionId(item.id) || typeof item.code !== "string") continue;

    const namespace = item.code.trim().toLowerCase().split(":", 1)[0];
    const category = CATEGORY_DEFINITIONS.find((definition) => definition.namespaces.has(namespace))
      || CATEGORY_DEFINITIONS[CATEGORY_DEFINITIONS.length - 1];
    const group = groups.get(category.id) || {
      id: category.id,
      name: category.name,
      description: category.description,
      permissions: [],
    };

    group.permissions.push({
      id: item.id,
      code: item.code,
      name: item.name || item.code,
      description: item.description || "",
      category: category.name,
    });
    groups.set(category.id, group);
  }

  return CATEGORY_DEFINITIONS.flatMap((category) => {
    const group = groups.get(category.id);
    if (!group) return [];
    group.permissions.sort((a, b) => a.name.localeCompare(b.name));
    return [group];
  });
}
