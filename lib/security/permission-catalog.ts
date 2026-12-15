import { PERMISSIONS } from "./rbac";

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidPermissionUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value.trim());
}

export interface AssignablePermissionDefinition {
  code: string;
  name: string;
  description: string;
  categoryId: string;
}

export interface PermissionCategoryMeta {
  id: string;
  name: string;
  description: string;
}

export const PERMISSION_CATEGORY_META: PermissionCategoryMeta[] = [
  {
    id: "cat-admissions-import",
    name: "Admissions & Student Onboarding",
    description: "Application processing, student directory read access, and bulk student roster imports",
  },
  {
    id: "cat-finance",
    name: "Fees & Financial Controls",
    description: "Fee collection, invoices, concessions, refunds, and financial reports",
  },
  {
    id: "cat-operations",
    name: "Hostel & Transport Operations",
    description: "Residential hostel room allocation and campus transport route management",
  },
  {
    id: "cat-security",
    name: "Security Operations",
    description: "Campus gate access, visitor pass management, and campus movement monitoring",
  },
  {
    id: "cat-other",
    name: "Additional Institutional Permissions",
    description: "Custom or legacy database-registered permissions for institutional roles",
  },
];

export const ASSIGNABLE_PERMISSION_DEFINITIONS: AssignablePermissionDefinition[] = [
  {
    code: PERMISSIONS.ADMISSIONS_READ,
    name: "View Admissions",
    description: "View admission applications, checklists, and follow-up queues",
    categoryId: "cat-admissions-import",
  },
  {
    code: PERMISSIONS.ADMISSIONS_WRITE,
    name: "Manage Admissions",
    description: "Create, edit, and verify student admission applications",
    categoryId: "cat-admissions-import",
  },
  {
    code: PERMISSIONS.ADMISSIONS_APPROVE,
    name: "Approve Admissions",
    description: "Approve, waitlist, reject, and enroll applicant records",
    categoryId: "cat-admissions-import",
  },
  {
    code: PERMISSIONS.STUDENTS_IMPORT,
    name: "Bulk Student Import",
    description: "Validate and import institution-scoped student roster files.",
    categoryId: "cat-admissions-import",
  },
  {
    code: PERMISSIONS.STUDENTS_READ,
    name: "View Student Directory",
    description: "Search, filter, and inspect student directory profiles",
    categoryId: "cat-admissions-import",
  },
  {
    code: PERMISSIONS.FEES_READ,
    name: "View Fees & Invoices",
    description: "Inspect fee structures, student ledgers, and invoices",
    categoryId: "cat-finance",
  },
  {
    code: PERMISSIONS.FEES_WRITE,
    name: "Collect & Record Fees",
    description: "Collect payments, issue receipts, and update student fee ledgers",
    categoryId: "cat-finance",
  },
  {
    code: PERMISSIONS.FEES_IMPORT,
    name: "Import Fees & Receipts",
    description: "Import fee structures, payments, and receipts from external workbooks",
    categoryId: "cat-finance",
  },
  {
    code: PERMISSIONS.FEES_CONCESSION,
    name: "Approve Fee Concessions",
    description: "Grant scholarships, waivers, and institutional fee discounts",
    categoryId: "cat-finance",
  },
  {
    code: PERMISSIONS.FEES_REFUND,
    name: "Process Fee Refunds",
    description: "Initiate and approve eligible fee refunds",
    categoryId: "cat-finance",
  },
  {
    code: PERMISSIONS.REPORTS_FINANCE,
    name: "View Finance Reports",
    description: "Access collection summaries and financial reports",
    categoryId: "cat-finance",
  },
  {
    code: PERMISSIONS.EXPENSE_READ,
    name: "View Expenses",
    description: "View institution-scoped expenses, categories, and vendors",
    categoryId: "cat-finance",
  },
  {
    code: PERMISSIONS.EXPENSE_WRITE,
    name: "Manage Expenses",
    description: "Create and update institution-scoped expenses, categories, and vendors",
    categoryId: "cat-finance",
  },
  {
    code: PERMISSIONS.EXPENSE_APPROVE,
    name: "Approve Expenses",
    description: "Approve or reject submitted institution-scoped expenses",
    categoryId: "cat-finance",
  },
  {
    code: PERMISSIONS.EXPENSE_PAY,
    name: "Record Expense Payments",
    description: "Mark approved institution-scoped expenses as paid",
    categoryId: "cat-finance",
  },
  {
    code: PERMISSIONS.EXPENSE_ARCHIVE,
    name: "Archive Expenses",
    description: "Archive institution-scoped expenses, vendors, and categories",
    categoryId: "cat-finance",
  },
  {
    code: PERMISSIONS.EXPENSE_REPORT,
    name: "View Expense Reports",
    description: "Access institution-scoped expense reports and exports",
    categoryId: "cat-finance",
  },
  {
    code: PERMISSIONS.HOSTEL_READ,
    name: "View Hostel Operations",
    description: "Inspect hostel buildings, rooms, and bed allocations",
    categoryId: "cat-operations",
  },
  {
    code: PERMISSIONS.HOSTEL_WRITE,
    name: "Manage Hostel Allocations",
    description: "Configure hostel rooms, allocate beds, and record maintenance",
    categoryId: "cat-operations",
  },
  {
    code: PERMISSIONS.TRANSPORT_READ,
    name: "View Transport Routes",
    description: "Inspect fleet vehicles, routes, stops, and student transport passes",
    categoryId: "cat-operations",
  },
  {
    code: PERMISSIONS.TRANSPORT_WRITE,
    name: "Manage Transport Fleet",
    description: "Configure routes, vehicles, drivers, and transport allocations",
    categoryId: "cat-operations",
  },
  {
    code: PERMISSIONS.SECURITY_GATE_READ,
    name: "View Campus Gate Access",
    description: "Inspect campus gate entry and exit logs for students, staff, and visitors",
    categoryId: "cat-security",
  },
  {
    code: PERMISSIONS.SECURITY_GATE_WRITE,
    name: "Manage Campus Gate Access",
    description: "Record and update campus gate entry and exit movements",
    categoryId: "cat-security",
  },
  {
    code: PERMISSIONS.SECURITY_VISITOR_READ,
    name: "View Visitor Passes",
    description: "Inspect visitor pass requests, approvals, and active visitor records",
    categoryId: "cat-security",
  },
  {
    code: PERMISSIONS.SECURITY_VISITOR_WRITE,
    name: "Manage Visitor Passes",
    description: "Issue, approve, and revoke visitor passes for campus entry",
    categoryId: "cat-security",
  },
  {
    code: PERMISSIONS.SECURITY_CAMPUS_READ,
    name: "View Campus Movement Reports",
    description: "Access campus movement and security patrol reports",
    categoryId: "cat-security",
  },
];

const DEFINITION_BY_CODE = new Map(
  ASSIGNABLE_PERMISSION_DEFINITIONS.map((def) => [def.code.toLowerCase(), def])
);

const PERMISSIONS_WITHOUT_BACKEND_ENFORCEMENT = new Set([
  PERMISSIONS.SECURITY_GATE_WRITE,
  PERMISSIONS.SECURITY_VISITOR_READ,
  PERMISSIONS.SECURITY_VISITOR_WRITE,
  PERMISSIONS.SECURITY_CAMPUS_READ,
].map((code) => code.toLowerCase()));

export function isPermissionBackendEnforced(code: string): boolean {
  const normalizedCode = String(code || "").trim().toLowerCase();
  return DEFINITION_BY_CODE.has(normalizedCode) && !PERMISSIONS_WITHOUT_BACKEND_ENFORCEMENT.has(normalizedCode);
}

export interface DbPermissionRow {
  id: string;
  code: string;
  name?: string | null;
  description?: string | null;
}

export interface GroupedPermissionItem {
  id: string;
  code: string;
  name: string;
  description: string;
  isSupported: boolean;
  supportNote: string | null;
}

export interface GroupedPermissionCategory {
  id: string;
  name: string;
  description: string;
  permissions: GroupedPermissionItem[];
}

/**
 * Groups database-persisted Permission rows into UI categories while strictly
 * preserving each permission's real database UUID as `id`. Never falls back to
 * mock string IDs so PUT /api/admin/roles always receives real UUIDs.
 */
export function groupDbPermissionsByCategory(
  dbPermissions: DbPermissionRow[]
): GroupedPermissionCategory[] {
  const buckets = new Map<string, GroupedPermissionItem[]>(
    PERMISSION_CATEGORY_META.map((cat) => [cat.id, []])
  );

  for (const row of dbPermissions || []) {
    if (!isValidPermissionUuid(row?.id)) continue;
    const code = String(row.code || "").trim();
    if (!code || code === PERMISSIONS.ADMIN_ALL) continue;

    const meta = DEFINITION_BY_CODE.get(code.toLowerCase());
    const isSupported = isPermissionBackendEnforced(code);
    const categoryId = meta?.categoryId || "cat-other";
    const list = buckets.get(categoryId) || [];
    list.push({
      id: row.id.trim(),
      code,
      name: row.name?.trim() || meta?.name || code,
      description:
        row.description?.trim() ||
        meta?.description ||
        "No backend enforcement mapping is registered for this permission.",
      isSupported,
      supportNote: isSupported
        ? null
        : meta
          ? "This permission is not currently enforced by an API."
          : "Backend enforcement for this database permission has not been verified.",
    });
    buckets.set(categoryId, list);
  }

  return PERMISSION_CATEGORY_META.map((cat) => ({
    ...cat,
    permissions: buckets.get(cat.id) || [],
  })).filter((cat) => cat.permissions.length > 0);
}
