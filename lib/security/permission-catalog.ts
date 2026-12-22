import { isSchoolOnlyPermission, PERMISSIONS } from "./rbac";
import { isSchoolInstitution, type InstitutionTypeKey } from "@/lib/institution-type-config";

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidPermissionUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value.trim());
}

export interface AssignablePermissionDefinition {
  code: string;
  name: string;
  description: string;
  categoryId: string;
  schoolOnly?: boolean;
}

export interface PermissionCategoryMeta {
  id: string;
  name: string;
  description: string;
  schoolOnly?: boolean;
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
    id: "cat-academics-policies",
    name: "Academics, Attendance & School Policies",
    description: "Academic configuration, timetable, attendance, examinations, approvals, and school policies",
    schoolOnly: true,
  },
  {
    id: "cat-operations",
    name: "Hostel, Transport, Library & Inventory Operations",
    description: "Residential hostel, campus transport, library circulation, and inventory/asset operations",
  },
  {
    id: "cat-welfare",
    name: "Student Welfare & Privacy",
    description: "Student health, incident, and discipline/counselling records with restricted access",
    schoolOnly: true,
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
    code: PERMISSIONS.STAFF_READ,
    name: "View Staff Directory",
    description: "Inspect faculty and staff profiles, qualifications, and workload allocations",
    categoryId: "cat-academics-policies",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.ACADEMICS_READ,
    name: "View Academic Setup & Lifecycle",
    description: "View academic years, classes, sections, subjects, promotions, and certificates",
    categoryId: "cat-academics-policies",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.ACADEMICS_WRITE,
    name: "Manage Academic Setup",
    description: "Configure academic years, holidays, classes, sections, subjects, and grading scales",
    categoryId: "cat-academics-policies",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.POLICIES_READ,
    name: "View School Settings & Policies",
    description: "Inspect institution settings, attendance thresholds, and school operational rules",
    categoryId: "cat-academics-policies",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.POLICIES_WRITE,
    name: "Manage School Policies",
    description: "Configure attendance, late arrival, grading, fee, promotion, and notification policies",
    categoryId: "cat-academics-policies",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.ATTENDANCE_READ,
    name: "View Attendance & Registers",
    description: "Inspect student and staff attendance registers, alerts, and reports",
    categoryId: "cat-academics-policies",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.ATTENDANCE_WRITE,
    name: "Record & Correct Attendance",
    description: "Mark attendance and approve attendance correction or regularisation requests",
    categoryId: "cat-academics-policies",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.TIMETABLE_READ,
    name: "View Timetable & Periods",
    description: "Inspect class/teacher timetables, period timings, and substitutions",
    categoryId: "cat-academics-policies",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.TIMETABLE_WRITE,
    name: "Manage Timetable & Substitutions",
    description: "Configure period schedules, timetable slots, and teacher substitutions",
    categoryId: "cat-academics-policies",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.EXAMS_READ,
    name: "View Examinations & Results",
    description: "Inspect exam schedules, marks entries, result batches, and report cards",
    categoryId: "cat-academics-policies",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.EXAMS_WRITE,
    name: "Manage Exams & Publish Results",
    description: "Schedule exams, verify marks, and approve/publish result batches",
    categoryId: "cat-academics-policies",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.APPROVALS_MANAGE,
    name: "Manage School Approvals",
    description: "Review and approve leave, correction, concession, and administrative requests",
    categoryId: "cat-academics-policies",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.REPORTS_ACADEMIC,
    name: "View Academic & Operational Reports",
    description: "Access institutional dashboards, academic performance, and operational reports",
    categoryId: "cat-academics-policies",
    schoolOnly: true,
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
    code: PERMISSIONS.LIBRARY_READ,
    name: "View Library Catalogue & Circulation",
    description: "Search books, view issued records, overdue lists, and library reports",
    categoryId: "cat-operations",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.LIBRARY_WRITE,
    name: "Manage Library Operations",
    description: "Add/update books, issue/return/renew books, manage reservations and fines",
    categoryId: "cat-operations",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.INVENTORY_READ,
    name: "View Inventory & Assets",
    description: "Inspect stock catalogues, purchase orders, and asset registers",
    categoryId: "cat-operations",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.INVENTORY_WRITE,
    name: "Manage Inventory & Procurement",
    description: "Record stock inward/issue/transfers, purchase orders, and asset maintenance",
    categoryId: "cat-operations",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.WELFARE_READ,
    name: "View Student Welfare Records",
    description: "Access restricted student health, incident, and discipline records",
    categoryId: "cat-welfare",
    schoolOnly: true,
  },
  {
    code: PERMISSIONS.WELFARE_WRITE,
    name: "Manage Student Welfare Records",
    description: "Record and update student health incidents and discipline/counselling follow-ups",
    categoryId: "cat-welfare",
    schoolOnly: true,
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

export function isCatalogPermissionAllowedForInstitution(
  code: string,
  institutionType?: string | InstitutionTypeKey | null
): boolean {
  if (institutionType === undefined) return true;
  const def = DEFINITION_BY_CODE.get(String(code || "").trim().toLowerCase());
  const schoolOnly = Boolean(def?.schoolOnly) || isSchoolOnlyPermission(code);
  return !schoolOnly || isSchoolInstitution(institutionType);
}

/**
 * Groups database-persisted Permission rows into UI categories while strictly
 * preserving each permission's real database UUID as `id`. Never falls back to
 * mock string IDs so PUT /api/admin/roles always receives real UUIDs.
 */
export function groupDbPermissionsByCategory(
  dbPermissions: DbPermissionRow[],
  options?: { institutionType?: string | InstitutionTypeKey | null }
): GroupedPermissionCategory[] {
  const institutionType = options?.institutionType;
  const allowSchoolOnly =
    institutionType === undefined || isSchoolInstitution(institutionType);

  const buckets = new Map<string, GroupedPermissionItem[]>(
    PERMISSION_CATEGORY_META.map((cat) => [cat.id, []])
  );

  for (const row of dbPermissions || []) {
    if (!isValidPermissionUuid(row?.id)) continue;
    const code = String(row.code || "").trim();
    if (!code || code === PERMISSIONS.ADMIN_ALL) continue;

    const meta = DEFINITION_BY_CODE.get(code.toLowerCase());
    if (!allowSchoolOnly && (meta?.schoolOnly || isSchoolOnlyPermission(code))) {
      continue;
    }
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

  return PERMISSION_CATEGORY_META
    .filter((cat) => allowSchoolOnly || !cat.schoolOnly)
    .map((cat) => ({
      ...cat,
      permissions: buckets.get(cat.id) || [],
    }))
    .filter((cat) => cat.permissions.length > 0);
}
