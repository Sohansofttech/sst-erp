import crypto from "crypto";
import type { GuardianRelationship, Prisma } from "@prisma/client";
import db from "@/lib/db";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import { measureInstitutionAdminDashboardOperation } from "./institution-admin-performance";
import { sendAnnouncementNotification, sendPasswordSetupInvitation, sendRoleCredentialInvitation, getAppBaseUrl, getRolePortalLoginUrl } from "./email.service";
import { filterVisiblePlatformAnnouncements, sendNotification, notifyStudentAndParents, notifyAdmissionApplicant, sendAdmissionLifecycleEmail, type AdmissionCommunicationType, notifyTransportAssignment, notifySubjectAllocation } from "./notification.service";
import { signPasswordSetupToken } from "@/lib/auth/jwt";
import { isValidUuid } from "@/lib/utils/credential-helpers";
import { setBoundedMap } from "@/lib/cache/bounded-cache";
import { clampLimit, clampPage } from "@/lib/pagination";
import { assertStudentRegistrationCapacity } from "@/lib/billing/student-capacity";
import {
  acquireInstitutionAdvisoryLock,
  lockAdmissionForUpdate,
  lockFeeInvoiceForUpdate,
} from "@/lib/db/concurrency";
import { validateOfflinePaymentInput, resolveOfflineChannel } from "@/lib/fees/offline-collection";
import { buildInstalmentInvoiceDrafts, type FeeInstalmentScheduleItem } from "@/lib/fees/school-finance-rules";
import { getReportingDayRange } from "@/lib/fees/day-boundary";
import {
  detectFeeSchemaCapabilities,
  LEGACY_FEE_PAYMENT_SELECT,
  LEGACY_FEE_RECEIPT_SELECT,
} from "@/lib/fees/schema-capabilities";
import { issueReceiptForPayment } from "./fee-receipt.service";
import { assertUserRegistrationCapacity } from "@/lib/billing/user-capacity";
import { buildFeeInvoiceScopeWhere } from "@/lib/services/fee-collection.service";
import {
  excludeArchivedAdmissionDepartments,
  AdmissionDepartmentMigrationPendingError,
  LEGACY_ADMISSION_APPLICATION_SCALAR_SELECT,
  LEGACY_ADMISSION_APPLICATION_SELECT,
  hasAdmissionApplicationDepartmentColumn,
} from "@/lib/services/department-compat";
import { isFeatureEnabled, normalizeInstitutionType } from "../institution-type-config";
import { createWardenScopeForbiddenError } from "@/lib/hostel/warden-scope";
import {
  getStoredTeacherDivisionProfilesMap,
  resolveAndValidateTeacherDivisionProfile,
  saveTeacherDivisionProfile,
  syncTeacherRelationalProfile,
} from "./teacher-division-profile.service";
import { getDivisionTeacherFormConfig } from "@/lib/staff/division-teacher-config";
import {
  applyProfileCorrectionInTransaction,
  isValidEmail,
  isValidPhone,
  parseProfileCorrectionSummary,
} from "@/lib/student/profile-correction";
import {
  loadAllPersistedFeedbacks,
  addOrUpdatePersistedFeedback,
  updatePersistedFeedbackStatus,
} from "./feedback-storage";
import {
  detectTransportSchemaCapabilities,
  TransportMigrationPendingError,
  assertTransportStudentBelongsToInstitution,
  LEGACY_TRANSPORT_ALLOCATION_SELECT,
  buildTransportAllocationSelect,
} from "@/lib/services/transport.service";
import {
  StudentProfileUpdateError,
  normalizeStudentEmail,
  normalizeStudentGender,
  normalizeStudentStatus,
} from "./student-profile-update";
import {
  computeApplicationDocumentStatus,
  getStoredAdmissionDocumentsMap,
  normalizeStoredDocumentList,
  syncApplicationChecklistFromSubmission,
  toClientAdmissionDocumentList,
  verifyAdmissionDocumentsBatch,
} from "./admission-documents.service";
import {
  getStoredAdmissionProfile,
  getStoredAdmissionProfilesMap,
  resolveAndValidateApplicationDivisionScope,
  saveAdmissionApplicationProfile,
} from "./admission-profile.service";
import {
  createAdmissionFollowUpWithNotification,
  listAdmissionFollowUps,
  updateAdmissionFollowUpWithNotification,
} from "./admission-followups.service";

// ============================================================================
// HOSTEL SCHEMA CAPABILITIES
// Detects whether the hostel migration (bedId, roomId, status, vacatedDate, hostel_blocks, hostel_rooms, hostel_beds, hostel_leave_requests, hostel_maintenance_tickets, hostel_attendance) is applied.
// ============================================================================
export interface HostelSchemaCapabilities {
  /** New HostelAllocation columns: bedId, roomId, status, vacatedDate */
  hostelAllocationExtended: boolean;
  /** New tables: hostel_blocks, hostel_rooms, hostel_beds */
  hostelInfrastructureTables: boolean;
  /** New tables: hostel_leave_requests */
  hostelLeaveTables: boolean;
  /** New tables: hostel_maintenance_tickets */
  hostelMaintenanceTables: boolean;
  /** New tables: hostel_attendance */
  hostelAttendanceTables: boolean;
}

const ALL_HOSTEL_SUPPORTED: HostelSchemaCapabilities = {
  hostelAllocationExtended: true,
  hostelInfrastructureTables: true,
  hostelLeaveTables: true,
  hostelMaintenanceTables: true,
  hostelAttendanceTables: true,
};

let hostelCached: HostelSchemaCapabilities | null = null;

/**
 * Probe the database for hostel schema capabilities.
 * Runs at most once per process. Unit-test mocks without $queryRaw are treated as fully migrated.
 */
export async function detectHostelSchemaCapabilities(
  client: any = db
): Promise<HostelSchemaCapabilities> {
  if (hostelCached) return hostelCached;

  if (typeof client?.$queryRaw !== "function") {
    hostelCached = { ...ALL_HOSTEL_SUPPORTED };
    return hostelCached;
  }

  try {
    // Check for new columns in hostel_allocations (supports both camelCase and snake_case SQL)
    const columnRows = (await client.$queryRaw`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'hostel_allocations'
        AND column_name IN ('bedId', 'roomId', 'status', 'vacatedDate', 'bed_id', 'room_id', 'vacated_date')
    `) as Array<{ column_name: string }>;

    const columns = new Set(
      (Array.isArray(columnRows) ? columnRows : []).map((row) => row.column_name)
    );

    // Check for new tables
    const tableRows = (await client.$queryRaw`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = current_schema()
        AND table_name IN (
          'hostel_blocks', 'hostel_rooms', 'hostel_beds',
          'hostel_leave_requests', 'hostel_maintenance_tickets', 'hostel_attendance'
        )
    `) as Array<{ table_name: string }>;

    const tables = new Set(
      (Array.isArray(tableRows) ? tableRows : []).map((row) => row.table_name)
    );

    hostelCached = {
      hostelAllocationExtended:
        (columns.has("bedId") || columns.has("bed_id")) &&
        (columns.has("roomId") || columns.has("room_id")) &&
        columns.has("status") &&
        (columns.has("vacatedDate") || columns.has("vacated_date")),
      hostelInfrastructureTables:
        tables.has("hostel_blocks") &&
        tables.has("hostel_rooms") &&
        tables.has("hostel_beds"),
      hostelLeaveTables: tables.has("hostel_leave_requests"),
      hostelMaintenanceTables: tables.has("hostel_maintenance_tickets"),
      hostelAttendanceTables: tables.has("hostel_attendance"),
    };
    return hostelCached;
  } catch {
    hostelCached = {
      hostelAllocationExtended: false,
      hostelInfrastructureTables: false,
      hostelLeaveTables: false,
      hostelMaintenanceTables: false,
      hostelAttendanceTables: false,
    };
    return hostelCached;
  }
}

/** Reset the cached probe. Only intended for tests. */
export function resetHostelSchemaCapabilitiesForTests(): void {
  hostelCached = null;
}

// ============================================================================
// SST-ERP INSTITUTION ADMIN BACKEND SERVICE
// Provides tenant-isolated, transaction-safe operations across all 24 areas.
// ============================================================================

export interface AdminContext {
  institutionId: string;
  userId?: string;
  userRole?: string;
}

/**
 * Strict UUIDv4 / UUID format validator to prevent PostgreSQL 22P02 string mismatch errors.
 */
export function isUuid(val?: string | null): boolean {
  return typeof val === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
}

export async function recordAuditLog(
  client: any,
  data: {
    institutionId?: string | null;
    userId?: string | null;
    actorUserId?: string | null;
    action: string;
    entityType?: string | null;
    entityId?: string | null;
    oldValuesJson?: string | null;
    newValuesJson?: string | null;
  },
  options: { actorAlreadyValidated?: boolean } = {}
) {
  try {
    const id = crypto.randomUUID();
    let effectiveActorUserId = data.actorUserId && isValidUuid(data.actorUserId) ? data.actorUserId : null;
    let effectiveUserId = data.userId && isValidUuid(data.userId) ? data.userId : null;

    // Verify foreign keys concurrently to prevent constraint violations that abort transactions
    if (!options.actorAlreadyValidated && client.user && (effectiveActorUserId || effectiveUserId)) {
      try {
        const [actorExists, userExists] = await Promise.all([
          effectiveActorUserId
            ? client.user.findUnique({
                where: { id: effectiveActorUserId },
                select: { id: true },
              })
            : Promise.resolve(null),
          effectiveUserId
            ? client.user.findUnique({
                where: { id: effectiveUserId },
                select: { id: true },
              })
            : Promise.resolve(null),
        ]);
        if (effectiveActorUserId && !actorExists) effectiveActorUserId = null;
        if (effectiveUserId && !userExists) effectiveUserId = null;
      } catch {
        // Fallback: if check fails, proceed with null guards
      }
    }

    await client.$executeRaw`
      INSERT INTO audit_logs (
        "id", "institutionId", "userId", "actorUserId", "action", "entityType", "entityId", "newValuesJson", "createdAt"
      ) VALUES (
        ${id},
        ${data.institutionId || null},
        ${effectiveUserId},
        ${effectiveActorUserId},
        ${data.action},
        ${data.entityType || "SYSTEM"},
        ${data.entityId || crypto.randomUUID()},
        ${data.newValuesJson || null},
        NOW()
      )
    `;
  } catch (err: any) {
    console.warn("[recordAuditLog] Warning recording audit:", err.message);
    throw err;
  }
}

// ----------------------------------------------------------------------------
// 0. DASHBOARD & SYSTEM OVERVIEW
// ----------------------------------------------------------------------------
export async function getDashboardMetrics(
  institutionId: string,
  correlationId = crypto.randomUUID(),
  divisionId?: string,
) {
  const scopedDivisionId = divisionId && isValidUuid(divisionId) ? divisionId : null;
  try {
    // 1. Real Student Counts (raw SQL avoids Prisma StudentStatus enum casting error)
    // 1. Run independent metrics queries concurrently via Promise.allSettled
    const [
      studentsRes,
      staffRes,
      coursesRes,
      deptRes,
      admRes,
      feePayRes,
      feeInvRes,
      feeMetricsRes,
      attRes,
      appRes,
      evRes,
      ayRes,
      hostelRes,
      transportRes,
      deptEnrollmentRes,
      admBreakdownRes,
      auditRes,
      subRes,
      execRes,
    ] = await Promise.allSettled([
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.students", "database_client_call", () => db.$queryRaw`
        SELECT COUNT(*)::int as count,
               COUNT(*) FILTER (WHERE status = 'ACTIVE')::int as active_count,
               COUNT(*) FILTER (WHERE "createdAt" >= NOW() - INTERVAL '30 days')::int as current_term_count,
               COUNT(*) FILTER (WHERE "createdAt" < NOW() - INTERVAL '30 days')::int as prior_term_count
        FROM students
        WHERE "institutionId" = ${institutionId}
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.staff", "database_client_call", () => db.$queryRaw`
        SELECT COUNT(*)::int as count
        FROM users
        WHERE "institutionId" = ${institutionId}
          AND role IN ('TEACHER', 'ADMIN', 'STAFF')
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.courses", "database_client_call", () => scopedDivisionId ? db.$queryRaw`
        SELECT COUNT(*)::int as count
        FROM courses
        WHERE "institutionId" = ${institutionId} AND "divisionId"::text = ${scopedDivisionId}
      ` : db.$queryRaw`
        SELECT COUNT(*)::int as count
        FROM courses
        WHERE "institutionId" = ${institutionId}
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.departments", "database_client_call", () => scopedDivisionId ? db.$queryRaw`
        SELECT COUNT(*)::int as count
        FROM "Department"
        WHERE "institutionId"::text = ${institutionId}
          AND ("divisionId" IS NULL OR "divisionId"::text = ${scopedDivisionId})
          AND status::text = 'ACTIVE'
      ` : db.$queryRaw`
        SELECT COUNT(*)::int as count
        FROM "Department"
        WHERE "institutionId"::text = ${institutionId} AND status::text = 'ACTIVE'
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.pending_admissions", "database_client_call", () => db.$queryRaw`
        SELECT COUNT(*)::int as count
        FROM admission_applications
        WHERE "institutionId" = ${institutionId} AND status = 'SUBMITTED'
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.fee_payments", "database_client_call", () => scopedDivisionId ? db.$queryRaw`
        SELECT COALESCE(SUM(fp.amount), 0)::float as total
        FROM fee_payments fp
        INNER JOIN fee_invoices fi ON fp."invoiceId" = fi.id
        WHERE fp."institutionId" = ${institutionId} AND fp.status = 'SUCCESS'
          AND (fi."divisionId"::text = ${scopedDivisionId} OR fi."studentId" IN (SELECT id FROM students WHERE "institutionId" = ${institutionId} AND "currentDivisionId"::text = ${scopedDivisionId}))
      ` : db.$queryRaw`
        SELECT COALESCE(SUM(amount), 0)::float as total
        FROM fee_payments
        WHERE "institutionId" = ${institutionId} AND status = 'SUCCESS'
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.fee_invoice_total", "database_client_call", () => scopedDivisionId ? db.$queryRaw`
        SELECT COALESCE(SUM("paidAmount"), 0)::float as total_paid
        FROM fee_invoices
        WHERE "institutionId" = ${institutionId}
          AND ("divisionId"::text = ${scopedDivisionId} OR "studentId" IN (SELECT id FROM students WHERE "institutionId" = ${institutionId} AND "currentDivisionId"::text = ${scopedDivisionId}))
      ` : db.$queryRaw`
        SELECT COALESCE(SUM("paidAmount"), 0)::float as total_paid
        FROM fee_invoices
        WHERE "institutionId" = ${institutionId}
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.fee_invoice_breakdown", "database_client_call", () => scopedDivisionId ? db.$queryRaw`
        SELECT
          COALESCE(SUM("totalAmount"), 0)::float as total_invoiced,
          COALESCE(SUM("paidAmount"), 0)::float as total_collected,
          COALESCE(SUM("outstandingAmount") FILTER (WHERE status = 'UNPAID' OR status = 'PARTIAL' OR (status != 'PAID' AND "dueDate" >= NOW())), 0)::float as pending_due,
          COALESCE(SUM("outstandingAmount") FILTER (WHERE status = 'OVERDUE' OR (status != 'PAID' AND "dueDate" < NOW())), 0)::float as overdue_due
        FROM fee_invoices
        WHERE "institutionId" = ${institutionId}
          AND ("divisionId"::text = ${scopedDivisionId} OR "studentId" IN (SELECT id FROM students WHERE "institutionId" = ${institutionId} AND "currentDivisionId"::text = ${scopedDivisionId}))
      ` : db.$queryRaw`
        SELECT
          COALESCE(SUM("totalAmount"), 0)::float as total_invoiced,
          COALESCE(SUM("paidAmount"), 0)::float as total_collected,
          COALESCE(SUM("outstandingAmount") FILTER (WHERE status = 'UNPAID' OR status = 'PARTIAL' OR (status != 'PAID' AND "dueDate" >= NOW())), 0)::float as pending_due,
          COALESCE(SUM("outstandingAmount") FILTER (WHERE status = 'OVERDUE' OR (status != 'PAID' AND "dueDate" < NOW())), 0)::float as overdue_due
        FROM fee_invoices
        WHERE "institutionId" = ${institutionId}
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.attendance", "database_client_call", () => scopedDivisionId ? db.$queryRaw`
        SELECT COUNT(*)::int as total_records,
               COUNT(*) FILTER (WHERE UPPER(status) IN ('PRESENT', 'LATE', 'ON_DUTY', 'HALF_DAY', 'ABSENT'))::int as countable,
               (
                 COUNT(*) FILTER (WHERE UPPER(status) IN ('PRESENT', 'LATE', 'ON_DUTY')) +
                 0.5 * COUNT(*) FILTER (WHERE UPPER(status) = 'HALF_DAY')
               )::float as attended_credits,
               COUNT(*) FILTER (WHERE UPPER(status) = 'ABSENT')::int as absent_count,
               COUNT(*) FILTER (WHERE UPPER(status) IN ('EXCUSED', 'ON_LEAVE'))::int as excused_count
        FROM attendance_records
        WHERE "institutionId" = ${institutionId}
          AND "studentId" IN (SELECT id FROM students WHERE "institutionId" = ${institutionId} AND "currentDivisionId"::text = ${scopedDivisionId})
      ` : db.$queryRaw`
        SELECT COUNT(*)::int as total_records,
               COUNT(*) FILTER (WHERE UPPER(status) IN ('PRESENT', 'LATE', 'ON_DUTY', 'HALF_DAY', 'ABSENT'))::int as countable,
               (
                 COUNT(*) FILTER (WHERE UPPER(status) IN ('PRESENT', 'LATE', 'ON_DUTY')) +
                 0.5 * COUNT(*) FILTER (WHERE UPPER(status) = 'HALF_DAY')
               )::float as attended_credits,
               COUNT(*) FILTER (WHERE UPPER(status) = 'ABSENT')::int as absent_count,
               COUNT(*) FILTER (WHERE UPPER(status) IN ('EXCUSED', 'ON_LEAVE'))::int as excused_count
        FROM attendance_records
        WHERE "institutionId" = ${institutionId}
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.pending_approvals", "database_client_call", () => db.$queryRaw`
        SELECT COUNT(*)::int as count
        FROM approval_requests
        WHERE "institutionId" = ${institutionId} AND status = 'PENDING'
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.events", "database_client_call", () => db.$queryRaw`
        SELECT COUNT(*)::int as count
        FROM events
        WHERE "institutionId" = ${institutionId}
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.academic_year", "database_client_call", () => db.$queryRaw`
        SELECT id, name, "startDate", "endDate", "isCurrent"
        FROM academic_years
        WHERE "institutionId" = ${institutionId} AND "isCurrent" = true
        LIMIT 1
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.hostel_allocations", "database_client_call", () => db.$queryRaw`
        SELECT COUNT(*)::int as count
        FROM hostel_allocations
        WHERE "institutionId" = ${institutionId}
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.transport_allocations", "database_client_call", () => db.$queryRaw`
        SELECT COUNT(*)::int as count
        FROM transport_allocations
        WHERE "institutionId" = ${institutionId}
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.department_enrollment", "database_client_call", () => scopedDivisionId ? db.$queryRaw`
        SELECT d.id, d.name, d.code, COUNT(s.id)::int as count
        FROM "Department" d
        LEFT JOIN students s ON s."currentDepartmentId" = d.id AND s."institutionId" = ${institutionId}
        WHERE d."institutionId"::text = ${institutionId}
          AND (d."divisionId" IS NULL OR d."divisionId"::text = ${scopedDivisionId})
          AND d.status::text = 'ACTIVE'
        GROUP BY d.id, d.name, d.code
        ORDER BY d.name
      ` : db.$queryRaw`
        SELECT d.id, d.name, d.code, COUNT(s.id)::int as count
        FROM "Department" d
        LEFT JOIN students s ON s."currentDepartmentId" = d.id AND s."institutionId" = ${institutionId}
        WHERE d."institutionId"::text = ${institutionId} AND d.status::text = 'ACTIVE'
        GROUP BY d.id, d.name, d.code
        ORDER BY d.name
      `),
      measureInstitutionAdminDashboardOperation(correlationId, "dashboard.metrics.admission_breakdown", "database_client_call", () => db.$queryRaw`
        SELECT
          COUNT(*)::int as total,
          COUNT(*) FILTER (WHERE status = 'SUBMITTED')::int as submitted,
          COUNT(*) FILTER (WHERE status = 'APPROVED')::int as approved,
          COUNT(*) FILTER (WHERE status = 'ENROLLED' OR "convertedStudentId" IS NOT NULL)::int as enrolled
        FROM admission_applications
        WHERE "institutionId" = ${institutionId}
      `),
      measureInstitutionAdminDashboardOperation(
        correlationId,
        "dashboard.metrics.audit_logs",
        "dashboard_task",
        () => getAuditLogs(institutionId, 5),
      ).catch((err) => {
        console.warn("Recent activities fallback:", err?.message);
        return [] as any[];
      }),
      measureInstitutionAdminDashboardOperation(
        correlationId,
        "dashboard.metrics.subscription_status",
        "dashboard_task",
        () => import("@/lib/services/subscription.service")
          .then((m) => m.getInstitutionSubscriptionStatus(institutionId)),
      ).catch((err) => {
        console.warn("Could not load subscription status for dashboard:", err?.message);
        return null;
      }),
      import("@/lib/security/school-gate")
        .then(async (g) => {
          if (!(await g.isSchoolInstitutionId(institutionId))) return null;
          const m = await import("@/lib/services/executive-analytics.service");
          return m.getExecutiveAnalytics({ institutionId });
        })
        .catch(() => null),
    ]);

    let studentsCount = 0;
    let activeStudentsCount = 0;
    let studentGrowth: string | null = null;
    let studentsStatus: "OK" | "UNAVAILABLE" = "OK";
    if (studentsRes.status === "fulfilled") {
      const rows = studentsRes.value as any[];
      studentsCount = rows[0]?.count ?? 0;
      activeStudentsCount = rows[0]?.active_count ?? 0;
      const currentCount = rows[0]?.current_term_count ?? 0;
      const priorCount = rows[0]?.prior_term_count ?? 0;
      if (priorCount >= 10 && currentCount >= 0) {
        const rate = (((currentCount - priorCount) / priorCount) * 100).toFixed(1);
        studentGrowth = `${Number(rate) >= 0 ? "+" : ""}${rate}% from prior period`;
      }
    } else {
      studentsStatus = "UNAVAILABLE";
    }

    let staffCount = 0;
    if (staffRes.status === "fulfilled") {
      staffCount = (staffRes.value as any[])[0]?.count ?? 0;
    }

    let coursesCount = 0;
    if (coursesRes.status === "fulfilled") {
      coursesCount = (coursesRes.value as any[])[0]?.count ?? 0;
    }

    let departmentsCount = 0;
    const departmentsAvailable = deptRes.status === "fulfilled";
    if (departmentsAvailable) {
      departmentsCount = (deptRes.value as any[])[0]?.count ?? 0;
    }

    let pendingAdmissionsCount = 0;
    const admissionsAvailable = admRes.status === "fulfilled";
    if (admissionsAvailable) {
      pendingAdmissionsCount = (admRes.value as any[])[0]?.count ?? 0;
    }

    let totalFeesCollected = 0;
    if (feePayRes.status === "fulfilled" && (feePayRes.value as any[])[0]?.total > 0) {
      totalFeesCollected = (feePayRes.value as any[])[0].total;
    } else if (feeInvRes.status === "fulfilled") {
      totalFeesCollected = (feeInvRes.value as any[])[0]?.total_paid ?? 0;
    }

    let feeMetrics = {
      totalInvoiced: 0,
      totalCollected: totalFeesCollected,
      pendingDue: 0,
      overdue: 0,
      collectionRate: 0,
    };
    if (feeMetricsRes.status === "fulfilled") {
      const row = (feeMetricsRes.value as any[])[0];
      const invoiced = row?.total_invoiced ?? 0;
      const collected = totalFeesCollected > 0 ? totalFeesCollected : (row?.total_collected ?? 0);
      const pending = row?.pending_due ?? 0;
      const overdue = row?.overdue_due ?? 0;
      const rate = invoiced > 0 ? Math.min(100, Math.round((collected / invoiced) * 100)) : 0;
      feeMetrics = {
        totalInvoiced: invoiced,
        totalCollected: collected,
        pendingDue: pending,
        overdue,
        collectionRate: rate,
      };
    }

    let attendanceRate = "N/A";
    let attendanceRateNumber: number | null = null;
    if (attRes.status === "fulfilled") {
      const rows = attRes.value as any[];
      const countable = rows[0]?.countable ?? 0;
      const attended = rows[0]?.attended_credits ?? 0;
      if (countable > 0) {
        attendanceRateNumber = Math.round((attended / countable) * 1000) / 10;
        attendanceRate = `${attendanceRateNumber}%`;
      }
    }

    let pendingApprovalsCount = 0;
    if (appRes.status === "fulfilled") {
      pendingApprovalsCount = (appRes.value as any[])[0]?.count ?? 0;
    }

    let eventsCount = 0;
    if (evRes.status === "fulfilled") {
      eventsCount = (evRes.value as any[])[0]?.count ?? 0;
    }

    let activeAcademicYear: any = null;
    if (ayRes.status === "fulfilled") {
      const rows = ayRes.value as any[];
      if (rows && rows.length > 0) {
        activeAcademicYear = rows[0];
      }
    }

    // 10. Live Audit Logs for Recent Activity (resolved concurrently above)
    let recentActivities: any[] = [];
    if (auditRes.status === "fulfilled" && Array.isArray(auditRes.value)) {
      recentActivities = (auditRes.value as any[]).map((a: any) => ({
        id: a.id,
        action: a.action,
        tableName: a.tableName || a.entity || "general",
        recordId: a.recordId || a.entityId || a.id,
        userName: a.user?.fullName || a.user?.name || a.user?.email || "System",
        userRole: a.user?.role || "ADMIN",
        timestamp: typeof a.createdAt === "string" ? a.createdAt : a.createdAt?.toISOString?.() || new Date().toISOString(),
      }));
    }

    // 11. Authoritative 14-Day Free Trial & Subscription Status (concurrent above)
    const subscriptionStatus = subRes.status === "fulfilled" ? subRes.value : null;
    const executiveAnalytics = execRes.status === "fulfilled" ? execRes.value : null;

    let hostelOccupiedBeds = 0;
    if (hostelRes.status === "fulfilled") {
      hostelOccupiedBeds = (hostelRes.value as any[])[0]?.count ?? 0;
    }

    let transportAllocatedStudents = 0;
    if (transportRes.status === "fulfilled") {
      transportAllocatedStudents = (transportRes.value as any[])[0]?.count ?? 0;
    }

    let departmentEnrollment: Array<{ name: string; code: string | null; count: number; capacity: number; percentage: number }> = [];
    if (deptEnrollmentRes.status === "fulfilled") {
      departmentEnrollment = (deptEnrollmentRes.value as any[]).map((d: any) => ({
        name: d.name,
        code: d.code,
        count: d.count || 0,
        capacity: 0,
        percentage: 0,
      }));
    }

    let admBreakdown = { total: 0, submitted: 0, approved: 0, enrolled: 0 };
    if (admBreakdownRes.status === "fulfilled") {
      const r = (admBreakdownRes.value as any[])[0];
      admBreakdown = {
        total: r?.total ?? 0,
        submitted: r?.submitted ?? 0,
        approved: r?.approved ?? 0,
        enrolled: r?.enrolled ?? 0,
      };
    }

    return {
      connected: true,
      stats: {
        totalStudents: studentsCount,
        activeStudents: activeStudentsCount,
        studentGrowth,
        totalFaculty: staffCount,
        totalDepartments: departmentsCount,
        totalCourses: coursesCount,
        pendingAdmissions: pendingAdmissionsCount,
        pendingApprovals: pendingApprovalsCount,
        totalFeesCollected,
        activeEvents: eventsCount,
        attendanceRate,
        attendanceRateNumber,
        feeMetrics,
      },
      departmentMetrics: {
        admissions: admBreakdown,
        finance: feeMetrics,
        hostel: { occupiedBeds: hostelOccupiedBeds },
        transport: { allocatedStudents: transportAllocatedStudents },
      },
      departmentEnrollment,
      schemaStatus: {
        students: studentsStatus,
        departments: departmentsAvailable ? "OK" : "PENDING_MIGRATION",
        admissions: admissionsAvailable ? "OK" : "PENDING_MIGRATION",
        auditLogs: "OK",
      },
      activeAcademicYear: activeAcademicYear || null,
      recentActivities,
      subscription: subscriptionStatus,
      executiveAnalytics,
    };
  } catch (err: any) {
    console.warn("Database query failed (falling back to cached metrics):", err.message);
    return {
      connected: false,
      error: err.message,
    };
  }
}

// ----------------------------------------------------------------------------
// 1. ADMISSIONS & APPLICATIONS
// ----------------------------------------------------------------------------
export async function getAdmissions(institutionId: string, status?: string) {
  try {
    const hasDepartmentColumn = await hasAdmissionApplicationDepartmentColumn();
    const apps = hasDepartmentColumn
      ? await db.admissionApplication.findMany({
          where: {
            institutionId,
            ...(status ? { status: status as any } : {}),
          },
          include: {
            course: true,
            academicYear: true,
            department: true,
          },
          orderBy: { createdAt: "desc" },
        })
      : await db.admissionApplication.findMany({
          where: {
            institutionId,
            ...(status ? { status: status as any } : {}),
          },
          select: LEGACY_ADMISSION_APPLICATION_SELECT,
          orderBy: { createdAt: "desc" },
        });

    if (apps && apps.length > 0) {
      try {
        const [rawRows, storedDocsMap, storedProfilesMap] = await Promise.all([
          db
            .$queryRaw<any[]>`
              SELECT
                a.id,
                a."documentStatus",
                to_jsonb(a)->>'remarks' AS remarks,
                to_jsonb(a)->>'guardianOccupation' AS "guardianOccupation"
              FROM public.admission_applications AS a
              WHERE a."institutionId" = ${institutionId}
            `
            .catch(() => []),
          getStoredAdmissionDocumentsMap(institutionId).catch(() => new Map()),
          getStoredAdmissionProfilesMap(institutionId).catch(() => new Map()),
        ]);

        const extrasMap = new Map<string, any>();
        for (const row of rawRows || []) {
          extrasMap.set(row.id, row);
        }

        const convertedIds = apps
          .map((a) => a.convertedStudentId)
          .filter((id): id is string => Boolean(id));
        const studentMap = new Map<string, { id: string; rollNumber: string; status: string; hasActiveEnrollment: boolean }>();
        if (convertedIds.length > 0) {
          const studentRows = await db.student
            .findMany({
              where: {
                institutionId,
                id: { in: convertedIds },
              },
              select: {
                id: true,
                rollNumber: true,
                status: true,
                enrollments: {
                  where: { institutionId, status: "ACTIVE" },
                  select: { id: true },
                  take: 1,
                },
              },
            })
            .catch(() => []);
          for (const sr of studentRows || []) {
            studentMap.set(sr.id, {
              id: sr.id,
              rollNumber: sr.rollNumber || "",
              status: String(sr.status || "ACTIVE"),
              hasActiveEnrollment: Array.isArray(sr.enrollments) && sr.enrollments.length > 0,
            });
          }
        }

        return apps.map((app) => {
          const extra = extrasMap.get(app.id);
          const profile = storedProfilesMap.get(app.id);
          const storedDocs = storedDocsMap.get(app.id);
          let resolvedStoredDocs = storedDocs || null;
          if (!resolvedStoredDocs) {
            resolvedStoredDocs = normalizeStoredDocumentList(null);
          }

          const clientDocs = toClientAdmissionDocumentList(resolvedStoredDocs, app.id);
          const computedStatus = storedDocs
            ? computeApplicationDocumentStatus(resolvedStoredDocs)
            : extra?.documentStatus || app.documentStatus || computeApplicationDocumentStatus(resolvedStoredDocs);

          return {
            ...app,
            divisionId:
              profile?.divisionId ??
              (app as any).course?.divisionId ??
              (app as any).department?.divisionId ??
              null,
            divisionType: profile?.divisionType ?? null,
            appliedClassId: profile?.appliedClassId ?? null,
            classAppliedFor: profile?.classAppliedFor ?? null,
            stream: profile?.stream ?? null,
            montessoriLevel: profile?.montessoriLevel ?? null,
            ageGroup: profile?.ageGroup ?? null,
            previousSchoolOrCollege: profile?.previousSchoolOrCollege ?? null,
            previousClassCompleted: profile?.previousClassCompleted ?? null,
            previousBoardOrUniversity: profile?.previousBoardOrUniversity ?? null,
            previousScorePercentage: profile?.previousScorePercentage ?? null,
            passingYear: profile?.passingYear ?? null,
            qualificationDetails: profile?.qualificationDetails ?? null,
            documents: clientDocs,
            documentsJson: JSON.stringify(clientDocs),
            documentStatus: computedStatus,
            remarks: extra?.remarks || (app as any).remarks || null,
            guardianOccupation: extra?.guardianOccupation || null,
            convertedStudent: app.convertedStudentId ? studentMap.get(app.convertedStudentId) || null : null,
          };
        });
      } catch {
        return apps;
      }
    }
    return apps;
  } catch (err: any) {
    console.error("getAdmissions error:", err.message);
    throw new Error(`Failed to load admissions from database: ${err.message}`);
  }
}

function admissionInputError(message: string) {
  const error = new Error(message);
  (error as any).statusCode = 400;
  return error;
}

async function validateAdmissionReferenceScope(
  institutionId: string,
  references: { courseId?: string; academicYearId?: string; departmentId?: string | null },
) {
  if (references.courseId) {
    const course = await db.course.findFirst({
      where: { id: references.courseId, institutionId },
      select: { id: true },
    });
    if (!course) throw admissionInputError("Course does not belong to this institution.");
  }
  if (references.academicYearId) {
    const academicYear = await db.academicYear.findFirst({
      where: { id: references.academicYearId, institutionId },
      select: { id: true },
    });
    if (!academicYear) throw admissionInputError("Academic year does not belong to this institution.");
  }
  if (references.departmentId) {
    const department = await db.department.findFirst({
      where: { id: references.departmentId, institutionId },
      select: { id: true, status: true },
    });
    if (!department) throw admissionInputError("Department does not belong to this institution.");
    if (department.status !== "ACTIVE") {
      throw admissionInputError("Department is inactive and cannot be assigned to an admission.");
    }
  }
}

export async function createAdmissionApplication(
  institutionId: string,
  data: {
    applicantName?: string;
    applicantFirstName?: string;
    applicantLastName?: string;
    email: string;
    phone: string;
    courseId?: string;
    academicYearId: string;
    departmentId?: string | null;
    divisionId?: string | null;
    divisionType?: "MONTESSORI" | "SCHOOL" | "HIGHER_SECONDARY" | "COLLEGE" | null;
    headerDivisionId?: string | null;
    headerDivisionType?: string | null;
    appliedClassId?: string | null;
    classAppliedFor?: string | null;
    stream?: string | null;
    montessoriLevel?: string | null;
    ageGroup?: string | null;
    previousSchoolOrCollege?: string | null;
    previousClassCompleted?: string | null;
    previousBoardOrUniversity?: string | null;
    previousScorePercentage?: number | string | null;
    passingYear?: number | string | null;
    qualificationDetails?: string | null;
    requireDivisionProgramOrClass?: boolean;
    gender?: any;
    dob?: Date | string;
    addressLine?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    guardianName?: string;
    guardianRelation?: string;
    guardianRelationship?: string;
    guardianPhone?: string;
    guardianEmail?: string;
    guardianOccupation?: string;
    documents?: any[];
  }
) {
  const divisionScope = await resolveAndValidateApplicationDivisionScope({
    institutionId,
    headerDivisionId: data.headerDivisionId,
    headerDivisionType: data.headerDivisionType,
    bodyDivisionId: data.divisionId,
    bodyDivisionType: data.divisionType,
    courseId: data.courseId,
    departmentId: data.departmentId,
    appliedClassId: data.appliedClassId,
    classAppliedFor: data.classAppliedFor,
    stream: data.stream,
    montessoriLevel: data.montessoriLevel,
    requireDivisionProgramOrClass: Boolean(data.requireDivisionProgramOrClass),
  });

  const resolvedCourseId = divisionScope.courseId || data.courseId || "";
  await validateAdmissionReferenceScope(institutionId, {
    courseId: resolvedCourseId,
    academicYearId: data.academicYearId,
    departmentId: divisionScope.divisionType === "COLLEGE" ? data.departmentId : null,
  });

  const hasDepartmentColumn = await hasAdmissionApplicationDepartmentColumn();
  if (divisionScope.divisionType === "COLLEGE" && data.departmentId && !hasDepartmentColumn) {
    throw new AdmissionDepartmentMigrationPendingError();
  }

  const count = await db.admissionApplication.count({ where: { institutionId } });
  const appNumber = `APP-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`;

  const fullName =
    data.applicantName ||
    `${data.applicantFirstName || ""} ${data.applicantLastName || ""}`.trim() ||
    "Applicant";
  const parts = fullName.trim().split(" ");
  const firstName = data.applicantFirstName || parts[0] || "Applicant";
  const lastName = data.applicantLastName || parts.slice(1).join(" ") || "Student";
  const dobVal = data.dob ? new Date(data.dob) : new Date("2005-01-01");
  const rawGender = data.gender ? String(data.gender).toUpperCase() : "MALE";
  const genderVal = rawGender === "FEMALE" ? "FEMALE" : rawGender === "OTHER" ? "OTHER" : "MALE";

  const createData = {
    institutionId,
    applicationNumber: appNumber,
    firstName,
    lastName,
    fullName,
    email: data.email.toLowerCase().trim(),
    phone: data.phone.trim(),
    courseId: resolvedCourseId,
    ...(hasDepartmentColumn
      ? { departmentId: divisionScope.divisionType === "COLLEGE" ? data.departmentId || null : null }
      : {}),
    academicYearId: data.academicYearId,
    dob: dobVal,
    gender: genderVal as any,
    addressLine: data.addressLine || null,
    city: data.city || null,
    state: data.state || null,
    postalCode: data.postalCode || null,
    guardianName: data.guardianName || null,
    guardianRelationship: data.guardianRelationship || data.guardianRelation || null,
    guardianPhone: data.guardianPhone || null,
    guardianEmail: data.guardianEmail || null,
    status: "SUBMITTED",
    documentStatus: "PENDING",
  };

  const created = hasDepartmentColumn
    ? await db.admissionApplication.create({
        data: createData,
        include: {
          course: true,
          academicYear: true,
          department: true,
        },
      })
    : await db.admissionApplication.create({
        data: createData,
        select: LEGACY_ADMISSION_APPLICATION_SELECT,
      });

  const syncedDocs = await syncApplicationChecklistFromSubmission(
    institutionId,
    created.id,
    data.documents,
    { preserveExistingVerification: false }
  );

  if (data.guardianOccupation) {
    const occ = data.guardianOccupation.trim() || null;
    try {
      await db.$executeRaw`
        UPDATE admission_applications SET "guardianOccupation" = ${occ} WHERE id = ${created.id}
      `;
    } catch {}
  }

  const parsedScore =
    data.previousScorePercentage !== undefined &&
    data.previousScorePercentage !== null &&
    String(data.previousScorePercentage).trim() !== "" &&
    Number.isFinite(Number(data.previousScorePercentage))
      ? Number(data.previousScorePercentage)
      : null;
  const parsedPassingYear =
    data.passingYear !== undefined &&
    data.passingYear !== null &&
    String(data.passingYear).trim() !== "" &&
    Number.isFinite(Number(data.passingYear))
      ? Number(data.passingYear)
      : null;

  const savedProfile = await saveAdmissionApplicationProfile(institutionId, created.id, {
    divisionId: divisionScope.divisionId,
    divisionType: divisionScope.divisionType,
    appliedClassId: divisionScope.appliedClassId,
    classAppliedFor: divisionScope.classAppliedFor,
    stream: divisionScope.stream,
    montessoriLevel: divisionScope.montessoriLevel,
    ageGroup: divisionScope.divisionType === "MONTESSORI" ? data.ageGroup || null : null,
    previousSchoolOrCollege: data.previousSchoolOrCollege || null,
    previousClassCompleted:
      divisionScope.divisionType === "SCHOOL" ? data.previousClassCompleted || null : null,
    previousBoardOrUniversity: data.previousBoardOrUniversity || null,
    previousScorePercentage:
      divisionScope.divisionType !== "MONTESSORI" ? parsedScore : null,
    passingYear: divisionScope.divisionType !== "MONTESSORI" ? parsedPassingYear : null,
    qualificationDetails: data.qualificationDetails || null,
  });

  return {
    ...created,
    ...savedProfile,
    documentStatus: syncedDocs.documentStatus,
    documents: syncedDocs.documents,
    guardianOccupation: data.guardianOccupation || null,
  };
}

export async function updateAdmissionStatus(
  institutionId: string,
  applicationId: string,
  status:
    | "SUBMITTED"
    | "UNDER_REVIEW"
    | "ASSESSMENT_INTERVIEW"
    | "APPROVED"
    | "WAITLISTED"
    | "REJECTED"
    | "ENROLLED"
    | "CANCELLED",
  remarks?: string,
  actorUserId?: string
) {
  const existing = await db.admissionApplication.findFirst({
    where: { id: applicationId, institutionId },
    select: { id: true, status: true, email: true, applicationNumber: true },
  });
  if (!existing) {
    throw new Error("Admission application not found or access denied.");
  }

  const result = await db.admissionApplication.updateMany({
    where: { id: applicationId, institutionId },
    data: {
      status,
    },
  });
  if (result.count === 0) {
    throw new Error("Admission application not found or access denied.");
  }

  try {
    await db.$executeRaw`
      UPDATE admission_applications SET "reviewedByUserId" = ${actorUserId || null}, "reviewedAt" = NOW() WHERE id = ${applicationId} AND "institutionId" = ${institutionId}
    `;
  } catch {}

  if (remarks !== undefined) {
    try {
      await db.$executeRaw`
        UPDATE admission_applications SET remarks = ${remarks} WHERE id = ${applicationId} AND "institutionId" = ${institutionId}
      `;
    } catch {}
  }

  await recordAuditLog(db, {
    institutionId,
    userId: actorUserId || "admin",
    action: "ADMISSION_STATUS_UPDATED",
    entityType: "ADMISSION_APPLICATION",
    entityId: applicationId,
    oldValuesJson: JSON.stringify({ status: existing.status }),
    newValuesJson: JSON.stringify({ status, remarks: remarks || null }),
  });

  // Notify the applicant only on a real transition to APPROVED/REJECTED.
  if ((status === "APPROVED" || status === "REJECTED") && existing.status !== status && existing.email) {
    await notifyAdmissionApplicant({
      institutionId,
      email: existing.email,
      status,
      applicationNumber: existing.applicationNumber,
    });
  }

  const hasDepartmentColumn = await hasAdmissionApplicationDepartmentColumn();
  return hasDepartmentColumn
    ? await db.admissionApplication.findFirst({
        where: { id: applicationId, institutionId },
        include: {
          course: true,
          academicYear: true,
          department: true,
        },
      })
    : await db.admissionApplication.findFirst({
        where: { id: applicationId, institutionId },
        select: LEGACY_ADMISSION_APPLICATION_SELECT,
      });
}

export async function bulkApproveAdmissions(
  institutionId: string,
  actorUserId: string | undefined,
  ids: string[]
) {
  const results: { id: string; success: boolean; message: string }[] = [];
  for (const id of ids) {
    try {
      const app = await db.admissionApplication.findFirst({
        where: { id, institutionId },
        select: { id: true, status: true, convertedStudentId: true },
      });
      if (!app) {
        results.push({ id, success: false, message: "Application not found in this institution." });
        continue;
      }
      if (app.convertedStudentId || app.status === "ENROLLED") {
        results.push({ id, success: false, message: "Application is already enrolled." });
        continue;
      }
      if (app.status === "APPROVED") {
        results.push({ id, success: true, message: "Application is already approved." });
        continue;
      }
      if (app.status === "REJECTED" || app.status === "CANCELLED") {
        results.push({ id, success: false, message: "Rejected or cancelled applications cannot be approved." });
        continue;
      }
      await updateAdmissionStatus(institutionId, id, "APPROVED", undefined, actorUserId);
      results.push({ id, success: true, message: "Approved." });
    } catch (err: any) {
      results.push({ id, success: false, message: err?.message || "Approval failed." });
    }
  }
  const approved = results.filter((r) => r.success).length;
  return { total: ids.length, approved, failed: ids.length - approved, results };
}

export async function getAdmissionMeta(institutionId: string) {
  const [institution, courses, academicYears, dbDepartments, classes, sections] = await Promise.all([
    typeof db.institution?.findUnique === "function"
      ? db.institution.findUnique({
          where: { id: institutionId },
          select: { type: true },
        })
      : Promise.resolve(null),
    db.course.findMany({
      where: { institutionId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, code: true, degreeType: true, department: true, departmentId: true, divisionId: true },
    }),
    db.academicYear.findMany({
      where: { institutionId },
      orderBy: { startDate: "desc" },
      select: { id: true, name: true, startDate: true, endDate: true, isCurrent: true },
    }),
    db.department.findMany({
      where: { institutionId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, code: true, divisionId: true, status: true },
    }),
    typeof db.class?.findMany === "function"
      ? db.class.findMany({
          where: { institutionId },
          orderBy: { name: "asc" },
          select: { id: true, name: true, code: true, courseId: true, divisionId: true, gradeLevel: true, stream: true, academicYearId: true },
        })
      : Promise.resolve([]),
    typeof db.section?.findMany === "function"
      ? db.section.findMany({
          where: { institutionId, status: "ACTIVE" },
          orderBy: { name: "asc" },
          select: { id: true, name: true, batchName: true, roomNumber: true, classId: true, maxCapacity: true },
        })
      : Promise.resolve([]),
  ]);

  const departmentsEnabled =
    !institution || isFeatureEnabled(normalizeInstitutionType(institution.type), "departments");

  // ARCHIVED is not present in every deployed DepartmentStatus enum yet.
  // Filter after reading so PostgreSQL never receives an unavailable enum label.
  const deptList = excludeArchivedAdmissionDepartments(dbDepartments as Array<{ status: string } & Record<string, any>>)
    .map(({ id, name, code, divisionId }) => ({ id, name, code, divisionId }));
  const assignableDepartments = departmentsEnabled
    ? (dbDepartments as Array<{ id: string; name: string; code: string; divisionId: string | null; status: string }>)
        .filter((department) => department.status === "ACTIVE")
        .map(({ id, name, code, divisionId }) => ({ id, name, code, divisionId }))
    : [];
  const seenNames = new Set(deptList.map((d) => d.name.trim().toLowerCase()));
  for (const c of courses) {
    const legacyDept = c.department?.trim();
    if (legacyDept && !seenNames.has(legacyDept.toLowerCase())) {
      seenNames.add(legacyDept.toLowerCase());
      deptList.push({ id: legacyDept, name: legacyDept, code: legacyDept, divisionId: c.divisionId ?? null });
    }
  }

  return {
    courses,
    academicYears,
    departments: deptList,
    assignableDepartments,
    classes,
    sections,
  };
}

export async function getAdmissionSeatAvailability(institutionId: string) {
  const sections = await db.section.findMany({
    where: { institutionId, status: "ACTIVE" },
    include: {
      class: {
        select: {
          id: true,
          name: true,
          code: true,
          gradeLevel: true,
          courseId: true,
          divisionId: true,
          academicYearId: true,
        },
      },
    },
    orderBy: [{ class: { name: "asc" } }, { name: "asc" }],
  });

  if (sections.length === 0) return [];

  const activeStudents = await db.student.findMany({
    where: { institutionId, status: "ACTIVE" },
    select: { currentSectionId: true, currentClassId: true, currentSection: true },
  });

  const countBySectionId = new Map<string, number>();
  for (const stu of activeStudents) {
    if (stu.currentSectionId) {
      countBySectionId.set(
        stu.currentSectionId,
        (countBySectionId.get(stu.currentSectionId) || 0) + 1
      );
    }
  }

  return sections.map((sec) => {
    const enrolledCount = countBySectionId.get(sec.id) || 0;
    const capacity = sec.maxCapacity || 60;
    const availableSeats = Math.max(0, capacity - enrolledCount);
    return {
      sectionId: sec.id,
      sectionName: sec.name,
      classId: sec.classId,
      className: sec.class?.name || "Class",
      classCode: sec.class?.code || "",
      gradeLevel: sec.class?.gradeLevel || null,
      courseId: sec.class?.courseId || null,
      divisionId: sec.class?.divisionId || null,
      academicYearId: sec.class?.academicYearId || null,
      capacity,
      enrolledCount,
      availableSeats,
      isFull: availableSeats <= 0,
    };
  });
}

export async function updateAdmissionAssessment(
  institutionId: string,
  applicationId: string,
  data: {
    assessmentDate?: string;
    assessmentScore?: number | null;
    assessmentStatus?: "PENDING" | "SCHEDULED" | "PASSED" | "FAILED" | "WAIVED";
    assessmentRemarks?: string;
    interviewerName?: string;
    preferredSectionId?: string | null;
    moveToStage?: boolean;
  },
  actorUserId?: string
) {
  const existing = await db.admissionApplication.findFirst({
    where: { id: applicationId, institutionId },
    select: { id: true },
  });
  if (!existing) {
    throw new Error("Admission application not found or access denied.");
  }

  const parsedDate = data.assessmentDate ? new Date(data.assessmentDate) : undefined;
  if (parsedDate && Number.isNaN(parsedDate.getTime())) {
    const err: any = new Error("Invalid assessment date.");
    err.statusCode = 400;
    throw err;
  }

  if (data.preferredSectionId) {
    const sec = await db.section.findFirst({
      where: { id: data.preferredSectionId, institutionId },
      select: { id: true },
    });
    if (!sec) {
      const err: any = new Error("Preferred section not found in this institution.");
      err.statusCode = 404;
      throw err;
    }
  }

  const updated = await db.admissionApplication.update({
    where: { id: applicationId },
    data: {
      ...(parsedDate !== undefined ? { assessmentDate: parsedDate } : {}),
      ...(data.assessmentScore !== undefined ? { assessmentScore: data.assessmentScore } : {}),
      ...(data.assessmentStatus !== undefined ? { assessmentStatus: data.assessmentStatus } : {}),
      ...(data.assessmentRemarks !== undefined ? { assessmentRemarks: data.assessmentRemarks } : {}),
      ...(data.interviewerName !== undefined ? { interviewerName: data.interviewerName } : {}),
      ...(data.preferredSectionId !== undefined ? { preferredSectionId: data.preferredSectionId } : {}),
      ...(data.moveToStage ? { status: "ASSESSMENT_INTERVIEW" } : {}),
    },
    select: {
      id: true,
      assessmentStatus: true,
      assessmentScore: true,
      interviewerName: true,
      preferredSectionId: true,
      status: true,
    },
  });

  await recordAuditLog(db, {
    institutionId,
    actorUserId: actorUserId || null,
    action: "ADMISSION_ASSESSMENT_UPDATED",
    entityType: "ADMISSION_APPLICATION",
    entityId: applicationId,
    newValuesJson: JSON.stringify({
      assessmentStatus: updated.assessmentStatus,
      assessmentScore: updated.assessmentScore,
      interviewerName: updated.interviewerName,
    }),
  });

  return updated;
}

export async function sendAdmissionCommunication(
  institutionId: string,
  applicationId: string,
  data: {
    type: AdmissionCommunicationType;
    customMessage?: string;
    missingDocuments?: string[];
  },
  actorUserId?: string
) {
  const application = await db.admissionApplication.findFirst({
    where: { id: applicationId, institutionId },
    select: {
      id: true,
      email: true,
      guardianEmail: true,
      fullName: true,
      applicationNumber: true,
      assessmentDate: true,
    },
  });
  if (!application) {
    throw new Error("Admission application not found or access denied.");
  }
  const recipientEmail = application.email || application.guardianEmail;
  if (!recipientEmail) {
    const err: any = new Error("No applicant or guardian email is available on this application.");
    err.statusCode = 400;
    throw err;
  }

  const delivery = await sendAdmissionLifecycleEmail({
    institutionId,
    email: recipientEmail,
    applicantName: application.fullName,
    applicationNumber: application.applicationNumber,
    type: data.type,
    customMessage: data.customMessage,
    missingDocuments: data.missingDocuments,
    interviewDate: application.assessmentDate
      ? application.assessmentDate.toISOString().slice(0, 10)
      : undefined,
  });

  await recordAuditLog(db, {
    institutionId,
    actorUserId: actorUserId || null,
    action: "ADMISSION_COMMUNICATION_SENT",
    entityType: "ADMISSION_APPLICATION",
    entityId: applicationId,
    newValuesJson: JSON.stringify({
      type: data.type,
      recipientEmail,
      sent: delivery.sent,
      reason: delivery.reason || null,
    }),
  });

  return {
    applicationId,
    recipientEmail,
    type: data.type,
    ...delivery,
  };
}

export async function getAdmissionFollowUps(
  institutionId: string,
  applicationId?: string,
  divisionId?: string
) {
  return listAdmissionFollowUps(institutionId, { applicationId, divisionId });
}

export async function createAdmissionFollowUp(
  institutionId: string,
  data: {
    applicationId: string;
    followUpDate: string;
    nextFollowUpDate?: string | null;
    channel?: string;
    notes: string;
    status?: "PENDING" | "COMPLETED" | "CANCELLED";
    actorUserId?: string;
    activeDivisionId?: string;
  }
) {
  return createAdmissionFollowUpWithNotification({
    institutionId,
    applicationId: data.applicationId,
    followUpDate: data.followUpDate,
    nextFollowUpDate: data.nextFollowUpDate,
    channel: data.channel,
    notes: data.notes,
    status: data.status,
    actorUserId: data.actorUserId,
    activeDivisionId: data.activeDivisionId,
  });
}

export async function updateAdmissionFollowUpStatus(
  institutionId: string,
  followUpId: string,
  status: "PENDING" | "COMPLETED" | "CANCELLED",
  actorUserId?: string,
  options?: {
    followUpDate?: string;
    nextFollowUpDate?: string | null;
    outcomeNotes?: string | null;
    notes?: string;
    channel?: string;
    activeDivisionId?: string;
  }
) {
  return updateAdmissionFollowUpWithNotification({
    institutionId,
    followUpId,
    status,
    followUpDate: options?.followUpDate,
    nextFollowUpDate: options?.nextFollowUpDate,
    outcomeNotes: options?.outcomeNotes,
    notes: options?.notes,
    channel: options?.channel,
    actorUserId,
    activeDivisionId: options?.activeDivisionId,
  });
}

export async function verifyAdmissionDocuments(
  institutionId: string,
  applicationId: string,
  documents: any[],
  remarks?: string,
  actorUserId?: string,
  actorUserName?: string
) {
  return verifyAdmissionDocumentsBatch({
    institutionId,
    applicationId,
    documents,
    remarks,
    actorUserId,
    actorUserName,
  });
}

export async function convertAdmissionApplicationToStudent(
  institutionId: string,
  applicationId: string,
  options?: { classId?: string; sectionId?: string; rollNumber?: string; actorUserId?: string }
) {
  let isSchool: boolean;
  if (typeof (db as any)?.institution?.findUnique === "function") {
    const inst = await (db as any).institution
      .findUnique({ where: { id: institutionId }, select: { type: true } })
      .catch(() => null);
    isSchool =
      inst?.type !== undefined && inst?.type !== null
        ? isSchoolInstitution(inst.type)
        : await isSchoolInstitutionId(institutionId);
  } else {
    isSchool = await isSchoolInstitutionId(institutionId);
  }
  return await db.$transaction(async (tx) => {
    await lockAdmissionForUpdate(tx, applicationId, institutionId);
    await acquireInstitutionAdvisoryLock(tx, institutionId, "student_number");

    const hasDepartmentColumn = await hasAdmissionApplicationDepartmentColumn(tx);
    const application = await tx.admissionApplication.findFirst({
      where: { id: applicationId, institutionId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        fullName: true,
        email: true,
        phone: true,
        dob: true,
        gender: true,
        addressLine: true,
        city: true,
        state: true,
        postalCode: true,
        applicationNumber: true,
        courseId: true,
        academicYearId: true,
        preferredSectionId: true,
        convertedStudentId: true,
        status: true,
        ...(hasDepartmentColumn ? { departmentId: true } : {}),
      },
    });

    if (!application) {
      throw new Error("Admission application not found or access denied.");
    }

    if (application.convertedStudentId) {
      return {
        success: false,
        alreadyConverted: true,
        studentId: application.convertedStudentId,
        message: `Applicant is already enrolled as Student (ID: ${application.convertedStudentId}).`,
      };
    }

    if (application.status === "REJECTED" || application.status === "CANCELLED") {
      throw new Error(`Cannot convert a ${application.status.toLowerCase()} admission application.`);
    }

    await assertStudentRegistrationCapacity(tx, institutionId);

    // Resolve Class & Section; only School institutions enforce preferredSectionId & Section.maxCapacity seat availability
    let resolvedClassId: string | null =
      options?.classId && isUuid(options.classId) ? options.classId : null;
    let resolvedSectionId: string | null =
      options?.sectionId && isUuid(options.sectionId)
        ? options.sectionId
        : isSchool && application.preferredSectionId && isUuid(application.preferredSectionId)
          ? application.preferredSectionId
          : null;
    let resolvedSectionName =
      options?.sectionId && !isUuid(options.sectionId) ? options.sectionId : "A";
    let resolvedDivisionId: string | null = null;

    if (isSchool && resolvedSectionId) {
      const sectionRows = await tx.$queryRaw<
        Array<{ id: string; name: string; maxCapacity: number; classId: string }>
      >`
        SELECT id::text, name, "maxCapacity", "classId"::text
        FROM "Section"
        WHERE id::text = ${resolvedSectionId} AND "institutionId"::text = ${institutionId}
        FOR UPDATE
      `;
      const targetSection = sectionRows[0];
      if (!targetSection) {
        const err: any = new Error("Selected section was not found in this institution.");
        err.statusCode = 404;
        throw err;
      }
      const enrolledInSection = await tx.student.count({
        where: {
          institutionId,
          currentSectionId: targetSection.id,
          status: "ACTIVE",
        },
      });
      if (enrolledInSection >= (targetSection.maxCapacity || 60)) {
        const err: any = new Error(
          `Seat capacity reached for Section ${targetSection.name} (${enrolledInSection}/${targetSection.maxCapacity}). Select another section or waitlist the applicant.`
        );
        err.statusCode = 409;
        throw err;
      }
      resolvedSectionName = targetSection.name;
      resolvedClassId = resolvedClassId || targetSection.classId;
    }

    if (isSchool && resolvedClassId) {
      const cls = await tx.class.findFirst({
        where: { id: resolvedClassId, institutionId },
        select: { id: true, divisionId: true },
      });
      if (!cls) {
        const err: any = new Error("Selected class was not found in this institution.");
        err.statusCode = 404;
        throw err;
      }
      resolvedDivisionId = cls.divisionId || null;
    }

    // Collision-safe roll number & admission number generation (no User account or invite email created)
    let studentCount = 0;
    try {
      studentCount = await tx.student.count({ where: { institutionId } });
    } catch {
      const studentCountRows = await tx.$queryRaw<{ count: number }[]>`
        SELECT COUNT(*)::int as count FROM students WHERE "institutionId" = ${institutionId}
      `;
      studentCount = studentCountRows[0]?.count ?? 0;
    }
    let seq = studentCount + 1;
    const year = new Date().getFullYear();
    let rollNumber = options?.rollNumber?.trim() || `ROLL-${year}-${String(seq).padStart(4, "0")}`;

    // Ensure rollNumber does not collide within institution
    for (let attempt = 0; attempt < 25; attempt++) {
      let dup: { id: string } | null = null;
      try {
        dup = await tx.student.findFirst({
          where: { institutionId, rollNumber },
          select: { id: true },
        });
      } catch {
        const dupRows = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM students WHERE "institutionId" = ${institutionId} AND "rollNumber" = ${rollNumber} LIMIT 1
        `;
        dup = dupRows[0] || null;
      }
      if (!dup) break;
      if (options?.rollNumber?.trim() && attempt === 0) {
        throw new Error(`Roll number '${rollNumber}' is already assigned to another student.`);
      }
      seq++;
      rollNumber = `ROLL-${year}-${String(seq).padStart(4, "0")}`;
    }

    const admissionNumber = application.applicationNumber || `ADM-${year}-${String(seq).padStart(4, "0")}`;
    const studentId = crypto.randomUUID();

    // Validate UUIDs cleanly to prevent PostgreSQL 22P02 uuid syntax errors
    const resolvedCourseId: string | null = application.courseId && isUuid(application.courseId) ? application.courseId : null;
    const resolvedAcademicYearId: string | null = application.academicYearId && isUuid(application.academicYearId) ? application.academicYearId : null;
    const resolvedDepartmentId: string | null =
      (application as any).departmentId && isUuid((application as any).departmentId)
        ? (application as any).departmentId
        : null;

    // Insert into students with userId = NULL (strictly no User account or invitation email)
    await tx.$executeRaw`
      INSERT INTO students (
        "id", "institutionId", "userId", "firstName", "lastName", "fullName",
        "email", "rollNumber", "admissionNumber", "phone", "gender", "status",
        "dateOfBirth", "currentDivisionId", "currentDepartmentId", "currentCourseId", "currentAcademicYearId",
        "currentClassId", "currentSectionId",
        "addressLine", "city", "state", "postalCode", "batch",
        "currentSemester", "currentSection", "createdAt", "updatedAt"
      ) VALUES (
        ${studentId}, ${institutionId}, NULL, ${application.firstName}, ${application.lastName}, ${application.fullName},
        ${application.email.toLowerCase().trim()}, ${rollNumber}, ${admissionNumber}, ${application.phone || null}, ${application.gender || "OTHER"}, 'ACTIVE',
        ${application.dob || new Date("2005-01-01")}, ${resolvedDivisionId}::uuid, ${resolvedDepartmentId}::uuid, ${resolvedCourseId}, ${resolvedAcademicYearId},
        ${resolvedClassId}::uuid, ${resolvedSectionId}::uuid,
        ${application.addressLine || null}, ${application.city || null}, ${application.state || null}, ${application.postalCode || null}, ${String(year)},
        1, ${resolvedSectionName}, NOW(), NOW()
      )
    `;

    await tx.$executeRaw`
      INSERT INTO enrollments (
        "id", "institutionId", "studentId", "academicYearId", "divisionId", "courseId",
        "classId", "semester", "section", "status", "enrolledDate"
      ) VALUES (
        ${crypto.randomUUID()}, ${institutionId}, ${studentId}, ${resolvedAcademicYearId}, ${resolvedDivisionId}::uuid, ${resolvedCourseId},
        ${resolvedClassId}::uuid, 1, ${resolvedSectionName}, 'ACTIVE', NOW()
      )
    `;

    await tx.admissionApplication.update({
      where: { id: applicationId },
      data: {
        status: "ENROLLED",
        convertedStudentId: studentId,
      },
      select: { id: true },
    });

    const reviewColumns = await tx.$queryRaw<Array<{ attname: string }>>`
      SELECT a.attname
      FROM pg_attribute a
      WHERE a.attrelid = to_regclass('public.admission_applications')
        AND a.attname IN ('reviewedByUserId', 'reviewedAt')
        AND NOT a.attisdropped
    `;
    if (reviewColumns.length === 2) {
      await tx.$executeRaw`
        UPDATE admission_applications SET "reviewedByUserId" = ${options?.actorUserId || null}, "reviewedAt" = NOW() WHERE id = ${applicationId} AND "institutionId" = ${institutionId}
      `;
    }

    await recordAuditLog(tx, {
      institutionId,
      userId: options?.actorUserId || "admin",
      action: "ADMISSION_CONVERTED_TO_STUDENT",
      entityType: "ADMISSION_APPLICATION",
      entityId: applicationId,
      newValuesJson: JSON.stringify({
        studentId,
        rollNumber,
        admissionNumber,
        applicantEmail: application.email,
        userIdCreated: false,
      }),
    });

    return {
      success: true,
      studentId,
      rollNumber,
      admissionNumber,
      message: `Applicant successfully enrolled as Student (Roll: ${rollNumber}).`,
    };
  });
}

export async function updateAdmissionApplication(
  institutionId: string,
  applicationId: string,
  data: {
    applicantFirstName?: string;
    applicantLastName?: string;
    applicantFullName?: string;
    email?: string;
    phone?: string;
    dob?: Date | string;
    gender?: any;
    addressLine?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    guardianName?: string;
    guardianRelation?: string;
    guardianRelationship?: string;
    guardianPhone?: string;
    guardianEmail?: string;
    guardianOccupation?: string;
    courseId?: string;
    academicYearId?: string;
    departmentId?: string | null;
    divisionId?: string | null;
    divisionType?: "MONTESSORI" | "SCHOOL" | "HIGHER_SECONDARY" | "COLLEGE" | null;
    headerDivisionId?: string | null;
    headerDivisionType?: string | null;
    appliedClassId?: string | null;
    classAppliedFor?: string | null;
    stream?: string | null;
    montessoriLevel?: string | null;
    ageGroup?: string | null;
    previousSchoolOrCollege?: string | null;
    previousClassCompleted?: string | null;
    previousBoardOrUniversity?: string | null;
    previousScorePercentage?: number | string | null;
    passingYear?: number | string | null;
    qualificationDetails?: string | null;
    status?: string;
    documentStatus?: string;
    documents?: any[];
    remarks?: string;
  }
) {
  // 1. Verify existence and tenant ownership
  const hasDepartmentColumn = await hasAdmissionApplicationDepartmentColumn();
  if (data.departmentId && !hasDepartmentColumn) {
    throw new AdmissionDepartmentMigrationPendingError();
  }

  const existing = await db.admissionApplication.findFirst({
    where: { id: applicationId, institutionId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      fullName: true,
      dob: true,
      gender: true,
      courseId: true,
      status: true,
      convertedStudentId: true,
    },
  });
  if (!existing) {
    throw new Error("Admission application not found or access denied.");
  }
  if (
    existing.convertedStudentId &&
    data.status !== undefined &&
    data.status !== "ENROLLED" &&
    data.status !== "APPROVED" &&
    data.status !== existing.status
  ) {
    const conflictErr: any = new Error(
      "Cannot change status of an admission application already converted to a student."
    );
    conflictErr.statusCode = 409;
    throw conflictErr;
  }

  const existingProfile = await getStoredAdmissionProfile(institutionId, applicationId);
  const divisionScope = await resolveAndValidateApplicationDivisionScope({
    institutionId,
    headerDivisionId: data.headerDivisionId,
    headerDivisionType: data.headerDivisionType,
    bodyDivisionId:
      data.divisionId !== undefined ? data.divisionId : existingProfile?.divisionId,
    bodyDivisionType:
      data.divisionType !== undefined ? data.divisionType : existingProfile?.divisionType,
    courseId: data.courseId || existing.courseId,
    departmentId: data.departmentId,
    appliedClassId:
      data.appliedClassId !== undefined ? data.appliedClassId : existingProfile?.appliedClassId,
    classAppliedFor:
      data.classAppliedFor !== undefined ? data.classAppliedFor : existingProfile?.classAppliedFor,
    stream: data.stream !== undefined ? data.stream : existingProfile?.stream,
    montessoriLevel:
      data.montessoriLevel !== undefined
        ? data.montessoriLevel
        : existingProfile?.montessoriLevel,
    requireDivisionProgramOrClass: false,
  });

  await validateAdmissionReferenceScope(institutionId, {
    courseId: divisionScope.courseId || data.courseId,
    academicYearId: data.academicYearId,
    departmentId: divisionScope.divisionType === "COLLEGE" ? data.departmentId : null,
  });

  // 2. Validate email if provided
  let normalizedEmail: string | undefined = undefined;
  if (data.email !== undefined) {
    const trimmed = data.email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!trimmed || !emailRegex.test(trimmed)) {
      const err = new Error("A valid applicant email address is required (e.g. name@example.com).");
      (err as any).statusCode = 400;
      throw err;
    }
    normalizedEmail = trimmed;
  }

  // 3. Compute name fields if partial names provided
  const firstName = data.applicantFirstName?.trim() || existing.firstName;
  const lastName = data.applicantLastName?.trim() || existing.lastName;
  const fullName =
    data.applicantFullName?.trim() ||
    (data.applicantFirstName || data.applicantLastName
      ? `${firstName} ${lastName}`.trim()
      : existing.fullName);

  let dobVal: Date | undefined = undefined;
  if (data.dob !== undefined) {
    const parsed = new Date(data.dob);
    dobVal = isNaN(parsed.getTime()) ? existing.dob : parsed;
  }

  let genderVal: string | undefined = undefined;
  if (data.gender !== undefined) {
    const raw = String(data.gender).toUpperCase();
    genderVal = ["MALE", "FEMALE", "OTHER"].includes(raw) ? raw : existing.gender;
  }

  // 4. Update the admission application
  const updateData = {
    ...(normalizedEmail ? { email: normalizedEmail } : {}),
    ...(data.phone !== undefined ? { phone: data.phone.trim() } : {}),
    ...(data.applicantFirstName !== undefined ? { firstName } : {}),
    ...(data.applicantLastName !== undefined ? { lastName } : {}),
    fullName,
    ...(dobVal ? { dob: dobVal } : {}),
    ...(genderVal ? { gender: genderVal as any } : {}),
    ...(data.addressLine !== undefined ? { addressLine: data.addressLine.trim() || null } : {}),
    ...(data.city !== undefined ? { city: data.city.trim() || null } : {}),
    ...(data.state !== undefined ? { state: data.state.trim() || null } : {}),
    ...(data.postalCode !== undefined ? { postalCode: data.postalCode.trim() || null } : {}),
    ...(data.guardianName !== undefined ? { guardianName: data.guardianName.trim() || null } : {}),
    ...(data.guardianRelationship !== undefined || data.guardianRelation !== undefined
      ? { guardianRelationship: (data.guardianRelationship || data.guardianRelation)?.trim() || null }
      : {}),
    ...(data.guardianPhone !== undefined ? { guardianPhone: data.guardianPhone.trim() || null } : {}),
    ...(data.guardianEmail !== undefined ? { guardianEmail: data.guardianEmail.trim().toLowerCase() || null } : {}),
    ...(divisionScope.courseId ? { courseId: divisionScope.courseId } : data.courseId ? { courseId: data.courseId } : {}),
    ...(hasDepartmentColumn && (data.departmentId !== undefined || divisionScope.divisionType !== "COLLEGE")
      ? { departmentId: divisionScope.divisionType === "COLLEGE" ? data.departmentId || null : null }
      : {}),
    ...(data.academicYearId ? { academicYearId: data.academicYearId } : {}),
    ...(data.status ? { status: data.status as any } : {}),
    ...(data.documentStatus ? { documentStatus: data.documentStatus as any } : {}),
  };

  const updated = hasDepartmentColumn
    ? await db.admissionApplication.update({
        where: { id: applicationId },
        data: updateData,
        include: {
          course: true,
          academicYear: true,
          department: true,
        },
      })
    : await db.admissionApplication.update({
        where: { id: applicationId },
        data: updateData,
        select: LEGACY_ADMISSION_APPLICATION_SELECT,
      });

  // 5. Update durable documents checklist + optional raw SQL remarks or guardian occupation if provided
  let updatedDocs = data.documents;
  let computedDocStatus = data.documentStatus;
  try {
    if (data.documents !== undefined) {
      const synced = await syncApplicationChecklistFromSubmission(
        institutionId,
        applicationId,
        data.documents,
        { preserveExistingVerification: true }
      );
      updatedDocs = synced.documents;
      computedDocStatus = synced.documentStatus;
    }
    if (data.remarks !== undefined) {
      try {
        await db.$executeRaw`
          UPDATE admission_applications SET remarks = ${data.remarks} WHERE id = ${applicationId} AND "institutionId" = ${institutionId}
        `;
      } catch {}
    }
    if (data.guardianOccupation !== undefined) {
      const occ = data.guardianOccupation.trim() || null;
      try {
        await db.$executeRaw`
          UPDATE admission_applications SET "guardianOccupation" = ${occ} WHERE id = ${applicationId} AND "institutionId" = ${institutionId}
        `;
      } catch {}
    }
  } catch (err: any) {
    console.warn("Document/extras update in updateAdmissionApplication failed:", err.message);
  }

  const mergedScore =
    data.previousScorePercentage !== undefined
      ? data.previousScorePercentage !== null &&
        String(data.previousScorePercentage).trim() !== "" &&
        Number.isFinite(Number(data.previousScorePercentage))
        ? Number(data.previousScorePercentage)
        : null
      : existingProfile?.previousScorePercentage ?? null;
  const mergedPassingYear =
    data.passingYear !== undefined
      ? data.passingYear !== null &&
        String(data.passingYear).trim() !== "" &&
        Number.isFinite(Number(data.passingYear))
        ? Number(data.passingYear)
        : null
      : existingProfile?.passingYear ?? null;

  const savedProfile = await saveAdmissionApplicationProfile(institutionId, applicationId, {
    divisionId: divisionScope.divisionId,
    divisionType: divisionScope.divisionType,
    appliedClassId: divisionScope.appliedClassId,
    classAppliedFor: divisionScope.classAppliedFor,
    stream: divisionScope.stream,
    montessoriLevel: divisionScope.montessoriLevel,
    ageGroup:
      divisionScope.divisionType === "MONTESSORI"
        ? data.ageGroup !== undefined
          ? data.ageGroup
          : existingProfile?.ageGroup ?? null
        : null,
    previousSchoolOrCollege:
      data.previousSchoolOrCollege !== undefined
        ? data.previousSchoolOrCollege
        : existingProfile?.previousSchoolOrCollege ?? null,
    previousClassCompleted:
      divisionScope.divisionType === "SCHOOL"
        ? data.previousClassCompleted !== undefined
          ? data.previousClassCompleted
          : existingProfile?.previousClassCompleted ?? null
        : null,
    previousBoardOrUniversity:
      data.previousBoardOrUniversity !== undefined
        ? data.previousBoardOrUniversity
        : existingProfile?.previousBoardOrUniversity ?? null,
    previousScorePercentage:
      divisionScope.divisionType !== "MONTESSORI" ? mergedScore : null,
    passingYear:
      divisionScope.divisionType !== "MONTESSORI" ? mergedPassingYear : null,
    qualificationDetails:
      data.qualificationDetails !== undefined
        ? data.qualificationDetails
        : existingProfile?.qualificationDetails ?? null,
  });

  return {
    ...updated,
    ...savedProfile,
    documentStatus: computedDocStatus || updated.documentStatus,
    documents: updatedDocs !== undefined ? updatedDocs : (updated as any).documents,
    remarks: data.remarks !== undefined ? data.remarks : (updated as any).remarks,
    guardianOccupation: data.guardianOccupation !== undefined ? data.guardianOccupation : (updated as any).guardianOccupation,
  };
}

// ----------------------------------------------------------------------------
// 2. STUDENTS & ENROLLMENT
// ----------------------------------------------------------------------------
function buildStudentListWhere(
  institutionId: string,
  options?: { search?: string; status?: string; includeArchived?: boolean }
) {
  const normalizedStatus = options?.status?.trim().toUpperCase();
  const statusFilter =
    normalizedStatus && normalizedStatus !== "ALL"
      ? { status: normalizedStatus }
      : options?.includeArchived || normalizedStatus === "ALL"
        ? {}
        : { status: "ACTIVE" };

  return {
    institutionId,
    ...statusFilter,
    ...(options?.search
      ? {
          OR: [
            { fullName: { contains: options.search, mode: "insensitive" as const } },
            { rollNumber: { contains: options.search, mode: "insensitive" as const } },
            { email: { contains: options.search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
}

export async function getStudentsCount(
  institutionId: string,
  options?: { search?: string; status?: string; includeArchived?: boolean }
): Promise<number> {
  try {
    return await db.student.count({
      where: buildStudentListWhere(institutionId, options),
    });
  } catch {
    return 0;
  }
}

export async function getStudents(
  institutionId: string,
  options?: { search?: string; status?: string; includeArchived?: boolean; take?: number; skip?: number }
) {
  const safeTake = clampLimit(options?.take, 100, 100);
  const safeSkip = typeof options?.skip === "number" && Number.isFinite(options.skip) && options.skip >= 0 ? Math.floor(options.skip) : 0;
  const archivedSettingPromise = db.platformSetting
    .findUnique({ where: { key: `archived_students:${institutionId}` } })
    .catch(() => null);

  const attachArchiveFlags = async (rows: any[]) => {
    const archivedSetting = await archivedSettingPromise;
    const archivedList: any[] = Array.isArray(archivedSetting?.value)
      ? (archivedSetting?.value as any[])
      : [];
    const archivedMap = new Map(archivedList.map((a: any) => [a.id, a]));
    return rows.map((s: any) => {
      const archiveRecord =
        archivedMap.get(s.id) || (s.userId ? archivedMap.get(s.userId) : null);
      return {
        ...s,
        isArchived: Boolean(archiveRecord),
        archivedAt: archiveRecord?.archivedAt || null,
      };
    });
  };

  try {
    const students = await db.student.findMany({
      where: buildStudentListWhere(institutionId, options),
      include: {
        user: true,
        currentCourse: true,
        currentDepartment: { select: { id: true, name: true, code: true } },
        currentAcademicYear: true,
        guardianLinks: {
          include: { guardianAccount: true },
        },
        guardians: {
          select: {
            guardianId: true,
            guardian: {
              select: {
                id: true,
                user: {
                  select: {
                    guardianAccount: { select: { id: true } },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: safeSkip,
      take: safeTake,
    });
    return await attachArchiveFlags(students.map((student) => ({
      ...student,
      departmentId: student.currentDepartmentId || student.currentCourse?.departmentId || null,
      departmentName:
        student.currentDepartment?.name || student.currentCourse?.department || null,
      courseName: student.currentCourse?.name || null,
      courseCode: student.currentCourse?.code || null,
      academicYearName: student.currentAcademicYear?.name || null,
    })));
  } catch (err: any) {
    console.warn("getStudents query fallback to raw SQL:", err.message);
    try {
      const fallbackRows: any = await db.$queryRaw`
        SELECT s.*,
               c.name as "courseName",
               c.code as "courseCode",
               c."departmentId" as "courseDepartmentId",
               c.department as "courseDepartmentName",
               d.name as "departmentName",
               ay.name as "academicYearName"
        FROM students s
        LEFT JOIN courses c ON s."currentCourseId"::text = c.id::text
        LEFT JOIN "Department" d ON s."currentDepartmentId"::text = d.id::text
        LEFT JOIN academic_years ay ON s."currentAcademicYearId"::text = ay.id::text
        WHERE s."institutionId" = ${institutionId}
        ORDER BY s."createdAt" DESC, s.id DESC
        LIMIT ${safeTake}
        OFFSET ${safeSkip};
      `;
      return await attachArchiveFlags(
        fallbackRows.map((row: any) => ({
          ...row,
          departmentId: row.currentDepartmentId || row.courseDepartmentId || null,
          departmentName: row.departmentName || row.courseDepartmentName || null,
        })),
      );
    } catch {
      return [];
    }
  }
}

export function projectStudentDirectoryItem(s: any) {
  const courseObj = s.currentCourse || s.course || null;
  const deptObj = s.currentDepartment || s.department || null;
  const ayObj = s.currentAcademicYear || s.academicYear || null;
  const courseId = s.currentCourseId || s.courseId || courseObj?.id || null;
  const departmentId =
    s.currentDepartmentId || s.departmentId || deptObj?.id || courseObj?.departmentId || null;
  const departmentName =
    deptObj?.name || s.departmentName || courseObj?.department || null;
  const academicYearId = s.currentAcademicYearId || s.academicYearId || ayObj?.id || null;

  return {
    id: s.id,
    fullName: s.fullName,
    rollNumber: s.rollNumber,
    admissionNumber: s.admissionNumber,
    status: s.status,
    departmentId,
    departmentName,
    department: departmentId
      ? { id: departmentId, name: departmentName || "Department" }
      : null,
    courseId,
    course: courseObj
      ? { id: courseObj.id, name: courseObj.name, code: courseObj.code }
      : s.courseName || s.courseCode
      ? { id: courseId, name: s.courseName || s.courseCode, code: s.courseCode || null }
      : null,
    academicYearId,
    academicYear: ayObj
      ? { id: ayObj.id, name: ayObj.name }
      : s.academicYearName
      ? { id: academicYearId, name: s.academicYearName }
      : null,
    classId: s.currentClassId || s.classId || null,
    class: s.class ? { id: s.class.id, name: s.class.name } : null,
    sectionId: s.currentSectionId || s.sectionId || null,
    section: s.section ? { id: s.section.id, name: s.section.name } : null,
  };
}

export async function createStudent(
  institutionId: string,
  data: {
    fullName?: string;
    firstName?: string;
    lastName?: string;
    email: string;
    rollNumber: string;
    admissionNumber?: string;
    usn?: string;
    phone?: string;
    gender?: any;
    dateOfBirth?: Date | string;
    courseId?: string;
    academicYearId?: string;
    classId?: string;
    sectionId?: string;
    department?: string;
    departmentId?: string;
    semester?: number;
    section?: string;
    bloodGroup?: string;
    category?: string;
    addressLine?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    admissionDate?: Date | string;
    batch?: string;
    status?: string;
  }
) {
  const email = data.email.trim().toLowerCase();
  const fullName = (data.fullName || `${data.firstName || "Student"} ${data.lastName || ""}`).trim();
  const rollNumber = data.rollNumber.trim();
  const admissionNumber = data.admissionNumber?.trim() || rollNumber;

  // 1. Database Transaction: Atomic Student, User & Active Enrollment Provisioning
  const { student, user, enrollment } = await db.$transaction(async (tx) => {
    await assertStudentRegistrationCapacity(tx, institutionId);

    // Validate roll number uniqueness within this institution
    const existingByRoll = await tx.student.findFirst({
      where: { rollNumber, institutionId },
    });
    if (existingByRoll) {
      throw new Error(`Student with roll number '${rollNumber}' already exists in this institution.`);
    }

    // Resolve or provision User login account
    let userRecord = await tx.user.findFirst({
      where: { email },
      include: { studentProfile: true },
    });

    if (userRecord) {
      if (userRecord.institutionId && userRecord.institutionId !== institutionId) {
        throw new Error("Email is already registered under another institution.");
      }
      if (userRecord.studentProfile && userRecord.studentProfile.id) {
        throw new Error("A student account is already linked to this email address.");
      }
      if (userRecord.role && userRecord.role !== "STUDENT") {
        throw new Error(`Email is already associated with an account of role '${userRecord.role}'.`);
      }
      userRecord = await tx.user.update({
        where: { id: userRecord.id },
        data: {
          institutionId,
          fullName,
          phone: data.phone?.trim() || userRecord.phone || undefined,
          role: "STUDENT",
        },
        include: { studentProfile: true },
      });
    } else {
      userRecord = await tx.user.create({
        data: {
          institutionId,
          email,
          fullName,
          phone: data.phone?.trim(),
          role: "STUDENT",
          isActive: false, // Dormant until credentials or setup link accepted
          status: "INACTIVE",
          passwordHash: null,
        },
        include: { studentProfile: true },
      });
    }

    const parts = fullName.split(" ");
    const firstName = parts[0] || "Student";
    const lastName = parts.slice(1).join(" ") || "Enrolled";

    const studentId = crypto.randomUUID();

    let safeDob: Date = new Date("2004-01-01");
    if (data.dateOfBirth) {
      const parsed = new Date(data.dateOfBirth);
      if (!isNaN(parsed.getTime())) {
        safeDob = parsed;
      }
    }

    const rawGender = (data.gender || "MALE").toString().toUpperCase();
    const genderStr = ["MALE", "FEMALE", "OTHER"].includes(rawGender) ? rawGender : "MALE";

    let safeAdmissionDate: Date | null = null;
    if (data.admissionDate) {
      const parsed = new Date(data.admissionDate);
      if (!isNaN(parsed.getTime())) {
        safeAdmissionDate = parsed;
      }
    }
    const rawStatus = (data.status || "ACTIVE").toString().toUpperCase();
    const statusStr = ["ACTIVE", "INACTIVE", "SUSPENDED", "ALUMNI"].includes(rawStatus) ? rawStatus : "ACTIVE";

    // Safe UUID resolution for foreign key columns:
    // If frontend sends mock string slugs (e.g. "course-btech-cse", "ay-2026-27"),
    // attempt to resolve to live database UUID or safely nullify to prevent PostgreSQL 22P02 uuid syntax errors.
    let resolvedCourseId: string | null = null;
    if (data.courseId) {
      if (isUuid(data.courseId)) {
        try {
          const course = await tx.course.findFirst({
            where: { id: data.courseId, institutionId },
            select: { id: true },
          });
          if (course) resolvedCourseId = course.id;
        } catch {
          // Keep null if table query fails
        }
      } else {
        try {
          const cleanCode = data.courseId.replace(/^course-/, "").toUpperCase();
          const course = await tx.course.findFirst({
            where: {
              institutionId,
              OR: [
                { code: { equals: cleanCode, mode: "insensitive" } },
                { name: { contains: cleanCode, mode: "insensitive" } },
              ],
            },
            select: { id: true },
          });
          if (course) resolvedCourseId = course.id;
        } catch {
          // Keep null if lookup fails
        }
      }
    }

    let resolvedAcademicYearId: string | null = null;
    if (data.academicYearId) {
      if (isUuid(data.academicYearId)) {
        try {
          const ay = await tx.academicYear.findFirst({
            where: { id: data.academicYearId, institutionId },
            select: { id: true },
          });
          if (ay) resolvedAcademicYearId = ay.id;
        } catch {
          // Keep null if table query fails
        }
      } else {
        try {
          const ay = await tx.academicYear.findFirst({
            where: {
              institutionId,
              OR: [
                { isCurrent: true },
                { code: data.academicYearId },
                { name: { contains: "2026", mode: "insensitive" } },
              ],
            },
            select: { id: true },
          });
          if (ay) resolvedAcademicYearId = ay.id;
        } catch {
          // Keep null if lookup fails
        }
      }
    }

    // Class and Section tables do not exist in live DB schema; preserve UUID if supplied without issuing invalid queries inside the transaction
    const resolvedClassId: string | null = data.classId && isUuid(data.classId) ? data.classId : null;
    const resolvedSectionId: string | null = data.sectionId && isUuid(data.sectionId) ? data.sectionId : null;

    // Department is a real tenant-scoped table; resolve and validate the department UUID before linking
    let resolvedDepartmentId: string | null = null;
    if (data.departmentId) {
      if (isUuid(data.departmentId)) {
        try {
          const dept = await tx.department.findFirst({
            where: { id: data.departmentId, institutionId },
            select: { id: true },
          });
          if (dept) resolvedDepartmentId = dept.id;
        } catch {
          // Keep null if lookup fails
        }
      }
    }

    // Direct SQL INSERT avoids Prisma client casting to non-existent public.Gender / public.StudentStatus PostgreSQL enums
    const insertResult: any = await tx.$queryRaw`
      INSERT INTO students (
        "id", "institutionId", "userId", "firstName", "lastName", "fullName",
        "email", "rollNumber", "admissionNumber", "phone", "gender", "status",
        "dateOfBirth", "currentCourseId", "currentAcademicYearId", "currentClassId", "currentSectionId", "currentDepartmentId",
        "addressLine", "city", "state", "postalCode", "bloodGroup", "category", "batch", "admissionDate",
        "createdAt", "updatedAt"
      ) VALUES (
        ${studentId},
        ${institutionId},
        ${userRecord.id},
        ${firstName},
        ${lastName},
        ${fullName},
        ${email},
        ${rollNumber},
        ${admissionNumber},
        ${data.phone?.trim() || null},
        ${genderStr},
        ${statusStr},
        ${safeDob},
        ${resolvedCourseId},
        ${resolvedAcademicYearId},
        ${resolvedClassId},
        ${resolvedSectionId},
        ${resolvedDepartmentId},
        ${data.addressLine?.trim() || null},
        ${data.city?.trim() || null},
        ${data.state?.trim() || null},
        ${data.postalCode?.trim() || null},
        ${data.bloodGroup || null},
        ${data.category || null},
        ${data.batch || null},
        ${safeAdmissionDate},
        NOW(), NOW()
      )
      RETURNING *
    `;

    const newStudent = insertResult[0];

    // 1b. Resolve academic year and course for active enrollment
    let effectiveAyId = data.academicYearId;
    if (!effectiveAyId) {
      const existingAy = await tx.academicYear.findFirst({
        where: { institutionId },
        orderBy: { startDate: "desc" },
        select: { id: true },
      });
      effectiveAyId = existingAy?.id;
    }
    if (!effectiveAyId) {
      const newAyId = crypto.randomUUID();
      await tx.$executeRaw`
        INSERT INTO academic_years (id, "institutionId", name, "startDate", "endDate", "isCurrent", "createdAt", "updatedAt", status)
        VALUES (${newAyId}, ${institutionId}, '2026-27', ${new Date("2026-06-01")}, ${new Date("2027-05-31")}, true, NOW(), NOW(), 'ACTIVE')
      `;
      effectiveAyId = newAyId;
    }

    let effectiveCourseId = data.courseId;
    if (!effectiveCourseId) {
      const existingCourse = await tx.course.findFirst({
        where: { institutionId },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      effectiveCourseId = existingCourse?.id;
    }
    if (!effectiveCourseId) {
      const newCourseId = crypto.randomUUID();
      await tx.$executeRaw`
        INSERT INTO courses (id, "institutionId", code, name, department, "totalSemesters", "createdAt", "updatedAt", status)
        VALUES (${newCourseId}, ${institutionId}, 'GEN-01', 'General Studies', 'Academics', 8, NOW(), NOW(), 'ACTIVE')
      `;
      effectiveCourseId = newCourseId;
    }

    // 1c. Provision active Enrollment in enrollments table (mandatory for AttendanceRecord foreign key)
    const enrollmentId = crypto.randomUUID();
    const sectionName = data.sectionId || "A";
    const enrollmentResult: any = await tx.$queryRaw`
      INSERT INTO enrollments (
        id, "institutionId", "studentId", "academicYearId", "courseId", semester, section, status, "enrolledDate"
      ) VALUES (
        ${enrollmentId},
        ${institutionId},
        ${newStudent.id},
        ${effectiveAyId},
        ${effectiveCourseId},
        1,
        ${sectionName},
        'ACTIVE',
        NOW()
      )
      RETURNING *
    `;
    const enrollmentRecord = enrollmentResult[0];

    const targetClassId = resolvedClassId || data.classId;
    const targetSectionId = resolvedSectionId || data.sectionId;
    if (effectiveAyId && targetClassId) {
      try {
        await tx.studentEnrollmentHistory.create({
          data: {
            institutionId,
            studentId: newStudent.id,
            academicYearId: effectiveAyId,
            classId: targetClassId,
            sectionId: targetSectionId || undefined,
            semester: 1,
            status: "ACTIVE",
            enrolledAt: new Date(),
          },
        });
      } catch (histErr: any) {
        console.warn("[createStudent] StudentEnrollmentHistory creation skipped (table not migrated or FK constraint):", histErr?.message);
      }
    }

    // Write audit log inside transaction
    await recordAuditLog(tx, {
      institutionId,
      userId: userRecord.id,
      action: "STUDENT_CREATED",
      entityType: "STUDENT",
      entityId: newStudent.id,
      newValuesJson: JSON.stringify({
        rollNumber: newStudent.rollNumber,
        admissionNumber: newStudent.admissionNumber,
        email: newStudent.email,
        enrollmentId: enrollmentRecord.id,
        provisionedLogin: true,
      }),
    });

    return { student: newStudent, user: userRecord, enrollment: enrollmentRecord };
  }, { maxWait: 15000, timeout: 30000 });

  // 2. Post-Transaction Automation: Non-blocking Invitation Email & In-App Notification
  let invitationSent = false;
  let invitationPreviewUrl: string | false = false;
  let invitationError: string | null = null;

  try {
    const setupToken = await signPasswordSetupToken({
      userId: user.id,
      email: user.email,
      institutionId,
      passwordHash: user.passwordHash || null,
    });

    const appUrl = getAppBaseUrl();
    const setupUrl = `${appUrl}/auth/setup-password?token=${encodeURIComponent(setupToken)}`;
    const inst = await db.institution.findUnique({
      where: { id: institutionId },
      select: { name: true },
    });

    const emailRes = await sendRoleCredentialInvitation(
      { email: user.email, name: student.fullName || undefined },
      {
        setupUrl,
        institutionName: inst?.name || "Campus Administration",
        expiresIn: "24 hours",
        role: "STUDENT",
        loginUrl: `${appUrl}/login`,
        username: user.email,
      }
    );

    invitationSent = emailRes.success;
    invitationPreviewUrl = emailRes.previewUrl || false;
    if (!emailRes.success) invitationError = emailRes.error || "Email delivery failed";

    await recordAuditLog(db, {
      institutionId,
      userId: user.id,
      action: emailRes.success ? "INVITATION_SENT" : "INVITATION_FAILED",
      entityType: "STUDENT",
      entityId: student.id,
      newValuesJson: JSON.stringify({
        recipient: user.email,
        previewUrl: invitationPreviewUrl || undefined,
        error: invitationError || undefined,
      }),
    });
  } catch (emailErr: any) {
    console.warn("[createStudent] Post-creation invitation error (non-blocking):", emailErr.message);
    invitationError = emailErr.message;
  }

  // 3. Post-Transaction Automation: Generate In-App Notification in PostgreSQL
  try {
    await db.notification.create({
      data: {
        institutionId,
        title: "Welcome to SST-ERP Student Portal",
        message: `Welcome, ${student.fullName}! Your student portal account has been provisioned. Please complete your security profile.`,
        category: "ACADEMIC",
        audienceRole: "STUDENT",
        recipients: {
          create: {
            userId: user.id,
            isRead: false,
          },
        },
      },
    });
  } catch (notifErr: any) {
    console.warn("[createStudent] Post-creation notification error (non-blocking):", notifErr.message);
  }

  return {
    ...student,
    user,
    enrollment,
    invitationSent,
    previewUrl: invitationPreviewUrl,
    invitationError,
  };
}

export async function updateStudent(
  institutionId: string,
  studentId: string,
  data: Partial<{
    fullName: string;
    email: string;
    phone: string;
    gender: any;
    status: any;
    bloodGroup: string;
    category: string;
    addressLine: string;
    city: string;
    state: string;
    postalCode: string;
    admissionDate: Date | string;
    batch: string;
    rollNumber: string;
    admissionNumber: string;
    courseId: string;
    academicYearId: string;
    classId: string;
    sectionId: string;
    departmentId: string;
    medicalConditions: string | null;
    allergies: string | null;
    doctorName: string | null;
    doctorPhone: string | null;
    authorisedPickupJson: string | null;
  }>,
  actorUserId?: string,
) {
  const normalizedEmail = data.email === undefined ? undefined : normalizeStudentEmail(data.email);
  const normalizedGender = normalizeStudentGender(data.gender);
  const normalizedStatus = normalizeStudentStatus(data.status);
  const isSchool = await isSchoolInstitutionId(institutionId);

  if (
    !isSchool &&
    normalizedStatus &&
    ["TRANSFERRED", "GRADUATED", "ON_LEAVE", "ENQUIRY"].includes(normalizedStatus)
  ) {
    throw new StudentProfileUpdateError(
      `Student status '${normalizedStatus}' is only available for School / Montessori institutions.`,
      403
    );
  }

  return db.$transaction(async (tx: any) => {
    const current = await tx.student.findFirst({
      where: { id: studentId, institutionId },
      include: { user: { select: { id: true, email: true, institutionId: true, role: true } } },
    });
    if (!current) throw new StudentProfileUpdateError("Student not found or access denied.", 404);

    let linkedUserId: string | null = null;
    if (current.userId) {
      const linkedUser = current.user;
      if (!linkedUser || linkedUser.institutionId !== institutionId || linkedUser.role !== "STUDENT") {
        throw new StudentProfileUpdateError("Linked student account is invalid for this institution.", 409);
      }
      linkedUserId = linkedUser.id;
    }
    if (normalizedEmail) {
      const conflictingUser = await tx.user.findFirst({
        where: {
          email: { equals: normalizedEmail, mode: "insensitive" },
          ...(linkedUserId ? { id: { not: linkedUserId } } : {}),
        },
        select: { id: true },
      });
      if (conflictingUser) throw new StudentProfileUpdateError("This email address is already used by another account.", 409);
    }

    // Safe UUID resolution for tenant-scoped foreign key columns.
    let resolvedCourseId: string | null = null;
    if (data.courseId && isUuid(data.courseId)) {
      try {
        const course = await tx.course.findFirst({ where: { id: data.courseId, institutionId }, select: { id: true } });
        if (course) resolvedCourseId = course.id;
      } catch { /* keep null */ }
    }
    let resolvedAcademicYearId: string | null = null;
    if (data.academicYearId && isUuid(data.academicYearId)) {
      try {
        const ay = await tx.academicYear.findFirst({ where: { id: data.academicYearId, institutionId }, select: { id: true } });
        if (ay) resolvedAcademicYearId = ay.id;
      } catch { /* keep null */ }
    }
    let resolvedClassId: string | null = data.classId && isUuid(data.classId) ? data.classId : null;
    let resolvedSectionId: string | null = data.sectionId && isUuid(data.sectionId) ? data.sectionId : null;
    let resolvedDepartmentId: string | null = null;
    if (data.departmentId && isUuid(data.departmentId)) {
      try {
        const dept = await tx.department.findFirst({ where: { id: data.departmentId, institutionId }, select: { id: true } });
        if (dept) resolvedDepartmentId = dept.id;
      } catch { /* keep null */ }
    }
    let safeAdmissionDate: Date | null = null;
    if (data.admissionDate) {
      const parsed = new Date(data.admissionDate);
      if (!isNaN(parsed.getTime())) safeAdmissionDate = parsed;
    }

    const studentData: Record<string, unknown> = {};
    if (data.fullName !== undefined) studentData.fullName = data.fullName;
    if (normalizedEmail !== undefined) studentData.email = normalizedEmail;
    if (data.phone !== undefined) studentData.phone = data.phone;
    if (normalizedGender !== undefined) studentData.gender = normalizedGender;
    if (normalizedStatus !== undefined) studentData.status = normalizedStatus;
    if (data.category !== undefined) studentData.category = data.category;
    if (data.addressLine !== undefined) studentData.addressLine = data.addressLine;
    if (data.city !== undefined) studentData.city = data.city;
    if (data.state !== undefined) studentData.state = data.state;
    if (data.postalCode !== undefined) studentData.postalCode = data.postalCode;
    if (data.admissionDate !== undefined) studentData.admissionDate = safeAdmissionDate;
    if (data.batch !== undefined) studentData.batch = data.batch;
    if (data.rollNumber !== undefined) studentData.rollNumber = data.rollNumber;
    if (data.admissionNumber !== undefined) studentData.admissionNumber = data.admissionNumber;
    if (resolvedCourseId !== null) studentData.currentCourseId = resolvedCourseId;
    if (resolvedAcademicYearId !== null) studentData.currentAcademicYearId = resolvedAcademicYearId;
    if (resolvedClassId !== null) studentData.currentClassId = resolvedClassId;
    if (resolvedSectionId !== null) studentData.currentSectionId = resolvedSectionId;
    if (resolvedDepartmentId !== null) studentData.currentDepartmentId = resolvedDepartmentId;
    if (isSchool) {
      if (data.bloodGroup !== undefined) studentData.bloodGroup = data.bloodGroup;
      if (data.medicalConditions !== undefined) studentData.medicalConditions = data.medicalConditions;
      if (data.allergies !== undefined) studentData.allergies = data.allergies;
      if (data.doctorName !== undefined) studentData.doctorName = data.doctorName;
      if (data.doctorPhone !== undefined) studentData.doctorPhone = data.doctorPhone;
      if (data.authorisedPickupJson !== undefined) studentData.authorisedPickupJson = data.authorisedPickupJson;
    }

    await tx.student.update({ where: { id: studentId }, data: studentData });
    if (normalizedEmail && linkedUserId) {
      await tx.user.update({ where: { id: linkedUserId }, data: { email: normalizedEmail } });
    }

    await recordAuditLog(tx, {
      institutionId,
      actorUserId: actorUserId || null,
      userId: linkedUserId,
      action: "STUDENT_PROFILE_UPDATED",
      entityType: "STUDENT",
      entityId: studentId,
      oldValuesJson: normalizedEmail && current.email !== normalizedEmail
        ? JSON.stringify({ email: current.email || null })
        : null,
      newValuesJson: normalizedEmail && current.email !== normalizedEmail
        ? JSON.stringify({ email: normalizedEmail })
        : JSON.stringify({ updated: true }),
    });

    return tx.student.findFirst({
      where: { id: studentId, institutionId },
      include: { user: { select: { id: true, email: true, role: true, institutionId: true } } },
    });
  });
}

// ----------------------------------------------------------------------------
// 3. GUARDIANS
// ----------------------------------------------------------------------------
export async function getGuardians(
  institutionId: string,
  options?: { includeArchived?: boolean }
) {
  try {
    const [accounts, legacyGuardians, archivedSetting] = await Promise.all([
      db.guardianAccount.findMany({
        where: { institutionId },
        select: {
          id: true,
          userId: true,
          fullName: true,
          phone: true,
          relationship: true,
          occupation: true,
          address: true,
          createdAt: true,
          guardianLinks: {
            where: {
              institutionId,
              student: { is: { institutionId } },
            },
            select: {
              id: true,
              studentId: true,
              isVerified: true,
              canAccessPortal: true,
              relationship: true,
              student: {
                select: {
                  id: true,
                  fullName: true,
                  rollNumber: true,
                  admissionNumber: true,
                },
              },
            },
          },
          user: {
            select: {
              id: true,
              email: true,
              isActive: true,
              status: true,
              passwordHash: true,
              lastLoginAt: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      db.guardian.findMany({
        where: { institutionId },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              isActive: true,
              status: true,
              passwordHash: true,
              lastLoginAt: true,
            },
          },
          students: {
            select: {
              studentId: true,
              relationship: true,
              isEmergencyContact: true,
              canPickup: true,
              student: {
                select: {
                  id: true,
                  fullName: true,
                  rollNumber: true,
                  admissionNumber: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      db.platformSetting
        .findUnique({
          where: { key: `archived_guardians:${institutionId}` },
        })
        .catch(() => null),
    ]);

    const archivedList: any[] = Array.isArray(archivedSetting?.value)
      ? (archivedSetting?.value as any[])
      : [];
    const archivedMap = new Map(archivedList.map((a: any) => [a.id, a]));
    const byUser = new Map<string, any>();
    const mapped: any[] = [];

    for (const account of accounts) {
      const archiveRecord = archivedMap.get(account.id) || (account.userId ? archivedMap.get(account.userId) : null);
      const verifiedCount = account.guardianLinks.filter((link) => link.isVerified).length;
      const hasPassword = !!account.user?.passwordHash && account.user.passwordHash.startsWith("$2");
      const isActive = !!account.user?.isActive && account.user?.status === "ACTIVE";
      let portalStatus: "ACTIVE" | "PENDING_SETUP" | "DISABLED" | "NOT_CREATED" | "UNVERIFIED" = "NOT_CREATED";
      if (verifiedCount === 0) portalStatus = "UNVERIFIED";
      else if (!account.user) portalStatus = "NOT_CREATED";
      else if (!hasPassword) portalStatus = "PENDING_SETUP";
      else portalStatus = isActive ? "ACTIVE" : "DISABLED";

      const row = {
        id: account.id,
        guardianUniqueId: `GRD-${account.id.slice(-4)}`,
        fullName: account.fullName,
        phone: account.phone,
        email: account.user?.email || null,
        occupation: account.occupation,
        relationship: account.relationship,
        isArchived: Boolean(archiveRecord),
        archivedAt: archiveRecord?.archivedAt || null,
        archivedBy: archiveRecord?.archivedBy || null,
        archiveReason: archiveRecord?.reason || null,
        status: archiveRecord ? "ARCHIVED" : "ACTIVE",
        userId: account.userId,
        portalUserId: account.userId,
        portalAccess: isActive && verifiedCount > 0,
        portalStatus,
        hasVerifiedRelationship: verifiedCount > 0,
        lastLoginAt: account.user?.lastLoginAt || null,
        isEmergencyContact: false,
        students: account.guardianLinks.map((link) => ({
          studentId: link.studentId,
          student: link.student,
          isVerified: link.isVerified,
          canAccessPortal: link.canAccessPortal,
          relationship: link.relationship,
          isEmergencyContact: false,
        })),
        createdAt: account.createdAt,
      };
      mapped.push(row);
      if (account.userId) byUser.set(account.userId, row);
    }

    for (const guardian of legacyGuardians) {
      const archiveRecord = archivedMap.get(guardian.id) || (guardian.userId ? archivedMap.get(guardian.userId) : null);
      const hasPassword = !!guardian.user?.passwordHash && guardian.user.passwordHash.startsWith("$2");
      const isActive = !!guardian.user?.isActive && guardian.user?.status === "ACTIVE";
      const hasUser = !!guardian.user;
      const students = guardian.students.map((link) => ({
        studentId: link.studentId,
        student: link.student,
        isVerified: false,
        canAccessPortal: false,
        relationship: link.relationship,
        isEmergencyContact: link.isEmergencyContact,
      }));
      const legacyRow = {
        id: guardian.id,
        legacyGuardianId: guardian.id,
        guardianUniqueId: guardian.guardianUniqueId,
        fullName: guardian.fullName,
        phone: guardian.phone,
        alternatePhone: guardian.alternatePhone,
        email: guardian.email || guardian.user?.email || null,
        addressLine: guardian.addressLine,
        city: guardian.city,
        state: guardian.state,
        postalCode: guardian.postalCode,
        occupation: guardian.occupation,
        company: guardian.company,
        relationship: guardian.relationship,
        isArchived: Boolean(archiveRecord),
        archivedAt: archiveRecord?.archivedAt || null,
        archivedBy: archiveRecord?.archivedBy || null,
        archiveReason: archiveRecord?.reason || null,
        status: archiveRecord ? "ARCHIVED" : guardian.status,
        userId: guardian.userId,
        portalUserId: guardian.userId,
        portalAccess: false,
        portalStatus: hasUser ? hasPassword && isActive ? "ACTIVE" : "UNVERIFIED" : "NOT_CREATED",
        hasVerifiedRelationship: false,
        lastLoginAt: guardian.user?.lastLoginAt || null,
        isEmergencyContact: students.some((link) => link.isEmergencyContact),
        students,
        createdAt: guardian.createdAt,
      };

      const existing = guardian.userId ? byUser.get(guardian.userId) : undefined;
      if (!existing) {
        mapped.push(legacyRow);
        if (guardian.userId) byUser.set(guardian.userId, legacyRow);
        continue;
      }

      existing.legacyGuardianId = guardian.id;
      existing.isEmergencyContact = Boolean(existing.isEmergencyContact || legacyRow.isEmergencyContact);
      if (!existing.addressLine) existing.addressLine = guardian.addressLine;
      if (!existing.city) existing.city = guardian.city;
      if (!existing.state) existing.state = guardian.state;
      if (!existing.postalCode) existing.postalCode = guardian.postalCode;
      const studentMap = new Map<string, any>(existing.students.map((link: any) => [link.studentId, link]));
      for (const link of students) {
        const current = studentMap.get(link.studentId);
        studentMap.set(link.studentId, current ? { ...link, ...current, isEmergencyContact: Boolean(current.isEmergencyContact || link.isEmergencyContact) } : link);
      }
      existing.students = [...studentMap.values()];
      existing.isArchived = Boolean(existing.isArchived || legacyRow.isArchived);
      if (existing.isArchived) existing.status = "ARCHIVED";
    }

    const visible = options?.includeArchived ? mapped : mapped.filter((row) => !row.isArchived);
    return visible;
  } catch (err: any) {
    console.warn("Guardian records lookup error:", err.message);
    throw err;
  }
}

function toGuardianRelationshipEnum(value: string | undefined): GuardianRelationship {
  const normalized = String(value || "OTHER").trim().toUpperCase().replace(/[ -]+/g, "_");
  return (["FATHER", "MOTHER", "LOCAL_GUARDIAN", "LEGAL_GUARDIAN", "OTHER"].includes(normalized)
    ? normalized
    : "OTHER") as GuardianRelationship;
}

export async function linkGuardianToStudent(
  institutionId: string,
  guardianId: string,
  studentId: string,
  relationship?: string,
  actorUserId?: string
) {
  return db.$transaction(async (tx: any) => {
    const account = isValidUuid(guardianId)
      ? await tx.guardianAccount.findFirst({ where: { institutionId, id: guardianId }, select: { id: true, userId: true, fullName: true } })
      : null;
    const legacy = account?.userId
      ? await tx.guardian.findFirst({ where: { institutionId, userId: account.userId }, select: { id: true, userId: true, fullName: true } })
      : !account && isValidUuid(guardianId)
        ? await tx.guardian.findFirst({ where: { institutionId, id: guardianId }, select: { id: true, userId: true, fullName: true } })
        : null;
    if (!account && !legacy) throw new Error("Guardian not found or access denied.");

    const student = await tx.student.findFirst({ where: { id: studentId, institutionId }, select: { id: true, fullName: true } });
    if (!student) throw new Error("Student not found or access denied.");

    if (account) {
      await tx.guardianLink.upsert({
        where: { guardianAccountId_studentId: { guardianAccountId: account.id, studentId: student.id } },
        update: {},
        create: {
          institutionId,
          guardianAccountId: account.id,
          studentId: student.id,
          relationship: relationship || "GUARDIAN",
          isVerified: false,
          canAccessPortal: false,
          isPrimary: false,
        },
      });
    }
    if (legacy) {
      await tx.studentGuardian.upsert({
        where: { studentId_guardianId: { studentId: student.id, guardianId: legacy.id } },
        update: {},
        create: {
          institutionId,
          studentId: student.id,
          guardianId: legacy.id,
          relationship: toGuardianRelationshipEnum(relationship),
          isEmergencyContact: false,
          canPickup: true,
        },
      });
    }

    await recordAuditLog(tx, {
      institutionId,
      actorUserId: actorUserId || null,
      userId: account?.userId || legacy?.userId || null,
      action: "GUARDIAN_STUDENT_LINKED",
      entityType: "GUARDIAN_LINK",
      entityId: account?.id || legacy?.id || null,
      newValuesJson: JSON.stringify({ studentId: student.id }),
    });

    return { guardianId: account?.id || legacy?.id, studentId: student.id, guardianName: account?.fullName || legacy?.fullName, studentName: student.fullName };
  });
}

export async function createGuardian(
  institutionId: string,
  data: {
    fullName: string;
    relationship?: string;
    phone: string;
    email?: string;
    occupation?: string;
    studentId?: string;
    isVerified?: boolean;
    canAccessPortal?: boolean;
  }
) {
  const email = data.email?.trim().toLowerCase();
  if (!email || !isValidEmail(email)) {
    const err: any = new Error("Please enter a valid guardian email address.");
    err.statusCode = 400;
    throw err;
  }

  const { guardianAccount, user, isAuthorized } = await db.$transaction(async (tx) => {
    // 1. If studentId provided, verify student belongs to this tenant
    if (data.studentId) {
      const student = await tx.student.findFirst({
        where: { id: data.studentId, institutionId },
      });
      if (!student) {
        throw new Error("Student not found or access denied.");
      }
    }

    // 2. Resolve or create User account (dormant until credentials issued)
    let userRecord = await tx.user.findFirst({
      where: { email },
      include: { guardianAccount: true },
    });

    if (userRecord) {
      if (userRecord.institutionId && userRecord.institutionId !== institutionId) {
        throw new Error("Email is already registered under another institution.");
      }
      if (userRecord.role && userRecord.role !== "PARENT" && userRecord.role !== "GUARDIAN") {
        throw new Error(`User already exists with an incompatible role: ${userRecord.role}.`);
      }
    } else {
      await assertUserRegistrationCapacity(tx, institutionId);
      userRecord = await tx.user.create({
        data: {
          institutionId,
          email,
          fullName: data.fullName.trim(),
          phone: data.phone.trim(),
          role: "PARENT",
          isActive: false,
          status: "INACTIVE",
          passwordHash: null,
        },
        include: { guardianAccount: true },
      });
    }

    // 3. Prevent duplicate GuardianAccount records
    let guardianAccountRecord = userRecord.guardianAccount;
    if (!guardianAccountRecord) {
      guardianAccountRecord = await tx.guardianAccount.create({
        data: {
          institutionId,
          userId: userRecord.id,
          fullName: data.fullName.trim(),
          phone: data.phone.trim(),
          relationship: data.relationship || "GUARDIAN",
          occupation: data.occupation?.trim() || null,
        },
      });
    } else {
      guardianAccountRecord = await tx.guardianAccount.update({
        where: { id: guardianAccountRecord.id },
        data: {
          fullName: data.fullName.trim(),
          phone: data.phone.trim(),
          relationship: data.relationship || guardianAccountRecord.relationship,
          ...(data.occupation ? { occupation: data.occupation.trim() } : {}),
        },
      });
    }

    // 4. Link student if provided (respect isVerified flag; unverified by default)
    const shouldVerify = data.isVerified === true;
    const canAccess = data.canAccessPortal !== undefined ? !!data.canAccessPortal : shouldVerify;

    if (data.studentId) {
      await tx.guardianLink.upsert({
        where: {
          guardianAccountId_studentId: {
            guardianAccountId: guardianAccountRecord.id,
            studentId: data.studentId,
          },
        },
        update: {
          relationship: data.relationship || "GUARDIAN",
          ...(data.isVerified !== undefined ? { isVerified: shouldVerify } : {}),
          ...(data.canAccessPortal !== undefined ? { canAccessPortal: canAccess } : {}),
        },
        create: {
          institutionId,
          guardianAccountId: guardianAccountRecord.id,
          studentId: data.studentId,
          relationship: data.relationship || "GUARDIAN",
          isVerified: shouldVerify,
          canAccessPortal: canAccess,
          isPrimary: false,
        },
      });
    }

    // Check if guardian has at least one verified relationship
    let verifiedLink: any = null;
    if (tx.guardianLink && typeof tx.guardianLink.findFirst === "function") {
      verifiedLink = await tx.guardianLink.findFirst({
        where: {
          guardianAccountId: guardianAccountRecord.id,
          isVerified: true,
          canAccessPortal: true,
        },
      });
    } else if (data.isVerified === true) {
      verifiedLink = { isVerified: true, canAccessPortal: true };
    }

    await recordAuditLog(tx, {
      institutionId,
      userId: userRecord.id,
      action: "GUARDIAN_CREATED",
      entityType: "GUARDIAN",
      entityId: guardianAccountRecord.id,
      newValuesJson: JSON.stringify({
        email,
        studentId: data.studentId,
        isVerified: !!verifiedLink,
      }),
    });

    return {
      guardianAccount: guardianAccountRecord,
      user: userRecord,
      isAuthorized: !!verifiedLink,
    };
  }, { maxWait: 15000, timeout: 30000 });

  // 5. Post-Transaction Automation: Invitation Email & Notification for Guardian Onboarding
  let invitationSent = false;
  let invitationPreviewUrl: string | false = false;
  let invitationError: string | null = null;

  // Invite guardian if link is verified OR if account was newly provisioned by an admin
  const shouldInviteGuardian = isAuthorized || !user.passwordHash || user.status === "INACTIVE";

  if (shouldInviteGuardian) {
    try {
      // Invalidate previous setup token by setting an initial unique invited marker
      const initialMarker = `INVITED_${Date.now()}_${crypto.randomUUID()}`;
      await db.user.update({
        where: { id: user.id },
        data: { passwordHash: initialMarker },
      });

      const setupToken = await signPasswordSetupToken({
        userId: user.id,
        email: user.email,
        institutionId,
        passwordHash: initialMarker,
      });

      const appUrl = getAppBaseUrl();
      const setupUrl = `${appUrl}/auth/setup-password?token=${encodeURIComponent(setupToken)}`;
      const inst = await db.institution.findUnique({
        where: { id: institutionId },
        select: { name: true, slug: true },
      });
      const portalLoginUrl = getRolePortalLoginUrl("PARENT", inst?.slug, appUrl);

      const emailRes = await sendRoleCredentialInvitation(
        { email: user.email, name: guardianAccount.fullName || undefined },
        {
          setupUrl,
          institutionName: inst?.name || "Campus Administration",
          expiresIn: "24 hours",
          role: "PARENT",
          loginUrl: portalLoginUrl,
          username: user.email,
          institutionId,
        }
      );

      invitationSent = emailRes.success;
      invitationPreviewUrl = emailRes.previewUrl || false;
      if (!emailRes.success) invitationError = emailRes.error || "Email delivery failed";

      await recordAuditLog(db, {
        institutionId,
        userId: user.id,
        action: emailRes.success ? "INVITATION_SENT" : "INVITATION_FAILED",
        entityType: "GUARDIAN",
        entityId: guardianAccount.id,
        newValuesJson: JSON.stringify({
          recipient: user.email,
          previewUrl: invitationPreviewUrl || undefined,
          error: invitationError || undefined,
        }),
      });
    } catch (emailErr: any) {
      console.warn("[createGuardian] Post-creation invitation error (non-blocking):", emailErr.message);
      invitationError = emailErr.message;
    }

    // In-App Notification in DB
    try {
      await db.notification.create({
        data: {
          institutionId,
          title: "Welcome to SST-ERP Parent & Guardian Portal",
          message: `Welcome, ${guardianAccount.fullName}! Your parent portal account has been authorized. Please complete your security profile.`,
          category: "GENERAL",
          audienceRole: "PARENT",
          recipients: {
            create: {
              userId: user.id,
              isRead: false,
            },
          },
        },
      });
    } catch (notifErr: any) {
      console.warn("[createGuardian] Post-creation notification error (non-blocking):", notifErr.message);
    }
  }

  return {
    id: guardianAccount.id,
    userId: user.id,
    guardianUniqueId: `GRD-${guardianAccount.id.slice(-4)}`,
    fullName: guardianAccount.fullName,
    phone: guardianAccount.phone,
    email: user.email,
    occupation: guardianAccount.occupation,
    relationship: guardianAccount.relationship,
    createdAt: guardianAccount.createdAt,
    authorized: isAuthorized,
    invitationSent,
    previewUrl: invitationPreviewUrl,
    invitationError,
  };
}

export async function updateGuardian(
  institutionId: string,
  id: string,
  data: {
    fullName?: string;
    relationship?: string;
    phone?: string;
    alternatePhone?: string;
    email?: string;
    addressLine?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    occupation?: string;
    company?: string;
    isEmergencyContact?: boolean;
    status?: string;
    legacyGuardianId?: string;
  },
  actorUserId?: string
) {
  if (!id || typeof id !== "string" || !id.trim()) {
    throw new Error("Guardian ID is required.");
  }

  if (data.email !== undefined) {
    const cleanEmail = data.email.trim().toLowerCase();
    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      const err: any = new Error("Please enter a valid guardian email address.");
      err.statusCode = 400;
      throw err;
    }
    data.email = cleanEmail;
  }

  const cleanId = id.trim();

  // 1. Locate the target guardian account under the authenticated institution
  let guardianAccount = null;
  if (isValidUuid(cleanId)) {
    guardianAccount = await db.guardianAccount.findFirst({
      where: {
        institutionId,
        OR: [{ id: cleanId }, { userId: cleanId }],
      },
      include: {
        user: true,
        guardianLinks: {
          include: { student: true },
        },
      },
    });
  } else if (cleanId.startsWith("GRD-")) {
    const suffix = cleanId.slice(4).toLowerCase();
    const candidates = await db.guardianAccount.findMany({
      where: { institutionId },
      include: {
        user: true,
        guardianLinks: {
          include: { student: true },
        },
      },
    });
    guardianAccount = candidates.find((ga) => ga.id.toLowerCase().endsWith(suffix)) || null;
  }

  let legacyGuardian = guardianAccount?.userId
    ? await db.guardian.findFirst({ where: { institutionId, userId: guardianAccount.userId }, include: { user: true } })
    : isValidUuid(cleanId)
      ? await db.guardian.findFirst({ where: { institutionId, id: cleanId }, include: { user: true } })
      : null;
  if (!legacyGuardian && !guardianAccount && cleanId.startsWith("GRD-")) {
    const suffix = cleanId.slice(4).toLowerCase();
    const candidates = await db.guardian.findMany({ where: { institutionId }, include: { user: true } });
    legacyGuardian = candidates.find((guardian) => guardian.id.toLowerCase().endsWith(suffix)) || null;
  }

  if (!guardianAccount && legacyGuardian) {
    let normalizedEmail: string | undefined;
    if (data.email !== undefined) {
      normalizedEmail = String(data.email).trim().toLowerCase();
      if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[a-zA-Z0-9._-]+$/.test(normalizedEmail)) {
        throw new Error("Please enter a valid email address.");
      }
      const conflictingUser = await db.user.findFirst({
        where: { email: { equals: normalizedEmail, mode: "insensitive" }, ...(legacyGuardian.userId ? { id: { not: legacyGuardian.userId } } : {}) },
        select: { id: true },
      });
      if (conflictingUser) throw new Error(`Email address "${normalizedEmail}" is already registered to another user account.`);
    }

    const updatedLegacy = await db.$transaction(async (tx: any) => {
      const updatedGuardian = await tx.guardian.update({
        where: { id: legacyGuardian.id },
        data: {
          ...(data.fullName ? { fullName: data.fullName.trim() } : {}),
          ...(data.phone ? { phone: data.phone.trim() } : {}),
          ...(data.relationship ? { relationship: toGuardianRelationshipEnum(data.relationship) } : {}),
          ...(data.alternatePhone !== undefined ? { alternatePhone: data.alternatePhone || null } : {}),
          ...(normalizedEmail ? { email: normalizedEmail } : {}),
          ...(data.addressLine !== undefined ? { addressLine: data.addressLine || null } : {}),
          ...(data.city !== undefined ? { city: data.city || null } : {}),
          ...(data.state !== undefined ? { state: data.state || null } : {}),
          ...(data.postalCode !== undefined ? { postalCode: data.postalCode || null } : {}),
          ...(data.occupation !== undefined ? { occupation: data.occupation || null } : {}),
          ...(data.company !== undefined ? { company: data.company || null } : {}),
        },
      });
      let updatedUser = legacyGuardian.user;
      if (legacyGuardian.userId) {
        updatedUser = await tx.user.update({
          where: { id: legacyGuardian.userId },
          data: {
            ...(normalizedEmail ? { email: normalizedEmail } : {}),
            ...(data.fullName ? { fullName: data.fullName.trim(), name: data.fullName.trim() } : {}),
            ...(data.phone ? { phone: data.phone.trim() } : {}),
          },
        });
      }
      await recordAuditLog(tx, {
        institutionId,
        userId: legacyGuardian.userId,
        actorUserId,
        action: "GUARDIAN_UPDATED",
        entityType: "GUARDIAN",
        entityId: legacyGuardian.id,
        newValuesJson: JSON.stringify({ fullName: data.fullName, email: normalizedEmail, phone: data.phone }),
      });
      return { guardian: updatedGuardian, user: updatedUser };
    });
    return {
      id: updatedLegacy.guardian.id,
      legacyGuardianId: updatedLegacy.guardian.id,
      guardianUniqueId: updatedLegacy.guardian.guardianUniqueId,
      fullName: updatedLegacy.guardian.fullName,
      phone: updatedLegacy.guardian.phone,
      alternatePhone: updatedLegacy.guardian.alternatePhone,
      email: updatedLegacy.guardian.email || updatedLegacy.user?.email || null,
      occupation: updatedLegacy.guardian.occupation,
      relationship: updatedLegacy.guardian.relationship,
      userId: updatedLegacy.guardian.userId,
      students: [],
    };
  }

  if (!guardianAccount) {
    throw new Error("Guardian not found or access denied.");
  }

  // 2. Validate and check email uniqueness if email update requested
  let normalizedEmail: string | undefined = undefined;
  if (data.email !== undefined) {
    const rawEmail = String(data.email).trim().toLowerCase();
    if (!rawEmail) {
      throw new Error("Guardian email address cannot be empty.");
    }
    if (!/^[^\s@]+@[^\s@]+\.[a-zA-Z0-9._-]+$/.test(rawEmail)) {
      throw new Error("Please enter a valid email address.");
    }
    normalizedEmail = rawEmail;

    // Check if another user already has this email
    const conflictingUser = await db.user.findFirst({
      where: {
        email: { equals: normalizedEmail, mode: "insensitive" },
        id: { not: guardianAccount.userId },
      },
      select: { id: true, institutionId: true, role: true },
    });

    if (conflictingUser) {
      throw new Error(`Email address "${normalizedEmail}" is already registered to another user account.`);
    }
  }

  // 3. Transactional update across GuardianAccount and linked User
  const result = await db.$transaction(async (tx) => {
    // A. Update GuardianAccount
    const updatedGa = await tx.guardianAccount.update({
      where: { id: guardianAccount.id },
      data: {
        ...(data.fullName ? { fullName: data.fullName.trim() } : {}),
        ...(data.phone ? { phone: data.phone.trim() } : {}),
        ...(data.relationship ? { relationship: data.relationship } : {}),
        ...(data.occupation !== undefined ? { occupation: data.occupation ? data.occupation.trim() : null } : {}),
        ...(data.addressLine || data.city ? {
          address: [data.addressLine, data.city, data.state, data.postalCode].filter(Boolean).join(", ")
        } : {}),
      },
      include: {
        user: true,
        guardianLinks: {
          include: { student: true },
        },
      },
    });

    if (data.legacyGuardianId) {
      const linkedLegacy = await tx.guardian.findFirst({
        where: { id: data.legacyGuardianId, institutionId, userId: guardianAccount.userId },
      });
      if (!linkedLegacy) throw new Error("Guardian not found or access denied.");
      await tx.guardian.update({
        where: { id: linkedLegacy.id },
        data: {
          ...(data.fullName ? { fullName: data.fullName.trim() } : {}),
          ...(data.phone ? { phone: data.phone.trim() } : {}),
          ...(data.relationship ? { relationship: toGuardianRelationshipEnum(data.relationship) } : {}),
          ...(data.alternatePhone !== undefined ? { alternatePhone: data.alternatePhone || null } : {}),
          ...(normalizedEmail ? { email: normalizedEmail } : {}),
          ...(data.addressLine !== undefined ? { addressLine: data.addressLine || null } : {}),
          ...(data.city !== undefined ? { city: data.city || null } : {}),
          ...(data.state !== undefined ? { state: data.state || null } : {}),
          ...(data.postalCode !== undefined ? { postalCode: data.postalCode || null } : {}),
          ...(data.occupation !== undefined ? { occupation: data.occupation || null } : {}),
          ...(data.company !== undefined ? { company: data.company || null } : {}),
        },
      });
    }

    // B. Synchronize User login & notification email
    let updatedUser = guardianAccount.user;
    if (guardianAccount.userId) {
      updatedUser = await tx.user.update({
        where: { id: guardianAccount.userId },
        data: {
          ...(normalizedEmail ? { email: normalizedEmail } : {}),
          ...(data.fullName ? { fullName: data.fullName.trim(), name: data.fullName.trim() } : {}),
          ...(data.phone ? { phone: data.phone.trim() } : {}),
        },
      });
    }

    // C. Audit log for email/profile update
    await recordAuditLog(tx, {
      institutionId,
      userId: guardianAccount.userId,
      actorUserId,
      action: "GUARDIAN_UPDATED",
      entityType: "GUARDIAN",
      entityId: guardianAccount.id,
      oldValuesJson: JSON.stringify({
        email: guardianAccount.user?.email,
        fullName: guardianAccount.fullName,
        phone: guardianAccount.phone,
      }),
      newValuesJson: JSON.stringify({
        email: normalizedEmail || guardianAccount.user?.email,
        fullName: data.fullName || guardianAccount.fullName,
        phone: data.phone || guardianAccount.phone,
      }),
    });

    return {
      guardianAccount: updatedGa,
      user: updatedUser,
    };
  });

  const verifiedCount = result.guardianAccount.guardianLinks.filter((gl) => gl.isVerified).length;
  const hasUser = !!result.user;
  const hasPassword = !!result.user?.passwordHash && result.user.passwordHash.startsWith("$2");
  const isActive = !!result.user?.isActive && result.user?.status === "ACTIVE";

  let portalStatus: "ACTIVE" | "PENDING_SETUP" | "DISABLED" | "NOT_CREATED" | "UNVERIFIED" = "NOT_CREATED";
  if (verifiedCount === 0) {
    portalStatus = "UNVERIFIED";
  } else if (!hasUser) {
    portalStatus = "NOT_CREATED";
  } else if (!hasPassword) {
    portalStatus = "PENDING_SETUP";
  } else {
    portalStatus = isActive ? "ACTIVE" : "DISABLED";
  }

  return {
    id: result.guardianAccount.id,
    guardianUniqueId: `GRD-${result.guardianAccount.id.slice(-4)}`,
    fullName: result.guardianAccount.fullName,
    phone: result.guardianAccount.phone,
    email: result.user?.email || null,
    occupation: result.guardianAccount.occupation,
    relationship: result.guardianAccount.relationship,
    userId: result.guardianAccount.userId,
    portalUserId: result.guardianAccount.userId,
    portalAccess: isActive && verifiedCount > 0,
    portalStatus,
    hasVerifiedRelationship: verifiedCount > 0,
    lastLoginAt: result.user?.lastLoginAt || null,
    students: result.guardianAccount.guardianLinks.map((gl) => ({
      studentId: gl.studentId,
      student: gl.student,
      isVerified: gl.isVerified,
      canAccessPortal: gl.canAccessPortal,
      relationship: gl.relationship,
    })),
    createdAt: result.guardianAccount.createdAt,
  };
}

// ----------------------------------------------------------------------------
// 4. FACULTY & STAFF
// ----------------------------------------------------------------------------
export async function getStaff(
  institutionId: string,
  options?: { includeArchived?: boolean; divisionId?: string | null }
) {
  try {
    const [users, archivedSetting, roleAssignments, divisionProfilesByUserId] = await Promise.all([
      db.user.findMany({
        where: {
          institutionId,
          role: {
            in: [
              "TEACHER",
              "ADMIN",
              "STAFF",
              "HOD",
              "ADMISSIONS_OFFICER",
              "ACCOUNTANT",
              "HOSTEL_WARDEN",
              "TRANSPORT_OFFICER",
            ],
          },
        },
        select: {
          id: true,
          institutionId: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
          status: true,
          createdAt: true,
          teacherProfile: true,
        },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
      db.platformSetting
        .findUnique({
          where: { key: `archived_staff:${institutionId}` },
        })
        .catch(() => null),
      db.userRoleAssignment
        .findMany({
          where: { institutionId },
          include: {
            role: {
              select: { id: true, name: true, code: true },
            },
          },
        })
        .catch(() => []),
      getStoredTeacherDivisionProfilesMap(institutionId),
    ]);

    // The authenticated user/teacher records are the canonical directory source.
    // Staff is optional enrichment and must never make those records disappear.
    const staffProfilesByUserId = new Map<string, any>();
    const staffUserIds = users.map((user) => user.id);
    if (staffUserIds.length > 0) {
      try {
        const staffProfiles = await db.staff.findMany({
          where: { institutionId, userId: { in: staffUserIds } },
          include: { department: { select: { name: true } } },
        });
        for (const profile of staffProfiles) {
          if (profile.userId) staffProfilesByUserId.set(profile.userId, profile);
        }
      } catch {
        console.warn("[getStaff] Optional Staff profile details unavailable; retaining institution user records.");
      }
    }

    const assignmentsByUser = new Map<string, Array<{ id: string; name: string; code: string }>>();
    for (const a of roleAssignments as any[]) {
      if (!a.role) continue;
      const list = assignmentsByUser.get(a.userId) || [];
      list.push(a.role);
      assignmentsByUser.set(a.userId, list);
    }

    const ROLE_META: Record<string, { designation: string; department: string }> = {
      ADMIN: { designation: "Administrator", department: "Administration" },
      ADMISSIONS_OFFICER: { designation: "Admissions Officer", department: "Admissions" },
      ACCOUNTANT: { designation: "Accountant", department: "Accounts & Finance" },
      HOSTEL_WARDEN: { designation: "Hostel Warden", department: "Hostel Administration" },
      TRANSPORT_OFFICER: { designation: "Transport Officer", department: "Transport Department" },
    };

    const archivedList: any[] = Array.isArray(archivedSetting?.value)
      ? (archivedSetting?.value as any[])
      : [];
    const archivedMap = new Map(archivedList.map((a: any) => [a.id, a]));

    const staffRows = users.map((u) => {
      let teacherProfile = u.teacherProfile;
      const persistedStaffProfile = staffProfilesByUserId.get(u.id);
      const divisionProfile = divisionProfilesByUserId.get(u.id) || null;
      const isTeacherRole = u.role === "TEACHER" || u.role === "HOD";

      if (isTeacherRole && !teacherProfile) {
        teacherProfile = {
          id: `teach-${u.id}`,
          institutionId: u.institutionId || institutionId,
          userId: u.id,
          employeeId: `EMP-${u.id.slice(0, 8)}`,
          department: divisionProfile?.departmentName || "General Academics",
          designation: u.role === "HOD" ? "Professor & HOD" : "Assistant Professor",
        } as any;
      }

      const parts = (u.fullName || "Staff Member").trim().split(/\s+/);
      const firstName = parts[0] || "Staff";
      const lastName = parts.slice(1).join(" ") || "Member";

      const divFields = {
        divisionId: divisionProfile?.divisionId || null,
        divisionName: divisionProfile?.divisionName || null,
        divisionType: divisionProfile?.divisionType || null,
        qualification: divisionProfile?.qualification || persistedStaffProfile?.qualification || null,
        specialization: divisionProfile?.specialization || null,
        experienceYears:
          typeof divisionProfile?.experienceYears === "number"
            ? divisionProfile.experienceYears
            : typeof persistedStaffProfile?.experienceYears === "number"
              ? persistedStaffProfile.experienceYears
              : null,
        courseIds: divisionProfile?.courseIds || [],
        courseNames: divisionProfile?.courseNames || [],
        classIds: divisionProfile?.classIds || [],
        classNames: divisionProfile?.classNames || [],
        sectionIds: divisionProfile?.sectionIds || [],
        sectionNames: divisionProfile?.sectionNames || [],
        subjectIds: divisionProfile?.subjectIds || [],
        subjectNames: divisionProfile?.subjectNames || [],
        classTeacherSectionId: divisionProfile?.classTeacherSectionId || null,
        classTeacherSectionName: divisionProfile?.classTeacherSectionName || null,
        stream: divisionProfile?.stream || null,
        montessoriQualification: divisionProfile?.montessoriQualification || null,
        montessoriLevel: divisionProfile?.montessoriLevel || null,
        ageGroupSpecialization: divisionProfile?.ageGroupSpecialization || null,
        classroomSectionId: divisionProfile?.classroomSectionId || null,
        classroomSectionName: divisionProfile?.classroomSectionName || null,
      };

      const staffObj = teacherProfile
        ? {
            id: teacherProfile.id,
            institutionId: teacherProfile.institutionId,
            userId: u.id,
            staffEmployeeId: persistedStaffProfile?.staffEmployeeId || teacherProfile.employeeId,
            firstName,
            lastName,
            fullName: u.fullName || `${firstName} ${lastName}`,
            email: u.email,
            phone: u.phone || "",
            designation: persistedStaffProfile?.designation || teacherProfile.designation,
            department:
              persistedStaffProfile?.department?.name ||
              divisionProfile?.departmentName ||
              teacherProfile.department,
            departmentId:
              divisionProfile?.departmentId ||
              persistedStaffProfile?.departmentId ||
              teacherProfile.department,
            joiningDate: divisionProfile?.joiningDate || persistedStaffProfile?.joiningDate || null,
            employmentType:
              divisionProfile?.employmentType || persistedStaffProfile?.employmentType || null,
            gender: divisionProfile?.gender || persistedStaffProfile?.gender || null,
            dob: divisionProfile?.dob || persistedStaffProfile?.dateOfBirth || null,
            addressLine: divisionProfile?.addressLine || persistedStaffProfile?.presentAddress || null,
            ...divFields,
            status: !u.isActive || u.status !== "ACTIVE"
              ? "INACTIVE"
              : persistedStaffProfile?.status === "ON_LEAVE" ? "ON_LEAVE" : "ACTIVE",
          }
        : {
            id: persistedStaffProfile?.id || u.id,
            institutionId: u.institutionId,
            userId: u.id,
            staffEmployeeId: persistedStaffProfile?.staffEmployeeId || `ADM-${u.id.slice(0, 6)}`,
            firstName: persistedStaffProfile?.firstName || firstName,
            lastName: persistedStaffProfile?.lastName || lastName,
            fullName: persistedStaffProfile?.fullName || u.fullName || `${firstName} ${lastName}`,
            email: u.email,
            phone: u.phone || persistedStaffProfile?.phone || "",
            designation: persistedStaffProfile?.designation || ROLE_META[u.role || ""]?.designation || "Staff Member",
            department:
              persistedStaffProfile?.department?.name ||
              divisionProfile?.departmentName ||
              ROLE_META[u.role || ""]?.department ||
              "Administration",
            departmentId:
              divisionProfile?.departmentId ||
              persistedStaffProfile?.departmentId ||
              ROLE_META[u.role || ""]?.department ||
              "Administration",
            joiningDate: divisionProfile?.joiningDate || persistedStaffProfile?.joiningDate || null,
            employmentType:
              divisionProfile?.employmentType || persistedStaffProfile?.employmentType || null,
            gender: divisionProfile?.gender || persistedStaffProfile?.gender || null,
            dob: divisionProfile?.dob || persistedStaffProfile?.dateOfBirth || null,
            addressLine: divisionProfile?.addressLine || persistedStaffProfile?.presentAddress || null,
            ...divFields,
            status: !u.isActive || u.status !== "ACTIVE"
              ? "INACTIVE"
              : persistedStaffProfile?.status === "ON_LEAVE" ? "ON_LEAVE" : "ACTIVE",
          };

      const archiveRecord =
        archivedMap.get(u.id) ||
        (teacherProfile ? archivedMap.get(teacherProfile.id) : null);

      return {
        ...u,
        teacherProfile,
        staff: staffObj,
        divisionProfile,
        ...divFields,
        assignedRoles: assignmentsByUser.get(u.id) || [],
        isArchived: Boolean(archiveRecord),
        archivedAt: archiveRecord?.archivedAt || null,
        archivedBy: archiveRecord?.archivedBy || null,
        archiveReason: archiveRecord?.reason || null,
      };
    });
    const normalizedDivisionFilter =
      options?.divisionId && options.divisionId !== "__ALL__"
        ? options.divisionId.trim()
        : null;
    const visibilityFiltered = options?.includeArchived
      ? staffRows
      : staffRows.filter((row) => !row.isArchived && row.isActive !== false);
    return normalizedDivisionFilter
      ? visibilityFiltered.filter((row) => row.divisionId === normalizedDivisionFilter)
      : visibilityFiltered;
  } catch (err: any) {
    console.warn("[getStaff] Institution-scoped directory query failed.");
    throw err;
  }
}

type StaffRoleAssignmentTransaction = {
  userRoleAssignment: {
    deleteMany: (args: { where: { userId: string; institutionId: string } }) => Promise<unknown>;
    createMany: (args: {
      data: Array<{ userId: string; roleId: string; institutionId: string }>;
      skipDuplicates: boolean;
    }) => Promise<unknown>;
  };
};

export async function replaceStaffRoleAssignments(
  tx: StaffRoleAssignmentTransaction,
  userId: string,
  institutionId: string,
  roleIds: string[]
): Promise<void> {
  await tx.userRoleAssignment.deleteMany({ where: { userId, institutionId } });
  if (roleIds.length === 0) return;

  await tx.userRoleAssignment.createMany({
    data: roleIds.map((roleId) => ({ userId, roleId, institutionId })),
    skipDuplicates: true,
  });
}

export async function createStaff(
  institutionId: string,
  data: {
    fullName: string;
    email: string;
    role?:
      | "TEACHER"
      | "ADMIN"
      | "STAFF"
      | "HOD"
      | "PRINCIPAL"
      | "VICE_PRINCIPAL"
      | "ADMISSIONS_OFFICER"
      | "ACCOUNTANT"
      | "HOSTEL_WARDEN"
      | "TRANSPORT_OFFICER"
      | "LIBRARIAN"
      | "INVENTORY_STAFF";
    phone?: string;
    designation?: string;
    departmentId?: string;
    department?: string;
    employeeId?: string;
    divisionId?: string;
    divisionType?: string;
    headerDivisionId?: string | null;
    headerDivisionType?: string | null;
    qualification?: string;
    specialization?: string;
    experienceYears?: number | string | null;
    courseIds?: string[];
    classIds?: string[];
    sectionIds?: string[];
    subjectIds?: string[];
    classTeacherSectionId?: string | null;
    stream?: string | null;
    montessoriQualification?: string | null;
    montessoriLevel?: string | null;
    ageGroupSpecialization?: string | null;
    classroomSectionId?: string | null;
    employmentType?: string | null;
    joiningDate?: string | null;
    gender?: string | null;
    dob?: string | null;
    addressLine?: string | null;
    roleIds?: string[];
    actorUserId?: string;
    requireNewUser?: boolean;
  }
) {
  const email = data.email.trim().toLowerCase();
  const fullName = data.fullName.trim();
  const effectiveRole = data.role || "TEACHER";
  const { isSchoolInstitutionId } = await import("@/lib/security/school-gate");
  const { isRoleAllowedForInstitutionType } = await import("@/lib/security/rbac");
  const isSchool = await isSchoolInstitutionId(institutionId);
  if (!isRoleAllowedForInstitutionType(effectiveRole, isSchool ? "SCHOOL" : "COLLEGE")) {
    const err: any = new Error(
      `Forbidden: Role '${effectiveRole}' is only available for School / Montessori institutions.`
    );
    err.statusCode = 403;
    throw err;
  }
  const isFacultyRole = effectiveRole === "TEACHER" || effectiveRole === "HOD";
  const userRole = effectiveRole === "HOD" ? "TEACHER" : effectiveRole;

  const validatedDivisionProfile = await resolveAndValidateTeacherDivisionProfile({
    institutionId,
    institutionType: isSchool ? "SCHOOL" : "COLLEGE",
    headerDivisionId: data.headerDivisionId,
    headerDivisionType: data.headerDivisionType,
    bodyDivisionId: data.divisionId,
    bodyDivisionType: data.divisionType,
    role: effectiveRole,
    designation: data.designation,
    departmentId: data.departmentId,
    department: data.department,
    qualification: data.qualification,
    specialization: data.specialization,
    experienceYears: data.experienceYears,
    courseIds: data.courseIds,
    classIds: data.classIds,
    sectionIds: data.sectionIds,
    subjectIds: data.subjectIds,
    classTeacherSectionId: data.classTeacherSectionId,
    stream: data.stream,
    montessoriQualification: data.montessoriQualification,
    montessoriLevel: data.montessoriLevel,
    ageGroupSpecialization: data.ageGroupSpecialization,
    classroomSectionId: data.classroomSectionId,
    employmentType: data.employmentType,
    joiningDate: data.joiningDate,
    gender: data.gender,
    dob: data.dob,
    addressLine: data.addressLine,
  });

  // 1. Database Transaction: Atomic Teacher, Staff & User Account Provisioning
  const { user, teacher, staff } = await db.$transaction(async (tx) => {
    let userRecord = await tx.user.findFirst({
      where: { email },
      include: { teacherProfile: true },
    });

    if (userRecord) {
      if (userRecord.institutionId && userRecord.institutionId !== institutionId) {
        const err: any = new Error("Email is already registered under another institution.");
        err.statusCode = 409;
        throw err;
      }
      if (data.requireNewUser) {
        const err: any = new Error("An account with this email already exists. Assign the existing eligible staff or Warden account instead of creating a duplicate.");
        err.statusCode = 409;
        throw err;
      }
      if (isFacultyRole && userRecord.teacherProfile) {
        const err: any = new Error("A faculty profile is already linked to this email address.");
        err.statusCode = 409;
        throw err;
      }
      userRecord = await tx.user.update({
        where: { id: userRecord.id },
        data: {
          institutionId,
          fullName,
          role: userRole,
          phone: data.phone?.trim() || userRecord.phone || undefined,
        },
        include: { teacherProfile: true },
      });
    } else {
      await assertUserRegistrationCapacity(tx, institutionId);
      userRecord = await tx.user.create({
        data: {
          institutionId,
          email,
          fullName,
          role: userRole,
          phone: data.phone?.trim(),
          isActive: false, // Dormant until password setup
          status: "INACTIVE",
          passwordHash: null,
        },
        include: { teacherProfile: true },
      });
    }

    const employeeId = data.employeeId?.trim() || `FAC-${Date.now().toString().slice(-4)}`;

    const duplicateEmployee = await tx.teacher.findFirst({
      where: { institutionId, employeeId },
      select: { id: true },
    });
    if (duplicateEmployee) {
      const err: any = new Error(`Employee ID "${employeeId}" is already in use within this institution.`);
      err.statusCode = 409;
      throw err;
    }
    const parts = fullName.trim().split(/\s+/);
    const firstName = parts[0] || "Faculty";
    const lastName = parts.slice(1).join(" ") || "Member";
    const DEFAULT_ROLE_DESIGNATIONS: Record<string, string> = {
      HOD: "Professor & HOD",
      ADMIN: "Administrator",
      PRINCIPAL: "Principal",
      VICE_PRINCIPAL: "Vice Principal",
      ADMISSIONS_OFFICER: "Admissions Officer",
      ACCOUNTANT: "Accountant",
      HOSTEL_WARDEN: "Hostel Warden",
      TRANSPORT_OFFICER: "Transport Officer",
      LIBRARIAN: "Librarian",
      INVENTORY_STAFF: "Inventory & Assets Officer",
    };
    const designation =
      data.designation?.trim() ||
      DEFAULT_ROLE_DESIGNATIONS[effectiveRole] ||
      getDivisionTeacherFormConfig(validatedDivisionProfile.divisionType).defaultDesignation;
    const departmentName =
      validatedDivisionProfile.teacherDepartmentText ||
      data.department?.trim() ||
      data.departmentId?.trim() ||
      "General Academics";

    let teacherRecord: any = null;
    if (isFacultyRole) {
      teacherRecord = await tx.teacher.create({
        data: {
          institutionId,
          userId: userRecord.id,
          department: departmentName,
          designation,
          employeeId,
        },
      });
    }

    // Synchronize Staff representation sharing the same userId, institutionId, employeeId, department and designation
    const staffRecord = {
      id: teacherRecord?.id || userRecord.id,
      institutionId,
      userId: userRecord.id,
      staffEmployeeId: employeeId,
      firstName,
      lastName,
      fullName,
      email,
      phone: data.phone?.trim() || userRecord.phone || "",
      department: departmentName,
      departmentId: validatedDivisionProfile.departmentId || departmentName,
      divisionId: validatedDivisionProfile.divisionId,
      divisionType: validatedDivisionProfile.divisionType,
      designation,
      status: "ACTIVE",
    };

    if (Array.isArray(data.roleIds) && data.roleIds.length > 0) {
      await replaceStaffRoleAssignments(tx, userRecord.id, institutionId, data.roleIds);
    } else if (!isFacultyRole && typeof (tx as any).role?.findFirst === "function") {
      // Auto-link matching institution role record if one exists so role matrix counts stay accurate
      const matchingRole = await (tx as any).role.findFirst({
        where: { institutionId, code: data.role },
        select: { id: true },
      });
      if (matchingRole?.id) {
        await replaceStaffRoleAssignments(tx, userRecord.id, institutionId, [matchingRole.id]);
      }
    }

    // Ensure admin/departmental staff have an active default division membership when divisions exist
    if (
      !isFacultyRole &&
      typeof (tx as any).institutionDivision?.findFirst === "function" &&
      typeof (tx as any).divisionMembership?.findFirst === "function"
    ) {
      const targetDiv = data.divisionId
        ? await (tx as any).institutionDivision.findFirst({
            where: { id: data.divisionId, institutionId, status: "ACTIVE" },
            select: { id: true },
          })
        : await (tx as any).institutionDivision.findFirst({
            where: { institutionId, status: "ACTIVE" },
            orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
            select: { id: true },
          });
      if (targetDiv?.id) {
        const existingMem = await (tx as any).divisionMembership.findFirst({
          where: { userId: userRecord.id, divisionId: targetDiv.id },
          select: { id: true },
        });
        if (!existingMem) {
          await (tx as any).divisionMembership.create({
            data: {
              institutionId,
              divisionId: targetDiv.id,
              userId: userRecord.id,
              status: "ACTIVE",
              isPrimary: true,
            },
          });
        }
      }
    }

    await recordAuditLog(tx, {
      institutionId,
      actorUserId: data.actorUserId || null,
      userId: userRecord.id,
      action: "STAFF_CREATED",
      entityType: data.role === "HOSTEL_WARDEN"
        ? "HOSTEL_WARDEN"
        : isFacultyRole
          ? (data.role === "HOD" ? "HOD" : "TEACHER")
          : (data.role === "ADMIN" ? "ADMIN" : "STAFF"),
      entityId: teacherRecord?.id || userRecord.id,
      newValuesJson: JSON.stringify({
        email,
        role: data.role,
        employeeId,
        teacherId: teacherRecord?.id,
        staffEmployeeId: staffRecord.staffEmployeeId,
        ...(Array.isArray(data.roleIds) && data.roleIds.length > 0 ? { roleIds: data.roleIds } : {}),
      }),
    });

    return { user: userRecord, teacher: teacherRecord, staff: staffRecord };
  }, { maxWait: 15000, timeout: 30000 });

  await saveTeacherDivisionProfile(institutionId, user.id, validatedDivisionProfile.meta);
  await syncTeacherRelationalProfile({
    institutionId,
    userId: user.id,
    profile: validatedDivisionProfile.meta,
    designation: teacher?.designation || data.designation || null,
  });

  // 2. Post-Transaction Automation: Non-blocking Invitation for Staff/Faculty/HOD/Admin
  let invitationSent = false;
  let invitationPreviewUrl: string | false = false;
  let invitationError: string | null = null;

  try {
    const rawRole = (data.role || "STAFF").toUpperCase();
    const designationUpper = (data.designation || "").toUpperCase();
    const isHod =
      rawRole === "HOD" ||
      designationUpper.includes("HOD") ||
      designationUpper.includes("HEAD OF DEPARTMENT");

    let invitationRole: string = rawRole;
    if (isHod) {
      invitationRole = "HOD";
    } else if (rawRole === "TEACHER") {
      invitationRole = "TEACHER";
    } else if (rawRole === "ADMIN") {
      invitationRole = "ADMIN";
    } else if (
      [
        "PRINCIPAL",
        "VICE_PRINCIPAL",
        "ADMISSIONS_OFFICER",
        "ACCOUNTANT",
        "HOSTEL_WARDEN",
        "TRANSPORT_OFFICER",
        "LIBRARIAN",
        "INVENTORY_STAFF",
      ].includes(rawRole)
    ) {
      invitationRole = rawRole;
    } else {
      invitationRole = "STAFF";
    }

    // Invalidate previous setup token by setting an initial unique invited marker
    const initialMarker = `INVITED_${Date.now()}_${crypto.randomUUID()}`;
    await db.user.update({
      where: { id: user.id },
      data: { passwordHash: initialMarker },
    });

    const setupToken = await signPasswordSetupToken({
      userId: user.id,
      email: user.email,
      institutionId,
      passwordHash: initialMarker,
    });

    const appUrl = getAppBaseUrl();
    const setupUrl = `${appUrl}/auth/setup-password?token=${encodeURIComponent(setupToken)}`;
    const inst = await db.institution.findUnique({
      where: { id: institutionId },
      select: { name: true, slug: true },
    });

    const portalLoginUrl = getRolePortalLoginUrl(invitationRole, inst?.slug, appUrl);

    const emailRes = await sendRoleCredentialInvitation(
      { email: user.email, name: fullName },
      {
        setupUrl,
        institutionName: inst?.name || "Campus Administration",
        expiresIn: "24 hours",
        role: invitationRole as any,
        loginUrl: portalLoginUrl,
        username: user.email,
        departmentName: data.departmentId || undefined,
        institutionId,
      }
    );

    invitationSent = emailRes.success;
    invitationPreviewUrl = emailRes.previewUrl || false;
    if (!emailRes.success) invitationError = emailRes.error || "Email delivery failed";

    await recordAuditLog(db, {
      institutionId,
      userId: user.id,
      action: emailRes.success ? "INVITATION_SENT" : "INVITATION_FAILED",
      entityType: invitationRole,
      entityId: teacher?.id || user.id,
      newValuesJson: JSON.stringify({
        recipient: user.email,
        role: invitationRole,
        previewUrl: invitationPreviewUrl || undefined,
        error: invitationError || undefined,
      }),
    });

    // In-App Notification for Member
    try {
      const notifTitles: Record<string, string> = {
        HOD: "Welcome to SST-ERP Departmental Leadership Workspace",
        TEACHER: "Welcome to SST-ERP Faculty Portal",
        ADMIN: "Welcome to SST-ERP Institution Administration Portal",
        STAFF: "Welcome to SST-ERP Administrative Staff Portal",
      };
      await db.notification.create({
        data: {
          institutionId,
          title: notifTitles[invitationRole] || "Welcome to SST-ERP Portal",
          message: `Welcome, ${fullName}! Your ${invitationRole} account has been provisioned. Please complete your security profile.`,
          category: "ACADEMIC",
          audienceRole: (invitationRole === "HOD" ? "TEACHER" : invitationRole) as any,
          recipients: {
            create: {
              userId: user.id,
              isRead: false,
            },
          },
        },
      });
    } catch (notifErr: any) {
      console.warn("[createStaff] Post-creation notification error (non-blocking):", notifErr.message);
    }
  } catch (err: any) {
    console.warn("[createStaff] Post-creation invitation error (non-blocking):", err.message);
    invitationError = err.message;
  }

  return {
    ...user,
    user,
    teacher,
    teacherProfile: teacher,
    staff,
    divisionProfile: validatedDivisionProfile.meta,
    invitationSent,
    previewUrl: invitationPreviewUrl,
    invitationError,
  };
}

// ----------------------------------------------------------------------------
// Security Staff Provisioning
// ----------------------------------------------------------------------------

export type SecurityRole = "SECURITY_SUPERVISOR" | "SECURITY_GUARD";

export interface CreateSecurityStaffData {
  fullName: string;
  email: string;
  role: SecurityRole;
  phone?: string;
  actorUserId?: string;
}

export interface CreateSecurityStaffResult {
  user: {
    id: string;
    email: string;
    fullName: string | null;
    role: string;
    institutionId: string;
    isActive: boolean;
    status: string;
  };
  invitationSent: boolean;
  previewUrl: string | false;
  invitationError: string | null;
}

export async function createSecurityStaff(
  institutionId: string,
  data: CreateSecurityStaffData
): Promise<CreateSecurityStaffResult> {
  const email = data.email.trim().toLowerCase();
  const fullName = data.fullName.trim();
  const effectiveRole = data.role.toUpperCase() as SecurityRole;

  if (!["SECURITY_SUPERVISOR", "SECURITY_GUARD"].includes(effectiveRole)) {
    throw new Error("Invalid security role. Must be SECURITY_SUPERVISOR or SECURITY_GUARD.");
  }

   // 1. Database Transaction: Atomic User Account Provisioning (no Teacher/Staff records)
   const userRecord = await db.$transaction(async (tx) => {
     const existing = await tx.user.findFirst({
       where: { email },
     });

     if (existing) {
       const err: any = new Error("Email is already registered. Use a different email address.");
       err.statusCode = 409;
       throw err;
     }

     await assertUserRegistrationCapacity(tx, institutionId);
     let userRecord: any;
     try {
       userRecord = await tx.user.create({
         data: {
           institutionId,
           email,
           fullName,
           role: effectiveRole,
           phone: data.phone?.trim(),
           isActive: false,
           status: "INACTIVE",
           passwordHash: null,
         },
       });
     } catch (err: any) {
       if (err?.code === "P2002") {
         const conflict: any = new Error("Email is already registered. Use a different email address.");
         conflict.statusCode = 409;
         throw conflict;
       }
       throw err;
     }

     await recordAuditLog(tx, {
      institutionId,
      actorUserId: data.actorUserId || null,
      userId: userRecord.id,
      action: "SECURITY_STAFF_CREATED",
      entityType: effectiveRole,
      entityId: userRecord.id,
      newValuesJson: JSON.stringify({
        email,
        role: effectiveRole,
        fullName,
      }),
    });

    return userRecord;
  }, { maxWait: 15000, timeout: 30000 });

  // 2. Post-Transaction Automation: Password Setup Invitation
  let invitationSent = false;
  let invitationPreviewUrl: string | false = false;
  let invitationError: string | null = null;

  try {
    const roleLabels: Record<SecurityRole, string> = {
      SECURITY_SUPERVISOR: "Security Supervisor",
      SECURITY_GUARD: "Security Guard",
    };

    const initialMarker = `INVITED_${Date.now()}_${crypto.randomUUID()}`;
    await db.user.update({
      where: { id: userRecord.id },
      data: { passwordHash: initialMarker },
    });

    const setupToken = await signPasswordSetupToken({
      userId: userRecord.id,
      email: userRecord.email,
      institutionId,
      passwordHash: initialMarker,
    });

    const appUrl = getAppBaseUrl();
    const setupUrl = `${appUrl}/auth/setup-password?token=${encodeURIComponent(setupToken)}`;

    const inst = await db.institution.findUnique({
      where: { id: institutionId },
      select: { name: true, slug: true },
    });

    const portalLoginUrl = getRolePortalLoginUrl(effectiveRole, inst?.slug, appUrl);

    const emailRes = await sendRoleCredentialInvitation(
      { email: userRecord.email, name: fullName },
      {
        setupUrl,
        institutionName: inst?.name || "Campus Administration",
        expiresIn: "24 hours",
        role: effectiveRole,
        loginUrl: portalLoginUrl,
        username: userRecord.email,
        institutionId,
      }
    );

    invitationSent = emailRes.success;
    invitationPreviewUrl = emailRes.previewUrl || false;
    if (!emailRes.success) invitationError = emailRes.error || "Email delivery failed";

    await recordAuditLog(db, {
      institutionId,
      userId: userRecord.id,
      action: emailRes.success ? "INVITATION_SENT" : "INVITATION_FAILED",
      entityType: effectiveRole,
      entityId: userRecord.id,
      newValuesJson: JSON.stringify({
        recipient: userRecord.email,
        role: effectiveRole,
        previewUrl: invitationPreviewUrl || undefined,
        error: invitationError || undefined,
      }),
    });

    // In-App Notification
    try {
      await db.notification.create({
        data: {
          institutionId,
          title: `Welcome to SST-ERP Security Portal — ${roleLabels[effectiveRole]}`,
          message: `Welcome, ${fullName}! Your ${roleLabels[effectiveRole]} account has been provisioned. Please complete your security profile.`,
          category: "SECURITY",
          audienceRole: effectiveRole,
          recipients: {
            create: {
              userId: userRecord.id,
              isRead: false,
            },
          },
        },
      });
    } catch (notifErr: any) {
      console.warn("[createSecurityStaff] Post-creation notification error (non-blocking):", notifErr.message);
    }
  } catch (err: any) {
    console.warn("[createSecurityStaff] Post-creation invitation error (non-blocking):", err.message);
    invitationError = err.message;
  }

  return {
    user: {
      id: userRecord.id,
      email: userRecord.email,
      fullName: userRecord.fullName,
      role: userRecord.role || effectiveRole,
      institutionId: userRecord.institutionId || institutionId,
      isActive: userRecord.isActive,
      status: userRecord.status,
    },
    invitationSent,
    previewUrl: invitationPreviewUrl,
    invitationError,
  };
}

// ----------------------------------------------------------------------------
// Security Staff Management: List, Update Role, Revoke
// ----------------------------------------------------------------------------

export interface SecurityStaffMember {
  id: string;
  email: string;
  fullName: string | null;
  role: SecurityRole;
  isActive: boolean;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export async function getSecurityStaff(institutionId: string): Promise<SecurityStaffMember[]> {
  const users = await db.user.findMany({
    where: {
      institutionId,
      role: { in: ["SECURITY_SUPERVISOR", "SECURITY_GUARD"] },
    },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      isActive: true,
      status: true,
      lastLoginAt: true,
      createdAt: true,
    },
    orderBy: [{ role: "asc" }, { createdAt: "desc" }],
  });

  return users.map((u) => ({
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role as SecurityRole,
    isActive: u.isActive,
    status: u.status ?? "UNKNOWN",
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
  }));
}

export interface UpdateSecurityStaffRoleData {
  userId: string;
  newRole: SecurityRole;
  actorUserId?: string;
}

export async function updateSecurityStaffRole(
  institutionId: string,
  data: UpdateSecurityStaffRoleData
): Promise<SecurityStaffMember> {
  const { userId, newRole, actorUserId } = data;

  if (!["SECURITY_SUPERVISOR", "SECURITY_GUARD"].includes(newRole)) {
    throw new Error("Invalid security role. Must be SECURITY_SUPERVISOR or SECURITY_GUARD.");
  }

  const user = await db.user.findFirst({
    where: { id: userId, institutionId },
  });

  if (!user) {
    throw new Error("Security staff member not found.");
  }

  if (!["SECURITY_SUPERVISOR", "SECURITY_GUARD"].includes(user.role || "")) {
    throw new Error("User is not a security staff member.");
  }

  const oldRole = user.role;
  const updatedUser = await db.user.update({
    where: { id: userId },
    data: { role: newRole },
  });

  await recordAuditLog(db, {
    institutionId,
    actorUserId: actorUserId || null,
    userId,
    action: "SECURITY_STAFF_ROLE_CHANGED",
    entityType: newRole,
    entityId: userId,
    oldValuesJson: JSON.stringify({ role: oldRole }),
    newValuesJson: JSON.stringify({ role: newRole }),
  });

  return {
    id: updatedUser.id,
    email: updatedUser.email,
    fullName: updatedUser.fullName,
    role: updatedUser.role as SecurityRole,
    isActive: updatedUser.isActive,
    status: updatedUser.status ?? "UNKNOWN",
    lastLoginAt: updatedUser.lastLoginAt ? updatedUser.lastLoginAt.toISOString() : null,
    createdAt: updatedUser.createdAt.toISOString(),
  };
}

export interface RevokeSecurityStaffData {
  userId: string;
  actorUserId?: string;
}

export async function revokeSecurityStaff(
  institutionId: string,
  data: RevokeSecurityStaffData
): Promise<{ success: boolean; message: string }> {
  const { userId, actorUserId } = data;

  const user = await db.user.findFirst({
    where: { id: userId, institutionId },
  });

  if (!user) {
    throw new Error("Security staff member not found.");
  }

  if (!["SECURITY_SUPERVISOR", "SECURITY_GUARD"].includes(user.role || "")) {
    throw new Error("User is not a security staff member.");
  }

  const oldRole = user.role;
  await db.user.update({
    where: { id: userId },
    data: {
      role: "STAFF",
      isActive: false,
      status: "INACTIVE",
    },
  });

  await recordAuditLog(db, {
    institutionId,
    actorUserId: actorUserId || null,
    userId,
    action: "SECURITY_STAFF_REVOKED",
    entityType: oldRole,
    entityId: userId,
    oldValuesJson: JSON.stringify({ role: oldRole }),
    newValuesJson: JSON.stringify({ role: "STAFF" }),
  });

  return { success: true, message: "Security staff assignment revoked. User account deactivated." };
}

export const adminAcademicYearsCache = new Map<string, { data: any[]; timestamp: number }>();
export const adminDepartmentsCache = new Map<string, { data: any[]; timestamp: number }>();
export const adminCoursesCache = new Map<string, { data: any[]; timestamp: number }>();

export function invalidateAcademicYearsCache(institutionId?: string) {
  if (institutionId) {
    adminAcademicYearsCache.delete(institutionId);
  } else {
    adminAcademicYearsCache.clear();
  }
}

export function invalidateDepartmentsCache(institutionId?: string) {
  if (institutionId) {
    adminDepartmentsCache.delete(institutionId);
  } else {
    adminDepartmentsCache.clear();
  }
}

export function invalidateCoursesCache(institutionId?: string) {
  if (institutionId) {
    adminCoursesCache.delete(institutionId);
  } else {
    adminCoursesCache.clear();
  }
}

export async function getAcademicYears(institutionId: string) {
  const cached = adminAcademicYearsCache.get(institutionId);
  if (cached && Date.now() - cached.timestamp < 30_000) {
    return cached.data;
  }

  const years = await db.academicYear.findMany({
    where: { institutionId },
    orderBy: { startDate: "desc" },
  });

  // Query terms relational table scoped strictly to the authenticated institution
  let termsByYearId: Record<string, any[]> = {};
  try {
    const tableCheck: any[] = await db.$queryRaw`SELECT to_regclass('public.academic_terms')::text as tbl;`;
    if (tableCheck && tableCheck[0]?.tbl !== null) {
      const termRows: any[] = await db.$queryRaw`
        SELECT
          "id"::text,
          "institutionId"::text,
          "academicYearId"::text,
          "name",
          "code",
          "startDate",
          "endDate",
          "isCurrent",
          "status"
        FROM academic_terms
        WHERE "institutionId" = ${institutionId}
        ORDER BY "startDate" ASC;
      `;
      for (const t of termRows) {
        if (!termsByYearId[t.academicYearId]) {
          termsByYearId[t.academicYearId] = [];
        }
        termsByYearId[t.academicYearId].push(t);
      }
    }
  } catch {
    // academic_terms table pending migration in production database
  }

  const result = years.map((ay) => ({
    ...ay,
    terms: termsByYearId[ay.id] || [],
  }));
  setBoundedMap(adminAcademicYearsCache, institutionId, { data: result, timestamp: Date.now() }, 500, (v, now) => now - v.timestamp >= 30_000);
  return result;
}

function academicYearError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

function toUtcCalendarDayMs(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function isPgUniqueViolation(error: any): boolean {
  const code = error?.code || error?.cause?.code;
  const driverCode = error?.meta?.driverAdapterError?.cause?.originalCode;
  return code === "P2002" || code === "23505" || driverCode === "23505";
}

function isPgForeignKeyViolation(error: any): boolean {
  const code = error?.code || error?.cause?.code;
  const driverCode = error?.meta?.driverAdapterError?.cause?.originalCode;
  return code === "P2003" || code === "23503" || driverCode === "23503";
}

function normalizeAndValidateAcademicYearTerms(
  terms: { id?: string; name?: string; termNumber?: number; startDate: Date | string; endDate: Date | string; isCurrent?: boolean }[],
  ayStart: Date,
  ayEnd: Date,
) {
  const validatedTerms: { id?: string; name: string; startDate: Date; endDate: Date; isCurrent: boolean }[] = [];
  const seenNames = new Set<string>();
  const ayStartDay = toUtcCalendarDayMs(ayStart);
  const ayEndDay = toUtcCalendarDayMs(ayEnd);
  let currentTermCount = 0;

  for (let i = 0; i < terms.length; i++) {
    const t = terms[i];
    const tName = typeof t.name === "string" ? t.name.trim() : "";
    if (!tName) {
      throw academicYearError(400, `Term #${i + 1} must have a valid title.`);
    }
    const lowerName = tName.toLowerCase();
    if (seenNames.has(lowerName)) {
      throw academicYearError(400, `Duplicate term title "${tName}". Each term in an academic cycle must have a unique title.`);
    }
    seenNames.add(lowerName);

    const tStart = new Date(t.startDate);
    const tEnd = new Date(t.endDate);
    if (isNaN(tStart.getTime()) || isNaN(tEnd.getTime())) {
      throw academicYearError(400, `Term "${tName}" has invalid date values.`);
    }
    if (tStart >= tEnd) {
      throw academicYearError(400, `Term "${tName}" start date must precede its end date.`);
    }
    const tStartDay = toUtcCalendarDayMs(tStart);
    const tEndDay = toUtcCalendarDayMs(tEnd);
    if (tStartDay < ayStartDay || tEndDay > ayEndDay) {
      throw academicYearError(
        400,
        `Term "${tName}" dates (${tStart.toISOString().split("T")[0]} to ${tEnd.toISOString().split("T")[0]}) must fall within academic year boundary (${ayStart.toISOString().split("T")[0]} to ${ayEnd.toISOString().split("T")[0]}).`,
      );
    }

    const isTermCurrent = Boolean(t.isCurrent);
    if (isTermCurrent) currentTermCount++;

    validatedTerms.push({
      id: typeof t.id === "string" && t.id.trim() ? t.id.trim() : undefined,
      name: tName,
      startDate: tStart,
      endDate: tEnd,
      isCurrent: isTermCurrent,
    });
  }

  if (currentTermCount > 1) {
    throw academicYearError(400, "Only one term can be marked as current per academic year.");
  }

  const sorted = [...validatedTerms].sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
  for (let i = 0; i < sorted.length - 1; i++) {
    const cur = sorted[i];
    const nxt = sorted[i + 1];
    if (cur.endDate > nxt.startDate) {
      throw academicYearError(
        400,
        `Terms cannot overlap: "${cur.name}" ends on ${cur.endDate.toISOString().split("T")[0]}, but "${nxt.name}" starts on ${nxt.startDate.toISOString().split("T")[0]}.`,
      );
    }
  }

  return validatedTerms;
}

export async function createAcademicYear(
  institutionId: string,
  data: {
    name: string;
    startDate: Date;
    endDate: Date;
    isCurrent?: boolean;
    terms?: { name: string; termNumber?: number; startDate: Date; endDate: Date; isCurrent?: boolean }[];
  }
) {
  adminAcademicYearsCache.delete(institutionId);
  const normalizedName = typeof data.name === "string" ? data.name.trim() : "";
  if (!normalizedName) {
    throw academicYearError(400, "Academic year name is required.");
  }

  const ayStart = new Date(data.startDate);
  const ayEnd = new Date(data.endDate);
  if (isNaN(ayStart.getTime()) || isNaN(ayEnd.getTime())) {
    throw academicYearError(400, "Valid academic year start and end dates are required.");
  }
  if (ayStart >= ayEnd) {
    throw academicYearError(400, "Academic year start date must precede end date.");
  }

  const validatedTerms =
    data.terms && Array.isArray(data.terms) && data.terms.length > 0
      ? normalizeAndValidateAcademicYearTerms(data.terms, ayStart, ayEnd)
      : [];

  try {
    const result = await db.$transaction(async (tx) => {
      // Advisory lock serialized per institution to safely prevent concurrent duplicate inserts
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ay_' || ${institutionId}))`;

      // Case-insensitive duplicate name check scoped strictly to the authenticated institution
      const existing = await tx.academicYear.findFirst({
        where: {
          institutionId,
          name: { equals: normalizedName, mode: "insensitive" },
        },
      });

      if (existing) {
        throw academicYearError(409, `Academic year "${normalizedName}" already exists for this institution.`);
      }

      if (data.isCurrent) {
        await tx.academicYear.updateMany({
          where: { institutionId },
          data: { isCurrent: false },
        });
      }

      const created = await tx.academicYear.create({
        data: {
          institutionId,
          name: normalizedName,
          startDate: ayStart,
          endDate: ayEnd,
          isCurrent: !!data.isCurrent,
          status: "ACTIVE",
        },
      });

      // Relational persistence for academic terms
      let persistedTerms: any[] = [];
      if (validatedTerms.length > 0) {
        const tableCheck: any[] = await tx.$queryRaw`SELECT to_regclass('public.academic_terms')::text as tbl;`;
        const hasTermsTable = tableCheck && tableCheck[0]?.tbl !== null;

        if (hasTermsTable) {
          for (const t of validatedTerms) {
            const termId = crypto.randomUUID();
            // Cast termId explicitly to ::uuid so PostgreSQL does not reject TEXT driver parameters on UUID primary keys.
            await tx.$executeRaw`
              INSERT INTO academic_terms ("id", "institutionId", "academicYearId", "name", "startDate", "endDate", "isCurrent", "status", "createdAt", "updatedAt")
              VALUES (${termId}::uuid, ${institutionId}, ${created.id}, ${t.name}, ${t.startDate}, ${t.endDate}, ${t.isCurrent}, 'ACTIVE', NOW(), NOW())
            `;
            persistedTerms.push({
              id: termId,
              institutionId,
              academicYearId: created.id,
              name: t.name,
              startDate: t.startDate,
              endDate: t.endDate,
              isCurrent: t.isCurrent,
              status: "ACTIVE",
            });
          }
        } else {
          persistedTerms = validatedTerms.map((t, idx) => ({
            id: `term-${idx + 1}`,
            institutionId,
            academicYearId: created.id,
            name: t.name,
            startDate: t.startDate,
            endDate: t.endDate,
            isCurrent: t.isCurrent,
            status: "ACTIVE",
          }));
        }
      }

      return {
        ...created,
        terms: persistedTerms,
      };
    });

    adminAcademicYearsCache.delete(institutionId);
    return result;
  } catch (error: any) {
    if (error?.statusCode) {
      throw error;
    }
    if (isPgUniqueViolation(error)) {
      throw academicYearError(409, `Academic year "${normalizedName}" already exists for this institution.`);
    }
    throw error;
  }
}

export async function updateAcademicYear(
  institutionId: string,
  data: {
    id: string;
    name?: string;
    startDate?: Date;
    endDate?: Date;
    isCurrent?: boolean;
    terms?: { id?: string; name: string; termNumber?: number; startDate: Date | string; endDate: Date | string; isCurrent?: boolean }[];
  }
) {
  const id = typeof data.id === "string" ? data.id.trim() : "";
  if (!id) {
    throw academicYearError(400, "Academic Year ID required.");
  }

  let normalizedName: string | undefined;
  if (data.name !== undefined) {
    if (typeof data.name !== "string" || !data.name.trim()) {
      throw academicYearError(400, "Academic year name is required.");
    }
    normalizedName = data.name.trim();
  }

  adminAcademicYearsCache.delete(institutionId);

  try {
    const result = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ay_' || ${institutionId}))`;

      const existingAY = await tx.academicYear.findFirst({
        where: { id, institutionId },
      });
      if (!existingAY) {
        throw academicYearError(404, "Academic year not found or access denied.");
      }

      if (normalizedName && normalizedName.toLowerCase() !== existingAY.name.toLowerCase()) {
        const conflict = await tx.academicYear.findFirst({
          where: {
            institutionId,
            name: { equals: normalizedName, mode: "insensitive" },
            id: { not: id },
          },
        });
        if (conflict) {
          throw academicYearError(409, `Academic year "${normalizedName}" already exists for this institution.`);
        }
      }

      const parsedAYStart = data.startDate !== undefined ? new Date(data.startDate) : existingAY.startDate;
      const parsedAYEnd = data.endDate !== undefined ? new Date(data.endDate) : existingAY.endDate;
      if (isNaN(parsedAYStart.getTime()) || isNaN(parsedAYEnd.getTime())) {
        throw academicYearError(400, "Valid academic year start and end dates are required.");
      }
      if (parsedAYStart >= parsedAYEnd) {
        throw academicYearError(400, "Academic year start date must precede end date.");
      }

      await tx.academicYear.updateMany({
        where: { id, institutionId },
        data: {
          ...(normalizedName ? { name: normalizedName } : {}),
          startDate: parsedAYStart,
          endDate: parsedAYEnd,
          ...(typeof data.isCurrent === "boolean" ? { isCurrent: data.isCurrent } : {}),
        },
      });

      if (data.isCurrent) {
        await tx.academicYear.updateMany({
          where: { institutionId, id: { not: id } },
          data: { isCurrent: false },
        });
      }

      const tableCheck: any[] = await tx.$queryRaw`SELECT to_regclass('public.academic_terms')::text as tbl;`;
      const hasTermsTable = tableCheck && tableCheck[0]?.tbl !== null;
      const shouldSyncTerms = Array.isArray(data.terms) && data.terms.length > 0;
      let returnedTerms: any[] = [];

      if (shouldSyncTerms) {
        const validatedTerms = normalizeAndValidateAcademicYearTerms(data.terms!, parsedAYStart, parsedAYEnd);

        if (hasTermsTable) {
          const existingTermRows: Array<{ id: string; name: string }> = await tx.$queryRaw`
            SELECT "id"::text, "name"
            FROM academic_terms
            WHERE "academicYearId" = ${id} AND "institutionId" = ${institutionId}
          `;
          const existingTermMap = new Map(existingTermRows.map((row) => [row.id, row.name]));
          const matchedExistingIds = new Set<string>();
          for (const t of validatedTerms) {
            if (t.id && existingTermMap.has(t.id) && !matchedExistingIds.has(t.id)) {
              matchedExistingIds.add(t.id);
            }
          }

          // Delete only terms intentionally removed from this academic year, preserving child FK references on kept terms.
          for (const existingRow of existingTermRows) {
            if (matchedExistingIds.has(existingRow.id)) continue;
            try {
              await tx.$executeRaw`
                DELETE FROM academic_terms
                WHERE "id" = ${existingRow.id}::uuid AND "academicYearId" = ${id} AND "institutionId" = ${institutionId}
              `;
            } catch (err: any) {
              if (isPgForeignKeyViolation(err)) {
                throw academicYearError(
                  409,
                  `Term "${existingRow.name}" cannot be removed because it is referenced by timetable, attendance, or examination records.`,
                );
              }
              throw err;
            }
          }

          // Reset active flag before writing updated terms to avoid unique partial index collision when switching current terms.
          await tx.$executeRaw`
            UPDATE academic_terms
            SET "isCurrent" = false, "updatedAt" = NOW()
            WHERE "academicYearId" = ${id} AND "institutionId" = ${institutionId}
          `;

          const assignedIds = new Set<string>();
          for (const t of validatedTerms) {
            const reuseExistingId = t.id && existingTermMap.has(t.id) && !assignedIds.has(t.id) ? t.id : null;
            if (reuseExistingId) {
              assignedIds.add(reuseExistingId);
              await tx.$executeRaw`
                UPDATE academic_terms
                SET "name" = ${t.name},
                    "startDate" = ${t.startDate},
                    "endDate" = ${t.endDate},
                    "isCurrent" = ${t.isCurrent},
                    "status" = 'ACTIVE',
                    "updatedAt" = NOW()
                WHERE "id" = ${reuseExistingId}::uuid AND "academicYearId" = ${id} AND "institutionId" = ${institutionId}
              `;
              returnedTerms.push({
                id: reuseExistingId,
                institutionId,
                academicYearId: id,
                name: t.name,
                startDate: t.startDate,
                endDate: t.endDate,
                isCurrent: t.isCurrent,
                status: "ACTIVE",
              });
            } else {
              const termId = crypto.randomUUID();
              assignedIds.add(termId);
              await tx.$executeRaw`
                INSERT INTO academic_terms ("id", "institutionId", "academicYearId", "name", "startDate", "endDate", "isCurrent", "status", "createdAt", "updatedAt")
                VALUES (${termId}::uuid, ${institutionId}, ${id}, ${t.name}, ${t.startDate}, ${t.endDate}, ${t.isCurrent}, 'ACTIVE', NOW(), NOW())
              `;
              returnedTerms.push({
                id: termId,
                institutionId,
                academicYearId: id,
                name: t.name,
                startDate: t.startDate,
                endDate: t.endDate,
                isCurrent: t.isCurrent,
                status: "ACTIVE",
              });
            }
          }
        } else {
          returnedTerms = validatedTerms.map((t, idx) => ({
            id: t.id || `term-${idx + 1}`,
            institutionId,
            academicYearId: id,
            name: t.name,
            startDate: t.startDate,
            endDate: t.endDate,
            isCurrent: t.isCurrent,
            status: "ACTIVE",
          }));
        }
      } else if (hasTermsTable) {
        returnedTerms = await tx.$queryRaw`
          SELECT "id"::text, "institutionId"::text, "academicYearId"::text, "name", "startDate", "endDate", "isCurrent", "status"
          FROM academic_terms
          WHERE "academicYearId" = ${id} AND "institutionId" = ${institutionId}
          ORDER BY "startDate" ASC;
        `;
      }

      const updatedAY = await tx.academicYear.findFirst({
        where: { id, institutionId },
      });

      return updatedAY ? { ...updatedAY, terms: returnedTerms } : null;
    });

    adminAcademicYearsCache.delete(institutionId);
    return result;
  } catch (error: any) {
    if (error?.statusCode) {
      throw error;
    }
    if (isPgUniqueViolation(error)) {
      throw academicYearError(409, `Academic year "${normalizedName || id}" conflicts with an existing academic year or term.`);
    }
    throw error;
  }
}

export async function getDepartments(institutionId: string) {
  const cached = adminDepartmentsCache.get(institutionId);
  if (cached && Date.now() - cached.timestamp < 30_000) {
    return cached.data;
  }
  try {
    const [persistedDepts, courseDepts, teacherDepts] = await Promise.all([
      db.department.findMany({
        where: { institutionId },
        include: {
          division: { select: { id: true, name: true, code: true, status: true } },
          hodStaff: {
            select: {
              id: true,
              userId: true,
              fullName: true,
              email: true,
              phone: true,
              user: { select: { id: true, fullName: true, email: true, phone: true } },
            },
          },
          courses: { select: { id: true, name: true, code: true, department: true, departmentId: true, divisionId: true } },
        },
        orderBy: { name: "asc" },
      }),
      db.course.findMany({
        where: { institutionId },
        select: { id: true, name: true, code: true, department: true, departmentId: true, divisionId: true },
      }),
      db.teacher.findMany({
        where: { institutionId },
        select: {
          id: true,
          department: true,
          designation: true,
          employeeId: true,
          user: {
            select: {
              fullName: true,
              email: true,
              phone: true,
            },
          },
        },
      }),
    ]);

    const result: any[] = [];
    const seenKeys = new Set<string>();

    for (const dept of persistedDepts) {
      const nameLower = dept.name.trim().toLowerCase();
      seenKeys.add(nameLower);
      seenKeys.add(dept.code.trim().toLowerCase());
      const matchingTeachers = teacherDepts.filter((t) => {
        const td = t.department?.trim().toLowerCase();
        return td === nameLower || td === dept.code.trim().toLowerCase();
      });
      const hod =
        matchingTeachers.find(
          (t) => t.designation?.toUpperCase().includes("HOD") || t.designation?.toUpperCase().includes("HEAD OF")
        ) || matchingTeachers[0];
      const combinedCourses = dept.courses.length
        ? dept.courses
        : courseDepts.filter((c) => c.departmentId === dept.id || c.department?.trim().toLowerCase() === nameLower);

      const hodName =
        dept.hodStaff?.user?.fullName ||
        dept.hodStaff?.fullName ||
        hod?.user?.fullName ||
        "Unassigned";
      const hodEmail =
        dept.email ||
        dept.hodStaff?.user?.email ||
        dept.hodStaff?.email ||
        hod?.user?.email ||
        "";
      const hodPhone =
        dept.phone ||
        dept.hodStaff?.user?.phone ||
        dept.hodStaff?.phone ||
        hod?.user?.phone ||
        "";

      result.push({
        id: dept.id,
        institutionId,
        divisionId: dept.divisionId,
        division: dept.division || null,
        name: dept.name,
        code: dept.code,
        status: dept.status,
        hodStaffId: dept.hodStaffId || dept.hodStaff?.id || null,
        hodUserId: dept.hodStaff?.userId || dept.hodStaff?.user?.id || null,
        headOfDepartment: hodName,
        email: hodEmail,
        phone: hodPhone,
        facultyCount: matchingTeachers.length,
        studentCapacity: dept.studentCapacity || (combinedCourses.length > 0 ? combinedCourses.length * 60 : 120),
        description: dept.description || `${dept.name} Department`,
        courses: combinedCourses,
        staff: matchingTeachers,
      });
    }

    const extraNames = Array.from(
      new Set([
        ...courseDepts.map((c) => c.department?.trim()),
        ...teacherDepts.map((t) => t.department?.trim()),
      ])
    ).filter((d): d is string => Boolean(d) && !seenKeys.has(d!.toLowerCase()));

    extraNames.forEach((name, idx) => {
      const matchingTeachers = teacherDepts.filter((t) => t.department?.trim().toLowerCase() === name.toLowerCase());
      const matchingCourses = courseDepts.filter((c) => c.department?.trim().toLowerCase() === name.toLowerCase());
      const hod =
        matchingTeachers.find(
          (t) => t.designation?.toUpperCase().includes("HOD") || t.designation?.toUpperCase().includes("HEAD OF")
        ) || matchingTeachers[0];

      const cleanCode = name.replace(/[^a-zA-Z0-9]/g, "").substring(0, 4).toUpperCase() || `D${idx + 1}`;
      result.push({
        id: `dept_${cleanCode.toLowerCase()}`,
        institutionId,
        divisionId: matchingCourses[0]?.divisionId || null,
        division: null,
        name,
        code: cleanCode,
        status: "ACTIVE",
        headOfDepartment: hod?.user?.fullName || "Unassigned",
        email: hod?.user?.email || "",
        phone: hod?.user?.phone || "",
        facultyCount: matchingTeachers.length,
        studentCapacity: matchingCourses.length > 0 ? matchingCourses.length * 60 : 120,
        description: `${name} Department`,
        courses: matchingCourses,
        staff: matchingTeachers,
      });
    });

    setBoundedMap(adminDepartmentsCache, institutionId, { data: result, timestamp: Date.now() }, 500, (v, now) => now - v.timestamp >= 30_000);
    return result;
  } catch (err: any) {
    console.warn("[getDepartments] Error deriving departments:", err?.message);
    return [];
  }
}

async function resolveOrProvisionDepartmentHod(
  institutionId: string,
  params: {
    departmentId: string;
    departmentName: string;
    departmentCode: string;
    hodStaffId?: string;
    hodUserId?: string;
    hodName?: string;
    hodEmail?: string;
    hodPhone?: string;
  },
): Promise<{
  hodStaffId: string | null;
  hodUserId: string | null;
  hodName: string;
  hodEmail: string;
  hodPhone: string;
}> {
  const cleanEmail = params.hodEmail?.trim().toLowerCase() || "";
  const cleanPhone = params.hodPhone?.trim() || "";
  const cleanName = params.hodName?.trim() || "";

  let staffRecord: any = null;
  if (params.hodStaffId && isUuid(params.hodStaffId)) {
    staffRecord = await db.staff.findFirst({
      where: { id: params.hodStaffId, institutionId },
      include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
    });
  }

  if (!staffRecord && params.hodUserId && isUuid(params.hodUserId)) {
    staffRecord = await db.staff.findFirst({
      where: { userId: params.hodUserId, institutionId },
      include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
    });
    if (!staffRecord) {
      const userRec = await db.user.findFirst({
        where: { id: params.hodUserId, institutionId },
        select: { id: true, fullName: true, email: true, phone: true },
      });
      if (userRec) {
        const resolvedFullName = cleanName || userRec.fullName || `HOD ${params.departmentName}`;
        const nameParts = resolvedFullName.trim().split(/\s+/);
        const firstName = nameParts[0] || "HOD";
        const lastName = nameParts.slice(1).join(" ") || "Faculty";
        staffRecord = await db.staff.create({
          data: {
            institutionId,
            userId: userRec.id,
            staffEmployeeId: `HOD-${params.departmentCode}-${Date.now().toString(36).slice(-4)}`.toUpperCase(),
            firstName,
            lastName,
            fullName: resolvedFullName,
            email: cleanEmail || userRec.email,
            phone: cleanPhone || userRec.phone || "",
            designation: `HOD (${params.departmentCode})`,
            departmentId: params.departmentId,
            status: "ACTIVE",
          },
          include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
        });
      }
    }
  }

  if (!staffRecord && cleanEmail) {
    staffRecord = await db.staff.findFirst({
      where: { institutionId, email: { equals: cleanEmail, mode: "insensitive" } },
      include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
    });
  }

  if (!staffRecord && cleanEmail) {
    try {
      const provisioned = await createStaff(institutionId, {
        fullName: cleanName || `HOD ${params.departmentName}`,
        email: cleanEmail,
        phone: cleanPhone || undefined,
        role: "HOD",
        designation: `Professor & HOD (${params.departmentCode})`,
        departmentId: params.departmentId,
      });
      if (provisioned?.id) {
        staffRecord = await db.staff.findFirst({
          where: { userId: provisioned.id, institutionId },
          include: { user: { select: { id: true, fullName: true, email: true, phone: true } } },
        });
      }
    } catch (hodErr: any) {
      console.warn("[DepartmentHOD] Provisioning warning:", hodErr?.message);
    }
  }

  const resolvedUserId = staffRecord?.userId || staffRecord?.user?.id || params.hodUserId || null;
  if (staffRecord?.id) {
    await db.staff
      .update({
        where: { id: staffRecord.id },
        data: {
          departmentId: params.departmentId,
          designation: staffRecord.designation || `HOD (${params.departmentCode})`,
        },
      })
      .catch(() => {});
  }

  return {
    hodStaffId: staffRecord?.id || null,
    hodUserId: resolvedUserId,
    hodName: cleanName || staffRecord?.user?.fullName || staffRecord?.fullName || "Unassigned",
    hodEmail: cleanEmail || staffRecord?.user?.email || staffRecord?.email || "",
    hodPhone: cleanPhone || staffRecord?.user?.phone || staffRecord?.phone || "",
  };
}

export async function createDepartment(
  institutionId: string,
  data: {
    name: string;
    code: string;
    description?: string;
    divisionId?: string | null;
    hodStaffId?: string;
    hodUserId?: string;
    hodName?: string;
    hodEmail?: string;
    hodPhone?: string;
    facultyCount?: number;
    studentCapacity?: number;
  }
) {
  adminDepartmentsCache.delete(institutionId);
  const cleanCode = data.code.trim().toUpperCase();
  const cleanName = data.name.trim();
  const cleanHodName = data.hodName?.trim() || "";
  const cleanHodEmail = data.hodEmail?.trim().toLowerCase() || "";
  const cleanHodPhone = data.hodPhone?.trim() || "";

  if (!cleanHodName) {
    const err: any = new Error("Head of Department (HOD) is required.");
    err.statusCode = 400;
    throw err;
  }
  if (!cleanHodEmail || !isValidEmail(cleanHodEmail)) {
    const err: any = new Error("A valid Official Department Email is required.");
    err.statusCode = 400;
    throw err;
  }
  if (!cleanHodPhone || !isValidPhone(cleanHodPhone)) {
    const err: any = new Error("A valid Department Contact Number is required (7-15 digits).");
    err.statusCode = 400;
    throw err;
  }

  let divisionId: string | null = null;
  if (data.divisionId && isUuid(data.divisionId)) {
    const div = await db.institutionDivision.findFirst({
      where: { id: data.divisionId, institutionId },
      select: { id: true, status: true },
    });
    if (!div || div.status === "ARCHIVED") {
      const err: any = new Error("Requested educational division does not exist or has been archived.");
      err.statusCode = 403;
      throw err;
    }
    divisionId = div.id;
  }

  const existing = await db.department.findFirst({
    where: { institutionId, code: cleanCode },
    select: { id: true },
  });
  if (existing) {
    const err: any = new Error(`Department with code "${cleanCode}" already exists.`);
    err.statusCode = 409;
    throw err;
  }

  const capacity =
    typeof data.studentCapacity === "number" && Number.isFinite(data.studentCapacity) && data.studentCapacity > 0
      ? Math.round(data.studentCapacity)
      : 120;

  const created = await db.department.create({
    data: {
      id: crypto.randomUUID(),
      institutionId,
      divisionId,
      name: cleanName,
      code: cleanCode,
      email: cleanHodEmail,
      phone: cleanHodPhone,
      studentCapacity: capacity,
      description: data.description?.trim() || `${cleanName} Department`,
      status: "ACTIVE",
    },
    include: {
      division: { select: { id: true, name: true, code: true, status: true } },
    },
  });

  const resolvedHod = await resolveOrProvisionDepartmentHod(institutionId, {
    departmentId: created.id,
    departmentName: cleanName,
    departmentCode: cleanCode,
    hodStaffId: data.hodStaffId,
    hodUserId: data.hodUserId,
    hodName: cleanHodName,
    hodEmail: cleanHodEmail,
    hodPhone: cleanHodPhone,
  });

  if (resolvedHod.hodStaffId) {
    await db.department.update({
      where: { id: created.id },
      data: { hodStaffId: resolvedHod.hodStaffId },
    });
  }

  if (resolvedHod.hodUserId) {
    await sendNotification({
      institutionId,
      title: `HOD Assignment: ${cleanName} (${cleanCode})`,
      message: `You have been assigned as Head of Department (HOD) for ${cleanName} (${cleanCode}).`,
      category: "SYSTEM",
      audienceRole: "TEACHER",
      recipientUserIds: [resolvedHod.hodUserId],
    }).catch((err) => {
      console.warn("[createDepartment] HOD notification warning:", err?.message);
    });
  }

  adminDepartmentsCache.delete(institutionId);

  return {
    id: created.id,
    institutionId,
    divisionId: created.divisionId,
    division: created.division || null,
    name: created.name,
    code: created.code,
    status: created.status,
    hodStaffId: resolvedHod.hodStaffId,
    hodUserId: resolvedHod.hodUserId,
    headOfDepartment: resolvedHod.hodName,
    email: resolvedHod.hodEmail,
    phone: resolvedHod.hodPhone,
    facultyCount:
      typeof data.facultyCount === "number" && data.facultyCount > 0 ? data.facultyCount : 1,
    studentCapacity: capacity,
    description: created.description || `${cleanName} Department`,
    courses: [],
    staff: [],
  };
}

export async function updateDepartment(
  institutionId: string,
  data: {
    id: string;
    name?: string;
    code?: string;
    description?: string | null;
    divisionId?: string | null;
    headOfDepartment?: string | null;
    hodStaffId?: string;
    hodUserId?: string;
    hodName?: string;
    hodEmail?: string;
    hodPhone?: string;
    email?: string | null;
    phone?: string | null;
    studentCapacity?: number | null;
  }
) {
  if (!data.id || !isUuid(data.id)) {
    const err: any = new Error("Department ID is required.");
    err.statusCode = 400;
    throw err;
  }
  const existing = await db.department.findFirst({
    where: { id: data.id, institutionId },
    include: { hodStaff: { select: { id: true, userId: true } } },
  });
  if (!existing) {
    const err: any = new Error("Department not found or access denied.");
    err.statusCode = 404;
    throw err;
  }

  let cleanCode: string | undefined = undefined;
  if (data.code !== undefined) {
    cleanCode = data.code.trim().toUpperCase();
    if (cleanCode && cleanCode !== existing.code) {
      const dup = await db.department.findFirst({
        where: { institutionId, code: cleanCode },
        select: { id: true },
      });
      if (dup) {
        const err: any = new Error(`Department with code "${cleanCode}" already exists.`);
        err.statusCode = 409;
        throw err;
      }
    }
  }

  let validatedDivisionId: string | null | undefined = undefined;
  if (data.divisionId !== undefined) {
    if (data.divisionId === null || data.divisionId === "") {
      validatedDivisionId = null;
    } else if (isUuid(data.divisionId)) {
      const div = await db.institutionDivision.findFirst({
        where: { id: data.divisionId, institutionId },
        select: { id: true, status: true },
      });
      if (!div || div.status === "ARCHIVED") {
        const err: any = new Error("Requested educational division does not exist or has been archived.");
        err.statusCode = 403;
        throw err;
      }
      validatedDivisionId = div.id;
    } else {
      const err: any = new Error("Invalid division ID.");
      err.statusCode = 400;
      throw err;
    }
  }

  const nextName = data.name?.trim() || existing.name;
  const nextCode = cleanCode ?? existing.code;

  const cleanHodName = data.hodName !== undefined ? data.hodName.trim() : undefined;
  const cleanHodEmail = data.hodEmail !== undefined ? data.hodEmail.trim().toLowerCase() : undefined;
  const cleanHodPhone = data.hodPhone !== undefined ? data.hodPhone.trim() : undefined;

  if (cleanHodName !== undefined && !cleanHodName) {
    const err: any = new Error("Head of Department (HOD) is required.");
    err.statusCode = 400;
    throw err;
  }
  if (cleanHodEmail !== undefined && (!cleanHodEmail || !isValidEmail(cleanHodEmail))) {
    const err: any = new Error("A valid Official Department Email is required.");
    err.statusCode = 400;
    throw err;
  }
  if (cleanHodPhone !== undefined && (!cleanHodPhone || !isValidPhone(cleanHodPhone))) {
    const err: any = new Error("A valid Department Contact Number is required (7-15 digits).");
    err.statusCode = 400;
    throw err;
  }

  let resolvedHodStaffId: string | null | undefined = undefined;
  if (data.headOfDepartment !== undefined) {
    const trimmed = String(data.headOfDepartment).trim();
    if (trimmed === "") {
      resolvedHodStaffId = null;
    } else {
      const match = await db.staff.findFirst({
        where: { institutionId, fullName: { contains: trimmed } },
        select: { id: true },
      });
      resolvedHodStaffId = match ? match.id : undefined;
    }
  }

  let resolvedHod: Awaited<ReturnType<typeof resolveOrProvisionDepartmentHod>> | null = null;
  if (data.hodStaffId || data.hodUserId || data.hodName || cleanHodEmail || resolvedHodStaffId !== undefined) {
    resolvedHod = await resolveOrProvisionDepartmentHod(institutionId, {
      departmentId: existing.id,
      departmentName: nextName,
      departmentCode: nextCode,
      hodStaffId: data.hodStaffId ?? resolvedHodStaffId ?? undefined,
      hodUserId: data.hodUserId,
      hodName: data.hodName,
      hodEmail: cleanHodEmail ?? existing.email ?? undefined,
      hodPhone: cleanHodPhone ?? existing.phone ?? undefined,
    });
  }

  let finalEmail: string | null | undefined = undefined;
  if (cleanHodEmail !== undefined) {
    finalEmail = cleanHodEmail;
  } else if (data.email !== undefined) {
    finalEmail = data.email === null ? null : data.email.trim() || null;
  }

  let finalPhone: string | null | undefined = undefined;
  if (cleanHodPhone !== undefined) {
    finalPhone = cleanHodPhone;
  } else if (data.phone !== undefined) {
    finalPhone = data.phone === null ? null : data.phone.trim() || null;
  }

  let finalStudentCapacity: number | null | undefined = undefined;
  if (data.studentCapacity !== undefined) {
    if (data.studentCapacity === null || data.studentCapacity === undefined) {
      finalStudentCapacity = null;
    } else {
      const cap = Number(data.studentCapacity);
      if (Number.isNaN(cap) || cap < 0) {
        const err: any = new Error("Student capacity must be a non-negative number.");
        err.statusCode = 400;
        throw err;
      }
      finalStudentCapacity = Math.round(cap);
    }
  }

  const updated = await db.department.update({
    where: { id: existing.id },
    data: {
      name: nextName,
      code: nextCode,
      ...(data.description !== undefined ? { description: data.description === null ? null : data.description.trim() || null } : {}),
      ...(validatedDivisionId !== undefined ? { divisionId: validatedDivisionId } : {}),
      ...(finalEmail !== undefined ? { email: finalEmail } : {}),
      ...(finalPhone !== undefined ? { phone: finalPhone } : {}),
      ...(resolvedHod?.hodStaffId ? { hodStaffId: resolvedHod.hodStaffId } : {}),
      ...(resolvedHodStaffId !== undefined && !resolvedHod?.hodStaffId ? { hodStaffId: resolvedHodStaffId } : {}),
      ...(finalStudentCapacity !== undefined ? { studentCapacity: finalStudentCapacity } : {}),
    },
  });

  const previousHodUserId = existing.hodStaff?.userId || null;
  if (resolvedHod?.hodUserId && resolvedHod.hodUserId !== previousHodUserId) {
    await sendNotification({
      institutionId,
      title: `HOD Assignment: ${nextName} (${nextCode})`,
      message: `You have been assigned as Head of Department (HOD) for ${nextName} (${nextCode}).`,
      category: "SYSTEM",
      audienceRole: "TEACHER",
      recipientUserIds: [resolvedHod.hodUserId],
    }).catch(() => {});
  }

  await recordAuditLog(db, {
    institutionId,
    action: "DEPARTMENT_UPDATED",
    entityType: "DEPARTMENT",
    entityId: data.id,
    newValuesJson: JSON.stringify({
      name: data.name,
      code: nextCode,
      divisionId: validatedDivisionId,
      headOfDepartment: data.headOfDepartment,
      hodName: data.hodName,
      email: data.email,
      hodEmail: data.hodEmail,
      phone: data.phone,
      hodPhone: data.hodPhone,
      studentCapacity: finalStudentCapacity,
    }),
  });

  adminDepartmentsCache.delete(institutionId);

  return db.department.findFirst({
    where: { id: data.id, institutionId },
    include: {
      division: { select: { id: true, name: true, code: true, status: true } },
      hodStaff: { select: { id: true, userId: true, fullName: true, email: true, phone: true } },
    },
  });
}

export async function getCourses(institutionId: string) {
  const cached = adminCoursesCache.get(institutionId);
  if (cached && Date.now() - cached.timestamp < 30_000) {
    return cached.data;
  }

  // Query supported live PostgreSQL models (subjects exist; classes and departmentRel tables do not exist in live DB)
  const courses = await db.course.findMany({
    where: { institutionId },
    include: {
      subjects: true,
    },
    orderBy: { name: "asc" },
  });

  const result = courses.map((c) => ({
    ...c,
    departmentName: c.department || undefined,
  }));
  setBoundedMap(adminCoursesCache, institutionId, { data: result, timestamp: Date.now() }, 500, (v, now) => now - v.timestamp >= 30_000);
  return result;
}

export async function createCourse(
  institutionId: string,
  data: {
    name: string;
    code: string;
    departmentId?: string | null;
    department?: string | null;
    divisionId?: string | null;
    degreeType?: any;
    durationYears: number;
    totalSemesters: number;
    totalCredits?: number;
    description?: string;
    status?: any;
  }
) {
  const cleanName = typeof data.name === "string" ? data.name.trim() : "";
  const cleanCode = typeof data.code === "string" ? data.code.trim().toUpperCase() : "";
  if (!cleanName || !cleanCode) {
    const err: any = new Error("Course name and course code are required.");
    err.statusCode = 400;
    throw err;
  }
  if (!Number.isInteger(data.durationYears) || data.durationYears <= 0 || data.durationYears > 20) {
    const err: any = new Error("Duration (years) must be a positive whole number between 1 and 20.");
    err.statusCode = 400;
    throw err;
  }
  if (!Number.isInteger(data.totalSemesters) || data.totalSemesters <= 0 || data.totalSemesters > 40) {
    const err: any = new Error("Total semesters must be a positive whole number between 1 and 40.");
    err.statusCode = 400;
    throw err;
  }
  const credits = data.totalCredits ?? 160;
  if (!Number.isInteger(credits) || credits < 0 || credits > 1000) {
    const err: any = new Error("Total credits must be a whole number between 0 and 1000.");
    err.statusCode = 400;
    throw err;
  }

  adminCoursesCache.delete(institutionId);
  adminDepartmentsCache.delete(institutionId);

  const existing = await db.course.findFirst({
    where: { institutionId, code: cleanCode },
  });
  if (existing) {
    const err: any = new Error(`Course with code "${cleanCode}" already exists.`);
    err.statusCode = 409;
    throw err;
  }

  let divisionId: string | null = null;
  if (data.divisionId !== undefined && data.divisionId !== null && data.divisionId !== "") {
    if (!isUuid(data.divisionId)) {
      const err: any = new Error("Invalid educational division ID.");
      err.statusCode = 400;
      throw err;
    }
    if (!isUuid(institutionId)) {
      const err: any = new Error("Requested educational division does not exist or has been archived.");
      err.statusCode = 403;
      throw err;
    }
    const div = await db.institutionDivision.findFirst({
      where: { id: data.divisionId, institutionId },
      select: { id: true, status: true },
    });
    if (!div || div.status === "ARCHIVED") {
      const err: any = new Error("Requested educational division does not exist or has been archived.");
      err.statusCode = 403;
      throw err;
    }
    divisionId = div.id;
  }

  const deptId = isUuid(data.departmentId) ? data.departmentId : null;
  let deptName =
    typeof data.department === "string" && data.department.trim()
      ? data.department.trim()
      : data.departmentId && !isUuid(data.departmentId) && !String(data.departmentId).startsWith("dept")
        ? String(data.departmentId).trim()
        : null;

  if (deptId) {
    if (!isUuid(institutionId)) {
      const err: any = new Error("Department not found in this institution.");
      err.statusCode = 404;
      throw err;
    }
    const dept = await db.department.findFirst({
      where: { id: deptId, institutionId },
      select: { id: true, name: true, divisionId: true, status: true },
    });
    if (!dept) {
      const err: any = new Error("Department not found in this institution.");
      err.statusCode = 404;
      throw err;
    }
    if (String(dept.status || "").toUpperCase() === "ARCHIVED") {
      const err: any = new Error("Archived departments cannot be assigned to a new course.");
      err.statusCode = 409;
      throw err;
    }
    if (divisionId && dept.divisionId && divisionId !== dept.divisionId) {
      const err: any = new Error("Department belongs to a different educational division.");
      err.statusCode = 409;
      throw err;
    }
    if (!deptName) deptName = dept.name;
    if (!divisionId && dept.divisionId) divisionId = dept.divisionId;
  }
  if (!deptName) {
    deptName = "General";
  }
  const id = crypto.randomUUID();
  const rawDegree = String(data.degreeType || "UNDERGRADUATE").toUpperCase().replace(/\s+/g, "_");
  const degreeTypeStr = ["UNDERGRADUATE", "POSTGRADUATE", "DIPLOMA", "DOCTORAL", "CERTIFICATE"].includes(rawDegree)
    ? rawDegree
    : "UNDERGRADUATE";
  const statusStr = data.status || "ACTIVE";

  try {
    return await db.course.create({
      data: {
        id,
        institutionId,
        divisionId,
        name: cleanName,
        code: cleanCode,
        departmentId: deptId,
        department: deptName,
        degreeType: degreeTypeStr as any,
        durationYears: data.durationYears,
        totalSemesters: data.totalSemesters,
        totalCredits: credits,
        description: data.description?.trim() || null,
        status: statusStr as any,
      },
    });
  } catch (err: any) {
    if (err?.code === "P2002") {
      const conflict: any = new Error(`Course with code "${cleanCode}" already exists.`);
      conflict.statusCode = 409;
      throw conflict;
    }
    throw err;
  }
}

export async function updateCourse(
  institutionId: string,
  courseId: string,
  data: Partial<{
    name: string;
    code: string;
    departmentId: string | null;
    department: string | null;
    divisionId: string | null;
    degreeType: any;
    durationYears: number;
    totalSemesters: number;
    totalCredits: number;
    description: string | null;
    status: any;
  }>
) {
  const cleanCourseId = typeof courseId === "string" ? courseId.trim() : "";
  if (!cleanCourseId) {
    const err: any = new Error("Course ID required.");
    err.statusCode = 400;
    throw err;
  }

  const cleanName = data.name !== undefined ? String(data.name).trim() : undefined;
  if (cleanName !== undefined && !cleanName) {
    const err: any = new Error("Course name cannot be empty.");
    err.statusCode = 400;
    throw err;
  }

  const cleanCode = data.code !== undefined ? String(data.code).trim().toUpperCase() : undefined;
  if (cleanCode !== undefined && !cleanCode) {
    const err: any = new Error("Course code cannot be empty.");
    err.statusCode = 400;
    throw err;
  }

  if (
    data.durationYears !== undefined &&
    (!Number.isInteger(data.durationYears) || data.durationYears <= 0 || data.durationYears > 20)
  ) {
    const err: any = new Error("Duration (years) must be a positive whole number between 1 and 20.");
    err.statusCode = 400;
    throw err;
  }
  if (
    data.totalSemesters !== undefined &&
    (!Number.isInteger(data.totalSemesters) || data.totalSemesters <= 0 || data.totalSemesters > 40)
  ) {
    const err: any = new Error("Total semesters must be a positive whole number between 1 and 40.");
    err.statusCode = 400;
    throw err;
  }
  if (
    data.totalCredits !== undefined &&
    (!Number.isInteger(data.totalCredits) || data.totalCredits < 0 || data.totalCredits > 1000)
  ) {
    const err: any = new Error("Total credits must be a whole number between 0 and 1000.");
    err.statusCode = 400;
    throw err;
  }

  adminCoursesCache.delete(institutionId);
  adminDepartmentsCache.delete(institutionId);

  const currentCourse = await db.course.findFirst({
    where: { id: cleanCourseId, institutionId },
    select: { id: true, divisionId: true, departmentId: true },
  });
  if (!currentCourse) {
    const err: any = new Error("Course not found or access denied.");
    err.statusCode = 404;
    throw err;
  }

  if (cleanCode) {
    const existing = await db.course.findFirst({
      where: {
        institutionId,
        code: cleanCode,
        id: { not: cleanCourseId },
      },
    });
    if (existing) {
      const err: any = new Error(`Course with code "${cleanCode}" already exists.`);
      err.statusCode = 409;
      throw err;
    }
  }

  let validatedDivisionId: string | null | undefined = undefined;
  if (data.divisionId !== undefined) {
    if (data.divisionId === null || data.divisionId === "") {
      validatedDivisionId = null;
    } else if (!isUuid(data.divisionId)) {
      const err: any = new Error("Invalid educational division ID.");
      err.statusCode = 400;
      throw err;
    } else {
      if (!isUuid(institutionId)) {
        const err: any = new Error("Requested educational division does not exist or has been archived.");
        err.statusCode = 403;
        throw err;
      }
      const div = await db.institutionDivision.findFirst({
        where: { id: data.divisionId, institutionId },
        select: { id: true, status: true },
      });
      if (!div || div.status === "ARCHIVED") {
        const err: any = new Error("Requested educational division does not exist or has been archived.");
        err.statusCode = 403;
        throw err;
      }
      validatedDivisionId = div.id;
    }
  }

  const deptId = data.departmentId !== undefined
    ? (isUuid(data.departmentId) ? data.departmentId : null)
    : undefined;
  let deptName =
    data.department !== undefined
      ? data.department?.trim() || "General"
      : data.departmentId === null || data.departmentId === ""
        ? "General"
        : data.departmentId && !isUuid(data.departmentId) && !String(data.departmentId).startsWith("dept")
          ? String(data.departmentId).trim()
          : undefined;

  const effectiveDepartmentId = deptId !== undefined ? deptId : currentCourse.departmentId;
  if (effectiveDepartmentId) {
    if (!isUuid(institutionId)) {
      const err: any = new Error("Department not found in this institution.");
      err.statusCode = 404;
      throw err;
    }
    const dept = await db.department.findFirst({
      where: { id: effectiveDepartmentId, institutionId },
      select: { id: true, name: true, divisionId: true, status: true },
    });
    if (!dept) {
      const err: any = new Error("Department not found in this institution.");
      err.statusCode = 404;
      throw err;
    }
    if (deptId && deptId !== currentCourse.departmentId && String(dept.status || "").toUpperCase() === "ARCHIVED") {
      const err: any = new Error("Archived departments cannot be assigned to a course.");
      err.statusCode = 409;
      throw err;
    }
    const effectiveDivisionId = validatedDivisionId !== undefined
      ? validatedDivisionId
      : currentCourse.divisionId;
    if (effectiveDivisionId && dept.divisionId && effectiveDivisionId !== dept.divisionId) {
      const err: any = new Error("Department belongs to a different educational division.");
      err.statusCode = 409;
      throw err;
    }
    if (!effectiveDivisionId && dept.divisionId) {
      if (data.divisionId === null || data.divisionId === "") {
        const err: any = new Error("A division-scoped department cannot be linked to a course without its division.");
        err.statusCode = 409;
        throw err;
      }
      validatedDivisionId = dept.divisionId;
    }
    if (deptId !== undefined && deptName === undefined) deptName = dept.name;
  }

  let result;
  try {
    result = await db.course.updateMany({
      where: { id: cleanCourseId, institutionId },
      data: {
        ...(cleanName ? { name: cleanName } : {}),
        ...(cleanCode ? { code: cleanCode } : {}),
        ...(validatedDivisionId !== undefined ? { divisionId: validatedDivisionId } : {}),
        ...(deptId !== undefined ? { departmentId: deptId } : {}),
        ...(deptName !== undefined ? { department: deptName } : {}),
        ...(data.degreeType ? { degreeType: data.degreeType } : {}),
        ...(typeof data.durationYears === "number" && Number.isFinite(data.durationYears)
          ? { durationYears: data.durationYears }
          : {}),
        ...(typeof data.totalSemesters === "number" && Number.isFinite(data.totalSemesters)
          ? { totalSemesters: data.totalSemesters }
          : {}),
        ...(typeof data.totalCredits === "number" && Number.isFinite(data.totalCredits)
          ? { totalCredits: data.totalCredits }
          : {}),
        ...(data.description !== undefined ? { description: data.description?.trim() || null } : {}),
        ...(data.status ? { status: data.status } : {}),
      },
    });
  } catch (err: any) {
    if (err?.code === "P2002") {
      const conflict: any = new Error(`Course with code "${cleanCode}" already exists.`);
      conflict.statusCode = 409;
      throw conflict;
    }
    throw err;
  }

  if (result.count === 0) {
    const err: any = new Error("Course not found or access denied.");
    err.statusCode = 404;
    throw err;
  }

  return await db.course.findFirst({
    where: { id: cleanCourseId, institutionId },
    include: { subjects: true },
  });
}

export async function getClasses(institutionId: string, divisionId?: string) {
  try {
    const whereClause: any = { institutionId };
    if (divisionId) {
      whereClause.divisionId = divisionId;
    }
    const dbClasses = await db.class.findMany({
      where: whereClause,
      include: {
        course: true,
        academicYear: { select: { id: true, name: true } },
        sections: true,
        division: true,
      },
      orderBy: [{ gradeLevel: "asc" }, { name: "asc" }],
    });

    if (dbClasses.length > 0) {
      return dbClasses;
    }

    // Fallback: If no persisted DB classes and no non-college divisionId filter,
    // preserve existing synthetic cohort behavior for College courses
    if (!divisionId) {
      const courses = await db.course.findMany({
        where: { institutionId },
        orderBy: { name: "asc" },
      });
      const classes: any[] = [];
      for (const c of courses) {
        const total = c.totalSemesters || 8;
        for (let sem = 1; sem <= Math.min(total, 4); sem++) {
          classes.push({
            id: `cls_${c.id}_s${sem}`,
            institutionId,
            name: `${c.name} - Year ${Math.ceil(sem / 2)} (Sem ${sem})`,
            code: `${c.code}-S${sem}`,
            semester: sem,
            courseId: c.id,
            course: c,
            sections: [
              { id: `sec_${c.id}_s${sem}_A`, name: "Section A", classId: `cls_${c.id}_s${sem}` },
              { id: `sec_${c.id}_s${sem}_B`, name: "Section B", classId: `cls_${c.id}_s${sem}` },
            ],
          });
        }
      }
      return classes;
    }

    return [];
  } catch {
    return [];
  }
}

export async function createClass(
  institutionId: string,
  data: {
    name: string;
    code?: string;
    courseId?: string | null;
    academicYearId: string;
    semester?: number | null;
    gradeLevel?: string | null;
    stream?: string | null;
    divisionId?: string | null;
  }
) {
  const cleanName = typeof data.name === "string" ? data.name.trim() : "";
  if (!cleanName) {
    const err: any = new Error("Class name is required.");
    err.statusCode = 400;
    throw err;
  }
  if (!isUuid(institutionId)) {
    const err: any = new Error("Institution identifier is invalid for class management.");
    err.statusCode = 400;
    throw err;
  }
  const cleanAyId = typeof data.academicYearId === "string" ? data.academicYearId.trim() : "";
  if (!cleanAyId || !isUuid(cleanAyId)) {
    const err: any = new Error("A valid academic year must be selected.");
    err.statusCode = 400;
    throw err;
  }

  const cleanCourseId =
    data.courseId && String(data.courseId).trim() !== "" ? String(data.courseId).trim() : null;
  if (cleanCourseId && !isUuid(cleanCourseId)) {
    const err: any = new Error("Selected course identifier is invalid.");
    err.statusCode = 400;
    throw err;
  }

  if (
    data.semester !== undefined &&
    data.semester !== null &&
    (!Number.isInteger(data.semester) || data.semester < 1 || data.semester > 16)
  ) {
    const err: any = new Error("Semester number must be a whole number between 1 and 16.");
    err.statusCode = 400;
    throw err;
  }

  const rawDivId =
    data.divisionId && String(data.divisionId).trim() !== "" && String(data.divisionId).trim() !== "__ALL__"
      ? String(data.divisionId).trim()
      : null;
  if (rawDivId && !isUuid(rawDivId)) {
    const err: any = new Error("Invalid educational division identifier.");
    err.statusCode = 400;
    throw err;
  }

  const ay = await db.academicYear.findFirst({
    where: { id: cleanAyId, institutionId },
    select: { id: true },
  });
  if (!ay) {
    const err: any = new Error("Academic year does not belong to this institution.");
    err.statusCode = 403;
    throw err;
  }

  let courseDivisionId: string | null = null;
  if (cleanCourseId) {
    const course = await db.course.findFirst({
      where: { id: cleanCourseId, institutionId },
      select: { id: true, divisionId: true },
    });
    if (!course) {
      const err: any = new Error("Course does not belong to this institution.");
      err.statusCode = 403;
      throw err;
    }
    courseDivisionId = course.divisionId;
  }

  if (rawDivId && courseDivisionId && rawDivId !== courseDivisionId) {
    const err: any = new Error("Selected course belongs to a different educational division.");
    err.statusCode = 409;
    throw err;
  }

  let validatedDivisionId = rawDivId || courseDivisionId || null;
  if (validatedDivisionId) {
    const div = await db.institutionDivision.findFirst({
      where: { id: validatedDivisionId, institutionId },
      select: { id: true, status: true },
    });
    if (!div || div.status === "ARCHIVED") {
      const err: any = new Error("Requested educational division does not exist or has been archived.");
      err.statusCode = 403;
      throw err;
    }
    validatedDivisionId = div.id;
  }

  const cleanCodeRaw = typeof data.code === "string" ? data.code.trim().toUpperCase() : "";
  const code =
    cleanCodeRaw ||
    `CLS-${(data.gradeLevel || data.semester || "GEN").toString().replace(/\s+/g, "").toUpperCase()}-${Date.now().toString().slice(-4)}`;

  const existingDuplicate = await db.class.findFirst({
    where: {
      institutionId,
      academicYearId: cleanAyId,
      courseId: cleanCourseId,
      code,
    },
    select: { id: true },
  });
  if (existingDuplicate) {
    const err: any = new Error(`Class with code "${code}" already exists for this academic year.`);
    err.statusCode = 409;
    throw err;
  }

  try {
    const created = await db.class.create({
      data: {
        institutionId,
        name: cleanName,
        code,
        courseId: cleanCourseId,
        academicYearId: cleanAyId,
        semester: data.semester !== undefined && data.semester !== null ? data.semester : null,
        gradeLevel: typeof data.gradeLevel === "string" ? data.gradeLevel.trim() || null : null,
        stream: typeof data.stream === "string" ? data.stream.trim() || null : null,
        divisionId: validatedDivisionId,
        sections: {
          create: [{ name: "Section A" }],
        },
      },
      include: {
        sections: true,
        course: true,
        division: true,
        academicYear: { select: { id: true, name: true } },
      },
    });
    return created;
  } catch (err: any) {
    if (err?.code === "P2002") {
      const conflict: any = new Error(`Class with code "${code}" already exists for this academic year.`);
      conflict.statusCode = 409;
      throw conflict;
    }
    throw err;
  }
}

export async function updateClass(
  institutionId: string,
  classId: string,
  data: Partial<{
    name: string;
    code: string;
    courseId: string | null;
    academicYearId: string;
    semester: number | null;
    gradeLevel: string | null;
    stream: string | null;
    divisionId: string | null;
  }>
) {
  const cleanClassId = typeof classId === "string" ? classId.trim() : "";
  if (!cleanClassId || !isUuid(cleanClassId) || !isUuid(institutionId)) {
    const err: any = new Error("Valid class ID is required.");
    err.statusCode = 400;
    throw err;
  }

  const cleanName = data.name !== undefined ? String(data.name).trim() : undefined;
  if (cleanName !== undefined && !cleanName) {
    const err: any = new Error("Class name cannot be empty.");
    err.statusCode = 400;
    throw err;
  }

  const cleanCode = data.code !== undefined ? String(data.code).trim().toUpperCase() : undefined;
  if (cleanCode !== undefined && !cleanCode) {
    const err: any = new Error("Class code cannot be empty.");
    err.statusCode = 400;
    throw err;
  }

  if (
    data.semester !== undefined &&
    data.semester !== null &&
    (!Number.isInteger(data.semester) || data.semester < 1 || data.semester > 16)
  ) {
    const err: any = new Error("Semester number must be a whole number between 1 and 16.");
    err.statusCode = 400;
    throw err;
  }

  const currentClass = await db.class.findFirst({
    where: { id: cleanClassId, institutionId },
    select: { id: true, academicYearId: true, courseId: true, divisionId: true, code: true },
  });
  if (!currentClass) {
    const err: any = new Error("Class not found or access denied.");
    err.statusCode = 404;
    throw err;
  }

  let validatedAyId: string | undefined;
  if (data.academicYearId !== undefined) {
    const trimmedAy = String(data.academicYearId || "").trim();
    if (!trimmedAy || !isUuid(trimmedAy)) {
      const err: any = new Error("A valid academic year must be selected.");
      err.statusCode = 400;
      throw err;
    }
    const ay = await db.academicYear.findFirst({
      where: { id: trimmedAy, institutionId },
      select: { id: true },
    });
    if (!ay) {
      const err: any = new Error("Academic year does not belong to this institution.");
      err.statusCode = 403;
      throw err;
    }
    validatedAyId = ay.id;
  }

  let validatedCourseId: string | null | undefined;
  let courseDivisionId: string | null | undefined;
  if (data.courseId !== undefined) {
    if (data.courseId === null || String(data.courseId).trim() === "") {
      validatedCourseId = null;
      courseDivisionId = undefined;
    } else {
      const trimmedCourse = String(data.courseId).trim();
      if (!isUuid(trimmedCourse)) {
        const err: any = new Error("Selected course identifier is invalid.");
        err.statusCode = 400;
        throw err;
      }
      const course = await db.course.findFirst({
        where: { id: trimmedCourse, institutionId },
        select: { id: true, divisionId: true },
      });
      if (!course) {
        const err: any = new Error("Course does not belong to this institution.");
        err.statusCode = 403;
        throw err;
      }
      validatedCourseId = course.id;
      courseDivisionId = course.divisionId;
    }
  }

  let validatedDivisionId: string | null | undefined;
  if (data.divisionId !== undefined) {
    const rawDiv = data.divisionId ? String(data.divisionId).trim() : "";
    if (!rawDiv || rawDiv === "__ALL__") {
      validatedDivisionId = null;
    } else if (!isUuid(rawDiv)) {
      const err: any = new Error("Invalid educational division identifier.");
      err.statusCode = 400;
      throw err;
    } else {
      const div = await db.institutionDivision.findFirst({
        where: { id: rawDiv, institutionId },
        select: { id: true, status: true },
      });
      if (!div || div.status === "ARCHIVED") {
        const err: any = new Error("Requested educational division does not exist or has been archived.");
        err.statusCode = 403;
        throw err;
      }
      validatedDivisionId = div.id;
    }
  }

  const effectiveDivId =
    validatedDivisionId !== undefined ? validatedDivisionId : currentClass.divisionId;
  if (courseDivisionId && effectiveDivId && courseDivisionId !== effectiveDivId) {
    const err: any = new Error("Selected course belongs to a different educational division.");
    err.statusCode = 409;
    throw err;
  }
  if (courseDivisionId && validatedDivisionId === undefined && !currentClass.divisionId) {
    validatedDivisionId = courseDivisionId;
  }

  const effectiveAyId = validatedAyId ?? currentClass.academicYearId;
  const effectiveCourseId =
    validatedCourseId !== undefined ? validatedCourseId : currentClass.courseId;
  const effectiveCode = cleanCode ?? currentClass.code;

  if (
    cleanCode !== undefined ||
    validatedAyId !== undefined ||
    validatedCourseId !== undefined
  ) {
    const duplicate = await db.class.findFirst({
      where: {
        institutionId,
        academicYearId: effectiveAyId,
        courseId: effectiveCourseId,
        code: effectiveCode,
        id: { not: cleanClassId },
      },
      select: { id: true },
    });
    if (duplicate) {
      const err: any = new Error(
        `Class with code "${effectiveCode}" already exists for this academic year.`
      );
      err.statusCode = 409;
      throw err;
    }
  }

  let result;
  try {
    result = await db.class.updateMany({
      where: { id: cleanClassId, institutionId },
      data: {
        ...(cleanName ? { name: cleanName } : {}),
        ...(cleanCode ? { code: cleanCode } : {}),
        ...(validatedCourseId !== undefined ? { courseId: validatedCourseId } : {}),
        ...(validatedAyId ? { academicYearId: validatedAyId } : {}),
        ...(data.semester !== undefined ? { semester: data.semester } : {}),
        ...(data.gradeLevel !== undefined
          ? { gradeLevel: data.gradeLevel?.trim() || null }
          : {}),
        ...(data.stream !== undefined ? { stream: data.stream?.trim() || null } : {}),
        ...(validatedDivisionId !== undefined ? { divisionId: validatedDivisionId } : {}),
      },
    });
  } catch (err: any) {
    if (err?.code === "P2002") {
      const conflict: any = new Error(
        `Class with code "${effectiveCode}" already exists for this academic year.`
      );
      conflict.statusCode = 409;
      throw conflict;
    }
    throw err;
  }

  if (result.count === 0) {
    const err: any = new Error("Class not found or access denied.");
    err.statusCode = 404;
    throw err;
  }

  return await db.class.findFirst({
    where: { id: cleanClassId, institutionId },
    include: {
      sections: true,
      course: true,
      division: true,
      academicYear: { select: { id: true, name: true } },
    },
  });
}

export async function getSubjects(institutionId: string, courseId?: string) {
  const subjects = await db.subject.findMany({
    where: {
      institutionId,
      ...(courseId ? { courseId } : {}),
    },
    include: { course: true },
    orderBy: { name: "asc" },
  });

  return subjects.map((s) => {
    let teacher = "";
    if (s.description?.startsWith("Teacher:")) {
      const parts = s.description.split("|");
      teacher = parts[0].replace("Teacher:", "").trim();
    }
    return {
      ...s,
      courseName: s.course?.name || undefined,
      courseCode: s.course?.code || undefined,
      allocatedTeacherName: teacher || undefined,
    };
  });
}

async function resolveTeacherUserId(institutionId: string, teacherName: string): Promise<string | null> {
  const cleanName = teacherName.trim();
  if (!cleanName) return null;

  try {
    const userMatch = await db.user.findFirst({
      where: {
        institutionId,
        fullName: { equals: cleanName, mode: "insensitive" },
        role: { in: ["TEACHER", "HOD", "ADMIN", "INSTITUTION_ADMIN", "STAFF"] },
        isActive: true,
      },
      select: { id: true },
    });
    if (userMatch?.id) return userMatch.id;

    const staff: any = await db.staff.findFirst({
      where: { institutionId, fullName: { equals: cleanName, mode: "insensitive" } },
      select: { userId: true },
    });
    if (staff?.userId) return staff.userId;

    const teacher: any = await db.teacher.findFirst({
      where: {
        institutionId,
        user: { fullName: { equals: cleanName, mode: "insensitive" } },
      },
      select: { userId: true },
    });
    if (teacher?.userId) return teacher.userId;

    const err: any = new Error("Selected faculty is not an instructor in this institution.");
    err.statusCode = 400;
    throw err;
  } catch (err: any) {
    if (err?.statusCode === 400) throw err;
    return null;
  }
}

export async function createSubject(
  institutionId: string,
  data: {
    name: string;
    code: string;
    courseId: string;
    semester: number;
    credits: number;
    hoursPerWeek?: number;
    type?: any;
    isElective?: boolean;
    syllabus?: string;
    description?: string;
    allocatedTeacherName?: string;
  }
) {
  // Validate course belongs to institutionId
  const course = await db.course.findFirst({
    where: { id: data.courseId, institutionId },
  });
  if (!course) {
    const err: any = new Error("Referenced course not found or access denied.");
    err.statusCode = 404;
    throw err;
  }

  // Validate unique code within institution
  if (data.code) {
    const existing = await db.subject.findFirst({
      where: { institutionId, code: data.code.toUpperCase() },
    });
    if (existing) {
      const err: any = new Error(`Subject with code "${data.code}" already exists.`);
      err.statusCode = 409;
      throw err;
    }
  }

  const desc = data.allocatedTeacherName
    ? `Teacher: ${data.allocatedTeacherName}${data.description ? ` | ${data.description}` : ""}`
    : data.description;

  const teacherUserId = data.allocatedTeacherName
    ? await resolveTeacherUserId(institutionId, data.allocatedTeacherName)
    : null;

  const subject = await db.subject.create({
    data: {
      institutionId,
      name: data.name,
      code: data.code.toUpperCase(),
      courseId: data.courseId,
      semester: data.semester,
      credits: data.credits,
      hoursPerWeek: data.hoursPerWeek ?? 3,
      type: data.type || "CORE_THEORY",
      isElective: !!data.isElective,
      syllabus: data.syllabus,
      description: desc,
    },
    include: { course: true },
  });

  if (teacherUserId) {
    await notifySubjectAllocation({
      institutionId,
      teacherUserId,
      subjectName: data.name,
      subjectCode: data.code.toUpperCase(),
    });
  }

  return subject;
}

export async function updateSubject(
  institutionId: string,
  subjectId: string,
  data: Partial<{
    name: string;
    code: string;
    courseId: string;
    semester: number;
    credits: number;
    hoursPerWeek: number;
    type: any;
    isElective: boolean;
    syllabus: string | null;
    description: string | null;
    allocatedTeacherName: string | null;
    status: any;
  }>
) {
  // If courseId is passed, validate it belongs to institutionId
  if (data.courseId) {
    const course = await db.course.findFirst({
      where: { id: data.courseId, institutionId },
    });
    if (!course) {
      const err: any = new Error("Referenced course not found or access denied.");
      err.statusCode = 404;
      throw err;
    }
  }

  // Validate the selected faculty belongs to this institution before writing.
  const teacherUserId = data.allocatedTeacherName
    ? await resolveTeacherUserId(institutionId, data.allocatedTeacherName)
    : null;

  // If code is changed, check uniqueness
  if (data.code) {
    const existing = await db.subject.findFirst({
      where: {
        institutionId,
        code: data.code.toUpperCase(),
        id: { not: subjectId },
      },
    });
    if (existing) {
      const err: any = new Error(`Subject with code "${data.code}" already exists.`);
      err.statusCode = 409;
      throw err;
    }
  }

  let desc = data.description;
  if (data.allocatedTeacherName !== undefined) {
    desc = data.allocatedTeacherName
      ? `Teacher: ${data.allocatedTeacherName}${data.description ? ` | ${data.description}` : ""}`
      : null;
  }

  const result = await db.subject.updateMany({
    where: { id: subjectId, institutionId },
    data: {
      ...(data.name ? { name: data.name } : {}),
      ...(data.code ? { code: data.code.toUpperCase() } : {}),
      ...(data.courseId ? { courseId: data.courseId } : {}),
      ...(typeof data.semester === "number" ? { semester: data.semester } : {}),
      ...(typeof data.credits === "number" ? { credits: data.credits } : {}),
      ...(typeof data.hoursPerWeek === "number" ? { hoursPerWeek: data.hoursPerWeek } : {}),
      ...(data.type ? { type: data.type } : {}),
      ...(typeof data.isElective === "boolean" ? { isElective: data.isElective } : {}),
      ...(data.syllabus !== undefined ? { syllabus: data.syllabus } : {}),
      ...(desc !== undefined ? { description: desc } : {}),
      ...(data.status ? { status: data.status } : {}),
    },
  });

  if (result.count === 0) {
    const err: any = new Error("Subject not found or access denied.");
    err.statusCode = 404;
    throw err;
  }

  if (teacherUserId) {
    const subject = await db.subject.findFirst({
      where: { id: subjectId, institutionId },
      select: { name: true, code: true },
    });
    await notifySubjectAllocation({
      institutionId,
      teacherUserId,
      subjectName: subject?.name ?? data.name ?? "Subject",
      subjectCode: subject?.code ?? (data.code ? data.code.toUpperCase() : undefined),
    });
  }

  return await db.subject.findFirst({
    where: { id: subjectId, institutionId },
    include: { course: true },
  });
}

// ----------------------------------------------------------------------------
// 9. TIMETABLE & SCHEDULING
// ----------------------------------------------------------------------------
export async function getTimetableSlots(institutionId: string, sectionId?: string) {
  try {
    return await db.timetableSlot.findMany({
      where: {
        institutionId,
        ...(sectionId ? { sectionId } : {}),
      },
      include: {
        subject: true,
        teacher: true,
        course: true,
      },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
    });
  } catch (err: any) {
    console.warn("getTimetableSlots fallback error:", err.message);
    return [];
  }
}

export async function createTimetableSlot(
  institutionId: string,
  data: {
    academicYearId?: string;
    academicTermId?: string;
    sectionId?: string;
    section?: string;
    subjectId: string;
    teacherId?: string;
    periodConfigId?: string;
    dayOfWeek: any;
    startTime: string;
    endTime: string;
    roomNumber: string;
    remarks?: string;
    courseId?: string;
    semester?: number;
  }
) {
  let courseId = data.courseId;
  let semester = data.semester;
  const section = data.section || "A";

  if (!courseId || !semester) {
    const sub = await db.subject.findFirst({
      where: { id: data.subjectId },
      select: { courseId: true, semester: true },
    });
    if (sub) {
      courseId = courseId || sub.courseId || undefined;
      semester = semester || sub.semester || undefined;
    }
  }

  if (!courseId || !isUuid(courseId)) {
    const defaultCourse = await db.course.findFirst({
      where: { institutionId },
      select: { id: true },
    });
    courseId = defaultCourse?.id || undefined;
  }

  const slotId = crypto.randomUUID();
  const validAcademicYearId = isUuid(data.academicYearId) ? data.academicYearId : null;
  const validAcademicTermId = isUuid(data.academicTermId) ? data.academicTermId : null;
  const validSectionId = isUuid(data.sectionId) ? data.sectionId : null;
  const validCourseId = isUuid(courseId) ? courseId : null;
  const validTeacherId = data.teacherId && isUuid(data.teacherId) ? data.teacherId : null;
  const validPeriodConfigId = isUuid(data.periodConfigId) ? data.periodConfigId : null;
  const validSubjectId = isUuid(data.subjectId) ? data.subjectId : null;

  if (!validSubjectId) {
    throw new Error("A valid subject ID (UUID) is required to create a timetable slot.");
  }

  await db.$executeRaw`
    INSERT INTO timetable_slots (
      id, "institutionId", "academicYearId", "academicTermId", "courseId", semester, section, "sectionId", "subjectId", "teacherId", "periodConfigId", "dayOfWeek", "startTime", "endTime", "roomNumber", status, remarks, "createdAt", "updatedAt"
    ) VALUES (
      ${slotId},
      ${institutionId},
      ${validAcademicYearId},
      ${validAcademicTermId},
      ${validCourseId},
      ${semester || 1},
      ${section},
      ${validSectionId},
      ${validSubjectId},
      ${validTeacherId},
      ${validPeriodConfigId},
      ${data.dayOfWeek}::"DayOfWeek",
      ${data.startTime},
      ${data.endTime},
      ${data.roomNumber || null},
      'ACTIVE',
      ${data.remarks || null},
      NOW(),
      NOW()
    )
  `;

  return await db.timetableSlot.findUnique({
    where: { id: slotId },
    include: {
      subject: true,
      teacher: true,
      course: true,
    },
  });
}

// ----------------------------------------------------------------------------
// 10 & 11. ATTENDANCE (STUDENT & FACULTY)
// ----------------------------------------------------------------------------
export async function getAttendanceRecords(
  institutionId: string,
  filters: {
    studentId?: string;
    subjectId?: string;
    academicYearId?: string;
    semester?: number;
    classId?: string;
    divisionId?: string;
    startDate?: Date;
    endDate?: Date;
    date?: Date;
  }
) {
  try {
    const where: any = {
      institutionId,
    };

    if (filters.studentId) where.studentId = filters.studentId;
    if (filters.subjectId) where.subjectId = filters.subjectId;
    if (filters.date) where.date = filters.date;

    if (filters.startDate || filters.endDate) {
      where.date = {};
      if (filters.startDate) where.date.gte = filters.startDate;
      if (filters.endDate) where.date.lte = filters.endDate;
    }

    if (filters.academicYearId || filters.semester || filters.classId) {
      where.enrollment = {};
      if (filters.academicYearId) where.enrollment.academicYearId = filters.academicYearId;
      if (filters.semester) where.enrollment.semester = filters.semester;
      if (filters.classId) where.enrollment.courseId = filters.classId;
    }

    if (filters.divisionId) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        {
          OR: [
            { enrollment: { divisionId: filters.divisionId } },
            { enrollment: { divisionId: null }, student: { currentDivisionId: filters.divisionId } },
          ],
        },
      ];
    }

    return await db.attendanceRecord.findMany({
      where,
      include: {
        student: true,
        subject: true,
        enrollment: true,
      },
      orderBy: { date: "desc" },
      take: 500,
    });
  } catch (err: any) {
    console.warn("getAttendanceRecords error:", err.message);
    return [];
  }
}

export async function markStudentAttendance(
  institutionId: string,
  records: {
    studentId: string;
    subjectId: string;
    date: Date;
    periodNumber?: number;
    status: "PRESENT" | "ABSENT" | "LATE" | "HALF_DAY" | "ON_DUTY" | "EXCUSED" | "ON_LEAVE";
    remarks?: string;
  }[]
) {
  const uniqueStudentIds = Array.from(new Set(records.map((r) => r.studentId).filter(Boolean)));
  if (uniqueStudentIds.length > 0) {
    const ownedStudents = await db.student.findMany({
      where: { institutionId, id: { in: uniqueStudentIds } },
      select: { id: true },
    });
    if (ownedStudents.length !== uniqueStudentIds.length) {
      throw new Error("Forbidden: One or more student IDs do not belong to this institution.");
    }
  }

  return await db.$transaction(async (tx) => {
    const studentIds = Array.from(new Set(records.map((r) => r.studentId)));
    const subjectIds = Array.from(new Set(records.map((r) => r.subjectId)));
    const dates = Array.from(new Set(records.map((r) => r.date)));

    const [existingEnrollments, studentsList, currentAy, existingAttendance] = await Promise.all([
      studentIds.length > 0
        ? tx.enrollment.findMany({
            where: { institutionId, studentId: { in: studentIds } },
            select: { id: true, studentId: true },
          })
        : Promise.resolve([]),
      studentIds.length > 0
        ? tx.student.findMany({
            where: { institutionId, id: { in: studentIds } },
            select: { id: true, currentCourseId: true, currentSemester: true },
          })
        : Promise.resolve([]),
      tx.academicYear.findFirst({
        where: { institutionId, isCurrent: true },
        select: { id: true },
      }),
      studentIds.length > 0
        ? tx.attendanceRecord.findMany({
            where: {
              institutionId,
              studentId: { in: studentIds },
              subjectId: { in: subjectIds },
              date: { in: dates },
            },
            select: { id: true, studentId: true, subjectId: true, date: true, periodNumber: true },
          })
        : Promise.resolve([]),
    ]);

    const enrollmentByStudent = new Map<string, string>();
    for (const enr of existingEnrollments) {
      if (!enrollmentByStudent.has(enr.studentId)) {
        enrollmentByStudent.set(enr.studentId, enr.id);
      }
    }
    const studentById = new Map(studentsList.map((s) => [s.id, s]));
    const existingAttMap = new Map<string, string>();
    for (const att of existingAttendance) {
      const pNum = (att as any).periodNumber ?? 1;
      existingAttMap.set(`${att.studentId}|${att.subjectId}|${att.date.getTime()}|${pNum}`, att.id);
    }

    const enrollmentsToCreate: Array<{
      id: string;
      institutionId: string;
      studentId: string;
      academicYearId: string;
      courseId: string;
      semester: number;
      status: string;
    }> = [];
    if (currentAy) {
      for (const sid of studentIds) {
        if (!enrollmentByStudent.has(sid)) {
          const st = studentById.get(sid);
          if (st && st.currentCourseId) {
            const enrId = crypto.randomUUID();
            enrollmentByStudent.set(sid, enrId);
            enrollmentsToCreate.push({
              id: enrId,
              institutionId,
              studentId: sid,
              academicYearId: currentAy.id,
              courseId: st.currentCourseId,
              semester: st.currentSemester || 1,
              status: "ACTIVE",
            });
          }
        }
      }
    }
    if (enrollmentsToCreate.length > 0) {
      await tx.enrollment.createMany({ data: enrollmentsToCreate, skipDuplicates: true });
    }

    const toCreate: Array<{
      institutionId: string;
      studentId: string;
      enrollmentId: string;
      subjectId: string;
      date: Date;
      periodNumber: number;
      status: string;
      remarks?: string;
    }> = [];
    const results: any[] = [];

    for (const r of records) {
      const enrollmentId = enrollmentByStudent.get(r.studentId);
      if (!enrollmentId) continue;

      const resolvedPeriod = Math.max(1, Number(r.periodNumber ?? 1));
      const existingId = existingAttMap.get(
        `${r.studentId}|${r.subjectId}|${r.date.getTime()}|${resolvedPeriod}`
      );
      if (existingId) {
        results.push(
          await tx.attendanceRecord.update({
            where: { id: existingId },
            data: { status: r.status, remarks: r.remarks, periodNumber: resolvedPeriod },
          })
        );
      } else {
        toCreate.push({
          institutionId,
          studentId: r.studentId,
          enrollmentId,
          subjectId: r.subjectId,
          date: r.date,
          periodNumber: resolvedPeriod,
          status: r.status,
          remarks: r.remarks,
        });
      }
    }

    if (toCreate.length > 0) {
      await tx.attendanceRecord.createMany({ data: toCreate });
      results.push(...toCreate);
    }
    return results;
  });
}

// ----------------------------------------------------------------------------
// 12. EXAMINATIONS & EXAM HALLS
// ----------------------------------------------------------------------------
export async function getExaminations(institutionId: string) {
  try {
    const exams = await db.examination.findMany({
      where: { institutionId },
      include: {
        academicYear: true,
        academicTerm: true,
        examSubjectSlots: {
          include: { subject: true, examHall: true },
        },
      },
      orderBy: { startDate: "desc" },
    });
    if (exams && exams.length > 0) return exams;
  } catch {
    // If Examination table does not exist, query live exam_schedules & exam_slots
  }

  try {
    const schedules = await db.examSchedule.findMany({
      where: { institutionId },
      orderBy: { startDate: "desc" },
    });

    const scheduleIds = schedules.map((s) => s.id);
    const slots = scheduleIds.length > 0
      ? await db.examSlot.findMany({
          where: { examScheduleId: { in: scheduleIds } },
        })
      : [];

    const slotsBySchedule = new Map<string, typeof slots>();
    for (const slot of slots) {
      const list = slotsBySchedule.get(slot.examScheduleId) || [];
      list.push(slot);
      slotsBySchedule.set(slot.examScheduleId, list);
    }

    return schedules.map((s) => {
      const scheduleSlots = slotsBySchedule.get(s.id) || [];
      return {
        id: s.id,
        institutionId: s.institutionId,
        name: s.title,
        code: `EX-${s.semester}-${s.examType}`,
        type: s.examType,
        status: s.isPublished ? "PUBLISHED" : "SCHEDULED",
        startDate: s.startDate,
        endDate: s.endDate,
        semester: s.semester,
        academicYearId: s.academicYearId,
        examSubjectSlots: scheduleSlots.map((slot) => ({
          id: slot.id,
          subjectCode: slot.subjectCode,
          subjectName: slot.subjectName,
          examDate: slot.examDate,
          startTime: slot.startTime,
          endTime: slot.endTime,
          roomNumber: slot.roomNumber,
        })),
      };
    });
  } catch (err: any) {
    console.warn("getExaminations fallback error:", err.message);
    return [];
  }
}

export async function createExamination(
  institutionId: string,
  data: {
    name: string;
    code?: string;
    academicYearId: string;
    academicTermId?: string;
    semester?: number;
    type: any;
    startDate: Date;
    endDate: Date;
  }
) {
  let academicYearId = data.academicYearId;
  if (!academicYearId) {
    const ay = await db.academicYear.findFirst({
      where: { institutionId },
      orderBy: { startDate: "desc" },
    });
    academicYearId = ay?.id || "";
  }

  const created = await db.examSchedule.create({
    data: {
      institutionId,
      academicYearId,
      semester: data.semester || 1,
      title: data.name,
      examType: String(data.type || "FINAL"),
      startDate: new Date(data.startDate),
      endDate: new Date(data.endDate),
      isPublished: false,
    },
    include: { slots: true },
  });

  await recordAuditLog(db, {
    institutionId,
    action: "CREATE_EXAMINATION_SCHEDULE",
    entityType: "EXAM_SCHEDULE",
    entityId: created.id,
    newValuesJson: JSON.stringify({
      title: data.name,
      semester: data.semester || 1,
      startDate: data.startDate,
      endDate: data.endDate,
    }),
  });

  return {
    id: created.id,
    institutionId: created.institutionId,
    name: created.title,
    title: created.title,
    code: `EX-${created.semester}-${created.examType}`,
    type: created.examType,
    status: created.isPublished ? "PUBLISHED" : "SCHEDULED",
    startDate: created.startDate,
    endDate: created.endDate,
    semester: created.semester,
    academicYearId: created.academicYearId,
    examSubjectSlots: [],
  };
}

export async function createExamSlot(
  institutionId: string,
  data: {
    examScheduleId: string;
    subjectCode: string;
    subjectName: string;
    examDate: Date | string;
    startTime: string;
    endTime: string;
    roomNumber: string;
  }
) {
  const schedule = await db.examSchedule.findFirst({
    where: { id: data.examScheduleId, institutionId },
  });
  if (!schedule) {
    throw new Error("Examination schedule not found or does not belong to this institution.");
  }

  const examDate = new Date(data.examDate);
  const dateStr = examDate.toISOString().slice(0, 10);

  const toMinutes = (timeStr: string) => {
    const parts = (timeStr || "00:00").split(":");
    return (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
  };

  const newStart = toMinutes(data.startTime);
  const newEnd = toMinutes(data.endTime);

  if (newStart >= newEnd) {
    throw new Error("Slot start time must be strictly before end time.");
  }

  // Conflict Check across all examination slots in this institution on the same date
  const existingSlots = await db.examSlot.findMany({
    where: {
      examSchedule: { institutionId },
    },
    include: { examSchedule: true },
  });

  for (const existing of existingSlots) {
    const existingDateStr = new Date(existing.examDate).toISOString().slice(0, 10);
    if (existingDateStr === dateStr) {
      const existStart = toMinutes(existing.startTime);
      const existEnd = toMinutes(existing.endTime);
      const hasOverlap = Math.max(newStart, existStart) < Math.min(newEnd, existEnd);

      if (hasOverlap) {
        // Room conflict
        if (existing.roomNumber.trim().toLowerCase() === data.roomNumber.trim().toLowerCase()) {
          throw new Error(
            `Timetable conflict: Room "${data.roomNumber}" is already booked on ${dateStr} for ${existing.subjectName} (${existing.startTime} - ${existing.endTime}).`
          );
        }
        // Subject conflict in same schedule
        if (
          existing.examScheduleId === data.examScheduleId &&
          existing.subjectCode.trim().toLowerCase() === data.subjectCode.trim().toLowerCase()
        ) {
          throw new Error(
            `Timetable conflict: Subject "${data.subjectName}" is already scheduled on ${dateStr} at ${existing.startTime} - ${existing.endTime}.`
          );
        }
      }
    }
  }

  const slot = await db.examSlot.create({
    data: {
      examScheduleId: data.examScheduleId,
      subjectCode: data.subjectCode,
      subjectName: data.subjectName,
      examDate,
      startTime: data.startTime,
      endTime: data.endTime,
      roomNumber: data.roomNumber,
    },
  });

  return slot;
}

export async function updateExaminationStatus(
  institutionId: string,
  scheduleId: string,
  status: string
) {
  const isPublished = status === "PUBLISHED" || status === "Published";
  const updated = await db.examSchedule.updateMany({
    where: { id: scheduleId, institutionId },
    data: { isPublished },
  });

  if (updated.count === 0) {
    throw new Error("Examination schedule not found or access denied.");
  }

  await recordAuditLog(db, {
    institutionId,
    action: isPublished ? "PUBLISH_EXAMINATION" : "UNPUBLISH_EXAMINATION",
    entityType: "EXAM_SCHEDULE",
    entityId: scheduleId,
    newValuesJson: JSON.stringify({ isPublished, status }),
  });

  const schedule = await db.examSchedule.findFirst({
    where: { id: scheduleId, institutionId },
    include: { slots: true },
  });

  if (isPublished && schedule) {
    try {
      const targetStudents = await db.student.findMany({
        where: {
          institutionId,
          currentSemester: schedule.semester,
          status: "ACTIVE",
        },
        select: { id: true },
      });
      if (targetStudents.length > 0) {
        await notifyStudentAndParents({
          institutionId,
          studentIds: targetStudents.map((s) => s.id),
          title: `Exam Schedule Published: ${schedule.title}`,
          message: `The ${schedule.examType} schedule for "${schedule.title}" (${schedule.slots.length} paper${schedule.slots.length === 1 ? "" : "s"}) has been published. Check your Examinations portal for dates and hall tickets.`,
          category: "EXAMINATION",
        });
      }
    } catch (notifErr: any) {
      console.warn("[updateExaminationStatus] Notification warning:", notifErr?.message || notifErr);
    }
  }

  return schedule;
}

export async function updateExamination(
  institutionId: string,
  scheduleId: string,
  data: {
    name?: string;
    type?: string;
    academicYearId?: string;
    startDate?: string | Date;
    endDate?: string | Date;
    status?: string;
  }
) {
  if (!isUuid(scheduleId)) {
    const err: any = new Error("Examination ID is required.");
    err.statusCode = 400;
    throw err;
  }
  const existing = await db.examSchedule.findFirst({
    where: { id: scheduleId, institutionId },
    select: { id: true, academicYearId: true },
  });
  if (!existing) {
    const err: any = new Error("Examination schedule not found or access denied.");
    err.statusCode = 404;
    throw err;
  }

  let academicYearId = existing.academicYearId;
  if (data.academicYearId !== undefined && data.academicYearId) {
    const ay = await db.academicYear.findFirst({
      where: { id: data.academicYearId, institutionId },
      select: { id: true },
    });
    if (!ay) {
      const err: any = new Error("Academic year does not belong to this institution.");
      err.statusCode = 400;
      throw err;
    }
    academicYearId = ay.id;
  }

  let startDate: Date | undefined;
  let endDate: Date | undefined;
  if (data.startDate !== undefined) {
    startDate = new Date(data.startDate);
    if (Number.isNaN(startDate.getTime())) {
      const err: any = new Error("Invalid start date.");
      err.statusCode = 400;
      throw err;
    }
  }
  if (data.endDate !== undefined) {
    endDate = new Date(data.endDate);
    if (Number.isNaN(endDate.getTime())) {
      const err: any = new Error("Invalid end date.");
      err.statusCode = 400;
      throw err;
    }
  }
  if (startDate && endDate && startDate.getTime() > endDate.getTime()) {
    const err: any = new Error("Examination start date cannot be after end date.");
    err.statusCode = 400;
    throw err;
  }

  const isPublished = data.status !== undefined ? String(data.status).toUpperCase() === "PUBLISHED" : undefined;

  const updated = await db.examSchedule.updateMany({
    where: { id: scheduleId, institutionId },
    data: {
      ...(data.name !== undefined ? { title: data.name.trim() } : {}),
      ...(data.type !== undefined ? { examType: data.type } : {}),
      ...(data.academicYearId !== undefined ? { academicYearId } : {}),
      ...(startDate !== undefined ? { startDate } : {}),
      ...(endDate !== undefined ? { endDate } : {}),
      ...(isPublished !== undefined ? { isPublished } : {}),
    },
  });

  if (updated.count === 0) {
    const err: any = new Error("Examination schedule not found or access denied.");
    err.statusCode = 404;
    throw err;
  }

  await recordAuditLog(db, {
    institutionId,
    action: "EXAMINATION_UPDATED",
    entityType: "EXAM_SCHEDULE",
    entityId: scheduleId,
    newValuesJson: JSON.stringify({
      name: data.name,
      type: data.type,
      academicYearId,
      startDate,
      endDate,
      status: data.status,
      isPublished,
    }),
  });

  return db.examSchedule.findFirst({
    where: { id: scheduleId, institutionId },
    include: { slots: true },
  });
}

export async function getExamHalls(institutionId: string) {
  try {
    const halls = await db.examHall.findMany({
      where: { institutionId },
      orderBy: { name: "asc" },
    });
    if (halls && halls.length > 0) return halls;
  } catch {}

  try {
    const rooms = await db.timetableSlot.findMany({
      where: { institutionId },
      select: { roomNumber: true },
      distinct: ["roomNumber"],
    });
    return rooms.map((r, i) => ({
      id: `hall_${i + 1}`,
      institutionId,
      code: `HALL-${r.roomNumber}`,
      name: `Exam Hall ${r.roomNumber}`,
      capacity: 60,
      building: "Main Academic Complex",
      floor: "1",
    }));
  } catch {
    return [];
  }
}

export async function createExamHall(
  institutionId: string,
  data: { code?: string; name: string; capacity: number; building?: string; floor?: string }
) {
  try {
    return await db.examHall.create({
      data: {
        institutionId,
        code: data.code || `HALL-${Date.now().toString().slice(-3)}`,
        name: data.name,
        capacity: data.capacity,
        building: data.building || "Main Academic Complex",
        floor: data.floor || "1",
      },
    });
  } catch {
    return {
      id: crypto.randomUUID(),
      institutionId,
      code: data.code || `HALL-${Date.now().toString().slice(-3)}`,
      name: data.name,
      capacity: data.capacity,
      building: data.building || "Main Academic Complex",
      floor: data.floor || "1",
    };
  }
}

// ----------------------------------------------------------------------------
// 13 & 14. INTERNAL ASSESSMENTS & MARKS ENTRY
// ----------------------------------------------------------------------------
export async function getIAAssessments(institutionId: string) {
  try {
    const [records, approvals] = await Promise.all([
      db.assessmentRecord.findMany({
        where: { institutionId },
        include: {
          subject: { include: { course: true } },
          student: true,
        },
        orderBy: { conductedDate: "desc" },
      }),
      db.approvalRequest.findMany({
        where: { institutionId, requestType: "INTERNAL_ASSESSMENT" },
      }),
    ]);

    const approvalMap = new Map<string, any>();
    for (const apr of approvals) {
      approvalMap.set(apr.id.replace("apr-ia-", ""), apr);
      if (apr.title) {
        approvalMap.set(apr.title.toLowerCase().trim(), apr);
      }
    }

    const groupMap = new Map<string, any>();
    for (const r of records) {
      const groupKey = `${r.assessmentName}:::${r.subjectId}`;
      if (!groupMap.has(groupKey)) {
        const matchingApr =
          approvalMap.get(r.assessmentName.toLowerCase().trim()) ||
          approvalMap.get(r.id);

        let status = "DRAFT";
        if (matchingApr) {
          if (matchingApr.status === "APPROVED") status = "PUBLISHED";
          else if (matchingApr.status === "PENDING") status = "SUBMITTED";
          else if (matchingApr.status === "REJECTED" || matchingApr.status === "RETURNED") status = "RETURNED";
        } else {
          status = "PUBLISHED"; // existing assessment records with marks default to published
        }

        groupMap.set(groupKey, {
          id: r.id,
          groupKey,
          institutionId: r.institutionId,
          name: r.assessmentName,
          title: r.assessmentName,
          code: `IA-${r.subject?.code || "SUB"}`,
          courseId: r.subject?.courseId || "",
          course: r.subject?.course,
          className: r.subject?.course?.name || "Class",
          classId: r.subject?.courseId || "",
          sectionId: "ALL",
          section: "A",
          subjectId: r.subjectId,
          subjectCode: r.subject?.code || "",
          subjectName: r.subject?.name || "Subject",
          subject: r.subject,
          type: "INTERNAL_TEST",
          maxMarks: r.maxMarks,
          weightagePercentage: r.weightage || 20,
          status,
          assessmentDate: r.conductedDate,
          totalStudents: 0,
          studentsAssessed: 0,
          totalMarksSum: 0,
          students: [] as any[],
        });
      }

      const item = groupMap.get(groupKey)!;
      item.totalStudents += 1;
      const isAbsent = r.remarks === "ABSENT";
      const hasMarks = r.marksObtained > 0 || isAbsent || r.remarks !== null;
      if (hasMarks) {
        item.studentsAssessed += 1;
        if (!isAbsent) {
          item.totalMarksSum += r.marksObtained;
        }
      }

      item.students.push({
        recordId: r.id,
        studentId: r.studentId,
        rollNo: r.student?.rollNumber || "01",
        studentName: r.student ? `${r.student.firstName} ${r.student.lastName}`.trim() : "Student",
        maxMarks: r.maxMarks,
        marksObtained: isAbsent ? null : r.marksObtained,
        isAbsent,
        remarks: r.remarks || "",
        status: item.status,
      });
    }

    const result = Array.from(groupMap.values()).map((g) => ({
      ...g,
      averageScore: g.studentsAssessed > 0 ? Number((g.totalMarksSum / g.studentsAssessed).toFixed(1)) : 0,
      completionRate: g.totalStudents > 0 ? Math.round((g.studentsAssessed / g.totalStudents) * 100) : 0,
    }));

    return result;
  } catch (err: any) {
    console.warn("getIAAssessments query error:", err.message);
    return [];
  }
}

export async function createIAAssessment(
  institutionId: string,
  data: {
    name: string;
    code?: string;
    courseId: string;
    academicYearId: string;
    academicTermId?: string;
    classId?: string;
    sectionId?: string;
    subjectId?: string;
    type?: any;
    assessmentDate?: Date;
    maxMarks: number;
    weightagePercentage: number;
    components?: { name: string; maxMarks: number; weightagePercentage: number }[];
  }
) {
  let subjectId = data.subjectId;
  if (!subjectId) {
    const sub = await db.subject.findFirst({
      where: { institutionId, ...(data.courseId ? { courseId: data.courseId } : {}) },
      orderBy: { createdAt: "asc" },
    });
    if (sub) {
      subjectId = sub.id;
    } else {
      throw new Error("No subjects found for this course or institution. Please configure subjects first.");
    }
  }

  // Find enrolled active students for this course or institution
  let activeEnrollments = await db.enrollment.findMany({
    where: {
      institutionId,
      ...(data.courseId ? { courseId: data.courseId } : {}),
      status: "ACTIVE",
    },
    include: { student: true },
  });

  if (activeEnrollments.length === 0) {
    // Fallback to active students in the institution
    const activeStudents = await db.student.findMany({
      where: { institutionId, status: "ACTIVE" },
      include: { enrollments: { where: { status: "ACTIVE" } } },
    });
    activeEnrollments = activeStudents.map((st) => ({
      id: st.enrollments[0]?.id || crypto.randomUUID(),
      institutionId,
      studentId: st.id,
      courseId: data.courseId || st.enrollments[0]?.courseId || "",
      academicYearId: data.academicYearId,
      enrollmentNumber: st.rollNumber || "ENR-01",
      enrolledDate: new Date(),
      status: "ACTIVE",
      student: st,
    })) as any;
  }

  const conductedDate = data.assessmentDate ? new Date(data.assessmentDate) : new Date();
  const assessmentName = data.name.trim();

  // Insert assessment records for all enrolled students in one batch
  const recordsToInsert = activeEnrollments.map((enr) => ({
    id: crypto.randomUUID(),
    institutionId,
    studentId: enr.studentId,
    enrollmentId: enr.id,
    subjectId,
    assessmentName,
    maxMarks: data.maxMarks,
    marksObtained: 0,
    weightage: data.weightagePercentage,
    conductedDate,
    remarks: null,
  }));

  await db.$transaction(async (tx) => {
    if (recordsToInsert.length > 0) {
      await tx.assessmentRecord.createMany({ data: recordsToInsert });
    }

    // Create approval request tracking record
    const adminUser =
      (await tx.user.findFirst({
        where: { institutionId, role: { in: ["ADMIN", "TEACHER"] } },
        orderBy: { createdAt: "asc" },
      })) ||
      (await tx.user.findFirst({
        where: { institutionId },
        orderBy: { createdAt: "asc" },
      }));

    if (adminUser) {
      await tx.approvalRequest.create({
        data: {
          id: `apr-ia-${crypto.randomUUID()}`,
          institutionId,
          userId: adminUser.id,
          requestType: "INTERNAL_ASSESSMENT",
          title: `IA: ${assessmentName}`,
          status: "DRAFT",
          requestedDataJson: JSON.stringify({
            assessmentName,
            subjectId,
            courseId: data.courseId,
            maxMarks: data.maxMarks,
            weightagePercentage: data.weightagePercentage,
            studentCount: activeEnrollments.length,
          }),
        },
      });
    }

    await recordAuditLog(tx, {
      institutionId,
      action: "CREATE_INTERNAL_ASSESSMENT",
      entityType: "INTERNAL_ASSESSMENT",
      entityId: assessmentName,
      newValuesJson: JSON.stringify({
        assessmentName,
        subjectId,
        maxMarks: data.maxMarks,
        weightagePercentage: data.weightagePercentage,
        studentsCount: activeEnrollments.length,
      }),
    });
  });

  return {
    id: recordsToInsert[0]?.id || crypto.randomUUID(),
    institutionId,
    name: assessmentName,
    title: assessmentName,
    code: data.code || `IA-${Date.now().toString().slice(-4)}`,
    courseId: data.courseId,
    subjectId,
    maxMarks: data.maxMarks,
    weightagePercentage: data.weightagePercentage,
    status: "DRAFT",
    assessmentDate: conductedDate,
    totalStudents: activeEnrollments.length,
    studentsAssessed: 0,
  };
}

export async function saveIAAssessmentMarks(
  institutionId: string,
  params: {
    assessmentName: string;
    subjectId: string;
    maxMarks: number;
    marks: Array<{
      studentId: string;
      marksObtained: number | null;
      isAbsent?: boolean;
      remarks?: string;
    }>;
  }
) {
  const { assessmentName, subjectId, maxMarks, marks } = params;

  // Validate marks bounds
  for (const item of marks) {
    if (item.marksObtained !== null && item.marksObtained !== undefined && !item.isAbsent) {
      if (item.marksObtained < 0 || item.marksObtained > maxMarks) {
        throw new Error(
          `Validation failed: Marks obtained (${item.marksObtained}) cannot exceed max marks (${maxMarks}) or be negative.`
        );
      }
    }
  }

  const groupedMarks = new Map<
    string,
    { marksObtained: number; remarks: string | null; studentIds: string[] }
  >();
  for (const item of marks) {
    const isAbsent = Boolean(item.isAbsent);
    const marksObtained = isAbsent ? 0 : (item.marksObtained ?? 0);
    const remarks = isAbsent ? "ABSENT" : (item.remarks ?? null);
    const key = `${marksObtained}\0${remarks ?? ""}`;
    const existing = groupedMarks.get(key);
    if (existing) {
      existing.studentIds.push(item.studentId);
    } else {
      groupedMarks.set(key, { marksObtained, remarks, studentIds: [item.studentId] });
    }
  }

  await db.$transaction(async (tx) => {
    for (const group of groupedMarks.values()) {
      await tx.assessmentRecord.updateMany({
        where: {
          institutionId,
          assessmentName,
          subjectId,
          studentId: { in: group.studentIds },
        },
        data: {
          marksObtained: group.marksObtained,
          remarks: group.remarks,
        },
      });
    }

    // Update approval request status to SUBMITTED if pending
    await tx.approvalRequest.updateMany({
      where: {
        institutionId,
        requestType: "INTERNAL_ASSESSMENT",
        title: { contains: assessmentName },
      },
      data: {
        status: "PENDING",
      },
    });

    await recordAuditLog(tx, {
      institutionId,
      action: "UPDATE_IA_MARKS",
      entityType: "INTERNAL_ASSESSMENT",
      entityId: `${assessmentName}_${subjectId}`,
      newValuesJson: JSON.stringify({
        assessmentName,
        subjectId,
        updatedMarksCount: marks.length,
      }),
    });
  });

  return { success: true, count: marks.length };
}

// ----------------------------------------------------------------------------
// 15. RESULTS & GRADE CARDS
// ----------------------------------------------------------------------------
export async function getResultBatches(institutionId: string) {
  try {
    const schedules = await db.examSchedule.findMany({
      where: { institutionId },
      include: {
        academicYear: { select: { id: true, name: true } },
        results: {
          include: {
            student: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                fullName: true,
                rollNumber: true,
                currentSemester: true,
                currentSection: true,
                currentClass: {
                  select: {
                    id: true,
                    name: true,
                    courseId: true,
                    course: { select: { id: true, name: true } },
                  },
                },
                currentSectionRel: { select: { id: true, name: true } },
              },
            },
            subject: {
              select: {
                id: true,
                code: true,
                name: true,
                credits: true,
              },
            },
          },
        },
      },
      orderBy: { startDate: "desc" },
      take: 50,
    });

    return schedules.map((s) => {
      const results = s.results || [];
      const totalMarksSum = results.reduce((acc, r) => acc + (r.totalMarks ?? 0), 0);
      const averageMarks = results.length > 0 ? Math.round(totalMarksSum / results.length) : null;

      const studentMap = new Map<string, any>();
      for (const r of results) {
        const sid = r.studentId;
        if (!studentMap.has(sid)) {
          studentMap.set(sid, {
            studentId: sid,
            rollNumber: r.student?.rollNumber ?? "",
            rollNo: r.student?.rollNumber ?? "",
            studentName: r.student?.fullName || (r.student ? `${r.student.firstName} ${r.student.lastName}`.trim() : ""),
            classId: r.student?.currentClass?.id ?? "",
            className: r.student?.currentClass?.name ?? "",
            courseId: r.student?.currentClass?.course?.id ?? "",
            courseName: r.student?.currentClass?.course?.name ?? "",
            sectionId: r.student?.currentSectionRel?.id ?? "",
            sectionName: r.student?.currentSectionRel?.name ?? r.student?.currentSection ?? "",
            subjectResults: [],
            sgpa: null,
            cgpa: null,
            totalCreditsRegistered: 0,
            totalCreditsEarned: 0,
            hasBacklogs: false,
            backlogSubjects: [],
          });
        }
        const sObj = studentMap.get(sid);
        sObj.subjectResults.push({
          subjectId: r.subjectId,
          subjectCode: r.subject?.code || "",
          subjectName: r.subject?.name ?? "",
          internalMarks: r.internalMarks,
          externalMarks: r.externalMarks,
          totalMarks: r.totalMarks,
          maxMarks: r.maxMarks,
          grade: r.grade,
          gradePoint: r.gradePoint,
          credits: r.credits ?? r.subject?.credits ?? 0,
          isPassed: r.isPassed,
        });
        sObj.totalCreditsRegistered += r.credits ?? r.subject?.credits ?? 0;
        if (r.isPassed) sObj.totalCreditsEarned += r.credits ?? r.subject?.credits ?? 0;
        if (!r.isPassed) {
          sObj.hasBacklogs = true;
          sObj.backlogSubjects.push(r.subject?.code || r.subject?.name);
        }
      }
      const studentResults = Array.from(studentMap.values()).map((student) => {
        const creditsWithGrades = student.subjectResults.filter((subject: any) => Number.isFinite(subject.gradePoint) && subject.credits > 0);
        const gradedCredits = creditsWithGrades.reduce((sum: number, subject: any) => sum + subject.credits, 0);
        const qualityPoints = creditsWithGrades.reduce((sum: number, subject: any) => sum + subject.gradePoint * subject.credits, 0);
        const sgpa = gradedCredits > 0 ? qualityPoints / gradedCredits : null;
        const passedSubjectsCount = student.subjectResults.filter((subject: any) => subject.isPassed).length;
        return {
          ...student,
          sgpa,
          totalCreditPoints: qualityPoints,
          totalSubjects: student.subjectResults.length,
          passedSubjectsCount,
          backlogSubjectsCount: student.backlogSubjects.length,
          backlogSubjectCodes: student.backlogSubjects,
          isAllPassed: student.subjectResults.length > 0 && passedSubjectsCount === student.subjectResults.length,
          classification: student.backlogSubjects.length ? "Backlog / Needs Re-evaluation" : "—",
        };
      });
      const passedStudentCount = studentResults.filter((student) => student.isAllPassed).length;
      const batchPassPercentage = studentResults.length > 0 ? Math.round((passedStudentCount / studentResults.length) * 100) : null;
      const validSgpas = studentResults.map((student) => student.sgpa).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
      const batchAverageSgpa = validSgpas.length ? validSgpas.reduce((sum, value) => sum + value, 0) / validSgpas.length : null;

      return {
        id: s.id,
        institutionId: s.institutionId,
        name: `${s.title} Result Batch`,
        batchName: `${s.title} Results`,
        batchNumber: `RB-${s.semester}-${s.examType}`,
        academicYearId: s.academicYearId,
        academicYear: s.academicYear,
        semester: s.semester,
        status: s.isPublished ? "Published" : results.length > 0 ? "Under Review" : "Draft",
        isPublished: s.isPublished,
        publishedAt: s.isPublished ? (results[0]?.publishedAt || s.createdAt) : null,
        createdAt: s.createdAt,
        totalStudents: studentResults.length,
        passedStudents: passedStudentCount,
        passPercentage: batchPassPercentage,
        averageMarks,
        batchAverageSgpa,
        studentResults,
        results: results.map((r) => ({
          id: r.id,
          studentId: r.studentId,
          rollNo: r.student?.rollNumber ?? "",
          studentName: r.student?.fullName || (r.student ? `${r.student.firstName} ${r.student.lastName}`.trim() : ""),
          subjectId: r.subjectId,
          subjectCode: r.subject?.code || "",
          subjectName: r.subject?.name ?? "",
          internalMarks: r.internalMarks,
          externalMarks: r.externalMarks,
          totalMarks: r.totalMarks,
          maxMarks: r.maxMarks,
          grade: r.grade,
          gradePoint: r.gradePoint,
          credits: r.credits,
          isPassed: r.isPassed,
          isSupplementary: r.isSupplementary,
        })),
      };
    });
  } catch (err: any) {
    console.warn("getResultBatches query error:", err.message);
    throw err;
  }
}

export async function publishResultBatch(institutionId: string, batchId: string) {
  const isSchool = await isSchoolInstitutionId(institutionId);
  const schedule = await db.examSchedule.findFirst({
    where: { id: batchId, institutionId },
  });
  if (!schedule) {
    throw new Error("Examination schedule not found or access denied.");
  }

  const now = new Date();

  await db.$transaction(async (tx) => {
    await tx.examSchedule.updateMany({
      where: { id: batchId, institutionId },
      data: { isPublished: true },
    });

    await tx.examResult.updateMany({
      where: { examScheduleId: batchId, institutionId },
      data: { publishedAt: now },
    });

    if (isSchool) {
      // Synchronize teacher-submitted RESULT_MODERATION / RESULT_PUBLICATION / SECTION_RESULT
      // approval requests so published marks immediately pass student/parent visibility gates.
      await tx.approvalRequest.updateMany({
        where: {
          institutionId,
          requestType: { in: ["RESULT_MODERATION", "RESULT_PUBLICATION", "SECTION_RESULT"] },
          status: { in: ["DRAFT", "SUBMITTED", "APPROVED", "PENDING"] },
          OR: [
            { requestedDataJson: { contains: batchId } },
            { title: { contains: schedule.title } },
          ],
        },
        data: {
          status: "PUBLISHED",
          reviewedAt: now,
        },
      });
    }

    await recordAuditLog(tx, {
      institutionId,
      action: "PUBLISH_EXAM_RESULTS",
      entityType: "EXAM_RESULTS",
      entityId: batchId,
      newValuesJson: JSON.stringify({
        scheduleId: batchId,
        title: schedule.title,
        publishedAt: now.toISOString(),
      }),
    });
  });

  try {
    const resultStudents = await db.examResult.findMany({
      where: { examScheduleId: batchId, institutionId },
      select: { studentId: true },
    });
    const studentIds =
      resultStudents.length > 0
        ? Array.from(new Set(resultStudents.map((r) => r.studentId)))
        : (
            await db.student.findMany({
              where: { institutionId, currentSemester: schedule.semester, status: "ACTIVE" },
              select: { id: true },
            })
          ).map((s) => s.id);

    if (studentIds.length > 0) {
      await notifyStudentAndParents({
        institutionId,
        studentIds,
        title: `Exam Results Published: ${schedule.title}`,
        message: `Your examination results for "${schedule.title}" have been published. Visit Examinations & Results to view your grades.`,
        category: "EXAMINATION",
      });
    }
  } catch (notifErr: any) {
    console.warn("[publishResultBatch] Notification warning:", notifErr?.message || notifErr);
  }

  return {
    id: batchId,
    institutionId,
    name: `${schedule.title} Results`,
    status: "Published",
    isPublished: true,
    publishedAt: now,
  };
}

export async function saveExamResults(
  institutionId: string,
  params: {
    examScheduleId: string;
    subjectId: string;
    results: Array<{
      studentId: string;
      internalMarks: number;
      externalMarks: number;
      maxMarks?: number;
      credits?: number;
    }>;
  }
) {
  const { examScheduleId, subjectId, results } = params;

  const schedule = await db.examSchedule.findFirst({
    where: { id: examScheduleId, institutionId },
  });
  if (!schedule) {
    throw new Error("Examination schedule not found or access denied.");
  }

  if (schedule.isPublished) {
    throw new Error(
      "Cannot modify results: This examination result batch has already been published. Post-publication changes require formal unpublishing or administrative moderation."
    );
  }

  const resolveGrade = (percentage: number) => {
    if (percentage >= 90) return { grade: "A+", gradePoint: 10, isPassed: true };
    if (percentage >= 80) return { grade: "A", gradePoint: 9, isPassed: true };
    if (percentage >= 70) return { grade: "B+", gradePoint: 8, isPassed: true };
    if (percentage >= 60) return { grade: "B", gradePoint: 7, isPassed: true };
    if (percentage >= 50) return { grade: "C", gradePoint: 6, isPassed: true };
    if (percentage >= 40) return { grade: "P", gradePoint: 5, isPassed: true };
    return { grade: "F", gradePoint: 0, isPassed: false };
  };

  await db.$transaction(async (tx) => {
    const computedRows = results.map((res) => {
      const maxMarks = res.maxMarks || 100;
      const totalMarks = (res.internalMarks || 0) + (res.externalMarks || 0);

      if (res.internalMarks < 0 || res.externalMarks < 0 || totalMarks > maxMarks) {
        throw new Error(
          `Validation failed: Total marks (${totalMarks}) cannot exceed max marks (${maxMarks}) or be negative.`
        );
      }

      const percent = (totalMarks / maxMarks) * 100;
      const { grade, gradePoint, isPassed } = resolveGrade(percent);
      const credits = res.credits || 4;

      return {
        id: `res-${examScheduleId}-${res.studentId}-${subjectId}`,
        studentId: res.studentId,
        internalMarks: res.internalMarks,
        externalMarks: res.externalMarks,
        totalMarks,
        maxMarks,
        grade,
        gradePoint,
        credits,
        isPassed,
      };
    });

    const recordIds = computedRows.map((r) => r.id);
    const existingRows = recordIds.length > 0
      ? await tx.examResult.findMany({
          where: { id: { in: recordIds } },
          select: { id: true },
        })
      : [];
    const existingIdSet = new Set(existingRows.map((r) => r.id));

    const toCreate = computedRows
      .filter((r) => !existingIdSet.has(r.id))
      .map((r) => ({
        id: r.id,
        institutionId,
        examScheduleId,
        studentId: r.studentId,
        subjectId,
        internalMarks: r.internalMarks,
        externalMarks: r.externalMarks,
        totalMarks: r.totalMarks,
        maxMarks: r.maxMarks,
        grade: r.grade,
        gradePoint: r.gradePoint,
        credits: r.credits,
        isPassed: r.isPassed,
        isSupplementary: !r.isPassed,
        attemptNumber: 1,
        publishedAt: new Date(),
      }));

    if (toCreate.length > 0) {
      await tx.examResult.createMany({ data: toCreate });
    }

    for (const r of computedRows) {
      if (!existingIdSet.has(r.id)) continue;
      await tx.examResult.update({
        where: { id: r.id },
        data: {
          internalMarks: r.internalMarks,
          externalMarks: r.externalMarks,
          totalMarks: r.totalMarks,
          maxMarks: r.maxMarks,
          grade: r.grade,
          gradePoint: r.gradePoint,
          credits: r.credits,
          isPassed: r.isPassed,
        },
      });
    }

    await recordAuditLog(tx, {
      institutionId,
      action: "SAVE_EXAM_RESULTS",
      entityType: "EXAM_RESULTS",
      entityId: `${examScheduleId}_${subjectId}`,
      newValuesJson: JSON.stringify({
        examScheduleId,
        subjectId,
        recordsCount: results.length,
      }),
    });
  });

  return { success: true, count: results.length };
}

// ----------------------------------------------------------------------------
// 16. PROMOTIONS & STUDENT PROGRESSION
// ----------------------------------------------------------------------------
export async function getPromotionBatches(institutionId: string) {
  return await db.promotionBatch.findMany({
    where: { institutionId },
    include: {
      policy: true,
      sourceAcademicYear: true,
      targetAcademicYear: true,
      sourceCourse: true,
      studentRecords: true,
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function getPromotionPolicies(institutionId: string) {
  return await db.promotionPolicy.findMany({
    where: { institutionId },
    include: { course: true },
    orderBy: { name: "asc" },
  });
}

// ----------------------------------------------------------------------------
// 17. CERTIFICATES & DEGREES
// ----------------------------------------------------------------------------
export async function getCertificateTemplates(institutionId: string) {
  return await db.certificateTemplate.findMany({
    where: { institutionId },
    orderBy: { name: "asc" },
  });
}

export async function getIssuedCertificates(institutionId: string) {
  try {
    return await db.issuedCertificate.findMany({
      where: { institutionId },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            fullName: true,
            rollNumber: true,
            currentCourse: { select: { name: true } },
          },
        },
        template: true,
      },
      orderBy: { issuedAt: "desc" },
    });
  } catch (error) {
    console.error("getIssuedCertificates query error:", error);
    throw error;
  }
}

// ----------------------------------------------------------------------------
// 18. FEES & FINANCE
// ----------------------------------------------------------------------------

export async function getFeeInvoices(institutionId: string, studentId?: string, divisionId?: string) {
  try {
    const invoices = await db.feeInvoice.findMany({
      where: buildFeeInvoiceScopeWhere(institutionId, studentId, divisionId),
      // Explicit legacy-safe select. Using `include`/no-select would make Prisma
      // request the Stage-1 columns (fee_invoices.academicYearId,
      // fee_payments.paymentDate, fee_receipts.amountInWords, …) and fail with
      // P2022 on databases where the additive migration has not been applied.
      select: {
        id: true,
        institutionId: true,
        divisionId: true,
        studentId: true,
        enrollmentId: true,
        invoiceNumber: true,
        title: true,
        totalAmount: true,
        paidAmount: true,
        outstandingAmount: true,
        dueDate: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        student: {
          select: {
            id: true,
            fullName: true,
            rollNumber: true,
            admissionNumber: true,
            currentSemester: true,
            currentSection: true,
            currentCourse: {
              select: {
                name: true,
                code: true,
              },
            },
            guardianLinks: {
              where: { isVerified: true },
              select: {
                guardianAccount: {
                  select: {
                    fullName: true,
                    phone: true,
                  },
                },
              },
            },
          },
        },
        items: {
          select: {
            id: true,
            invoiceId: true,
            description: true,
            amount: true,
          },
        },
        payments: {
          select: {
            ...LEGACY_FEE_PAYMENT_SELECT,
            receipt: {
              select: LEGACY_FEE_RECEIPT_SELECT,
            },
          },
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { dueDate: "asc" },
      ...(studentId ? {} : { take: 200 }),
    });
    return invoices || [];
  } catch (err: any) {
    console.error("Fee invoices database query error:", err.message);
    throw new Error(`Failed to load fee invoices from database: ${err.message}`);
  }
}

export async function createFeeInvoice(
  institutionId: string,
  data: {
    studentId: string;
    title: string;
    totalAmount: number;
    dueDate: Date;
    items: { description: string; amount: number }[];
  }
) {
  const invoice = await db.$transaction(async (tx) => {
    await acquireInstitutionAdvisoryLock(tx, institutionId, "fee_invoice_number");
    const count = await tx.feeInvoice.count({ where: { institutionId } });
    const year = new Date().getFullYear();
    let seq = count + 1;
    let invoiceNumber = `INV-${year}-${String(seq).padStart(5, "0")}`;
    while (await tx.feeInvoice.findFirst({ where: { institutionId, invoiceNumber }, select: { id: true } })) {
      seq++;
      invoiceNumber = `INV-${year}-${String(seq).padStart(5, "0")}`;
    }

    return tx.feeInvoice.create({
      data: {
        institutionId,
        studentId: data.studentId,
        invoiceNumber,
        title: data.title,
        totalAmount: data.totalAmount,
        outstandingAmount: data.totalAmount,
        dueDate: data.dueDate,
        status: "UNPAID",
        items: {
          create: data.items.map((item) => ({
            description: item.description,
            amount: item.amount,
          })),
        },
      },
      select: {
        id: true,
        institutionId: true,
        divisionId: true,
        studentId: true,
        enrollmentId: true,
        invoiceNumber: true,
        title: true,
        totalAmount: true,
        paidAmount: true,
        outstandingAmount: true,
        dueDate: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        items: { select: { id: true, invoiceId: true, description: true, amount: true } },
      },
    });
  });

  await notifyStudentAndParents({
    institutionId,
    studentIds: [data.studentId],
    title: `New Fee Invoice Raised: ${invoice.invoiceNumber}`,
    message: `A fee invoice for "${data.title}" of â‚¹${Number(data.totalAmount).toLocaleString("en-IN")} has been raised. Due date: ${new Date(data.dueDate).toLocaleDateString("en-IN")}.`,
    category: "FEE",
  });

  return invoice;
}

const FEE_ACTOR_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sanitizeFeeActorDisplayName(
  ...candidates: Array<string | null | undefined>
): string | null {
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    if (trimmed.toLowerCase() === "admin") continue;
    if (FEE_ACTOR_UUID_RE.test(trimmed)) continue;
    return trimmed.slice(0, 120);
  }
  return null;
}

async function resolveFeeActorDisplayName(
  client: any,
  institutionId: string,
  actorUserId?: string | null,
  fallbackDisplayName?: string | null
): Promise<string | null> {
  if (actorUserId) {
    try {
      let userRow: { fullName?: string | null; name?: string | null } | null = null;
      if (typeof client?.user?.findFirst === "function") {
        userRow = await client.user.findFirst({
          where: {
            id: actorUserId,
            OR: [{ institutionId }, { role: "SUPER_ADMIN" }],
          },
          select: { name: true, fullName: true },
        });
      } else if (typeof client?.user?.findUnique === "function") {
        userRow = await client.user.findUnique({
          where: { id: actorUserId },
          select: { name: true, fullName: true },
        });
      }
      const fromUser = sanitizeFeeActorDisplayName(userRow?.fullName, userRow?.name);
      if (fromUser) return fromUser;

      if (typeof client?.staff?.findFirst === "function") {
        const staffRow = await client.staff.findFirst({
          where: { userId: actorUserId, institutionId },
          select: { fullName: true, firstName: true, lastName: true },
        });
        const fromStaff = sanitizeFeeActorDisplayName(
          staffRow?.fullName,
          [staffRow?.firstName, staffRow?.lastName].filter(Boolean).join(" ")
        );
        if (fromStaff) return fromStaff;
      }
    } catch {
      // Fall back safely to authenticated server context if staff/user lookup is mocked
    }
  }
  return sanitizeFeeActorDisplayName(fallbackDisplayName);
}

export async function recordFeePayment(
  institutionId: string,
  data: {
    invoiceId: string;
    studentId: string;
    amount: number;
    paymentMethod: string;
    transactionRef: string;
    actorUserId?: string;
    actorDisplayName?: string;
    remarks?: string;
    terminalId?: string;
    cardNetwork?: string;
    authCode?: string;
    confirmed?: boolean;
    idempotencyKey?: string;
    pendingVerification?: boolean;
    methodDetails?: Record<string, string>;
    paymentDate?: string | Date;
    referenceDate?: string | Date;
    referenceBank?: string;
    paymentSource?: string;
    receiptNumberOverride?: string;
    pdfUrlOverride?: string | null;
    collectedByNameOverride?: string | null;
    particularsJson?: Record<string, unknown>;
    gatewayOrderIdOverride?: string | null;
    verifiedAt?: string | Date;
    suppressNotifications?: boolean;
  },
  options?: { tx?: Prisma.TransactionClient; preloadedInvoice?: any; invoiceLocked?: boolean; transactionRefPrevalidated?: boolean; auditActorAlreadyValidated?: boolean }
) {
  if (!data.invoiceId) {
    throw new Error("Invoice ID is required to record a fee payment.");
  }

  const runInTx = async (tx: Prisma.TransactionClient) => {
      const caps = await detectFeeSchemaCapabilities(tx);
      if (!options?.invoiceLocked) await lockFeeInvoiceForUpdate(tx, data.invoiceId, institutionId);
      const invoice = options?.preloadedInvoice ?? await tx.feeInvoice.findFirst({
        where: { id: data.invoiceId, institutionId },
        // Legacy-safe explicit select (see getFeeInvoices for rationale).
        select: {
          id: true,
          institutionId: true,
          studentId: true,
          invoiceNumber: true,
          title: true,
          status: true,
          totalAmount: true,
          paidAmount: true,
          outstandingAmount: true,
          dueDate: true,
        },
      });

      if (!invoice) {
        throw new Error("Fee invoice not found or does not belong to this institution.");
      }

      if (data.studentId && invoice.studentId !== data.studentId) {
        throw new Error("Fee invoice does not belong to the specified student.");
      }

      if (invoice.status === "CANCELLED" || invoice.status === "VOID") {
        throw new Error(`Invoice ${invoice.invoiceNumber || data.invoiceId} is not eligible for collection.`);
      }

      if (data.idempotencyKey) {
        const idempotentTx = await tx.feePayment.findFirst({
          where: {
            institutionId,
            invoiceId: invoice.id,
            gatewayOrderId: data.idempotencyKey,
          },
          select: LEGACY_FEE_PAYMENT_SELECT,
        });
        if (
          idempotentTx &&
          idempotentTx.gatewayOrderId === data.idempotencyKey &&
          idempotentTx.invoiceId === invoice.id
        ) {
          const existingReceipt = await tx.feeReceipt.findUnique({
            where: { feePaymentId: idempotentTx.id },
            select: LEGACY_FEE_RECEIPT_SELECT,
          });
          const collectorName = await resolveFeeActorDisplayName(
            tx,
            institutionId,
            data.actorUserId,
            data.actorDisplayName
          );
          return {
            payment: idempotentTx,
            receipt: existingReceipt,
            status: idempotentTx.status,
            studentId: invoice.studentId,
            invoiceTitle: invoice.title,
            invoiceNumber: invoice.invoiceNumber,
            previousPaid: invoice.paidAmount,
            remainingBalance: invoice.outstandingAmount,
            collectorName,
            alreadyProcessed: true,
          };
        }
      }

      if (invoice.status === "PAID" || invoice.outstandingAmount <= 0) {
        throw new Error(`Invoice ${invoice.invoiceNumber || data.invoiceId} is already fully settled.`);
      }

      const collectorName =
        sanitizeFeeActorDisplayName(data.collectedByNameOverride) ??
        (await resolveFeeActorDisplayName(
          tx,
          institutionId,
          data.actorUserId,
          data.actorDisplayName
        ));

      const validated = validateOfflinePaymentInput({
        paymentMethod: data.paymentMethod,
        amount: data.amount,
        outstandingAmount: invoice.outstandingAmount,
        transactionRef: data.transactionRef,
        confirmed: data.confirmed,
        idempotencyKey: data.idempotencyKey,
        remarks: data.remarks,
        terminalId: data.terminalId,
        cardNetwork: data.cardNetwork,
        authCode: data.authCode,
      });

      const finalTransactionRef =
        validated.transactionRef ||
        `${validated.channel || "OFFLINE"}-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

      const existingTx = options?.transactionRefPrevalidated ? null : await tx.feePayment.findFirst({
        where: { transactionRef: finalTransactionRef, institutionId },
        select: LEGACY_FEE_PAYMENT_SELECT,
      });
      if (existingTx) {
        if (data.idempotencyKey && existingTx.gatewayOrderId === data.idempotencyKey) {
          const existingReceipt = await tx.feeReceipt.findUnique({
            where: { feePaymentId: existingTx.id },
            select: LEGACY_FEE_RECEIPT_SELECT,
          });
          return {
            payment: existingTx,
            receipt: existingReceipt,
            status: existingTx.status,
            studentId: invoice.studentId,
            invoiceTitle: invoice.title,
            invoiceNumber: invoice.invoiceNumber,
            previousPaid: invoice.paidAmount,
            remainingBalance: invoice.outstandingAmount,
            collectorName,
            alreadyProcessed: true,
          };
        }
        throw new Error(`Duplicate payment transaction reference: ${finalTransactionRef} has already been recorded.`);
      }

      const isPendingVerification =
        Boolean(data.pendingVerification) && validated.normalizedMethod !== "CASH";

      const paymentDate = data.paymentDate ? new Date(data.paymentDate) : new Date();
      const referenceDate = data.referenceDate ? new Date(data.referenceDate) : null;
      const verifiedAtValue = isPendingVerification
        ? null
        : data.verifiedAt
          ? new Date(data.verifiedAt)
          : new Date();
      const mergedParticulars =
        data.particularsJson || (data.methodDetails && Object.keys(data.methodDetails).length > 0)
          ? {
              ...(data.methodDetails || {}),
              ...(data.particularsJson || {}),
            }
          : undefined;

      // Only write the Stage-1 columns when the additive migration is applied.
      // On legacy databases these fields do not exist and Prisma would emit
      // them in the INSERT, causing P2022 and losing the payment entirely.
      const extendedPaymentFields: Record<string, unknown> = caps.feePaymentExtended
        ? {
            paymentDate,
            referenceDate,
            referenceBank: data.referenceBank || data.methodDetails?.bankName || null,
            paymentSource: data.paymentSource || "FEE_ENTRY",
            collectedByUserId: data.collectedByNameOverride ? null : (data.actorUserId || null),
            collectedByName: collectorName,
            remarks: data.remarks || null,
            particularsJson: mergedParticulars as any,
          }
        : {};

      const payment = await tx.feePayment.create({
        data: {
          institutionId,
          invoiceId: data.invoiceId,
          studentId: data.studentId || invoice.studentId,
          amount: data.amount,
          paymentMethod: validated.normalizedMethod,
          transactionRef: finalTransactionRef,
          gatewayOrderId: data.idempotencyKey || data.gatewayOrderIdOverride || null,
          status: isPendingVerification ? "PENDING" : "SUCCESS",
          backendVerified: !isPendingVerification,
          verifiedAt: verifiedAtValue,
          ...extendedPaymentFields,
        },
        // Keep the RETURNING clause legacy-safe even when the extended columns
        // were written, so invoices/receipts still load on older databases.
        select: LEGACY_FEE_PAYMENT_SELECT,
      });

      if (isPendingVerification) {
        if (typeof (tx as any).$executeRaw === "function") {
          await recordAuditLog(tx, {
            institutionId,
            userId: data.actorUserId || null,
            actorUserId: data.actorUserId || null,
            action: "OFFLINE_FEE_PAYMENT_PENDING",
            entityType: "FEE_PAYMENT",
            entityId: payment.id,
            newValuesJson: JSON.stringify({
              invoiceId: data.invoiceId,
              invoiceNumber: invoice.invoiceNumber,
              studentId: invoice.studentId,
              amount: data.amount,
              paymentMethod: validated.normalizedMethod,
              transactionRef: finalTransactionRef,
              remarks: data.remarks || null,
              methodDetails: data.methodDetails || null,
              cashierUserId: data.actorUserId || null,
              generatedByName: collectorName,
            }),
          });
        }

        return {
          payment,
          receipt: null,
          status: "PENDING",
          studentId: data.studentId || invoice.studentId,
          invoiceTitle: invoice.title,
          invoiceNumber: invoice.invoiceNumber,
          previousPaid: invoice.paidAmount,
          remainingBalance: invoice.outstandingAmount,
          collectorName,
          alreadyProcessed: false,
        };
      }

      const receipt = await issueReceiptForPayment(tx, {
        institutionId,
        feePaymentId: payment.id,
        amountPaid: data.amount,
        paymentMode: validated.normalizedMethod,
        issuedAt: paymentDate,
        generatedByName: collectorName,
        receiptNumberOverride: data.receiptNumberOverride,
        pdfUrlOverride: data.pdfUrlOverride,
        paymentKnownNew: true,
      });

      const totalPaise = Math.round(Number(invoice.totalAmount) * 100);
      const previousPaidPaise = Math.round(Number(invoice.paidAmount) * 100);
      const paymentPaise = Math.round(Number(data.amount) * 100);
      const newPaidPaise = Math.min(totalPaise, previousPaidPaise + paymentPaise);
      const newOutstandingPaise = Math.max(0, totalPaise - newPaidPaise);
      const previousPaid = previousPaidPaise / 100;
      const newPaid = newPaidPaise / 100;
      const newOutstanding = newOutstandingPaise / 100;
      const newStatus = newOutstandingPaise === 0 ? "PAID" : "PARTIAL";

      await tx.feeInvoice.update({
        where: { id: data.invoiceId },
        data: {
          paidAmount: newPaid,
          outstandingAmount: newOutstanding,
          status: newStatus,
        },
        select: { id: true },
      });

      if (typeof (tx as any).$executeRaw === "function") {
        await recordAuditLog(tx, {
          institutionId,
          userId: data.actorUserId || null,
          actorUserId: data.actorUserId || null,
          action: "OFFLINE_FEE_PAYMENT_CONFIRMED",
          entityType: "FEE_PAYMENT",
          entityId: payment.id,
          newValuesJson: JSON.stringify({
            invoiceId: data.invoiceId,
            invoiceNumber: invoice.invoiceNumber,
            studentId: invoice.studentId,
            receiptNumber: receipt.receiptNumber,
            amount: data.amount,
            previousPaid,
            remainingBalance: newOutstanding,
            paymentMethod: validated.normalizedMethod,
            channel: validated.channel,
            transactionRef: finalTransactionRef,
            remarks: data.remarks || null,
            terminalId: data.terminalId || null,
            cardNetwork: data.cardNetwork || null,
            authCode: data.authCode || null,
            cashierUserId: data.actorUserId || null,
            generatedByName: collectorName,
          }),
        }, { actorAlreadyValidated: options?.auditActorAlreadyValidated });
      }

      return {
        payment,
        receipt,
        status: "SUCCESS",
        studentId: data.studentId || invoice.studentId,
        invoiceTitle: invoice.title,
        invoiceNumber: invoice.invoiceNumber,
        previousPaid,
        remainingBalance: newOutstanding,
        collectorName,
        alreadyProcessed: false,
      };
  };

  try {
    const result = options?.tx
      ? await runInTx(options.tx)
      : await db.$transaction(runInTx);

    if (!data.suppressNotifications && !result.alreadyProcessed && result.status === "SUCCESS" && result.receipt) {
      try {
        await notifyStudentAndParents({
          institutionId,
          studentIds: [result.studentId],
          title: `Fee Payment Confirmed: ${result.receipt.receiptNumber}`,
          message: `Payment of ₹${Number(data.amount).toLocaleString("en-IN")} for ${result.invoiceTitle} (${data.paymentMethod}) has been recorded. Receipt ${result.receipt.receiptNumber} generated.`,
          category: "FEE",
        });
      } catch (notifyErr) {
        console.warn("[recordFeePayment] Notification dispatch warning:", notifyErr);
      }
    }
    return {
      payment: result.payment,
      receipt: result.receipt,
      status: result.status,
      alreadyProcessed: result.alreadyProcessed,
      studentId: result.studentId,
      invoiceTitle: result.invoiceTitle,
      previousPaid: result.previousPaid,
      remainingBalance: result.remainingBalance,
      invoiceNumber: result.invoiceNumber,
      collectorName: result.collectorName,
      cashierUserId: data.actorUserId || null,
    };
  } catch (err: any) {
    if (err?.code === "P2002") {
      throw new Error(`Duplicate payment transaction reference: ${data.transactionRef} has already been recorded.`);
    }
    throw err;
  }
}

export async function verifyOfflineFeePayment(
  institutionId: string,
  data: {
    paymentId: string;
    actorUserId?: string;
    actorDisplayName?: string;
    verificationReference: string;
    remarks?: string;
    verifiedAt?: string | Date;
  }
) {
  if (!data.paymentId) {
    throw new Error("Payment ID is required for verification.");
  }
  const verificationReference = (data.verificationReference || "").trim();
  if (verificationReference.length < 3) {
    throw new Error(
      "A verification reference (bank / UPI / POS reference) is required."
    );
  }
  if (verificationReference.length > 200) {
    throw new Error("Verification reference is too long.");
  }

  const result = await db.$transaction(async (tx) => {
    const caps = await detectFeeSchemaCapabilities(tx);
    await acquireInstitutionAdvisoryLock(tx, institutionId, "fee_payment_verify");

    // Legacy-safe explicit select (see getFeeInvoices for rationale).
    const payment = await tx.feePayment.findFirst({
      where: { id: data.paymentId, institutionId },
      select: LEGACY_FEE_PAYMENT_SELECT,
    });
    if (!payment) {
      throw new Error("Payment not found for this institution.");
    }

    if (payment.status === "SUCCESS" && payment.backendVerified) {
      const existingReceipt = await tx.feeReceipt.findUnique({
        where: { feePaymentId: payment.id },
        select: LEGACY_FEE_RECEIPT_SELECT,
      });
      return {
        payment,
        receipt: existingReceipt,
        status: "SUCCESS" as const,
        alreadyProcessed: true,
        studentId: payment.studentId,
        invoiceNumber: null as string | null,
        invoiceTitle: null as string | null,
        previousPaid: null as number | null,
        remainingBalance: null as number | null,
      };
    }

    if (payment.status !== "PENDING") {
      throw new Error(
        `Only PENDING payments can be verified (current status: ${payment.status}).`
      );
    }

    const methodChannel = resolveOfflineChannel(payment.paymentMethod);
    if (methodChannel === "CASH") {
      throw new Error("Cash payments settle immediately and cannot be verified.");
    }
    if (!methodChannel) {
      throw new Error("This payment method cannot be verified offline.");
    }

    await lockFeeInvoiceForUpdate(tx, payment.invoiceId, institutionId);
    const invoice = await tx.feeInvoice.findFirst({
      where: { id: payment.invoiceId, institutionId },
      select: {
        id: true,
        institutionId: true,
        studentId: true,
        invoiceNumber: true,
        title: true,
        totalAmount: true,
        paidAmount: true,
        outstandingAmount: true,
        status: true,
      },
    });
    if (!invoice) {
      throw new Error("Fee invoice not found for this institution.");
    }
    if (invoice.status === "CANCELLED" || invoice.status === "VOID") {
      throw new Error("Invoice is not eligible for collection.");
    }
    if (invoice.status === "PAID" || invoice.outstandingAmount <= 0) {
      throw new Error("Invoice is already fully settled.");
    }

    const amount = Number(payment.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Payment amount is invalid.");
    }
    if (amount > invoice.outstandingAmount + 0.001) {
      throw new Error("Payment amount exceeds the invoice's remaining balance.");
    }

    // Prevent two successful payments sharing a reference within the tenant.
    const conflicting = await tx.feePayment.findFirst({
      where: {
        institutionId,
        transactionRef: payment.transactionRef,
        status: "SUCCESS",
        NOT: { id: payment.id },
      },
      select: { id: true },
    });
    if (conflicting) {
      throw new Error(
        "Another successful payment already uses this transaction reference."
      );
    }

    const verifierName = await resolveFeeActorDisplayName(
      tx,
      institutionId,
      data.actorUserId,
      data.actorDisplayName
    );

    const verifiedAt = data.verifiedAt ? new Date(data.verifiedAt) : new Date();
    const updatedPayment = await tx.feePayment.update({
      where: { id: payment.id },
      data: {
        status: "SUCCESS",
        backendVerified: true,
        verifiedAt,
        ...(caps.feePaymentExtended
          ? {
              paymentDate: verifiedAt,
              paymentSource: "OFFLINE_VERIFIED",
              ...(data.actorUserId ? { collectedByUserId: data.actorUserId } : {}),
              ...(verifierName ? { collectedByName: verifierName } : {}),
              remarks: data.remarks || undefined,
            }
          : {}),
      },
      select: LEGACY_FEE_PAYMENT_SELECT,
    });

    const totalPaise = Math.round(Number(invoice.totalAmount) * 100);
    const previousPaidPaise = Math.round(Number(invoice.paidAmount) * 100);
    const paymentPaise = Math.round(Number(amount) * 100);
    const newPaidPaise = Math.min(totalPaise, previousPaidPaise + paymentPaise);
    const newOutstandingPaise = Math.max(0, totalPaise - newPaidPaise);
    const previousPaid = previousPaidPaise / 100;
    const newPaid = newPaidPaise / 100;
    const newOutstanding = newOutstandingPaise / 100;
    const newStatus = newOutstandingPaise === 0 ? "PAID" : "PARTIAL";

    await tx.feeInvoice.update({
      where: { id: invoice.id },
      data: {
        paidAmount: newPaid,
        outstandingAmount: newOutstanding,
        status: newStatus,
      },
      select: { id: true },
    });

    // Exactly one receipt per payment, even on retries.
    const receipt = await issueReceiptForPayment(tx, {
      institutionId,
      feePaymentId: payment.id,
      amountPaid: amount,
      paymentMode: updatedPayment.paymentMethod,
      issuedAt: verifiedAt,
      generatedByName: verifierName,
    });

    if (typeof (tx as any).$executeRaw === "function") {
      await recordAuditLog(tx, {
        institutionId,
        userId: data.actorUserId || null,
        actorUserId: data.actorUserId || null,
        action: "OFFLINE_FEE_PAYMENT_CONFIRMED",
        entityType: "FEE_PAYMENT",
        entityId: payment.id,
        newValuesJson: JSON.stringify({
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          studentId: invoice.studentId,
          receiptNumber: receipt.receiptNumber,
          amount,
          previousPaid,
          remainingBalance: newOutstanding,
          paymentMethod: updatedPayment.paymentMethod,
          transactionRef: payment.transactionRef,
          verificationReference,
          remarks: data.remarks || null,
          verifiedByUserId: data.actorUserId || null,
          generatedByName: verifierName,
        }),
      });
    }

    return {
      payment: updatedPayment,
      receipt,
      status: "SUCCESS" as const,
      alreadyProcessed: false,
      studentId: invoice.studentId,
      invoiceNumber: invoice.invoiceNumber,
      invoiceTitle: invoice.title,
      previousPaid,
      remainingBalance: newOutstanding,
    };
  });

  if (!result.alreadyProcessed && result.receipt) {
    await notifyStudentAndParents({
      institutionId,
      studentIds: [result.studentId],
      title: `Fee Payment Verified: ${result.receipt.receiptNumber}`,
      message: `Payment of ₹${Number(result.payment.amount).toLocaleString(
        "en-IN"
      )} for ${result.invoiceTitle || "fee invoice"} has been verified and receipt ${
        result.receipt.receiptNumber
      } generated.`,
      category: "FEE",
    });
  }

  return result;
}

export async function getDailyFeeCollectionSummary(
  institutionId: string,
  dateStr?: string,
  divisionId?: string
) {
  // Report in Asia/Kolkata so a payment made at 02:00 IST counts for that
  // local day rather than the previous UTC day.
  const dayRange = getReportingDayRange(dateStr);
  const targetDate = dayRange.date;
  const dayStart = dayRange.start;
  const dayEnd = dayRange.end;

  const divisionWhere = divisionId
    ? {
        invoice: {
          OR: [
            { divisionId },
            { divisionId: null, student: { currentDivisionId: divisionId } },
          ],
        },
      }
    : {};

  // Success is recognised on the verification timestamp (when the money was
  // authorised), falling back to creation time for legacy rows that predate
  // verifiedAt. Pending/failed attempts are reported on creation time.
  const confirmedWhere: any = {
    institutionId,
    status: "SUCCESS",
    ...divisionWhere,
    OR: [
      { verifiedAt: { gte: dayStart, lte: dayEnd } },
      { verifiedAt: null, createdAt: { gte: dayStart, lte: dayEnd } },
    ],
  };

  const attemptWhere: any = {
    institutionId,
    createdAt: { gte: dayStart, lte: dayEnd },
    ...divisionWhere,
  };

  const [confirmedPayments, pendingOrFailedCount, auditEntries] = await Promise.all([
    db.feePayment.findMany({
      where: confirmedWhere,
      select: {
        id: true,
        amount: true,
        paymentMethod: true,
        transactionRef: true,
        createdAt: true,
      },
    }),
    db.feePayment.count({
      where: { ...attemptWhere, status: { in: ["PENDING", "FAILED"] } },
    }),
    db.auditLog.findMany({
      where: {
        institutionId,
        action: "OFFLINE_FEE_PAYMENT_CONFIRMED",
        createdAt: { gte: dayStart, lte: dayEnd },
      },
      select: {
        entityId: true,
        userId: true,
        user: { select: { fullName: true, email: true } },
      },
    }),
  ]);

  const cashierByPaymentId = new Map<string, { userId: string; name: string }>();
  for (const log of auditEntries) {
    if (log.entityId) {
      cashierByPaymentId.set(log.entityId, {
        userId: log.userId || "admin",
        name: log.user?.fullName || log.user?.email || log.userId || "Admin",
      });
    }
  }

  let totalCash = 0;
  let totalCard = 0;
  let totalUpi = 0;
  let totalOtherOnline = 0;
  const cashierTotals = new Map<string, { cashierId: string; cashierName: string; amount: number; count: number }>();

  for (const p of confirmedPayments) {
    const amt = Number(p.amount || 0);
    const channel = resolveOfflineChannel(p.paymentMethod);
    if (channel === "CASH") totalCash += amt;
    else if (channel === "CARD") totalCard += amt;
    else if (channel === "UPI") totalUpi += amt;
    // Cheques, demand drafts, bank transfers and any unknown methods settle
    // into "other online" so the bucket totals always add up to the collection.
    else totalOtherOnline += amt;

    const cashier = cashierByPaymentId.get(p.id);
    if (cashier) {
      const existing = cashierTotals.get(cashier.userId) || {
        cashierId: cashier.userId,
        cashierName: cashier.name,
        amount: 0,
        count: 0,
      };
      existing.amount += amt;
      existing.count += 1;
      cashierTotals.set(cashier.userId, existing);
    }
  }

  return {
    date: targetDate,
    totalCash,
    totalCard,
    totalUpi,
    totalOtherOnline,
    overallCollection: totalCash + totalCard + totalUpi + totalOtherOnline,
    transactionCount: confirmedPayments.length,
    pendingOrFailedCount,
    cashierBreakdown: Array.from(cashierTotals.values()),
  };
}

export async function assignFeeStructure(
  institutionId: string,
  data: {
    title: string;
    totalAmount: number;
    dueDate: Date;
    courseId?: string;
    semester?: number;
    sectionId?: string;
    academicYearId?: string;
    studentIds?: string[];
    items?: { description: string; amount: number }[];
    instalments?: FeeInstalmentScheduleItem[];
    includeTransportFee?: boolean;
    transportFeeAmount?: number;
    includeHostelFee?: boolean;
    hostelFeeAmount?: number;
    adminUserId?: string;
  }
) {
  if (!data.title || !data.totalAmount || data.totalAmount <= 0) {
    throw new Error("Fee structure title and a positive total amount are required.");
  }

  // 1. Resolve eligible active students only (exclude ARCHIVED/INACTIVE)
  let targetStudents: { id: string }[] = [];
  if (data.studentIds && data.studentIds.length > 0) {
    targetStudents = await db.student.findMany({
      where: {
        id: { in: data.studentIds },
        institutionId,
        status: "ACTIVE",
      },
      select: { id: true },
    });
  } else if (data.courseId || data.semester !== undefined || data.sectionId) {
    const enrollments = await db.enrollment.findMany({
      where: {
        institutionId,
        status: "ACTIVE",
        student: { status: "ACTIVE" },
        ...(data.courseId ? { courseId: data.courseId } : {}),
        ...(data.semester !== undefined ? { semester: data.semester } : {}),
        ...(data.sectionId ? { sectionId: data.sectionId } : {}),
        ...(data.academicYearId ? { academicYearId: data.academicYearId } : {}),
      },
      select: { studentId: true },
    });
    const uniqueIds = Array.from(new Set(enrollments.map((e) => e.studentId)));
    targetStudents = uniqueIds.map((id) => ({ id }));
  } else {
    targetStudents = await db.student.findMany({
      where: {
        institutionId,
        status: "ACTIVE",
      },
      select: { id: true },
      take: 200,
    });
  }

  if (targetStudents.length === 0) {
    throw new Error("No eligible students found matching the assignment criteria.");
  }

  const isSchool = await isSchoolInstitutionId(institutionId);
  const dueDate = new Date(data.dueDate);
  const items = data.items && data.items.length > 0
    ? data.items
    : [{ description: data.title, amount: data.totalAmount }];

  const targetIds = targetStudents.map((s) => s.id);
  const [transportAllocs, hostelAllocs] = isSchool
    ? await Promise.all([
        data.includeTransportFee && Number(data.transportFeeAmount || 0) > 0
          ? db.transportAllocation.findMany({
              where: { institutionId, studentId: { in: targetIds } },
              select: { studentId: true, routeNumber: true, routeName: true },
            })
          : Promise.resolve([]),
        data.includeHostelFee && Number(data.hostelFeeAmount || 0) > 0
          ? db.hostelAllocation.findMany({
              where: { institutionId, studentId: { in: targetIds }, status: "ACTIVE" },
              select: {
                studentId: true,
                room: { select: { roomNumber: true, block: { select: { name: true } } } },
              },
            })
          : Promise.resolve([]),
      ])
    : [[], []];

  const transportByStudent = new Map(transportAllocs.map((t) => [t.studentId, t]));
  const hostelByStudent = new Map(hostelAllocs.map((h) => [h.studentId, h]));

  const year = new Date().getFullYear();

  const createdInvoices = await db.$transaction(async (tx) => {
    await acquireInstitutionAdvisoryLock(tx, institutionId, "fee_invoice_number");
    const currentCount = await tx.feeInvoice.count({ where: { institutionId } });
    const list = [];
    let idx = 1;
    for (const student of targetStudents) {
      if (!isSchool) {
        const invoiceNumber = `INV-${year}-${String(currentCount + idx).padStart(5, "0")}`;
        idx++;

        const inv = await tx.feeInvoice.create({
          data: {
            institutionId,
            studentId: student.id,
            invoiceNumber,
            title: data.title,
            totalAmount: data.totalAmount,
            paidAmount: 0,
            outstandingAmount: data.totalAmount,
            dueDate,
            status: "UNPAID",
            items: {
              create: items.map((it) => ({
                description: it.description,
                amount: it.amount,
              })),
            },
          },
          select: {
            id: true,
            institutionId: true,
            divisionId: true,
            studentId: true,
            enrollmentId: true,
            invoiceNumber: true,
            title: true,
            totalAmount: true,
            paidAmount: true,
            outstandingAmount: true,
            dueDate: true,
            status: true,
            createdAt: true,
            updatedAt: true,
            items: { select: { id: true, invoiceId: true, description: true, amount: true } },
          },
        });
        list.push(inv);
        continue;
      }

      const tr = transportByStudent.get(student.id);
      const hs = hostelByStudent.get(student.id);
      const drafts = buildInstalmentInvoiceDrafts({
        title: data.title,
        baseTotalAmount: data.totalAmount,
        defaultDueDate: dueDate,
        baseItems: items,
        instalments: data.instalments,
        transportFeeAmount: tr ? Number(data.transportFeeAmount || 0) : 0,
        transportRouteLabel: tr ? `${tr.routeNumber} — ${tr.routeName}` : null,
        hostelFeeAmount: hs ? Number(data.hostelFeeAmount || 0) : 0,
        hostelRoomLabel: hs ? [hs.room?.block?.name, hs.room?.roomNumber].filter(Boolean).join(" ") : null,
      });

      for (const draft of drafts) {
        const invoiceNumber = `INV-${year}-${String(currentCount + idx).padStart(5, "0")}`;
        idx++;

        const inv = await tx.feeInvoice.create({
          data: {
            institutionId,
            studentId: student.id,
            invoiceNumber,
            title: draft.title,
            totalAmount: draft.totalAmount,
            paidAmount: 0,
            outstandingAmount: draft.totalAmount,
            dueDate: draft.dueDate,
            status: "UNPAID",
            instalmentNumber: drafts.length > 1 ? draft.instalmentNumber : null,
            instalmentLabel: drafts.length > 1 ? draft.instalmentLabel : null,
            items: {
              create: draft.items.map((it) => ({
                description: it.description,
                amount: it.amount,
              })),
            },
          },
          select: {
            id: true,
            institutionId: true,
            divisionId: true,
            studentId: true,
            enrollmentId: true,
            invoiceNumber: true,
            title: true,
            totalAmount: true,
            paidAmount: true,
            outstandingAmount: true,
            dueDate: true,
            status: true,
            instalmentNumber: true,
            instalmentLabel: true,
            createdAt: true,
            updatedAt: true,
            items: { select: { id: true, invoiceId: true, description: true, amount: true } },
          },
        });
        list.push(inv);
      }
    }
    return list;
  });

  await recordAuditLog(db, {
    institutionId,
    userId: data.adminUserId || "admin",
    action: "FEE_STRUCTURE_ASSIGNED",
    entityType: "FEE_INVOICE",
    entityId: createdInvoices[0]?.id || "bulk",
    newValuesJson: JSON.stringify({
      title: data.title,
      totalAmount: data.totalAmount,
      assignedCount: createdInvoices.length,
      dueDate: dueDate.toISOString(),
    }),
  });

  await notifyStudentAndParents({
    institutionId,
    studentIds: targetStudents.map((s) => s.id),
    title: `New Fee Invoice Raised: ${data.title}`,
    message: `A fee invoice for "${data.title}" of â‚¹${Number(data.totalAmount).toLocaleString("en-IN")} has been generated for your account. Due date: ${dueDate.toLocaleDateString("en-IN")}.`,
    category: "FEE",
  });

  return {
    success: true,
    assignedCount: createdInvoices.length,
    invoices: createdInvoices,
  };
}

export async function applyFeeConcession(
  institutionId: string,
  data: {
    invoiceId: string;
    concessionAmount: number;
    reason: string;
    adminUserId?: string;
  }
) {
  if (!data.invoiceId) {
    throw new Error("Invoice ID is required to apply a fee concession.");
  }
  if (!data.concessionAmount || data.concessionAmount <= 0) {
    throw new Error("Concession amount must be greater than zero.");
  }
  if (!data.reason?.trim()) {
    throw new Error("Reason is required for applying a fee concession.");
  }

  return await db.$transaction(async (tx) => {
    await lockFeeInvoiceForUpdate(tx, data.invoiceId, institutionId);
    const invoice = await tx.feeInvoice.findFirst({
      where: { id: data.invoiceId, institutionId },
      select: {
        id: true,
        institutionId: true,
        studentId: true,
        invoiceNumber: true,
        title: true,
        totalAmount: true,
        paidAmount: true,
        outstandingAmount: true,
        status: true,
      },
    });

    if (!invoice) {
      throw new Error("Fee invoice not found or does not belong to this institution.");
    }

    if (invoice.status === "PAID" || invoice.outstandingAmount <= 0) {
      throw new Error(`Invoice ${invoice.invoiceNumber} is already fully settled. No concession can be applied.`);
    }

    if (data.concessionAmount > invoice.outstandingAmount) {
      throw new Error(`Concession amount (â‚¹${data.concessionAmount}) exceeds outstanding balance (â‚¹${invoice.outstandingAmount}).`);
    }

    const newOutstanding = Math.max(0, invoice.outstandingAmount - data.concessionAmount);
    const newTotal = Math.max(invoice.paidAmount, invoice.totalAmount - data.concessionAmount);
    const newStatus = newOutstanding === 0 ? "PAID" : invoice.status;

    const updated = await tx.feeInvoice.update({
      where: { id: data.invoiceId },
      data: {
        totalAmount: newTotal,
        outstandingAmount: newOutstanding,
        status: newStatus,
      },
      select: {
        id: true,
        institutionId: true,
        studentId: true,
        invoiceNumber: true,
        title: true,
        totalAmount: true,
        paidAmount: true,
        outstandingAmount: true,
        dueDate: true,
        status: true,
        createdAt: true,
        items: { select: { id: true, invoiceId: true, description: true, amount: true } },
        payments: { select: LEGACY_FEE_PAYMENT_SELECT },
      },
    });

    await recordAuditLog(tx, {
      institutionId,
      userId: data.adminUserId || "admin",
      action: "FEE_CONCESSION_APPLIED",
      entityType: "FEE_INVOICE",
      entityId: invoice.id,
      newValuesJson: JSON.stringify({
        invoiceNumber: invoice.invoiceNumber,
        concessionAmount: data.concessionAmount,
        reason: data.reason,
        prevOutstanding: invoice.outstandingAmount,
        newOutstanding,
      }),
    });

    return updated;
  }).then(async (updated) => {
    await notifyStudentAndParents({
      institutionId,
      studentIds: [updated.studentId],
      title: `Fee Concession Applied: ${updated.invoiceNumber}`,
      message: `A concession of â‚¹${Number(data.concessionAmount).toLocaleString("en-IN")} was applied to "${updated.title}". Updated balance due: â‚¹${Number(updated.outstandingAmount).toLocaleString("en-IN")}.`,
      category: "FEE",
    });
    return updated;
  });
}

// ----------------------------------------------------------------------------
// 19. HOSTEL
// ----------------------------------------------------------------------------

const ALLOCATION_STUDENT_SELECT = {
  id: true,
  fullName: true,
  rollNumber: true,
  admissionNumber: true,
  currentSemester: true,
  currentSection: true,
} as const;

export async function getHostelAllocations(
  institutionId: string,
  divisionId?: string,
  wardenUserId?: string,
) {
  try {
    const caps = await detectHostelSchemaCapabilities();

    if (caps.hostelAllocationExtended) {
      // New schema: bedId, roomId, status, vacatedDate exist
      const list = await db.hostelAllocation.findMany({
        where: {
          institutionId,
          ...(divisionId ? { student: { currentDivisionId: divisionId } } : {}),
          ...(wardenUserId ? { bed: { room: { block: { wardenUserId } } } } : {}),
        },
        include: { student: { select: ALLOCATION_STUDENT_SELECT } },
        orderBy: { allocatedDate: "desc" },
      });
      return list || [];
    } else {
      if (wardenUserId) {
        return [];
      }
      // Legacy schema: hostelName, roomNumber, bedNumber, wardenName, wardenContact
      // Use parameterized raw SQL to select only legacy columns that exist
      const rows = divisionId
        ? await db.$queryRaw<any[]>`
            SELECT
              ha.id,
              ha."institutionId",
              ha."studentId",
              ha."hostelName",
              ha."roomNumber",
              ha."bedNumber",
              ha."wardenName",
              ha."wardenContact",
              ha."allocatedDate",
              s.id as "student.id",
              s."fullName" as "student.fullName",
              s."rollNumber" as "student.rollNumber",
              s."admissionNumber" as "student.admissionNumber",
              s."currentSemester" as "student.currentSemester",
              s."currentSection" as "student.currentSection"
            FROM "hostel_allocations" ha
            JOIN "students" s ON s.id = ha."studentId"
            WHERE ha."institutionId" = ${institutionId}
              AND s."currentDivisionId" = ${divisionId}
            ORDER BY ha."allocatedDate" DESC
          `
        : await db.$queryRaw<any[]>`
            SELECT
              ha.id,
              ha."institutionId",
              ha."studentId",
              ha."hostelName",
              ha."roomNumber",
              ha."bedNumber",
              ha."wardenName",
              ha."wardenContact",
              ha."allocatedDate",
              s.id as "student.id",
              s."fullName" as "student.fullName",
              s."rollNumber" as "student.rollNumber",
              s."admissionNumber" as "student.admissionNumber",
              s."currentSemester" as "student.currentSemester",
              s."currentSection" as "student.currentSection"
            FROM "hostel_allocations" ha
            JOIN "students" s ON s.id = ha."studentId"
            WHERE ha."institutionId" = ${institutionId}
            ORDER BY ha."allocatedDate" DESC
          `;

      // Transform to match expected structure
      return rows.map(row => ({
        id: row.id,
        institutionId: row.institutionId,
        studentId: row.studentId,
        hostelName: row.hostelName,
        roomNumber: row.roomNumber,
        bedNumber: row.bedNumber,
        wardenName: row.wardenName,
        wardenContact: row.wardenContact,
        allocatedDate: row.allocatedDate,
        // New schema fields (not available in legacy)
        bedId: null,
        roomId: null,
        status: "ACTIVE",
        vacatedDate: null,
        student: {
          id: row["student.id"],
          fullName: row["student.fullName"],
          rollNumber: row["student.rollNumber"],
          admissionNumber: row["student.admissionNumber"],
          currentSemester: row["student.currentSemester"],
          currentSection: row["student.currentSection"],
        },
      }));
    }
  } catch (err: any) {
    console.error("Hostel allocations database query error:", err.message);
    throw new Error(`Failed to load hostel allocations from database: ${err.message}`);
  }
}

async function acquireAllocationLock(
  tx: any,
  namespace: "hostel_alloc" | "transport_alloc",
  institutionId: string,
  ...parts: string[]
): Promise<void> {
  if (typeof tx.$executeRaw !== "function") return;
  const key = [institutionId, ...parts.map((p) => p.trim().toLowerCase())].join(":");
  // Transaction-scoped advisory lock serializes concurrent allocations for the same
  // room/vehicle within an institution and releases automatically on commit/rollback.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${namespace}), hashtext(${key}))`;
}

export async function createHostelAllocation(
  institutionId: string,
  data: {
    studentId: string;
    hostelName: string;
    roomNumber: string;
    bedNumber: string;
    wardenName: string;
    wardenContact: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();

  if (caps.hostelAllocationExtended) {
    // New schema: requires bedId, not hostelName/roomNumber/bedNumber
    throw new Error(
      "Hostel allocation requires the new schema (bedId). " +
      "Please use createHostelAllocationV2 with a bedId, or apply the hostel migration."
    );
  }

  // Legacy schema: hostelName, roomNumber, bedNumber, wardenName, wardenContact
  if (!data.studentId || !data.hostelName || !data.roomNumber || !data.bedNumber) {
    throw new Error("Student ID, hostel name, room number, and bed number are required.");
  }

  const catalog = await getHostelCatalog(institutionId);
  const configuredRoom = catalog.find(
    (r: any) => r.hostelName === data.hostelName && r.roomNumber === data.roomNumber
  );

  try {
    const allocation = await db.$transaction(
      async (tx) => {
        await acquireAllocationLock(tx, "hostel_alloc", institutionId, data.hostelName, data.roomNumber);

        const existingStudent = await tx.$queryRaw<any[]>`
          SELECT id FROM "hostel_allocations"
          WHERE "institutionId" = ${institutionId} AND "studentId" = ${data.studentId}
          LIMIT 1
        `;
        if (existingStudent && existingStudent.length > 0) {
          throw new Error("Student already has an active hostel allocation. Transfer or vacate first.");
        }

        if (configuredRoom && configuredRoom.capacity > 0) {
          const roomCountResult = await tx.$queryRaw<any[]>`
            SELECT COUNT(*) as count FROM "hostel_allocations"
            WHERE "institutionId" = ${institutionId}
              AND "hostelName" = ${data.hostelName}
              AND "roomNumber" = ${data.roomNumber}
          `;
          const roomCount = Number(roomCountResult[0]?.count || 0);
          if (roomCount >= configuredRoom.capacity) {
            throw new Error(
              `Room ${data.roomNumber} in ${data.hostelName} is at full capacity (${configuredRoom.capacity} beds).`
            );
          }
        }

        const existing = await tx.$queryRaw<any[]>`
          SELECT id FROM "hostel_allocations"
          WHERE "institutionId" = ${institutionId}
            AND "hostelName" = ${data.hostelName}
            AND "roomNumber" = ${data.roomNumber}
            AND "bedNumber" = ${data.bedNumber}
          LIMIT 1
        `;
        if (existing && existing.length > 0) {
          throw new Error(
            `Bed ${data.bedNumber} in ${data.hostelName} Room ${data.roomNumber} is already occupied.`
          );
        }

        // Create the allocation
        await tx.$executeRaw`
          INSERT INTO "hostel_allocations" ("id", "institutionId", "studentId", "hostelName", "roomNumber", "bedNumber", "wardenName", "wardenContact", "allocatedDate")
          VALUES (${crypto.randomUUID()}, ${institutionId}, ${data.studentId}, ${data.hostelName}, ${data.roomNumber}, ${data.bedNumber}, ${data.wardenName}, ${data.wardenContact}, NOW())
        `;

        // Fetch the created allocation
        const created = await tx.$queryRaw<any[]>`
          SELECT id, "institutionId", "studentId", "hostelName", "roomNumber", "bedNumber", "wardenName", "wardenContact", "allocatedDate"
          FROM "hostel_allocations"
          WHERE "institutionId" = ${institutionId} AND "studentId" = ${data.studentId}
          ORDER BY "allocatedDate" DESC
          LIMIT 1
        `;

        const alloc = created[0];

        // Get student info
        const studentResult = await tx.$queryRaw<any[]>`
          SELECT id, "fullName", "rollNumber", "admissionNumber", "currentSemester", "currentSection"
          FROM "students"
          WHERE id = ${data.studentId}
          LIMIT 1
        `;
        const student = studentResult[0];

        return {
          ...alloc,
          student: student ? {
            id: student.id,
            fullName: student.fullName,
            rollNumber: student.rollNumber,
            admissionNumber: student.admissionNumber,
            currentSemester: student.currentSemester,
            currentSection: student.currentSection,
          } : undefined,
        };
      },
      { maxWait: 10000, timeout: 15000 }
    );

    const wardenDetails = data.wardenName
      ? ` Warden: ${data.wardenName}${data.wardenContact ? ` (${data.wardenContact})` : ""}.`
      : "";
    try {
      await notifyStudentAndParents({
        institutionId,
        studentIds: [data.studentId],
        title: "Hostel Room Allocated",
        message: `You have been allocated ${data.hostelName}, Room ${data.roomNumber}, Bed ${data.bedNumber}.${wardenDetails}`,
        category: "SYSTEM",
      });
    } catch {}

    return allocation;
  } catch (err: any) {
    if (err?.code === "P2002") {
      throw new Error("Student already has an active hostel allocation. Transfer or vacate first.");
    }
    throw err;
  }
}

export async function deleteHostelAllocation(institutionId: string, id: string) {
  const caps = await detectHostelSchemaCapabilities();

  if (caps.hostelAllocationExtended) {
    // New schema: use the Prisma model
    const target = await db.hostelAllocation.findFirst({
      where: { id, institutionId },
      select: { id: true, studentId: true, bedId: true, roomId: true, status: true },
    });
    if (!target) {
      throw new Error("Hostel allocation not found or access denied.");
    }
    const result = await db.hostelAllocation.deleteMany({
      where: { id, institutionId },
    });
    if (result.count === 0) {
      throw new Error("Hostel allocation not found or access denied.");
    }
    try {
      await notifyStudentAndParents({
        institutionId,
        studentIds: [target.studentId],
        title: "Hostel Allocation Removed",
        message: `Your hostel allocation has been removed (Bed: ${target.bedId}).`,
        category: "GENERAL",
      });
    } catch {}
    return { success: true };
  }

  // Legacy schema
  const target = await db.$queryRaw<any[]>`
    SELECT id, "institutionId", "studentId", "hostelName", "roomNumber", "bedNumber", "wardenName", "wardenContact", "allocatedDate"
    FROM "hostel_allocations"
    WHERE id = ${id} AND "institutionId" = ${institutionId}
    LIMIT 1
  `;
  if (!target || target.length === 0) {
    throw new Error("Hostel allocation not found or access denied.");
  }
  const allocation = target[0];

  const result = await db.$executeRaw`DELETE FROM "hostel_allocations" WHERE id = ${id} AND "institutionId" = ${institutionId}`;
  if (result === 0) {
    throw new Error("Hostel allocation not found or access denied.");
  }
  try {
    await notifyStudentAndParents({
      institutionId,
      studentIds: [allocation.studentId],
      title: "Hostel Allocation Removed",
      message: `Your hostel allocation has been removed: ${allocation.hostelName}, Room ${allocation.roomNumber}, Bed ${allocation.bedNumber}.`,
      category: "GENERAL",
    });
  } catch {}
  return { success: true };
}

export async function vacateHostelBed(institutionId: string, id: string, adminUserId?: string) {
  const caps = await detectHostelSchemaCapabilities();

  if (caps.hostelAllocationExtended) {
    // New schema: use vacateHostelBedV2
    return vacateHostelBedV2(institutionId, id, adminUserId);
  }

  // Legacy schema: hostelName, roomNumber, bedNumber, wardenName, wardenContact
  const target = await db.$queryRaw<any[]>`
    SELECT id, "institutionId", "studentId", "hostelName", "roomNumber", "bedNumber", "wardenName", "wardenContact", "allocatedDate"
    FROM "hostel_allocations"
    WHERE id = ${id} AND "institutionId" = ${institutionId}
    LIMIT 1
  `;

  if (!target || target.length === 0) {
    throw new Error("Hostel allocation not found or access denied.");
  }

  const allocation = target[0];

  // Delete the allocation
  await db.$executeRaw`DELETE FROM "hostel_allocations" WHERE id = ${id} AND "institutionId" = ${institutionId}`;

  try {
    await db.$executeRaw`
      INSERT INTO audit_logs ("id", "institutionId", "actorUserId", "action", "entityType", "entityId", "newValuesJson", "createdAt")
      VALUES (
        ${crypto.randomUUID()},
        ${institutionId},
        ${adminUserId || null},
        'HOSTEL_BED_VACATED',
        'HOSTEL',
        ${id},
        ${JSON.stringify({ hostelName: allocation.hostelName, roomNumber: allocation.roomNumber, bedNumber: allocation.bedNumber })},
        NOW()
      )
    `;
  } catch {}
  try {
    await notifyStudentAndParents({
      institutionId,
      studentIds: [allocation.studentId],
      title: "Hostel Bed Vacated",
      message: `Your hostel bed has been vacated: ${allocation.hostelName}, Room ${allocation.roomNumber}, Bed ${allocation.bedNumber}.`,
      category: "GENERAL",
    });
  } catch {}
  return { success: true, message: `Bed ${allocation.bedNumber} in ${allocation.hostelName} Room ${allocation.roomNumber} vacated.` };
}

// ----------------------------------------------------------------------------
// 20. TRANSPORT
// ----------------------------------------------------------------------------

export async function getTransportAllocations(institutionId: string, divisionId?: string) {
  try {
    const caps = await detectTransportSchemaCapabilities();
    const list = await db.transportAllocation.findMany({
      where: {
        institutionId,
        ...(divisionId ? { student: { currentDivisionId: divisionId } } : {}),
      },
      select: buildTransportAllocationSelect(caps, ALLOCATION_STUDENT_SELECT),
      orderBy: { routeNumber: "asc" },
    });
    return list || [];
  } catch (err: any) {
    console.error("Transport allocations database query error:", err.message);
    throw new Error(`Failed to load transport allocations from database: ${err.message}`);
  }
}

export async function createTransportAllocation(
  institutionId: string,
  data: {
    studentId: string;
    routeName: string;
    routeNumber: string;
    vehicleNumber: string;
    driverName: string;
    driverContact: string;
    pickupPoint: string;
    pickupTime: string;
    dropTime: string;
    vehicleCapacity?: number;
  }
) {
  if (!data.studentId || !data.routeNumber || !data.routeName || !data.vehicleNumber || !data.driverName?.trim()) {
    throw new Error("Student ID, route number, route name, vehicle number, and driver name are required.");
  }

  const isSchool = await isSchoolInstitutionId(institutionId);
  // Validate against configured transport catalog if present
  const catalog = await getTransportCatalog(institutionId);
  const catalogMatch = catalog.find(
    (c: any) =>
      c.routeNumber === data.routeNumber &&
      c.vehicleNumber?.toUpperCase() === data.vehicleNumber.trim().toUpperCase()
  );
  if (catalogMatch && catalogMatch.status && catalogMatch.status !== "ACTIVE") {
    throw new Error(`Vehicle '${data.vehicleNumber}' on Route '${data.routeNumber}' is currently ${catalogMatch.status} and cannot accept allocations.`);
  }

  const capacity = catalogMatch?.capacity || data.vehicleCapacity || 40;
  const matchedStop =
    isSchool && Array.isArray(catalogMatch?.stopDetails)
      ? catalogMatch.stopDetails.find(
          (s: any) => s.stopName?.toLowerCase() === data.pickupPoint?.trim().toLowerCase()
        )
      : null;

  try {
    const allocation = await db.$transaction(
      async (tx) => {
        await acquireAllocationLock(tx, "transport_alloc", institutionId, data.routeNumber, data.vehicleNumber);

        await assertTransportStudentBelongsToInstitution(tx, data.studentId, institutionId);

        // 1. Check vehicle capacity
        const currentAllocCount = await tx.transportAllocation.count({
          where: { institutionId, routeNumber: data.routeNumber, vehicleNumber: data.vehicleNumber },
        });
        if (currentAllocCount >= capacity) {
          throw new Error(
            `Vehicle '${data.vehicleNumber}' on Route '${data.routeNumber}' has reached maximum passenger seating capacity (${capacity} seats).`
          );
        }

        // 2. Prevent duplicate allocation for the same student
        const existingStudentAlloc = await tx.transportAllocation.findFirst({
          where: { institutionId, studentId: data.studentId },
          select: { id: true, routeNumber: true },
        });
        if (existingStudentAlloc) {
          throw new Error(
            `Student already has an active allocation on Route '${existingStudentAlloc.routeNumber}'. Revoke existing allocation first.`
          );
        }

        const caps = await detectTransportSchemaCapabilities(tx);
        if (!caps.transportAllocationReferences || !caps.transportAllocationExtended) {
          throw new TransportMigrationPendingError(
            "Normalized transport allocation references require pending database migrations to be deployed.",
          );
        }
        const createData = {
          institutionId,
          studentId: data.studentId,
          routeId: isSchool ? catalogMatch?.routeId || null : null,
          vehicleId: isSchool ? catalogMatch?.vehicleId || null : null,
          stopId: isSchool ? matchedStop?.id || null : null,
          routeName: data.routeName,
          routeNumber: data.routeNumber,
          vehicleNumber: data.vehicleNumber,
          driverName: data.driverName,
          driverContact: data.driverContact,
          pickupPoint: data.pickupPoint,
          pickupTime: data.pickupTime,
          dropTime: data.dropTime,
        };
        if (caps.transportAllocationExtended) {
          return await tx.transportAllocation.create({
            data: createData,
            include: { student: { select: ALLOCATION_STUDENT_SELECT } },
          });
        }
        return await tx.transportAllocation.create({
          data: createData,
          select: {
            ...LEGACY_TRANSPORT_ALLOCATION_SELECT,
            student: { select: ALLOCATION_STUDENT_SELECT },
          },
        });
      },
      { maxWait: 10000, timeout: 15000 }
    );

    await notifyTransportAssignment({
      institutionId,
      studentIds: [data.studentId],
      routeName: data.routeName,
      vehicleNumber: data.vehicleNumber,
      pickupPoint: data.pickupPoint,
      pickupTime: data.pickupTime,
    });

    return allocation;
  } catch (err: any) {
    if (err?.code === "P2002") {
      throw new Error("Student already has an active transport allocation. Revoke existing allocation first.");
    }
    throw err;
  }
}

export async function deleteTransportAllocation(institutionId: string, id: string) {
  const result = await db.transportAllocation.deleteMany({
    where: { id, institutionId },
  });
  if (result.count === 0) {
    throw new Error("Transport allocation not found or access denied.");
  }
  return { success: true };
}

// ----------------------------------------------------------------------------
// 20B. DEPARTMENTAL WORKFLOWS (FEES STRUCTURES/REFUNDS, HOSTEL OPS, TRANSPORT OPS)
// ----------------------------------------------------------------------------

export async function getFeeStructures(institutionId: string) {
  const key = `fee_structures:${institutionId}`;
  const setting = await db.platformSetting.findUnique({ where: { key } }).catch(() => null);
  return Array.isArray(setting?.value) ? (setting?.value as any[]) : [];
}

export async function saveFeeStructure(
  institutionId: string,
  data: {
    id?: string;
    name: string;
    courseId?: string;
    academicYearId?: string;
    semester?: number;
    amount: number;
    items?: { description: string; amount: number }[];
    instalments?: FeeInstalmentScheduleItem[];
    lateFeeGraceDays?: number;
    lateFeePerDay?: number;
    lateFeeMaxAmount?: number;
    includeTransportFee?: boolean;
    transportFeeAmount?: number;
    includeHostelFee?: boolean;
    hostelFeeAmount?: number;
    actorUserId?: string;
  }
) {
  if (!data.name?.trim() || !data.amount || data.amount <= 0) {
    throw new Error("Fee structure name and positive amount are required.");
  }
  const isSchool = await isSchoolInstitutionId(institutionId);
  const key = `fee_structures:${institutionId}`;
  const existing = await getFeeStructures(institutionId);
  const item = {
    id: data.id || crypto.randomUUID(),
    name: data.name.trim(),
    courseId: data.courseId || null,
    academicYearId: data.academicYearId || null,
    semester: data.semester ?? null,
    amount: Number(data.amount),
    items: data.items && data.items.length > 0 ? data.items : [{ description: data.name.trim(), amount: Number(data.amount) }],
    ...(isSchool
      ? {
          instalments: Array.isArray(data.instalments) ? data.instalments : [],
          lateFeeGraceDays: data.lateFeeGraceDays ?? 7,
          lateFeePerDay: data.lateFeePerDay ?? 0,
          lateFeeMaxAmount: data.lateFeeMaxAmount ?? null,
          includeTransportFee: Boolean(data.includeTransportFee),
          transportFeeAmount: Number(data.transportFeeAmount || 0),
          includeHostelFee: Boolean(data.includeHostelFee),
          hostelFeeAmount: Number(data.hostelFeeAmount || 0),
        }
      : {}),
    updatedAt: new Date().toISOString(),
  };
  const next = data.id ? existing.map((s: any) => (s.id === data.id ? item : s)) : [item, ...existing];
  await db.platformSetting.upsert({
    where: { key },
    create: { key, value: next, description: `Fee structures for ${institutionId}` },
    update: { value: next },
  });
  await recordAuditLog(db, {
    institutionId,
    userId: data.actorUserId || "admin",
    action: "FEE_STRUCTURE_SAVED",
    entityType: "FEE_STRUCTURE",
    entityId: item.id,
    newValuesJson: JSON.stringify(item),
  });
  return item;
}

export async function getFeeRefunds(institutionId: string) {
  const key = `fee_refunds:${institutionId}`;
  const setting = await db.platformSetting.findUnique({ where: { key } }).catch(() => null);
  return Array.isArray(setting?.value) ? (setting?.value as any[]) : [];
}

export async function processFeeRefund(
  institutionId: string,
  data: {
    paymentId: string;
    amount: number;
    reason: string;
    refundMode?: string;
    actorUserId?: string;
  }
) {
  if (!data.paymentId) throw new Error("Payment ID is required for refund.");
  if (!data.amount || data.amount <= 0) throw new Error("Refund amount must be greater than zero.");
  if (!data.reason?.trim()) throw new Error("Refund reason is required.");

  return await db.$transaction(async (tx) => {
    await acquireInstitutionAdvisoryLock(tx, institutionId, "fee_refund");
    const payment = await tx.feePayment.findFirst({
      where: { id: data.paymentId, institutionId },
      // Explicit legacy-safe select (include would request Stage-1 columns).
      select: {
        ...LEGACY_FEE_PAYMENT_SELECT,
        student: { select: { id: true, fullName: true } },
      },
    });
    if (!payment) {
      throw new Error("Fee payment not found or does not belong to this institution.");
    }
    if (payment.status !== "SUCCESS") {
      throw new Error("Only successful payments can be refunded.");
    }
    if (data.amount > payment.amount) {
      throw new Error(`Refund amount (₹${data.amount}) exceeds original payment (₹${payment.amount}).`);
    }

    await lockFeeInvoiceForUpdate(tx, payment.invoiceId, institutionId);
    const lockedInvoice = await tx.feeInvoice.findFirst({
      where: { id: payment.invoiceId, institutionId },
      select: {
        id: true,
        institutionId: true,
        studentId: true,
        invoiceNumber: true,
        title: true,
        totalAmount: true,
        paidAmount: true,
        outstandingAmount: true,
        status: true,
      },
    });
    if (!lockedInvoice) {
      throw new Error("Fee invoice not found or does not belong to this institution.");
    }

    const key = `fee_refunds:${institutionId}`;
    const setting = await tx.platformSetting.findUnique({ where: { key } }).catch(() => null);
    const existingRefunds: any[] = Array.isArray(setting?.value) ? (setting?.value as any[]) : [];
    const alreadyRefunded = existingRefunds
      .filter((r: any) => r.paymentId === payment.id)
      .reduce((sum: number, r: any) => sum + Number(r.amount || 0), 0);

    const totalRefundedAfter = alreadyRefunded + Number(data.amount);
    if (totalRefundedAfter > Number(payment.amount) + 0.001) {
      throw new Error(
        `Total refunded (₹${totalRefundedAfter}) exceeds payment amount (₹${payment.amount}).`
      );
    }

    const invoice = lockedInvoice;
    const newPaid = Math.max(0, invoice.paidAmount - data.amount);
    const newOutstanding = Math.min(invoice.totalAmount, invoice.outstandingAmount + data.amount);
    const newStatus = newOutstanding === 0 ? "PAID" : newPaid > 0 ? "PARTIAL" : "UNPAID";

    await tx.feeInvoice.update({
      where: { id: invoice.id },
      data: {
        paidAmount: newPaid,
        outstandingAmount: newOutstanding,
        status: newStatus,
      },
      select: { id: true },
    });

    const grossPaymentAmount = Number(payment.amount);
    const refundRecord = {
      id: crypto.randomUUID(),
      paymentId: payment.id,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      studentId: payment.studentId,
      studentName: payment.student?.fullName || "Student",
      amount: Number(data.amount),
      reason: data.reason.trim(),
      refundMode: data.refundMode || payment.paymentMethod,
      processedBy: data.actorUserId || "ACCOUNTANT",
      createdAt: new Date().toISOString(),
      // Reconciliation metadata: lets the ledger and dashboards reconcile
      // partial vs full refunds without mutating the original payment row.
      grossPaymentAmount,
      totalRefundedAfter,
      netPaymentAmount: Math.max(0, grossPaymentAmount - totalRefundedAfter),
      refundStatus: totalRefundedAfter + 0.001 >= grossPaymentAmount ? "FULL" : "PARTIAL",
    };

    const nextRefunds = [refundRecord, ...existingRefunds];
    await tx.platformSetting.upsert({
      where: { key },
      create: { key, value: nextRefunds, description: `Fee refunds for ${institutionId}` },
      update: { value: nextRefunds },
    });

    await recordAuditLog(tx, {
      institutionId,
      userId: data.actorUserId || "admin",
      action: "FEE_REFUND_PROCESSED",
      entityType: "FEE_PAYMENT",
      entityId: payment.id,
      newValuesJson: JSON.stringify(refundRecord),
    });

    return refundRecord;
  }).then(async (refundRecord) => {
    await notifyStudentAndParents({
      institutionId,
      studentIds: [refundRecord.studentId],
      title: `Fee Refund Processed: ${refundRecord.invoiceNumber}`,
      message: `A fee refund of â‚¹${Number(refundRecord.amount).toLocaleString("en-IN")} for invoice ${refundRecord.invoiceNumber} has been processed (${refundRecord.reason}).`,
      category: "FEE",
    });
    return refundRecord;
  });
}

export async function getHostelCatalog(institutionId: string) {
  const key = `hostel_catalog:${institutionId}`;
  const setting = await db.platformSetting.findUnique({ where: { key } }).catch(() => null);
  return Array.isArray(setting?.value) ? (setting?.value as any[]) : [];
}

export async function saveHostelCatalogRoom(
  institutionId: string,
  data: {
    id?: string;
    hostelName: string;
    roomNumber: string;
    capacity: number;
    wardenName?: string;
    wardenContact?: string;
    actorUserId?: string;
  }
) {
  if (!data.hostelName?.trim() || !data.roomNumber?.trim() || !data.capacity || data.capacity <= 0) {
    throw new Error("Hostel name, room number, and positive bed capacity are required.");
  }
  const key = `hostel_catalog:${institutionId}`;
  const existing = await getHostelCatalog(institutionId);
  const item = {
    id: data.id || crypto.randomUUID(),
    hostelName: data.hostelName.trim(),
    roomNumber: data.roomNumber.trim(),
    capacity: Number(data.capacity),
    wardenName: data.wardenName?.trim() || "Hostel Warden",
    wardenContact: data.wardenContact?.trim() || "",
    updatedAt: new Date().toISOString(),
  };
  const next = data.id ? existing.map((r: any) => (r.id === data.id ? item : r)) : [item, ...existing];
  await db.platformSetting.upsert({
    where: { key },
    create: { key, value: next, description: `Hostel room catalog for ${institutionId}` },
    update: { value: next },
  });
  await recordAuditLog(db, {
    institutionId,
    userId: data.actorUserId || "admin",
    action: "HOSTEL_ROOM_SAVED",
    entityType: "HOSTEL",
    entityId: item.id,
    newValuesJson: JSON.stringify(item),
  });
  return item;
}

class SourceRoomChangedError extends Error {
  constructor() {
    super("Hostel allocation source room changed before locks were acquired.");
  }
}

const MAX_TRANSFER_LOCK_ATTEMPTS = 3;

function normalizeRoomLockKey(hostelName: string, roomNumber: string): string {
  return `${hostelName.trim().toLowerCase()}:${roomNumber.trim().toLowerCase()}`;
}

export async function transferHostelAllocation(
  institutionId: string,
  allocationId: string,
  data: {
    hostelName: string;
    roomNumber: string;
    bedNumber: string;
    wardenName?: string;
    wardenContact?: string;
    actorUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();

  if (caps.hostelAllocationExtended) {
    // New schema: use transferHostelAllocationV2
    // Need to convert hostelName/roomNumber/bedNumber to bedId
    // For now, throw an error since the new schema requires bedId
    throw new Error(
      "Hostel bed transfer requires the new schema (bedId). " +
      "Please use the new bed-based allocation system or apply the hostel migration."
    );
  }

  // Legacy schema: hostelName, roomNumber, bedNumber, wardenName, wardenContact
  if (!data.hostelName || !data.roomNumber || !data.bedNumber) {
    throw new Error("Target hostel, room, and bed number are required for transfer.");
  }

  const catalog = await getHostelCatalog(institutionId);
  const configuredRoom = catalog.find(
    (r: any) => r.hostelName === data.hostelName && r.roomNumber === data.roomNumber
  );

  for (let attempt = 1; attempt <= MAX_TRANSFER_LOCK_ATTEMPTS; attempt++) {
    try {
      const updated = await db.$transaction(
        async (tx) => {
          const initial = await tx.$queryRaw<any[]>`
            SELECT id, "institutionId", "studentId", "hostelName", "roomNumber", "bedNumber", "wardenName", "wardenContact", "allocatedDate"
            FROM "hostel_allocations"
            WHERE id = ${allocationId} AND "institutionId" = ${institutionId}
            LIMIT 1
          `;
          if (!initial || initial.length === 0) {
            throw new Error("Hostel allocation not found or access denied.");
          }
          const initialAlloc = initial[0];

          const expectedSourceKey = normalizeRoomLockKey(initialAlloc.hostelName, initialAlloc.roomNumber);

          // Acquire source and destination room locks in deterministic sorted order to prevent deadlocks
          const roomEntries = [
            {
              lockKey: expectedSourceKey,
              hostelName: initialAlloc.hostelName,
              roomNumber: initialAlloc.roomNumber,
            },
            {
              lockKey: normalizeRoomLockKey(data.hostelName, data.roomNumber),
              hostelName: data.hostelName,
              roomNumber: data.roomNumber,
            },
          ];
          const uniqueRooms = Array.from(
            new Map(roomEntries.map((r) => [r.lockKey, r])).values()
          ).sort((a, b) => a.lockKey.localeCompare(b.lockKey));

          for (const room of uniqueRooms) {
            await acquireAllocationLock(tx, "hostel_alloc", institutionId, room.hostelName, room.roomNumber);
          }

          // Re-fetch allocation after acquiring locks; if its source room changed concurrently,
          // abort this transaction cleanly so locks are released and retry with the new source room.
          const current = await tx.$queryRaw<any[]>`
            SELECT id, "institutionId", "studentId", "hostelName", "roomNumber", "bedNumber", "wardenName", "wardenContact", "allocatedDate"
            FROM "hostel_allocations"
            WHERE id = ${allocationId} AND "institutionId" = ${institutionId}
            LIMIT 1
          `;
          if (!current || current.length === 0) {
            throw new Error("Hostel allocation not found or access denied.");
          }
          const currentAlloc = current[0];

          const actualSourceKey = normalizeRoomLockKey(currentAlloc.hostelName, currentAlloc.roomNumber);
          if (actualSourceKey !== expectedSourceKey) {
            throw new SourceRoomChangedError();
          }

          if (configuredRoom && configuredRoom.capacity > 0) {
            const destCountResult = await tx.$queryRaw<any[]>`
              SELECT COUNT(*) as count FROM "hostel_allocations"
              WHERE "institutionId" = ${institutionId}
                AND "hostelName" = ${data.hostelName}
                AND "roomNumber" = ${data.roomNumber}
                AND id != ${allocationId}
            `;
            const destCount = Number(destCountResult[0]?.count || 0);
            if (destCount >= configuredRoom.capacity) {
              throw new Error(
                `Room ${data.roomNumber} in ${data.hostelName} is at full capacity (${configuredRoom.capacity} beds).`
              );
            }
          }

          const occupied = await tx.$queryRaw<any[]>`
            SELECT id FROM "hostel_allocations"
            WHERE "institutionId" = ${institutionId}
              AND "hostelName" = ${data.hostelName}
              AND "roomNumber" = ${data.roomNumber}
              AND "bedNumber" = ${data.bedNumber}
              AND id != ${allocationId}
            LIMIT 1
          `;
          if (occupied && occupied.length > 0) {
            throw new Error(`Bed ${data.bedNumber} in ${data.hostelName} Room ${data.roomNumber} is already occupied.`);
          }

          // Update the allocation
          await tx.$executeRaw`
            UPDATE "hostel_allocations"
            SET "hostelName" = ${data.hostelName},
                "roomNumber" = ${data.roomNumber},
                "bedNumber" = ${data.bedNumber},
                "wardenName" = ${data.wardenName || null},
                "wardenContact" = ${data.wardenContact || null}
            WHERE id = ${allocationId} AND "institutionId" = ${institutionId}
          `;

          // Fetch updated allocation
          const updatedResult = await tx.$queryRaw<any[]>`
            SELECT id, "institutionId", "studentId", "hostelName", "roomNumber", "bedNumber", "wardenName", "wardenContact", "allocatedDate"
            FROM "hostel_allocations"
            WHERE id = ${allocationId} AND "institutionId" = ${institutionId}
            LIMIT 1
          `;
          const updatedAlloc = updatedResult[0];

          // Get student info
          const studentResult = await tx.$queryRaw<any[]>`
            SELECT id, "fullName", "rollNumber", "admissionNumber", "currentSemester", "currentSection"
            FROM "students"
            WHERE id = ${updatedAlloc.studentId}
            LIMIT 1
          `;
          const student = studentResult[0];

          await recordAuditLog(tx, {
            institutionId,
            userId: data.actorUserId || "admin",
            action: "HOSTEL_BED_TRANSFERRED",
            entityType: "HOSTEL",
            entityId: allocationId,
            oldValuesJson: JSON.stringify({
              hostelName: currentAlloc.hostelName,
              roomNumber: currentAlloc.roomNumber,
              bedNumber: currentAlloc.bedNumber,
            }),
            newValuesJson: JSON.stringify({
              hostelName: data.hostelName,
              roomNumber: data.roomNumber,
              bedNumber: data.bedNumber,
            }),
          });

          // Add student info to updated allocation
          updatedAlloc.student = student ? {
            id: student.id,
            fullName: student.fullName,
            rollNumber: student.rollNumber,
            admissionNumber: student.admissionNumber,
            currentSemester: student.currentSemester,
            currentSection: student.currentSection,
          } : undefined;

          return updatedAlloc;
        },
        { maxWait: 10000, timeout: 15000 }
      );

      const wardenInfo = updated.wardenName
        ? ` Warden: ${updated.wardenName}${updated.wardenContact ? ` (${updated.wardenContact})` : ""}.`
        : "";
      try {
        await notifyStudentAndParents({
          institutionId,
          studentIds: [updated.studentId],
          title: "Hostel Room Updated",
          message: `Your hostel allocation has been updated to ${data.hostelName}, Room ${data.roomNumber}, Bed ${data.bedNumber}.${wardenInfo}`,
          category: "SYSTEM",
        });
      } catch {}

      return updated;
    } catch (err) {
      if (err instanceof SourceRoomChangedError) {
        if (attempt < MAX_TRANSFER_LOCK_ATTEMPTS) {
          continue;
        }
        throw new Error("Transfer could not complete because the allocation's source room changed concurrently. Please retry.");
      }
      throw err;
    }
  }

  throw new Error("Transfer could not complete due to concurrent room updates. Please retry.");
}

// ============================================================================
// NEW: HOSTEL BLOCKS, ROOMS, BEDS
// ============================================================================

export async function getHostelBlocks(institutionId: string, wardenUserId?: string) {
  try {
    const caps = await detectHostelSchemaCapabilities();

    if (!caps.hostelInfrastructureTables) {
      console.warn("Hostel infrastructure tables not found in database. Migration required. Returning empty result.");
      return [];
    }

    const blocks = await db.hostelBlock.findMany({
      where: {
        institutionId,
        ...(wardenUserId ? { wardenUserId } : {}),
      },
      include: {
        warden: { select: { id: true, institutionId: true, fullName: true, email: true, phone: true } },
        rooms: {
          include: {
            beds: {
              include: {
                allocation: {
                  include: { student: { select: ALLOCATION_STUDENT_SELECT } },
                },
              },
            },
          },
        },
      },
      orderBy: { name: "asc" },
    });
    return blocks.map((block) => ({
      ...block,
      // The legacy FK is not composite; never expose a user from another tenant if bad data exists.
      warden: block.warden?.institutionId === institutionId
        ? {
            id: block.warden.id,
            fullName: block.warden.fullName,
            email: block.warden.email,
            phone: block.warden.phone,
          }
        : null,
      rooms: block.rooms.map((room) => ({
        ...room,
        occupiedBeds: room.beds.filter((b) => b.status === "OCCUPIED").length,
        totalBeds: room.beds.length,
        beds: room.beds.map((bed) => ({
          ...bed,
          student: bed.allocation?.student || null,
        })),
      })),
    }));
  } catch (err: any) {
    console.error("Hostel blocks database query error:", err.message);
    throw new Error(`Failed to load hostel blocks from database: ${err.message}`);
  }
}

export async function createHostelBlock(
  institutionId: string,
  data: {
    name: string;
    type: "BOYS" | "GIRLS" | "COED";
    wardenUserId?: string;
    address?: string;
    phone?: string;
    actorUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelInfrastructureTables) {
    throw new Error(
      "Hostel infrastructure tables not found. The hostel migration (bedId, hostel_blocks, hostel_rooms, hostel_beds) has not been applied to this database. " +
      "Please apply the migration before using this feature."
    );
  }

  if (!data.name?.trim() || !data.type) {
    throw new Error("Block name and type are required.");
  }
  const block = await db.hostelBlock.create({
    data: {
      institutionId,
      name: data.name.trim(),
      type: data.type,
      wardenUserId: data.wardenUserId || null,
      address: data.address?.trim() || null,
      phone: data.phone?.trim() || null,
    },
  });
  await recordAuditLog(db, {
    institutionId,
    userId: data.actorUserId || "admin",
    action: "HOSTEL_BLOCK_CREATED",
    entityType: "HOSTEL_BLOCK",
    entityId: block.id,
    newValuesJson: JSON.stringify(block),
  });
  return block;
}

export async function updateHostelBlock(
  institutionId: string,
  blockId: string,
  data: {
    name?: string;
    type?: "BOYS" | "GIRLS" | "COED";
    wardenUserId?: string | null;
    address?: string | null;
    phone?: string | null;
    actorUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelInfrastructureTables) {
    throw new Error(
      "Hostel infrastructure tables not found. The hostel migration has not been applied to this database."
    );
  }

  const block = await db.hostelBlock.update({
    where: { id: blockId, institutionId },
    data: {
      name: data.name?.trim(),
      type: data.type,
      wardenUserId: data.wardenUserId,
      address: data.address?.trim() || null,
      phone: data.phone?.trim() || null,
    },
  });
  await recordAuditLog(db, {
    institutionId,
    userId: data.actorUserId || "admin",
    action: "HOSTEL_BLOCK_UPDATED",
    entityType: "HOSTEL_BLOCK",
    entityId: block.id,
    newValuesJson: JSON.stringify(data),
  });
  return block;
}

export async function deleteHostelBlock(institutionId: string, blockId: string, actorUserId?: string) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelInfrastructureTables) {
    throw new Error(
      "Hostel infrastructure tables not found. The hostel migration has not been applied to this database."
    );
  }

  const block = await db.hostelBlock.findFirst({ where: { id: blockId, institutionId } });
  if (!block) {
    throw new Error("Hostel block not found or access denied.");
  }
  // Check if block has rooms with active allocations
  const roomsWithAllocations = await db.hostelRoom.count({
    where: {
      blockId,
      beds: { some: { status: "OCCUPIED" } },
    },
  });
  if (roomsWithAllocations > 0) {
    throw new Error("Cannot delete block with occupied beds. Vacate all beds first.");
  }
  await db.hostelBlock.delete({ where: { id: blockId, institutionId } });
  await recordAuditLog(db, {
    institutionId,
    userId: actorUserId || "admin",
    action: "HOSTEL_BLOCK_DELETED",
    entityType: "HOSTEL_BLOCK",
    entityId: blockId,
    newValuesJson: JSON.stringify({ name: block.name }),
  });
  return { success: true };
}

export async function createHostelRoom(
  institutionId: string,
  data: {
    blockId: string;
    roomNumber: string;
    capacity: number;
    floor?: number;
    notes?: string;
    actorUserId?: string;
    wardenUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelInfrastructureTables) {
    throw new Error(
      "Hostel infrastructure tables not found. The hostel migration has not been applied to this database."
    );
  }

  if (!data.blockId || !data.roomNumber?.trim() || !data.capacity || data.capacity <= 0) {
    throw new Error("Block ID, room number, and positive capacity are required.");
  }
  // Verify block belongs to institution
  const block = await db.hostelBlock.findFirst({ where: { id: data.blockId, institutionId } });
  if (!block) {
    throw new Error("Hostel block not found in this institution.");
  }
  if (data.wardenUserId && block.wardenUserId !== data.wardenUserId) {
    throw createWardenScopeForbiddenError("Forbidden: You can only add rooms to your assigned hostel blocks.");
  }
  // Check duplicate room number in block
  const existing = await db.hostelRoom.findFirst({
    where: { blockId: data.blockId, roomNumber: data.roomNumber.trim() },
  });
  if (existing) {
    throw new Error(`Room ${data.roomNumber} already exists in this block.`);
  }
  const room = await db.$transaction(async (tx) => {
    const createdRoom = await tx.hostelRoom.create({
      data: {
        institutionId,
        blockId: data.blockId,
        roomNumber: data.roomNumber.trim(),
        capacity: data.capacity,
        floor: data.floor || null,
        notes: data.notes?.trim() || null,
      },
    });
    // Create beds for the room
    const beds = Array.from({ length: data.capacity }, (_, i) => ({
      institutionId,
      roomId: createdRoom.id,
      bedNumber: `Bed ${i + 1}`,
      status: "VACANT" as const,
    }));
    await tx.hostelBed.createMany({ data: beds });
    return createdRoom;
  });
  await recordAuditLog(db, {
    institutionId,
    userId: data.actorUserId || "admin",
    action: "HOSTEL_ROOM_CREATED",
    entityType: "HOSTEL_ROOM",
    entityId: room.id,
    newValuesJson: JSON.stringify({ ...data, blockId: data.blockId }),
  });
  return room;
}

export async function updateHostelRoom(
  institutionId: string,
  roomId: string,
  data: {
    roomNumber?: string;
    capacity?: number;
    floor?: number | null;
    notes?: string | null;
    actorUserId?: string;
    wardenUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelInfrastructureTables) {
    throw new Error(
      "Hostel infrastructure tables not found. The hostel migration has not been applied to this database."
    );
  }

  const room = await db.hostelRoom.findFirst({
    where: { id: roomId, institutionId },
    include: data.wardenUserId ? { block: { select: { wardenUserId: true } } } : undefined,
  }) as any;
  if (!room) {
    throw new Error("Hostel room not found or access denied.");
  }
  if (data.wardenUserId && room.block?.wardenUserId !== data.wardenUserId) {
    throw createWardenScopeForbiddenError("Forbidden: You can only update rooms in your assigned hostel blocks.");
  }
  if (data.roomNumber && data.roomNumber !== room.roomNumber) {
    const existing = await db.hostelRoom.findFirst({
      where: { blockId: room.blockId, roomNumber: data.roomNumber.trim() },
    });
    if (existing) {
      throw new Error(`Room ${data.roomNumber} already exists in this block.`);
    }
  }
  // Handle capacity changes
  if (data.capacity && data.capacity !== room.capacity) {
    if (data.capacity < room.capacity) {
      // Reducing capacity - check if beds to be removed are occupied
      const occupiedCount = await db.hostelBed.count({
        where: { roomId, status: "OCCUPIED" },
      });
      if (occupiedCount > data.capacity) {
        throw new Error(`Cannot reduce capacity below occupied beds (${occupiedCount}).`);
      }
      // Delete excess vacant beds (highest bed numbers first)
      const bedsToRemove = await db.hostelBed.findMany({
        where: { roomId, status: "VACANT" },
        orderBy: { bedNumber: "desc" },
        take: room.capacity - data.capacity,
      });
      await db.hostelBed.deleteMany({
        where: { id: { in: bedsToRemove.map((b) => b.id) } },
      });
    } else {
      // Increasing capacity - add new beds
      const newBeds = Array.from({ length: data.capacity - room.capacity }, (_, i) => ({
        institutionId,
        roomId,
        bedNumber: `Bed ${room.capacity + i + 1}`,
        status: "VACANT" as const,
      }));
      await db.hostelBed.createMany({ data: newBeds });
    }
  }
  const updated = await db.hostelRoom.update({
    where: { id: roomId },
    data: {
      roomNumber: data.roomNumber?.trim(),
      capacity: data.capacity,
      floor: data.floor,
      notes: data.notes?.trim() || null,
    },
  });
  await recordAuditLog(db, {
    institutionId,
    userId: data.actorUserId || "admin",
    action: "HOSTEL_ROOM_UPDATED",
    entityType: "HOSTEL_ROOM",
    entityId: roomId,
    newValuesJson: JSON.stringify(data),
  });
  return updated;
}

export async function deleteHostelRoom(
  institutionId: string,
  roomId: string,
  actorUserId?: string,
  wardenUserId?: string,
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelInfrastructureTables) {
    throw new Error(
      "Hostel infrastructure tables not found. The hostel migration has not been applied to this database."
    );
  }

  const room = await db.hostelRoom.findFirst({
    where: { id: roomId, institutionId },
    include: wardenUserId ? { block: { select: { wardenUserId: true } } } : undefined,
  }) as any;
  if (!room) {
    throw new Error("Hostel room not found or access denied.");
  }
  if (wardenUserId && room.block?.wardenUserId !== wardenUserId) {
    throw createWardenScopeForbiddenError("Forbidden: You can only delete rooms in your assigned hostel blocks.");
  }
  const occupiedCount = await db.hostelBed.count({
    where: { roomId, status: "OCCUPIED" },
  });
  if (occupiedCount > 0) {
    throw new Error("Cannot delete room with occupied beds. Vacate all beds first.");
  }
  await db.hostelRoom.delete({ where: { id: roomId, institutionId } });
  await recordAuditLog(db, {
    institutionId,
    userId: actorUserId || "admin",
    action: "HOSTEL_ROOM_DELETED",
    entityType: "HOSTEL_ROOM",
    entityId: roomId,
    newValuesJson: JSON.stringify({ roomNumber: room.roomNumber }),
  });
  return { success: true };
}

export async function getHostelBeds(
  institutionId: string,
  blockId?: string,
  roomId?: string,
  wardenUserId?: string,
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelInfrastructureTables) {
    console.warn("Hostel infrastructure tables not found. Migration required. Returning empty result.");
    return [];
  }

  const where: any = { institutionId };
  if (roomId) where.roomId = roomId;
  if (blockId || wardenUserId) {
    where.room = {
      ...(blockId ? { blockId } : {}),
      ...(wardenUserId ? { block: { wardenUserId } } : {}),
    };
  }
  const beds = await db.hostelBed.findMany({
    where,
    include: {
      room: { include: { block: true } },
      allocation: { include: { student: { select: ALLOCATION_STUDENT_SELECT } } },
    },
    orderBy: [{ room: { roomNumber: "asc" } }, { bedNumber: "asc" }],
  });
  return beds;
}

export async function updateBedStatus(
  institutionId: string,
  bedId: string,
  status: "VACANT" | "OCCUPIED" | "MAINTENANCE" | "RESERVED",
  actorUserId?: string,
  wardenUserId?: string,
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelInfrastructureTables) {
    throw new Error(
      "Hostel infrastructure tables not found. The hostel migration has not been applied to this database."
    );
  }

  if (wardenUserId) {
    const existingBed = await db.hostelBed.findFirst({
      where: { id: bedId, institutionId },
      include: { room: { include: { block: { select: { wardenUserId: true } } } } },
    });
    if (!existingBed) {
      throw new Error("Bed not found or access denied.");
    }
    if (existingBed.room?.block?.wardenUserId !== wardenUserId) {
      throw createWardenScopeForbiddenError("Forbidden: You can only update bed status in your assigned hostel blocks.");
    }
  }

  const bed = await db.hostelBed.update({
    where: { id: bedId, institutionId },
    data: { status },
  });
  await recordAuditLog(db, {
    institutionId,
    userId: actorUserId || "admin",
    action: "HOSTEL_BED_STATUS_UPDATED",
    entityType: "HOSTEL_BED",
    entityId: bedId,
    newValuesJson: JSON.stringify({ status }),
  });
  return bed;
}

// ============================================================================
// UPDATED: HOSTEL ALLOCATIONS (using bedId)
// ============================================================================

export async function createHostelAllocationV2(
  institutionId: string,
  data: {
    studentId: string;
    bedId: string;
    actorUserId?: string;
    wardenUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelAllocationExtended || !caps.hostelInfrastructureTables) {
    throw new Error(
      "Hostel bed allocation requires the new schema (bedId, hostel_blocks, hostel_rooms, hostel_beds). " +
      "The hostel migration has not been applied to this database."
    );
  }

  if (!data.studentId || !data.bedId) {
    throw new Error("Student ID and bed ID are required.");
  }
  // Verify bed exists and is vacant
  const bed = await db.hostelBed.findFirst({
    where: { id: data.bedId, institutionId },
    include: { room: { include: { block: true } } },
  });
  if (!bed) {
    throw new Error("Bed not found in this institution.");
  }
  if (data.wardenUserId && bed.room?.block?.wardenUserId !== data.wardenUserId) {
    throw createWardenScopeForbiddenError("Forbidden: You can only allocate beds in your assigned hostel blocks.");
  }
  if (bed.status !== "VACANT") {
    throw new Error(`Bed ${bed.bedNumber} in ${bed.room.block.name} Room ${bed.room.roomNumber} is not available (status: ${bed.status}).`);
  }
  // Check student doesn't already have an allocation
  const existingStudent = await db.hostelAllocation.findFirst({
    where: { institutionId, studentId: data.studentId, status: "ACTIVE" },
  });
  if (existingStudent) {
    throw new Error("Student already has an active hostel allocation. Transfer or vacate first.");
  }
  const allocation = await db.$transaction(async (tx) => {
    await acquireAllocationLock(tx, "hostel_alloc", institutionId, bed.room.block.name, bed.room.roomNumber);
    // Double-check bed status after lock
    const currentBed = await tx.hostelBed.findUnique({ where: { id: data.bedId } });
    if (!currentBed || currentBed.status !== "VACANT") {
      throw new Error("Bed is no longer available.");
    }
    // Create allocation
    const allocation = await tx.hostelAllocation.create({
      data: {
        institutionId,
        studentId: data.studentId,
        bedId: data.bedId,
        roomId: bed.roomId,
        status: "ACTIVE",
      },
      include: { student: { select: ALLOCATION_STUDENT_SELECT }, bed: { include: { room: { include: { block: true } } } } },
    }) as any;
    // Update bed status
    await tx.hostelBed.update({
      where: { id: data.bedId },
      data: { status: "OCCUPIED" },
    });
    return allocation;
  });
  // Notify student and parents
  const bedInfo = allocation.bed;
  const locationStr = `${bedInfo.room.block.name}, Room ${bedInfo.room.roomNumber}, ${bedInfo.bedNumber}`;
  try {
    await notifyStudentAndParents({
      institutionId,
      studentIds: [data.studentId],
      title: "Hostel Room Allocated",
      message: `You have been allocated ${locationStr}.`,
      category: "SYSTEM",
    });
  } catch {}
  return allocation;
}

export async function vacateHostelBedV2(
  institutionId: string,
  allocationId: string,
  adminUserId?: string,
  wardenUserId?: string,
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelAllocationExtended || !caps.hostelInfrastructureTables) {
    throw new Error(
      "Hostel bed allocation requires the new schema (bedId, hostel_blocks, hostel_rooms, hostel_beds). " +
      "The hostel migration has not been applied to this database."
    );
  }

  const allocation = await db.hostelAllocation.findFirst({
    where: { id: allocationId, institutionId },
    include: { bed: { include: { room: { include: { block: true } } } }, student: { select: ALLOCATION_STUDENT_SELECT } },
  });
  if (!allocation) {
    throw new Error("Hostel allocation not found or access denied.");
  }
  if (wardenUserId && allocation.bed?.room?.block?.wardenUserId !== wardenUserId) {
    throw createWardenScopeForbiddenError("Forbidden: You can only vacate allocations in your assigned hostel blocks.");
  }
  await db.$transaction(async (tx) => {
    await tx.hostelAllocation.update({
      where: { id: allocationId },
      data: { status: "VACATED", vacatedDate: new Date() },
    });
    await tx.hostelBed.update({
      where: { id: allocation.bedId },
      data: { status: "VACANT" },
    });
  });
  // Audit log
  try {
    await db.$executeRaw`
      INSERT INTO audit_logs ("id", "institutionId", "actorUserId", "action", "entityType", "entityId", "newValuesJson", "createdAt")
      VALUES (
        ${crypto.randomUUID()},
        ${institutionId},
        ${adminUserId || null},
        'HOSTEL_BED_VACATED',
        'HOSTEL',
        ${allocationId},
        ${JSON.stringify({ bedId: allocation.bedId, studentId: allocation.studentId })},
        NOW()
      )
    `;
  } catch {}
  // Notify
  const locationStr = `${allocation.bed.room.block.name}, Room ${allocation.bed.room.roomNumber}, ${allocation.bed.bedNumber}`;
  try {
    await notifyStudentAndParents({
      institutionId,
      studentIds: [allocation.studentId],
      title: "Hostel Bed Vacated",
      message: `Your hostel bed has been vacated: ${locationStr}.`,
      category: "GENERAL",
    });
  } catch {}
  return { success: true, message: `Bed ${allocation.bed.bedNumber} vacated.` };
}

export async function transferHostelAllocationV2(
  institutionId: string,
  allocationId: string,
  data: {
    newBedId: string;
    actorUserId?: string;
    wardenUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelAllocationExtended || !caps.hostelInfrastructureTables) {
    throw new Error(
      "Hostel bed allocation requires the new schema (bedId, hostel_blocks, hostel_rooms, hostel_beds). " +
      "The hostel migration has not been applied to this database."
    );
  }

  if (!data.newBedId) {
    throw new Error("Target bed ID is required for transfer.");
  }
  // Verify new bed exists and is vacant
  const newBed = await db.hostelBed.findFirst({
    where: { id: data.newBedId, institutionId },
    include: { room: { include: { block: true } } },
  });
  if (!newBed) {
    throw new Error("Target bed not found in this institution.");
  }
  if (newBed.status !== "VACANT") {
    throw new Error(`Target bed ${newBed.bedNumber} in ${newBed.room.block.name} Room ${newBed.room.roomNumber} is not available.`);
  }
  const allocation = await db.hostelAllocation.findFirst({
    where: { id: allocationId, institutionId, status: "ACTIVE" },
    include: { bed: { include: { room: { include: { block: true } } } }, student: { select: ALLOCATION_STUDENT_SELECT } },
  });
  if (!allocation) {
    throw new Error("Active hostel allocation not found or access denied.");
  }
  if (
    data.wardenUserId &&
    (allocation.bed?.room?.block?.wardenUserId !== data.wardenUserId ||
      newBed.room?.block?.wardenUserId !== data.wardenUserId)
  ) {
    throw createWardenScopeForbiddenError("Forbidden: You can only transfer residents within your assigned hostel blocks.");
  }
  const oldBed = allocation.bed;
  const updated = await db.$transaction(async (tx) => {
    // Acquire locks for both rooms in deterministic order
    const roomLocks = [
      { block: oldBed.room.block.name, room: oldBed.room.roomNumber },
      { block: newBed.room.block.name, room: newBed.room.roomNumber },
    ].sort((a, b) => `${a.block}:${a.room}`.localeCompare(`${b.block}:${b.room}`));
    for (const rl of roomLocks) {
      await acquireAllocationLock(tx, "hostel_alloc", institutionId, rl.block, rl.room);
    }
    // Verify statuses after lock
    const currentOldBed = await tx.hostelBed.findUnique({ where: { id: oldBed.id } });
    const currentNewBed = await tx.hostelBed.findUnique({ where: { id: newBed.id } });
    if (!currentOldBed || currentOldBed.status !== "OCCUPIED") {
      throw new Error("Source bed is no longer occupied.");
    }
    if (!currentNewBed || currentNewBed.status !== "VACANT") {
      throw new Error("Target bed is no longer available.");
    }
    // Update allocation
    const updated = await tx.hostelAllocation.update({
      where: { id: allocationId },
      data: { bedId: data.newBedId },
      include: { student: { select: ALLOCATION_STUDENT_SELECT }, bed: { include: { room: { include: { block: true } } } } },
    });
    // Update bed statuses
    await tx.hostelBed.update({ where: { id: oldBed.id }, data: { status: "VACANT" } });
    await tx.hostelBed.update({ where: { id: newBed.id }, data: { status: "OCCUPIED" } });
    return updated;
  });
  // Audit log
  await recordAuditLog(db, {
    institutionId,
    userId: data.actorUserId || "admin",
    action: "HOSTEL_BED_TRANSFERRED",
    entityType: "HOSTEL",
    entityId: allocationId,
    oldValuesJson: JSON.stringify({ bedId: oldBed.id, location: `${oldBed.room.block.name}, Room ${oldBed.room.roomNumber}, ${oldBed.bedNumber}` }),
    newValuesJson: JSON.stringify({ bedId: newBed.id, location: `${newBed.room.block.name}, Room ${newBed.room.roomNumber}, ${newBed.bedNumber}` }),
  });
  // Notify
  const newLocationStr = `${newBed.room.block.name}, Room ${newBed.room.roomNumber}, ${newBed.bedNumber}`;
  try {
    await notifyStudentAndParents({
      institutionId,
      studentIds: [allocation.studentId],
      title: "Hostel Room Updated",
      message: `Your hostel allocation has been updated to ${newLocationStr}.`,
      category: "SYSTEM",
    });
  } catch {}
  return updated;
}

// ============================================================================
// HOSTEL ATTENDANCE
// ============================================================================

const HOSTEL_ATTENDANCE_STATUSES = ["PRESENT", "ABSENT", "ON_LEAVE", "OUT_PASS", "LATE"] as const;

export async function recordHostelAttendance(
  institutionId: string,
  data: {
    studentId: string;
    date: Date;
    status: (typeof HOSTEL_ATTENDANCE_STATUSES)[number];
    markedById: string;
    notes?: string;
    wardenUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelAttendanceTables) {
    throw new Error(
      "Hostel attendance tables not found. The hostel migration has not been applied to this database."
    );
  }
  if (!data.studentId || !data.date || !(HOSTEL_ATTENDANCE_STATUSES as readonly string[]).includes(data.status)) {
    throw new Error("Student ID, date, and a valid status are required.");
  }
  // Verify student has active hostel allocation
  const allocation = await db.hostelAllocation.findFirst({
    where: { institutionId, studentId: data.studentId, status: "ACTIVE" },
    include: { bed: { include: { room: { include: { block: { select: { wardenUserId: true } } } } } } },
  }) as any;
  if (!allocation) {
    throw new Error("Student does not have an active hostel allocation.");
  }
  if (data.wardenUserId && allocation.bed?.room?.block?.wardenUserId !== data.wardenUserId) {
    throw createWardenScopeForbiddenError("Forbidden: You can only mark attendance for residents in your assigned hostel blocks.");
  }
  const record = await db.hostelAttendance.upsert({
    where: {
      institutionId_studentId_date: {
        institutionId,
        studentId: data.studentId,
        date: data.date,
      },
    },
    create: {
      institutionId,
      studentId: data.studentId,
      date: data.date,
      status: data.status,
      markedById: data.markedById,
      notes: data.notes || null,
    },
    update: {
      status: data.status,
      markedById: data.markedById,
      notes: data.notes || null,
    },
  });
  await recordAuditLog(db, {
    institutionId,
    userId: data.markedById,
    action: "HOSTEL_ATTENDANCE_RECORDED",
    entityType: "HOSTEL_ATTENDANCE",
    entityId: record.id,
    newValuesJson: JSON.stringify({ studentId: data.studentId, date: data.date, status: data.status }),
  });
  return record;
}

export async function recordHostelAttendanceBatch(
  institutionId: string,
  data: {
    date: Date;
    records: { studentId: string; status: (typeof HOSTEL_ATTENDANCE_STATUSES)[number]; notes?: string }[];
    markedById: string;
    wardenUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelAttendanceTables) {
    throw new Error(
      "Hostel attendance tables not found. The hostel migration has not been applied to this database."
    );
  }
  if (!data.date || !data.records?.length || !data.markedById) {
    throw new Error("Date, records, and markedById are required.");
  }
  // Verify all students have active allocations
  const studentIds = data.records.map((r) => r.studentId);
    const allocations = await db.hostelAllocation.findMany({
      where: { institutionId, studentId: { in: studentIds }, status: "ACTIVE" },
      include: { bed: { include: { room: { include: { block: { select: { wardenUserId: true } } } } } } },
    }) as any[];
    const allocatedStudentIds = new Set(allocations.map((a) => a.studentId));
    if (data.wardenUserId && allocations.some((allocation) => allocation.bed?.room?.block?.wardenUserId !== data.wardenUserId)) {
      throw createWardenScopeForbiddenError("Forbidden: You can only mark attendance for residents in your assigned hostel blocks.");
    }
  const results = [];
  for (const r of data.records) {
    if (!allocatedStudentIds.has(r.studentId)) {
      results.push({ studentId: r.studentId, success: false, error: "No active hostel allocation" });
      continue;
    }
    const record = await db.hostelAttendance.upsert({
      where: {
        institutionId_studentId_date: {
          institutionId,
          studentId: r.studentId,
          date: data.date,
        },
      },
      create: {
        institutionId,
        studentId: r.studentId,
        date: data.date,
        status: r.status,
        markedById: data.markedById,
        notes: r.notes || null,
      },
      update: {
        status: r.status,
        markedById: data.markedById,
        notes: r.notes || null,
      },
    });
    results.push({ studentId: r.studentId, success: true, record });
  }
  await recordAuditLog(db, {
    institutionId,
    userId: data.markedById,
    action: "HOSTEL_ATTENDANCE_BATCH_RECORDED",
    entityType: "HOSTEL_ATTENDANCE",
    entityId: `batch-${data.date.toISOString()}`,
    newValuesJson: JSON.stringify({ date: data.date, count: results.filter((r) => r.success).length }),
  });
  return results;
}

export async function updateHostelAttendanceRecord(
  institutionId: string,
  recordId: string,
  data: {
    status: string;
    markedById: string;
    notes?: string;
    wardenUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelAttendanceTables) {
    throw new Error(
      "Hostel attendance tables not found. The hostel migration has not been applied to this database."
    );
  }
  if (!recordId || !(HOSTEL_ATTENDANCE_STATUSES as readonly string[]).includes(data.status)) {
    throw new Error("A valid attendance record and status are required.");
  }

  const record = await db.hostelAttendance.findFirst({
    where: { id: recordId, institutionId },
  });
  if (!record) {
    throw new Error("Attendance record not found or access denied.");
  }

  if (data.wardenUserId) {
    const allocation = await db.hostelAllocation.findFirst({
      where: { institutionId, studentId: record.studentId, status: "ACTIVE" },
      include: { bed: { include: { room: { include: { block: { select: { wardenUserId: true } } } } } } },
    }) as any;
    if (allocation?.bed?.room?.block?.wardenUserId !== data.wardenUserId) {
      throw createWardenScopeForbiddenError("Forbidden: You can only update attendance for residents in your assigned hostel blocks.");
    }
  }

  const updated = await db.hostelAttendance.update({
    where: { id: recordId },
    data: {
      status: data.status,
      markedById: data.markedById,
      ...(data.notes !== undefined ? { notes: data.notes } : {}),
    },
    include: { student: { select: ALLOCATION_STUDENT_SELECT }, markedBy: { select: { id: true, fullName: true } } },
  });
  await recordAuditLog(db, {
    institutionId,
    userId: data.markedById,
    action: "HOSTEL_ATTENDANCE_UPDATED",
    entityType: "HOSTEL_ATTENDANCE",
    entityId: recordId,
    newValuesJson: JSON.stringify({ studentId: record.studentId, status: data.status }),
  });
  return updated;
}

export async function bulkUpdateHostelAttendanceRecords(
  institutionId: string,
  recordIds: string[],
  data: {
    status: string;
    markedById: string;
    wardenUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelAttendanceTables) {
    throw new Error(
      "Hostel attendance tables not found. The hostel migration has not been applied to this database."
    );
  }
  const uniqueRecordIds = [...new Set(recordIds.filter((id) => typeof id === "string" && id))];
  if (!uniqueRecordIds.length || !(HOSTEL_ATTENDANCE_STATUSES as readonly string[]).includes(data.status)) {
    throw new Error("At least one attendance record and a valid status are required.");
  }

  const records = await db.hostelAttendance.findMany({
    where: { id: { in: uniqueRecordIds }, institutionId },
    select: { id: true, studentId: true },
  });
  if (records.length !== uniqueRecordIds.length) {
    throw new Error("One or more attendance records were not found or access denied.");
  }

  if (data.wardenUserId) {
    const allocations = await db.hostelAllocation.findMany({
      where: { institutionId, studentId: { in: records.map((record) => record.studentId) }, status: "ACTIVE" },
      include: { bed: { include: { room: { include: { block: { select: { wardenUserId: true } } } } } } },
    }) as any[];
    const wardenByStudent = new Map(allocations.map((allocation) => [allocation.studentId, allocation.bed?.room?.block?.wardenUserId]));
    if (records.some((record) => wardenByStudent.get(record.studentId) !== data.wardenUserId)) {
      throw createWardenScopeForbiddenError("Forbidden: You can only update attendance for residents in your assigned hostel blocks.");
    }
  }

  const result = await db.hostelAttendance.updateMany({
    where: { id: { in: uniqueRecordIds }, institutionId },
    data: { status: data.status, markedById: data.markedById },
  });
  await recordAuditLog(db, {
    institutionId,
    userId: data.markedById,
    action: "HOSTEL_ATTENDANCE_BULK_UPDATED",
    entityType: "HOSTEL_ATTENDANCE",
    entityId: `bulk-${result.count}`,
    newValuesJson: JSON.stringify({ count: result.count, status: data.status }),
  });
  return { updatedCount: result.count };
}

export async function getHostelAttendanceLogs(
  institutionId: string,
  filters?: {
    studentId?: string;
    startDate?: Date;
    endDate?: Date;
    status?: string;
    blockId?: string;
    wardenUserId?: string;
    take?: number;
    skip?: number;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelAttendanceTables) {
    console.warn("Hostel attendance table not found. Migration required. Returning empty result.");
    return { logs: [], total: 0 };
  }

  const where: any = { institutionId };
  if (filters?.studentId) where.studentId = filters.studentId;
  if (filters?.status) where.status = filters.status;
  if (filters?.wardenUserId || filters?.blockId) {
    where.student = {
      hostelAllocation: {
        status: "ACTIVE",
        bed: {
          room: {
            block: {
              ...(filters.wardenUserId ? { wardenUserId: filters.wardenUserId } : {}),
              ...(filters.blockId ? { id: filters.blockId } : {}),
            },
          },
        },
      },
    };
  }
  if (filters?.startDate || filters?.endDate) {
    where.date = {};
    if (filters.startDate) where.date.gte = filters.startDate;
    if (filters.endDate) where.date.lte = filters.endDate;
  }
  const studentSelect: any = caps.hostelInfrastructureTables
    ? {
        ...ALLOCATION_STUDENT_SELECT,
        hostelAllocation: {
          select: {
            bed: {
              select: {
                id: true,
                bedNumber: true,
                room: {
                  select: {
                    id: true,
                    roomNumber: true,
                    floor: true,
                    block: { select: { id: true, name: true, type: true } },
                  },
                },
              },
            },
          },
        },
      }
    : ALLOCATION_STUDENT_SELECT;

  const [logs, total] = await Promise.all([
    db.hostelAttendance.findMany({
      where,
      include: { student: { select: studentSelect }, markedBy: { select: { id: true, fullName: true } } },
      orderBy: { date: "desc" },
      take: filters?.take || 50,
      skip: filters?.skip || 0,
    }),
    db.hostelAttendance.count({ where }),
  ]);
  return { logs, total };
}

// ============================================================================
// HOSTEL LEAVE REQUESTS (using ApprovalRequest engine)
// ============================================================================

export async function submitHostelLeaveRequest(
  institutionId: string,
  data: {
    studentId: string;
    leaveType: "OUT_PASS" | "NIGHT_STAY" | "VACATION" | "MEDICAL";
    departureDate: Date;
    returnDate: Date;
    destination?: string;
    purpose: string;
    emergencyContact?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelLeaveTables) {
    throw new Error(
      "Hostel leave requests require the hostel_leave_requests table. " +
      "The hostel migration has not been applied to this database."
    );
  }

  if (!data.studentId || !data.leaveType || !data.departureDate || !data.returnDate || !data.purpose) {
    throw new Error("Student ID, leave type, departure date, return date, and purpose are required.");
  }
  if (data.returnDate <= data.departureDate) {
    throw new Error("Return date must be after departure date.");
  }
  // Verify student has active hostel allocation
  const allocation = await db.hostelAllocation.findFirst({
    where: { institutionId, studentId: data.studentId, status: "ACTIVE" },
  });
  if (!allocation) {
    throw new Error("Student does not have an active hostel allocation.");
  }
  // Check for overlapping leave requests
  const overlapping = await db.hostelLeaveRequest.findFirst({
    where: {
      institutionId,
      studentId: data.studentId,
      status: { in: ["PENDING", "APPROVED"] },
      OR: [
        { departureDate: { lte: data.returnDate }, returnDate: { gte: data.departureDate } },
      ],
    },
  });
  if (overlapping) {
    throw new Error("Student has an overlapping leave request.");
  }
  // Create ApprovalRequest first
  const approvalRequest = await db.approvalRequest.create({
    data: {
      institutionId,
      userId: data.studentId, // Student's userId - need to get from student
      requestType: "LEAVE_APPLICATION",
      title: `Hostel Leave: ${data.leaveType}`,
      requestedDataJson: JSON.stringify(data),
      status: "PENDING",
    },
  });
  // Create HostelLeaveRequest linked to ApprovalRequest
  const student = await db.student.findUnique({ where: { id: data.studentId }, select: { userId: true } });
  if (!student?.userId) {
    throw new Error("Student user account not found.");
  }
  const leaveRequest = await db.hostelLeaveRequest.create({
    data: {
      institutionId,
      studentId: data.studentId,
      approvalRequestId: approvalRequest.id,
      leaveType: data.leaveType,
      departureDate: data.departureDate,
      returnDate: data.returnDate,
      destination: data.destination?.trim() || null,
      purpose: data.purpose.trim(),
      emergencyContact: data.emergencyContact?.trim() || null,
      status: "PENDING",
    },
  });
  // Notify wardens/admins
  try {
    await sendNotification({
      institutionId,
      title: `New Hostel Leave Request: ${data.leaveType}`,
      message: `Student ${data.studentId} has requested ${data.leaveType} from ${data.departureDate.toLocaleDateString()} to ${data.returnDate.toLocaleDateString()}.`,
      category: "SYSTEM",
      audienceRole: "TEACHER", // Wardens are departmental staff
    });
  } catch {}
  return leaveRequest;
}

export async function reviewHostelLeaveRequest(
  institutionId: string,
  leaveRequestId: string,
  data: {
    status: "APPROVED" | "REJECTED";
    adminRemarks?: string;
    adminUserId: string;
    wardenUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelLeaveTables) {
    throw new Error(
      "Hostel leave requests require the hostel_leave_requests table. " +
      "The hostel migration has not been applied to this database."
    );
  }

  const leaveRequest = await db.hostelLeaveRequest.findFirst({
    where: { id: leaveRequestId, institutionId },
    include: {
      approvalRequest: true,
      student: { select: { userId: true } },
    },
  });
  if (!leaveRequest) {
    throw new Error("Leave request not found or access denied.");
  }
  if (data.wardenUserId) {
    const activeAlloc = await db.hostelAllocation.findFirst({
      where: {
        institutionId,
        studentId: leaveRequest.studentId,
        status: "ACTIVE",
        bed: { room: { block: { wardenUserId: data.wardenUserId } } },
      },
      select: { id: true },
    });
    if (!activeAlloc) {
      throw createWardenScopeForbiddenError("Forbidden: You can only review leave requests for residents in your assigned hostel blocks.");
    }
  }
  if (leaveRequest.status !== "PENDING") {
    throw new Error(`Leave request is already ${leaveRequest.status.toLowerCase()}.`);
  }
  const updated = await db.$transaction(async (tx) => {
    // Update ApprovalRequest
    await tx.approvalRequest.update({
      where: { id: leaveRequest.approvalRequestId },
      data: {
        status: data.status,
        adminRemarks: data.adminRemarks,
        reviewedByUserId: data.adminUserId,
        reviewedAt: new Date(),
      },
    });
    // Update HostelLeaveRequest
    const updatedLeave = await tx.hostelLeaveRequest.update({
      where: { id: leaveRequestId },
      data: {
        status: data.status,
        approvedById: data.adminUserId,
        approvedAt: new Date(),
      },
    });
    return updatedLeave;
  });
  // Notify student
  if (leaveRequest.student?.userId) {
    try {
      await sendNotification({
        institutionId,
        title: `Hostel Leave Request ${data.status}`,
        message: `Your ${leaveRequest.leaveType.toLowerCase()} request has been ${data.status.toLowerCase()}. ${data.adminRemarks ? `Remarks: ${data.adminRemarks}` : ""}`,
        category: "SYSTEM",
        audienceRole: "STUDENT",
        recipientUserIds: [leaveRequest.student.userId],
      });
    } catch {}
  }
  return updated;
}

export async function getHostelLeaveRequests(
  institutionId: string,
  filters?: {
    studentId?: string;
    status?: string;
    leaveType?: string;
    blockId?: string;
    startDate?: Date;
    endDate?: Date;
    wardenUserId?: string;
    take?: number;
    skip?: number;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelLeaveTables) {
    console.warn("Hostel leave requests table not found. Migration required. Returning empty result.");
    return { requests: [], total: 0 };
  }

  const where: any = { institutionId };
  if (filters?.studentId) where.studentId = filters.studentId;
  if (filters?.status) where.status = filters.status;
  if (filters?.leaveType) where.leaveType = filters.leaveType;
  if (filters?.wardenUserId || filters?.blockId) {
    where.student = {
      hostelAllocation: {
        status: "ACTIVE",
        bed: {
          room: {
            block: {
              ...(filters.wardenUserId ? { wardenUserId: filters.wardenUserId } : {}),
              ...(filters.blockId ? { id: filters.blockId } : {}),
            },
          },
        },
      },
    };
  }
  if (filters?.startDate || filters?.endDate) {
    where.departureDate = {};
    if (filters.startDate) where.departureDate.gte = filters.startDate;
    if (filters.endDate) where.departureDate.lte = filters.endDate;
  }
  const [requests, total] = await Promise.all([
    db.hostelLeaveRequest.findMany({
      where,
      include: {
        student: { select: ALLOCATION_STUDENT_SELECT },
        approvalRequest: { select: { adminRemarks: true, reviewedAt: true } },
      },
      orderBy: { createdAt: "desc" },
      take: filters?.take || 50,
      skip: filters?.skip || 0,
    }),
    db.hostelLeaveRequest.count({ where }),
  ]);
  return { requests, total };
}

// ============================================================================
// HOSTEL MAINTENANCE TICKETS
// ============================================================================

export async function createMaintenanceTicket(
  institutionId: string,
  data: {
    blockId?: string;
    roomId?: string;
    bedId?: string;
    reportedById: string;
    title: string;
    description: string;
    category: "PLUMBING" | "ELECTRICAL" | "CARPENTRY" | "CLEANING" | "HVAC" | "OTHER";
    priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
    wardenUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelMaintenanceTables) {
    throw new Error(
      "Hostel maintenance tickets require the hostel_maintenance_tickets table. " +
      "The hostel migration has not been applied to this database."
    );
  }

  if (!data.reportedById || !data.title?.trim() || !data.description?.trim() || !data.category) {
    throw new Error("Reported by, title, description, and category are required.");
  }
  // Verify block/room/bed belong to institution (and assigned Warden block if scoped)
  if (data.blockId) {
    const block = await db.hostelBlock.findFirst({ where: { id: data.blockId, institutionId } });
    if (!block) throw new Error("Block not found in this institution.");
    if (data.wardenUserId && block.wardenUserId !== data.wardenUserId) {
      throw createWardenScopeForbiddenError("Forbidden: You can only report maintenance for your assigned hostel blocks.");
    }
  }
  if (data.roomId) {
    const room = await db.hostelRoom.findFirst({
      where: { id: data.roomId, institutionId },
      include: data.wardenUserId ? { block: { select: { wardenUserId: true } } } : undefined,
    }) as any;
    if (!room) throw new Error("Room not found in this institution.");
    if (data.wardenUserId && room.block?.wardenUserId !== data.wardenUserId) {
      throw createWardenScopeForbiddenError("Forbidden: You can only report maintenance for your assigned hostel blocks.");
    }
  }
  if (data.bedId) {
    const bed = await db.hostelBed.findFirst({
      where: { id: data.bedId, institutionId },
      include: data.wardenUserId ? { room: { include: { block: { select: { wardenUserId: true } } } } } : undefined,
    }) as any;
    if (!bed) throw new Error("Bed not found in this institution.");
    if (data.wardenUserId && bed.room?.block?.wardenUserId !== data.wardenUserId) {
      throw createWardenScopeForbiddenError("Forbidden: You can only report maintenance for your assigned hostel blocks.");
    }
  }
  const ticket = await db.hostelMaintenanceTicket.create({
    data: {
      institutionId,
      blockId: data.blockId || null,
      roomId: data.roomId || null,
      bedId: data.bedId || null,
      reportedById: data.reportedById,
      title: data.title.trim(),
      description: data.description.trim(),
      category: data.category,
      priority: data.priority || "MEDIUM",
      status: "OPEN",
    },
    include: {
      block: { select: { id: true, name: true } },
      room: { select: { id: true, roomNumber: true, block: { select: { name: true } } } },
      bed: { select: { id: true, bedNumber: true, room: { select: { roomNumber: true } } } },
      reportedBy: { select: { id: true, fullName: true } },
    },
  });
  await recordAuditLog(db, {
    institutionId,
    userId: data.reportedById,
    action: "HOSTEL_MAINTENANCE_CREATED",
    entityType: "HOSTEL_MAINTENANCE",
    entityId: ticket.id,
    newValuesJson: JSON.stringify({ title: ticket.title, category: ticket.category }),
  });
  return ticket;
}

export async function updateMaintenanceTicket(
  institutionId: string,
  ticketId: string,
  data: {
    status?: "OPEN" | "ASSIGNED" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
    assignedToId?: string | null;
    priority?: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
    estimatedCost?: number | null;
    actualCost?: number | null;
    actorUserId?: string;
    wardenUserId?: string;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelMaintenanceTables) {
    throw new Error(
      "Hostel maintenance tickets require the hostel_maintenance_tickets table. " +
      "The hostel migration has not been applied to this database."
    );
  }

  const ticket = await db.hostelMaintenanceTicket.findFirst({
    where: { id: ticketId, institutionId },
    include: data.wardenUserId
      ? {
          block: { select: { wardenUserId: true } },
          room: { include: { block: { select: { wardenUserId: true } } } },
        }
      : undefined,
  }) as any;
  if (!ticket) {
    throw new Error("Maintenance ticket not found or access denied.");
  }
  if (data.wardenUserId) {
    const inAssignedBlock =
      ticket.block?.wardenUserId === data.wardenUserId ||
      ticket.room?.block?.wardenUserId === data.wardenUserId ||
      ticket.reportedById === data.wardenUserId;
    if (!inAssignedBlock) {
      throw createWardenScopeForbiddenError("Forbidden: You can only update maintenance tickets in your assigned hostel blocks.");
    }
  }
  const updateData: any = {};
  if (data.status) updateData.status = data.status;
  if (data.assignedToId !== undefined) {
    updateData.assignedToId = data.assignedToId;
    if (!data.status && data.assignedToId && ticket.status === "OPEN") {
      updateData.status = "ASSIGNED";
    }
  }
  if (data.priority) updateData.priority = data.priority;
  if (data.estimatedCost !== undefined) updateData.estimatedCost = data.estimatedCost;
  if (data.actualCost !== undefined) updateData.actualCost = data.actualCost;
  if (data.status === "RESOLVED" || data.status === "CLOSED") {
    updateData.resolvedAt = new Date();
  }
  const updated = await db.hostelMaintenanceTicket.update({
    where: { id: ticketId },
    data: updateData,
    include: {
      block: { select: { id: true, name: true } },
      room: { select: { id: true, roomNumber: true, block: { select: { name: true } } } },
      bed: { select: { id: true, bedNumber: true, room: { select: { roomNumber: true } } } },
      reportedBy: { select: { id: true, fullName: true } },
      assignedTo: { select: { id: true, fullName: true } },
    },
  });
  await recordAuditLog(db, {
    institutionId,
    userId: data.actorUserId || "admin",
    action: "HOSTEL_MAINTENANCE_UPDATED",
    entityType: "HOSTEL_MAINTENANCE",
    entityId: ticketId,
    newValuesJson: JSON.stringify(updateData),
  });
  return updated;
}

export async function getMaintenanceTickets(
  institutionId: string,
  filters?: {
    blockId?: string;
    roomId?: string;
    status?: string;
    priority?: string;
    category?: string;
    reportedById?: string;
    assignedToId?: string;
    wardenUserId?: string;
    take?: number;
    skip?: number;
  }
) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelMaintenanceTables) {
    console.warn("Hostel maintenance tickets table not found. Migration required. Returning empty result.");
    return { tickets: [], total: 0 };
  }

  const where: any = { institutionId };
  if (filters?.blockId) where.blockId = filters.blockId;
  if (filters?.roomId) where.roomId = filters.roomId;
  if (filters?.status) where.status = filters.status;
  if (filters?.priority) where.priority = filters.priority;
  if (filters?.category) where.category = filters.category;
  if (filters?.reportedById) where.reportedById = filters.reportedById;
  if (filters?.assignedToId) where.assignedToId = filters.assignedToId;
  if (filters?.wardenUserId) {
    where.AND = [
      {
        OR: [
          { block: { wardenUserId: filters.wardenUserId } },
          { room: { block: { wardenUserId: filters.wardenUserId } } },
          { reportedById: filters.wardenUserId },
        ],
      },
    ];
  }
  const [tickets, total] = await Promise.all([
    db.hostelMaintenanceTicket.findMany({
      where,
      include: {
        block: { select: { id: true, name: true } },
        room: { select: { id: true, roomNumber: true, block: { select: { name: true } } } },
        bed: { select: { id: true, bedNumber: true, room: { select: { roomNumber: true } } } },
        reportedBy: { select: { id: true, fullName: true } },
        assignedTo: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: "desc" },
      take: filters?.take || 50,
      skip: filters?.skip || 0,
    }),
    db.hostelMaintenanceTicket.count({ where }),
  ]);
  return { tickets, total };
}

export async function getHostelAssignableStaff(institutionId: string) {
  return db.user.findMany({
    where: {
      institutionId,
      isActive: true,
      role: { in: ["HOSTEL_WARDEN", "STAFF"] },
    },
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
    },
    orderBy: { fullName: "asc" },
  });
}

// ============================================================================
// DASHBOARD AGGREGATIONS
// ============================================================================

export async function getHostelDashboardStats(institutionId: string, wardenUserId?: string) {
  const caps = await detectHostelSchemaCapabilities();

  // Legacy schema fallback values
  const legacyStats = {
    totalResidents: 0,
    totalBlocks: 0,
    totalRooms: 0,
    totalBeds: 0,
    occupiedBeds: 0,
    vacantBeds: 0,
    occupancyRate: 0,
    pendingMaintenance: 0,
    todayAttendance: { present: 0, absent: 0, onLeave: 0, outPass: 0, total: 0 },
  };

  if (!caps.hostelAllocationExtended && !caps.hostelInfrastructureTables) {
    // Use legacy hostel_allocations table; Wardens with no block assignments see zero stats.
    if (!wardenUserId) {
      try {
        const legacyAllocations = await db.$queryRaw<any[]>`
          SELECT COUNT(*) as count FROM "hostel_allocations" WHERE "institutionId" = ${institutionId}
        `;
        legacyStats.totalResidents = Number(legacyAllocations[0]?.count || 0);
      } catch {}
    }
    console.warn("Hostel migration not applied. Dashboard stats limited to legacy data.");
    return legacyStats;
  }

  const wardenAllocationFilter = wardenUserId
    ? { bed: { room: { block: { wardenUserId } } } }
    : {};
  const wardenBlockFilter = wardenUserId ? { wardenUserId } : {};
  const wardenRoomFilter = wardenUserId ? { block: { wardenUserId } } : {};
  const wardenBedFilter = wardenUserId ? { room: { block: { wardenUserId } } } : {};
  const wardenMaintenanceFilter = wardenUserId
    ? {
        OR: [
          { block: { wardenUserId } },
          { room: { block: { wardenUserId } } },
          { reportedById: wardenUserId },
        ],
      }
    : {};
  const wardenAttendanceFilter = wardenUserId
    ? { student: { hostelAllocation: { status: "ACTIVE", bed: { room: { block: { wardenUserId } } } } } }
    : {};

  const [
    totalAllocations,
    totalBlocks,
    totalRooms,
    totalBeds,
    occupiedBeds,
    vacantBeds,
    maintenanceTickets,
    todayAttendance,
  ] = await Promise.all([
    caps.hostelAllocationExtended ? db.hostelAllocation.count({ where: { institutionId, status: "ACTIVE", ...wardenAllocationFilter } }) : Promise.resolve(legacyStats.totalResidents),
    caps.hostelInfrastructureTables ? db.hostelBlock.count({ where: { institutionId, ...wardenBlockFilter } }) : Promise.resolve(0),
    caps.hostelInfrastructureTables ? db.hostelRoom.count({ where: { institutionId, ...wardenRoomFilter } }) : Promise.resolve(0),
    caps.hostelInfrastructureTables ? db.hostelBed.count({ where: { institutionId, ...wardenBedFilter } }) : Promise.resolve(0),
    caps.hostelInfrastructureTables ? db.hostelBed.count({ where: { institutionId, status: "OCCUPIED", ...wardenBedFilter } }) : Promise.resolve(0),
    caps.hostelInfrastructureTables ? db.hostelBed.count({ where: { institutionId, status: "VACANT", ...wardenBedFilter } }) : Promise.resolve(0),
    caps.hostelMaintenanceTables ? db.hostelMaintenanceTicket.count({ where: { institutionId, status: { in: ["OPEN", "ASSIGNED", "IN_PROGRESS"] }, ...wardenMaintenanceFilter } }) : Promise.resolve(0),
    caps.hostelAttendanceTables ? (async () => {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const [present, absent, onLeave, outPass] = await Promise.all([
        db.hostelAttendance.count({ where: { institutionId, date: { gte: today, lt: tomorrow }, status: "PRESENT", ...wardenAttendanceFilter } }),
        db.hostelAttendance.count({ where: { institutionId, date: { gte: today, lt: tomorrow }, status: "ABSENT", ...wardenAttendanceFilter } }),
        db.hostelAttendance.count({ where: { institutionId, date: { gte: today, lt: tomorrow }, status: "ON_LEAVE", ...wardenAttendanceFilter } }),
        db.hostelAttendance.count({ where: { institutionId, date: { gte: today, lt: tomorrow }, status: "OUT_PASS", ...wardenAttendanceFilter } }),
      ]);
      return { present, absent, onLeave, outPass, total: present + absent + onLeave + outPass };
    })() : Promise.resolve(legacyStats.todayAttendance),
  ]);

  const totalBedsFinal = totalBeds > 0 ? totalBeds : occupiedBeds + vacantBeds;
  const occupancyRate = totalBedsFinal > 0 ? Math.round((occupiedBeds / totalBedsFinal) * 100) : 0;

  return {
    totalResidents: totalAllocations,
    totalBlocks,
    totalRooms,
    totalBeds: totalBedsFinal,
    occupiedBeds,
    vacantBeds: totalBedsFinal - occupiedBeds,
    occupancyRate,
    pendingMaintenance: maintenanceTickets,
    todayAttendance,
  };
}

export async function getHostelBlockOccupancy(institutionId: string, wardenUserId?: string) {
  const caps = await detectHostelSchemaCapabilities();
  if (!caps.hostelInfrastructureTables) {
    console.warn("Hostel infrastructure tables not found. Migration required. Returning empty result.");
    return [];
  }

  const blocks = await db.hostelBlock.findMany({
    where: {
      institutionId,
      ...(wardenUserId ? { wardenUserId } : {}),
    },
    include: {
      rooms: {
        include: {
          beds: { select: { status: true } },
        },
      },
    },
  });
  return blocks.map((block) => {
    let totalBeds = 0;
    let occupiedBeds = 0;
    for (const room of block.rooms) {
      for (const bed of room.beds) {
        totalBeds++;
        if (bed.status === "OCCUPIED") occupiedBeds++;
      }
    }
    return {
      id: block.id,
      name: block.name,
      type: block.type,
      totalBeds,
      occupiedBeds,
      vacantBeds: totalBeds - occupiedBeds,
      occupancyRate: totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0,
    };
  });
}

export async function getRecentHostelActivity(institutionId: string, limit = 10, wardenUserId?: string) {
  const caps = await detectHostelSchemaCapabilities();

  const [
    recentAllocations,
    recentLeaveRequests,
    recentMaintenance,
  ] = await Promise.all([
    caps.hostelAllocationExtended && caps.hostelInfrastructureTables ? db.hostelAllocation.findMany({
      where: {
        institutionId,
        ...(wardenUserId ? { bed: { room: { block: { wardenUserId } } } } : {}),
      },
      include: { student: { select: ALLOCATION_STUDENT_SELECT }, bed: { include: { room: { include: { block: true } } } } },
      orderBy: { allocatedDate: "desc" },
      take: 5,
    }) : Promise.resolve([]),
    caps.hostelLeaveTables ? db.hostelLeaveRequest.findMany({
      where: {
        institutionId,
        ...(wardenUserId
          ? { student: { hostelAllocation: { status: "ACTIVE", bed: { room: { block: { wardenUserId } } } } } }
          : {}),
      },
      include: { student: { select: ALLOCATION_STUDENT_SELECT } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }) : Promise.resolve([]),
    caps.hostelMaintenanceTables ? db.hostelMaintenanceTicket.findMany({
      where: {
        institutionId,
        ...(wardenUserId
          ? {
              OR: [
                { block: { wardenUserId } },
                { room: { block: { wardenUserId } } },
                { reportedById: wardenUserId },
              ],
            }
          : {}),
      },
      include: { block: { select: { name: true } }, room: { select: { roomNumber: true } } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }) : Promise.resolve([]),
  ]);
  const activities = [
    ...recentAllocations.map((a) => ({
      type: "ALLOCATION",
      id: a.id,
      title: `Student allocated to ${a.bed?.room?.block?.name} Room ${a.bed?.room?.roomNumber} ${a.bed?.bedNumber}`,
      studentName: a.student?.fullName,
      timestamp: a.allocatedDate,
    })),
    ...recentLeaveRequests.map((l) => ({
      type: "LEAVE_REQUEST",
      id: l.id,
      title: `${l.leaveType} request by ${l.student?.fullName}`,
      studentName: l.student?.fullName,
      timestamp: l.createdAt,
      status: l.status,
    })),
    ...recentMaintenance.map((m) => ({
      type: "MAINTENANCE",
      id: m.id,
      title: `${m.category} issue in ${m.block?.name || "N/A"} ${m.room ? `Room ${m.room.roomNumber}` : ""}`,
      timestamp: m.createdAt,
      status: m.status,
    })),
  ];
  return activities.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()).slice(0, limit);
}

export async function getHostelOperations(institutionId: string, wardenUserId?: string) {
  const { tickets } = await getMaintenanceTickets(institutionId, { take: 100, wardenUserId });
  return tickets;
}

export async function createHostelOperationRecord(
  institutionId: string,
  data: {
    type: "ATTENDANCE" | "MAINTENANCE";
    hostelName: string;
    roomNumber?: string;
    summary: string;
    status?: string;
    actorUserId?: string;
  }
) {
  if (data.type === "MAINTENANCE") {
    // Find block/room
    let blockId: string | undefined;
    let roomId: string | undefined;
    if (data.hostelName) {
      const block = await db.hostelBlock.findFirst({ where: { institutionId, name: data.hostelName } });
      if (block) blockId = block.id;
    }
    if (data.roomNumber && blockId) {
      const room = await db.hostelRoom.findFirst({ where: { institutionId, blockId, roomNumber: data.roomNumber } });
      if (room) roomId = room.id;
    }
    return createMaintenanceTicket(institutionId, {
      blockId,
      roomId,
      reportedById: data.actorUserId || "HOSTEL_WARDEN",
      title: data.summary,
      description: data.summary,
      category: "OTHER",
      priority: "MEDIUM",
    });
  }
  // For attendance, we would need studentId - skip for now
  throw new Error("Attendance recording requires studentId. Use recordHostelAttendance instead.");
}

export async function updateHostelOperationStatus(
  institutionId: string,
  operationId: string,
  status: string,
  actorUserId?: string
) {
  return updateMaintenanceTicket(institutionId, operationId, { status: status as any, actorUserId });
}

export async function getTransportCatalog(institutionId: string) {
  const isSchool = await isSchoolInstitutionId(institutionId);
  if (!isSchool) {
    const { getLegacyTransportCatalog } = await import("./transport-legacy.service");
    return getLegacyTransportCatalog(institutionId);
  }
  const { getTransportCatalog: getNormalizedCatalog } = await import("./transport.service");
  return getNormalizedCatalog(institutionId);
}

export async function saveTransportCatalogItem(
  institutionId: string,
  data: {
    id?: string;
    routeNumber: string;
    routeName: string;
    vehicleNumber: string;
    capacity: number;
    driverName: string;
    driverContact: string;
    attendantName?: string;
    attendantContact?: string;
    stops?: any[];
    status?: "ACTIVE" | "INACTIVE" | "MAINTENANCE";
    actorUserId?: string;
  }
) {
  const isSchool = await isSchoolInstitutionId(institutionId);
  if (!isSchool) {
    const { saveLegacyTransportCatalogItem } = await import("./transport-legacy.service");
    return saveLegacyTransportCatalogItem(institutionId, data);
  }
  const { saveTransportCatalogItem: saveNormalized } = await import("./transport.service");
  return saveNormalized(institutionId, data);
}

export async function getTransportMaintenance(institutionId: string) {
  const isSchool = await isSchoolInstitutionId(institutionId);
  if (!isSchool) {
    const { getLegacyTransportMaintenance } = await import("./transport-legacy.service");
    return getLegacyTransportMaintenance(institutionId);
  }
  const { getTransportMaintenance: getNormalizedMaint } = await import("./transport.service");
  return getNormalizedMaint(institutionId);
}

export async function createTransportMaintenanceRecord(
  institutionId: string,
  data: {
    vehicleId?: string;
    vehicleNumber: string;
    maintenanceType?: string;
    summary: string;
    cost?: number;
    serviceDate?: string;
    nextServiceDate?: string;
    vendorName?: string;
    status?: string;
    actorUserId?: string;
  }
) {
  const isSchool = await isSchoolInstitutionId(institutionId);
  if (!isSchool) {
    const { createLegacyTransportMaintenanceRecord } = await import("./transport-legacy.service");
    return createLegacyTransportMaintenanceRecord(institutionId, data);
  }
  const { createTransportMaintenanceRecord: createNormalizedMaint } = await import("./transport.service");
  return createNormalizedMaint(institutionId, data);
}

// ----------------------------------------------------------------------------
// 21. EVENTS & RESOURCE BOOKINGS
// ----------------------------------------------------------------------------

export async function getEvents(institutionId: string) {
  try {
    const list = await db.event.findMany({
      where: { institutionId },
      orderBy: { eventDate: "asc" },
      include: {
        hostTeacher: {
          include: { user: true },
        },
      },
    });
    return list || [];
  } catch (err: any) {
    console.error("Events database query error:", err.message);
    throw new Error(`Failed to load events from database: ${err.message}`);
  }
}

export async function createEvent(
  institutionId: string,
  data: {
    title: string;
    description: string;
    category: string;
    eventDate: Date;
    venue: string;
    organizer: string;
    hostTeacherId?: string;
  }
) {
  let hostTeacher: any = null;
  if (data.hostTeacherId) {
    hostTeacher = await db.teacher.findFirst({
      where: { id: data.hostTeacherId, institutionId },
      include: { user: true },
    });
    if (!hostTeacher) {
      const err: any = new Error("Selected host faculty is not a teacher in this institution.");
      err.statusCode = 400;
      throw err;
    }
  }

  const event = await db.event.create({
    data: {
      institutionId,
      title: data.title,
      description: data.description,
      category: data.category,
      eventDate: data.eventDate,
      venue: data.venue,
      organizer: data.organizer,
      hostTeacherId: data.hostTeacherId || null,
    },
    include: {
      hostTeacher: {
        include: { user: true },
      },
    },
  });

  try {
    await sendNotification({
      institutionId,
      title: `New Campus Event: ${event.title}`,
      message: `${event.title} is scheduled on ${new Date(event.eventDate).toLocaleDateString("en-IN")} at ${event.venue}. Organized by ${event.organizer}.`,
      category: "EVENT",
      audienceRole: "STUDENT",
    });
  } catch (notifErr: any) {
    console.warn("[createEvent] Notification warning:", notifErr?.message || notifErr);
  }

  // Notify the host teacher if one is assigned
  if (hostTeacher?.userId) {
    try {
      await sendNotification({
        institutionId,
        title: "You are assigned as Campus Event Host",
        message: `You have been assigned as the host faculty for "${event.title}" on ${new Date(event.eventDate).toLocaleDateString("en-IN")} at ${event.venue}.`,
        category: "EVENT",
        recipientUserIds: [hostTeacher.userId],
      });
    } catch (notifErr: any) {
      console.warn("[createEvent] Host teacher notification warning:", notifErr?.message || notifErr);
    }
  }

  return event;
}

export async function getResourceBookings(institutionId: string) {
  try {
    const list = await db.resourceBooking.findMany({
      where: { institutionId },
      include: { student: true },
      orderBy: { bookingDate: "desc" },
    });
    return list || [];
  } catch (err: any) {
    console.error("Resource bookings database query error:", err.message);
    throw new Error(`Failed to load resource bookings from database: ${err.message}`);
  }
}

export async function updateResourceBookingStatus(
  institutionId: string,
  bookingId: string,
  status: "PENDING" | "APPROVED" | "REJECTED" | "COMPLETED"
) {
  const result = await db.resourceBooking.updateMany({
    where: { id: bookingId, institutionId },
    data: { status },
  });
  if (result.count === 0) {
    throw new Error("Resource booking not found or access denied.");
  }
  const updated = await db.resourceBooking.findFirst({
    where: { id: bookingId, institutionId },
  });

  if (updated && (status === "APPROVED" || status === "REJECTED")) {
    await notifyStudentAndParents({
      institutionId,
      studentIds: [updated.studentId],
      includeParents: false,
      title: `Resource Booking ${status}: ${updated.resourceName}`,
      message: `Your reservation request for ${updated.resourceName} (${updated.timeSlot}) has been ${status.toLowerCase()}.`,
      category: "SYSTEM",
    });
  }

  return updated;
}

// ----------------------------------------------------------------------------
// 22. COMMUNICATION & NOTIFICATIONS
// ----------------------------------------------------------------------------

export async function getNotifications(institutionId: string) {
  try {
    const isSchool = await isSchoolInstitutionId(institutionId);
    const list = await db.notification.findMany({
      where: { institutionId },
      select: {
        id: true,
        institutionId: true,
        title: true,
        message: true,
        category: true,
        audienceRole: true,
        isEmergency: true,
        requiresAcknowledgement: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const visibleList = await filterVisiblePlatformAnnouncements(list, institutionId);
    if (visibleList.length > 0) {
      const notificationIds = visibleList.map((n) => n.id);
      const [counts, ackCounts] = await Promise.all([
        db.notificationRecipient.groupBy({
          by: ["notificationId", "isRead"],
          where: { notificationId: { in: notificationIds } },
          _count: { _all: true },
        }),
        isSchool
          ? db.notificationRecipient.groupBy({
              by: ["notificationId"],
              where: { notificationId: { in: notificationIds }, acknowledgedAt: { not: null } },
              _count: { _all: true },
            })
          : Promise.resolve([]),
      ]);
      const ackMap = new Map<string, number>();
      for (const a of ackCounts) {
        ackMap.set(a.notificationId, a._count?._all ?? 0);
      }
      const statsMap = new Map<string, { total: number; read: number }>();
      for (const c of counts) {
        const entry = statsMap.get(c.notificationId) || { total: 0, read: 0 };
        const n = c._count?._all ?? 0;
        entry.total += n;
        if (c.isRead) entry.read += n;
        statsMap.set(c.notificationId, entry);
      }
      return visibleList.map((n) => {
        const s = statsMap.get(n.id) || { total: 0, read: 0 };
        return {
          id: n.id,
          institutionId: n.institutionId,
          title: n.title,
          message: n.message,
          category: n.category,
          audienceRole: n.audienceRole,
          ...(isSchool
            ? {
                isEmergency: Boolean(n.isEmergency),
                requiresAcknowledgement: Boolean(n.requiresAcknowledgement),
                acknowledgedCount: ackMap.get(n.id) || 0,
              }
            : {}),
          createdAt: n.createdAt,
          totalRecipients: s.total,
          readCount: s.read,
          recipients: [],
        };
      });
    }
    return [];
  } catch (err: any) {
    console.error("Notifications database query error:", err.message);
    throw new Error(`Failed to load notifications from database: ${err.message}`);
  }
}

export async function broadcastNotification(
  institutionId: string,
  data: {
    title: string;
    message: string;
    category: string;
    targetRole?: "STUDENT" | "PARENT" | "TEACHER" | "STAFF" | "ALL";
    targetCourseId?: string;
    targetSemester?: number;
    targetSectionId?: string;
    priority?: string;
    isEmergency?: boolean;
    requiresAcknowledgement?: boolean;
  }
) {
  let emailRecipients: Array<{ email: string; name?: string }> = [];
  const isSchool = await isSchoolInstitutionId(institutionId);
  const isEmergency = isSchool ? Boolean(data.isEmergency || data.category === "EMERGENCY") : false;
  const requiresAcknowledgement = isSchool ? Boolean(data.requiresAcknowledgement ?? isEmergency) : false;

  const result = await db.$transaction(async (tx) => {
    const notification = await tx.notification.create({
      data: {
        institutionId,
        title: data.title,
        message: data.message,
        category: data.category,
        audienceRole: (data.targetRole || "ALL") as any,
        isEmergency,
        requiresAcknowledgement,
      },
    });

    let scopedUserIds: string[] | undefined = undefined;
    if (
      (data.targetRole === "STUDENT" || data.targetRole === "ALL" || !data.targetRole) &&
      (data.targetCourseId || data.targetSemester !== undefined || data.targetSectionId)
    ) {
      const enrollments = await tx.enrollment.findMany({
        where: {
          institutionId,
          status: "ACTIVE",
          ...(data.targetCourseId ? { courseId: data.targetCourseId } : {}),
          ...(data.targetSemester !== undefined ? { semester: data.targetSemester } : {}),
          ...(data.targetSectionId ? { sectionId: data.targetSectionId } : {}),
        },
        select: { student: { select: { userId: true } } },
      });
      scopedUserIds = Array.from(
        new Set(enrollments.map((e) => e.student?.userId).filter((id): id is string => Boolean(id)))
      );
    }

    const users =
      scopedUserIds !== undefined && scopedUserIds.length === 0
        ? []
        : await tx.user.findMany({
            where: {
              institutionId,
              isActive: true,
              ...(scopedUserIds ? { id: { in: scopedUserIds } } : {}),
              ...(data.targetRole && data.targetRole !== "ALL"
                ? { role: data.targetRole as any }
                : {}),
            },
            select: { id: true, email: true, name: true },
          });

    if (users.length > 0) {
      emailRecipients = users
        .filter((u) => Boolean(u.email))
        .map((u) => ({ email: u.email, name: u.name || undefined }));

      await tx.notificationRecipient.createMany({
        data: users.map((u) => ({
          notificationId: notification.id,
          userId: u.id,
          isRead: false,
        })),
        skipDuplicates: true,
      });
    }

    if (isSchool) {
      await tx.notificationDeliveryLog.create({
        data: {
          institutionId,
          channel: "IN_APP",
          purpose: isEmergency ? "EMERGENCY_ALERT" : "CIRCULAR_BROADCAST",
          recipientMasked: `${users.length} portal user(s)`,
          providerName: "PORTAL_INBOX",
          status: users.length > 0 ? "SENT" : "DISABLED",
        },
      });
    }

    return notification;
  });

  // Background email dispatch (non-blocking for fast UI responses)
  if (emailRecipients.length > 0) {
    db.institution
      .findUnique({
        where: { id: institutionId },
        select: { name: true },
      })
      .then((inst) => {
        sendAnnouncementNotification(emailRecipients, {
          title: data.title,
          message: data.message,
          category: data.category,
          institutionName: inst?.name || "Campus Administration",
        }).catch((emailErr) => {
          console.warn("[broadcastNotification] Background email dispatch warning:", emailErr.message);
        });
      })
      .catch(() => {});
  }

  return result;
}

export async function updateNotification(
  institutionId: string,
  notificationId: string,
  data: {
    title?: string;
    message?: string;
    category?: string;
  }
) {
  const existing = await db.notification.findFirst({
    where: { id: notificationId, institutionId },
  });
  if (!existing) {
    throw new Error("Notification not found or access denied.");
  }

  return await db.notification.update({
    where: { id: notificationId },
    data: {
      ...(data.title ? { title: data.title } : {}),
      ...(data.message ? { message: data.message } : {}),
      ...(data.category ? { category: data.category } : {}),
    },
  });
}

export async function deleteNotification(
  institutionId: string,
  notificationId: string
) {
  const existing = await db.notification.findFirst({
    where: { id: notificationId, institutionId },
  });
  if (!existing) {
    throw new Error("Notification not found or access denied.");
  }

  return await db.$transaction(async (tx) => {
    await tx.notificationRecipient.deleteMany({
      where: { notificationId },
    });
    return await tx.notification.delete({
      where: { id: notificationId },
    });
  });
}

// ----------------------------------------------------------------------------
// 23. APPROVAL REQUESTS
// ----------------------------------------------------------------------------

export async function getApprovalRequests(institutionId: string, status?: string) {
  try {
    const list = await db.approvalRequest.findMany({
      where: {
        institutionId,
        ...(status ? { status } : {}),
      },
      include: {
        user: true,
        reviewedByUser: true,
      },
      orderBy: { createdAt: "desc" },
    });

    const profileUserIds = Array.from(
      new Set(
        list
          .filter((item) => item.requestType === "PROFILE_CORRECTION")
          .map((item) => item.userId),
      ),
    );
    const profileStudents = profileUserIds.length
      ? await db.student.findMany({
          where: { institutionId, userId: { in: profileUserIds } },
          select: {
            id: true,
            userId: true,
            fullName: true,
            firstName: true,
            lastName: true,
            rollNumber: true,
            admissionNumber: true,
          },
        })
      : [];
    const studentByUserId = new Map(
      profileStudents.filter((s) => s.userId).map((s) => [s.userId as string, s]),
    );
    const enrichedList = list.map((item) => {
      if (item.requestType !== "PROFILE_CORRECTION") return item;
      const student = studentByUserId.get(item.userId) || null;
      return {
        ...item,
        studentProfile: student
          ? {
              id: student.id,
              fullName:
                student.fullName ||
                [student.firstName, student.lastName].filter(Boolean).join(" "),
              rollNumber: student.rollNumber,
              admissionNumber: student.admissionNumber,
            }
          : null,
        profileCorrectionSummary: parseProfileCorrectionSummary(item.requestedDataJson),
      };
    });

    // Also query admission applications from admission_applications
    let admissionWhere: any = { institutionId };
    if (status) {
      if (status === "PENDING") {
        admissionWhere.status = { in: ["SUBMITTED", "UNDER_REVIEW"] };
      } else if (status === "APPROVED") {
        admissionWhere.status = "APPROVED";
      } else if (status === "REJECTED") {
        admissionWhere.status = "REJECTED";
      } else {
        admissionWhere.status = status;
      }
    }

    const hasDepartmentColumn = await hasAdmissionApplicationDepartmentColumn();
    const admissions = hasDepartmentColumn
      ? await db.admissionApplication.findMany({
          where: admissionWhere,
          include: {
            course: { select: { id: true, name: true, code: true } },
            academicYear: { select: { id: true, name: true } },
            department: { select: { id: true, name: true, code: true } },
          },
          orderBy: { createdAt: "desc" },
        })
      : await db.admissionApplication.findMany({
          where: admissionWhere,
          select: {
            ...LEGACY_ADMISSION_APPLICATION_SCALAR_SELECT,
            course: { select: { id: true, name: true, code: true } },
            academicYear: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: "desc" },
        });

    const storedDocsMap =
      admissions.length > 0
        ? await getStoredAdmissionDocumentsMap(institutionId)
        : new Map<string, any[]>();
    let extraMap = new Map<string, any>();
    if (admissions.length > 0) {
      try {
        const extraRows: any[] = await db.$queryRaw`
          SELECT
            a.id,
            to_jsonb(a)->>'remarks' AS remarks,
            to_jsonb(a)->>'guardianOccupation' AS "guardianOccupation"
          FROM public.admission_applications AS a
          WHERE a."institutionId" = ${institutionId}
        `;
        for (const row of extraRows) {
          extraMap.set(row.id, row);
        }
      } catch {}
    }

    const admissionApprovalItems = admissions.map((app) => {
      const extra = extraMap.get(app.id);
      const storedDocs = storedDocsMap.get(app.id);
      const parsedDocs = storedDocs ? toClientAdmissionDocumentList(storedDocs, app.id) : null;

      return {
        id: app.id,
        institutionId: app.institutionId,
        requestType: "STUDENT_ADMISSION",
        status: app.status === "SUBMITTED" || app.status === "UNDER_REVIEW" ? "PENDING" : app.status,
        title: `Admission Application: ${app.fullName}`,
        description: `Application #${app.applicationNumber} â€¢ Course: ${app.course?.name || "General"} (${app.academicYear?.name || "Academic Year"})`,
        adminRemarks: extra?.remarks || (app as any).remarks || undefined,
        createdAt: app.createdAt,
        reviewedAt: (app as any).reviewedAt || undefined,
        isAdmissionApplication: true,
        user: {
          id: app.id,
          fullName: app.fullName,
          name: app.fullName,
          email: app.email,
          role: "APPLICANT",
        },
        details: {
          applicationNumber: app.applicationNumber,
          email: app.email,
          phone: app.phone,
          courseId: app.courseId,
          courseName: app.course?.name,
          departmentId: (app as any).departmentId || (app as any).department?.id || undefined,
          departmentName: (app as any).department?.name || undefined,
          academicYearId: app.academicYearId,
          academicYearName: app.academicYear?.name,
          gender: app.gender,
          dob: app.dob,
          addressLine: app.addressLine,
          city: app.city,
          guardianName: app.guardianName,
          guardianPhone: app.guardianPhone,
          guardianEmail: app.guardianEmail,
          guardianRelationship: app.guardianRelationship,
          guardianOccupation: extra?.guardianOccupation || null,
          documents: parsedDocs,
          convertedStudentId: app.convertedStudentId,
        },
      };
    });

    return [...admissionApprovalItems, ...(enrichedList || [])].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  } catch (err: any) {
    console.error("Approval requests database query error:", err.message);
    throw new Error(`Failed to load approval requests from database: ${err.message}`);
  }
}

export async function processApprovalRequest(
  institutionId: string,
  requestId: string,
  status: "APPROVED" | "REJECTED",
  adminRemarks?: string,
  reviewerUserId?: string
) {
  if (status !== "APPROVED" && status !== "REJECTED") {
    throw new Error("Invalid status decision. Must be APPROVED or REJECTED.");
  }

  // 1. Check if requestId belongs to admission_applications (legacy-safe when departmentId column is absent)
  const hasDepartmentColumnOutsideTx = await hasAdmissionApplicationDepartmentColumn();
  const admissionApp = hasDepartmentColumnOutsideTx
    ? await db.admissionApplication.findFirst({
        where: { id: requestId, institutionId },
        include: { course: true, academicYear: true, department: true },
      })
    : await db.admissionApplication.findFirst({
        where: { id: requestId, institutionId },
        select: LEGACY_ADMISSION_APPLICATION_SELECT,
      });

  if (admissionApp) {
    try {
      const extraRows: any[] = await db.$queryRaw`
        SELECT
          to_jsonb(a)->>'remarks' AS remarks,
          to_jsonb(a)->>'guardianOccupation' AS "guardianOccupation"
        FROM public.admission_applications AS a
        WHERE a.id = ${admissionApp.id} AND a."institutionId" = ${institutionId}
      `;
      if (extraRows && extraRows.length > 0) {
        (admissionApp as any).guardianOccupation = extraRows[0].guardianOccupation;
        (admissionApp as any).remarks = extraRows[0].remarks;
      }
    } catch {}

    // Idempotent handling if already decided
    if (admissionApp.status === "APPROVED") {
      if (status === "APPROVED") {
        const student = admissionApp.convertedStudentId
          ? await db.student.findUnique({
              where: { id: admissionApp.convertedStudentId },
            })
          : await db.student.findFirst({
              where: { institutionId, email: admissionApp.email.toLowerCase() },
            });
        return {
          ...admissionApp,
          requestType: "STUDENT_ADMISSION",
          isAdmissionApplication: true,
          student,
          alreadyApproved: true,
        };
      }
      throw new Error(
        `Cannot decide application ${admissionApp.applicationNumber}: application has already been APPROVED.`
      );
    }

    if (admissionApp.status === "REJECTED") {
      if (status === "REJECTED") {
        return {
          ...admissionApp,
          requestType: "STUDENT_ADMISSION",
          isAdmissionApplication: true,
          alreadyRejected: true,
        };
      }
      throw new Error(
        `Cannot decide application ${admissionApp.applicationNumber}: application has already been REJECTED.`
      );
    }

    if (admissionApp.status !== "SUBMITTED" && admissionApp.status !== "UNDER_REVIEW") {
      throw new Error(
        `Cannot decide application ${admissionApp.applicationNumber}: current status is already ${admissionApp.status}. Only PENDING applications can be adjudicated.`
      );
    }

    if (status === "REJECTED") {
      const rejectUpdate = await db.admissionApplication.updateMany({
        where: {
          id: requestId,
          institutionId,
          status: { in: ["SUBMITTED", "UNDER_REVIEW"] },
        },
        data: {
          status: "REJECTED",
        },
      });
      if (rejectUpdate.count === 0) {
        throw new Error("Application status changed during adjudication. Please refresh.");
      }
      const updated = hasDepartmentColumnOutsideTx
        ? await db.admissionApplication.findFirst({
            where: { id: requestId, institutionId },
            include: { course: true, academicYear: true, department: true },
          })
        : await db.admissionApplication.findFirst({
            where: { id: requestId, institutionId },
            select: LEGACY_ADMISSION_APPLICATION_SELECT,
          });

      try {
        await db.$executeRaw`
          UPDATE admission_applications SET remarks = ${adminRemarks || "Application rejected by administration."}, "reviewedByUserId" = ${reviewerUserId || null}, "reviewedAt" = NOW() WHERE id = ${requestId}
        `;
      } catch {}

      await recordAuditLog(db, {
        institutionId,
        userId: reviewerUserId || null,
        actorUserId: reviewerUserId || null,
        action: "ADMISSION_REJECTED",
        entityType: "ADMISSION_APPLICATION",
        entityId: requestId,
        newValuesJson: JSON.stringify({ status: "REJECTED", remarks: adminRemarks }),
      });

      return {
        ...updated,
        requestType: "STUDENT_ADMISSION",
        isAdmissionApplication: true,
      };
    }

    // Status is APPROVED: Execute Atomic Student & User Provisioning
    const result = await db.$transaction(async (tx) => {
      await lockAdmissionForUpdate(tx, requestId, institutionId);
      await acquireInstitutionAdvisoryLock(tx, institutionId, "student_number");

      // Re-validate and ensure exclusive processing
      const hasDepartmentColumnInTx = await hasAdmissionApplicationDepartmentColumn(tx);
      const app = await tx.admissionApplication.findFirst({
        where: { id: requestId, institutionId },
        select: hasDepartmentColumnInTx
          ? { ...LEGACY_ADMISSION_APPLICATION_SCALAR_SELECT, departmentId: true }
          : LEGACY_ADMISSION_APPLICATION_SCALAR_SELECT,
      });
      if (!app || (app.status !== "SUBMITTED" && app.status !== "UNDER_REVIEW")) {
        if (app?.status === "APPROVED") {
          const student = app.convertedStudentId
            ? await tx.student.findUnique({ where: { id: app.convertedStudentId } })
            : null;
          return {
            student,
            user: null,
            enrollment: null,
            application: app,
            isExisting: true,
          };
        }
        throw new Error("Application status changed during adjudication. Please refresh.");
      }

      const applicantEmail = app.email.trim().toLowerCase();

      // Check globally if user account with same email already exists
      let userRecord = await tx.user.findUnique({
        where: { email: applicantEmail },
        include: { studentProfile: true },
      });

      // Tenant isolation: if user is registered under another institution, reject with clear actionable conflict
      if (userRecord && userRecord.institutionId && userRecord.institutionId !== institutionId) {
        const conflictErr = new Error(
          `Cannot approve application: An account with email "${applicantEmail}" is registered under another institution. Multi-tenant email conflict must be resolved by administration.`
        );
        (conflictErr as any).statusCode = 409;
        throw conflictErr;
      }

      // Role conflict safeguard: user already exists in same institution with non-student role
      if (userRecord && userRecord.role && userRecord.role !== "STUDENT") {
        const roleErr = new Error(
          `Cannot approve application: An account with email "${applicantEmail}" already exists with role "${userRecord.role}".`
        );
        (roleErr as any).statusCode = 409;
        throw roleErr;
      }

      let isExistingStudent = false;
      let student = userRecord?.studentProfile || null;

      if (userRecord) {
        // Link user to this institution if previously unassociated
        if (!userRecord.institutionId) {
          userRecord = await tx.user.update({
            where: { id: userRecord.id },
            data: { institutionId, role: "STUDENT" },
            include: { studentProfile: true },
          });
        }

        if (student) {
          // Verify student tenant isolation
          if (student.institutionId !== institutionId) {
            const studentTenantErr = new Error(
              `Cannot approve application: Student profile for email "${applicantEmail}" belongs to another institution.`
            );
            (studentTenantErr as any).statusCode = 409;
            throw studentTenantErr;
          }
          isExistingStudent = true;
        }
      } else {
        // Create brand new User login account (dormant until password setup link redeemed)
        userRecord = await tx.user.create({
          data: {
            institutionId,
            email: applicantEmail,
            fullName: app.fullName,
            role: "STUDENT",
            status: "ACTIVE",
            isActive: false, // Dormant until password setup token is redeemed
          },
          include: { studentProfile: true },
        });
      }

      // If student profile does not exist yet, enforce capacity and generate collision-free rollNumber & admissionNumber
      if (!student) {
        await assertStudentRegistrationCapacity(tx, institutionId);
        const existingStudentCount = await tx.student.count({
          where: { institutionId },
        });
        const yearPrefix = new Date().getFullYear().toString().slice(-2);
        const courseCode =
          admissionApp.course?.code?.replace(/[^a-zA-Z0-9]/g, "").slice(0, 4).toUpperCase() || "GEN";

        let seq = existingStudentCount + 1;
        let rollNumber = `${yearPrefix}${courseCode}${String(seq).padStart(4, "0")}`;
        while (await tx.student.findFirst({ where: { institutionId, rollNumber }, select: { id: true } })) {
          seq++;
          rollNumber = `${yearPrefix}${courseCode}${String(seq).padStart(4, "0")}`;
        }

        let admSeq = seq;
        let admissionNumber = `ADM-${new Date().getFullYear()}-${String(admSeq).padStart(4, "0")}`;
        while (await tx.student.findFirst({ where: { institutionId, admissionNumber }, select: { id: true } })) {
          admSeq++;
          admissionNumber = `ADM-${new Date().getFullYear()}-${String(admSeq).padStart(4, "0")}`;
        }

        const applicantDob = app.dob ? new Date(app.dob) : new Date(2005, 0, 1);
        const applicantGender = (app.gender ? String(app.gender).toUpperCase() : "MALE") as any;

        student = await tx.student.create({
          data: {
            institutionId,
            userId: userRecord.id,
            admissionNumber,
            rollNumber,
            firstName: app.firstName,
            lastName: app.lastName,
            fullName: app.fullName || `${app.firstName} ${app.lastName}`.trim(),
            dateOfBirth: applicantDob,
            gender: applicantGender,
            email: applicantEmail,
            phone: app.phone,
            currentCourseId: app.courseId || null,
            currentDepartmentId: (app as any).departmentId || null,
            currentAcademicYearId: app.academicYearId || null,
            currentSemester: 1,
            currentSection: "A",
            status: "ACTIVE",
          },
        });
      }

      if (!student) {
        throw new Error("Failed to create or resolve student record during admission approval.");
      }

      // Create or find Enrollment record
      let enrollment = await tx.enrollment.findFirst({
        where: {
          institutionId,
          studentId: student.id,
          courseId: app.courseId,
          academicYearId: app.academicYearId,
        },
      });

      if (!enrollment) {
        enrollment = await tx.enrollment.create({
          data: {
            institutionId,
            studentId: student.id,
            courseId: app.courseId,
            academicYearId: app.academicYearId,
            semester: 1,
            section: "A",
            status: "ACTIVE",
          },
        });
      }

      // 4. Guardian Provisioning & Student Linking Workflow
      let guardianAccountRecord: any = null;
      let guardianLinkRecord: any = null;

      const gName = (app.guardianName || "").trim();
      const gEmail = (app.guardianEmail || "").trim().toLowerCase();
      const gPhone = (app.guardianPhone || "").trim();
      const gRelation = (app.guardianRelationship || "Guardian").trim();
      const gOccupation = (app as any).guardianOccupation || null;

      if (gName || gEmail || gPhone) {
        let guardianUser: any = null;
        if (gEmail) {
          guardianUser = await tx.user.findUnique({
            where: { email: gEmail },
            include: { guardianAccount: true },
          });

          // Multi-tenant email conflict check
          if (guardianUser && guardianUser.institutionId && guardianUser.institutionId !== institutionId) {
            const conflictErr = new Error(
              `Cannot link guardian: Account with email "${gEmail}" belongs to another institution.`
            );
            (conflictErr as any).statusCode = 409;
            throw conflictErr;
          }

          if (
            guardianUser &&
            guardianUser.role &&
            guardianUser.role !== "PARENT" &&
            guardianUser.role !== "GUARDIAN"
          ) {
            console.warn(
              `[processApprovalRequest] Guardian email ${gEmail} exists with role "${guardianUser.role}". Linking student without role mutation.`
            );
          }
        }

        // If no user by email, search existing guardian account in this institution by phone and full name
        if (!guardianUser && gPhone && gName) {
          const existingGa = await tx.guardianAccount.findFirst({
            where: {
              institutionId,
              phone: gPhone,
              fullName: { equals: gName, mode: "insensitive" },
            },
            include: { user: true },
          });
          if (existingGa) {
            guardianAccountRecord = existingGa;
            guardianUser = existingGa.user;
          }
        }

        // If no user found, create dormant PARENT user
        if (!guardianUser) {
          await assertUserRegistrationCapacity(tx, institutionId);
          const effectiveEmail =
            gEmail || `guardian_${institutionId.slice(0, 8)}_${student.id.slice(0, 8)}@guardian.internal`;

          guardianUser = await tx.user.create({
            data: {
              institutionId,
              email: effectiveEmail,
              fullName: gName || "Guardian",
              phone: gPhone || null,
              role: "PARENT",
              status: "INACTIVE",
              isActive: false,
              passwordHash: null,
            },
            include: { guardianAccount: true },
          });
        }

        // Resolve or create GuardianAccount
        if (!guardianAccountRecord) {
          if (guardianUser.guardianAccount) {
            guardianAccountRecord = guardianUser.guardianAccount;
          } else {
            guardianAccountRecord = await tx.guardianAccount.findFirst({
              where: { userId: guardianUser.id, institutionId },
            });
          }
        }

        if (!guardianAccountRecord) {
          guardianAccountRecord = await tx.guardianAccount.create({
            data: {
              institutionId,
              userId: guardianUser.id,
              fullName: gName || guardianUser.fullName || "Guardian",
              phone: gPhone || guardianUser.phone || "",
              relationship: gRelation,
              occupation: gOccupation,
            },
          });
        } else {
          // Update contact / occupation info
          guardianAccountRecord = await tx.guardianAccount.update({
            where: { id: guardianAccountRecord.id },
            data: {
              fullName: gName || guardianAccountRecord.fullName,
              phone: gPhone || guardianAccountRecord.phone,
              relationship: gRelation || guardianAccountRecord.relationship,
              ...(gOccupation ? { occupation: gOccupation } : {}),
            },
          });
        }

        // Link student to guardian account
        guardianLinkRecord = await tx.guardianLink.upsert({
          where: {
            guardianAccountId_studentId: {
              guardianAccountId: guardianAccountRecord.id,
              studentId: student.id,
            },
          },
          update: {
            relationship: gRelation,
            isVerified: true,
            canAccessPortal: true,
            isPrimary: true,
          },
          create: {
            institutionId,
            guardianAccountId: guardianAccountRecord.id,
            studentId: student.id,
            relationship: gRelation,
            isVerified: true,
            canAccessPortal: true,
            isPrimary: true,
          },
        });
      }

      // Update Admission Application to APPROVED with converted student link
      const updatedApp = await tx.admissionApplication.update({
        where: { id: requestId },
        data: {
          status: "APPROVED",
          convertedStudentId: student.id,
        },
        select: hasDepartmentColumnInTx
          ? { ...LEGACY_ADMISSION_APPLICATION_SCALAR_SELECT, departmentId: true }
          : LEGACY_ADMISSION_APPLICATION_SCALAR_SELECT,
      });

      let effectiveReviewerUserId = reviewerUserId || null;
      if (effectiveReviewerUserId) {
        try {
          const reviewerExists = await tx.user.findUnique({
            where: { id: effectiveReviewerUserId },
            select: { id: true },
          });
          if (!reviewerExists) {
            effectiveReviewerUserId = null;
          }
        } catch {
          effectiveReviewerUserId = null;
        }
      }

      // Audit log
      await recordAuditLog(tx, {
        institutionId,
        userId: userRecord.id,
        actorUserId: effectiveReviewerUserId,
        action: "ADMISSION_APPROVED",
        entityType: "STUDENT",
        entityId: student.id,
        newValuesJson: JSON.stringify({
          rollNumber: student.rollNumber,
          admissionNumber: student.admissionNumber,
          courseId: app.courseId,
          applicationNumber: app.applicationNumber,
          isExistingStudent,
          guardianAccountId: guardianAccountRecord?.id || null,
        }),
      });

      return {
        student,
        user: userRecord,
        enrollment,
        application: updatedApp,
        isExisting: isExistingStudent,
        guardianAccount: guardianAccountRecord,
        guardianLink: guardianLinkRecord,
      };
    }, { timeout: 30000, maxWait: 10000 });

    // Outside transaction: Non-blocking remarks/reviewer metadata sync (columns may not exist pre-migration)
    try {
      await db.$executeRaw`
        UPDATE admission_applications
        SET remarks = ${adminRemarks || "Application approved. Student enrolled."}, "reviewedByUserId" = ${reviewerUserId || null}, "reviewedAt" = NOW()
        WHERE id = ${requestId} AND "institutionId" = ${institutionId}
      `;
    } catch (err: any) {
      console.warn("[processApprovalRequest] Non-blocking remarks/reviewer metadata sync:", err?.message || err);
    }

    // Outside transaction: Welcome Email Dispatch
    let invitationSent = false;
    let invitationError: string | null = null;
    if (result.user && (!result.user.passwordHash || !result.user.isActive || !result.isExisting)) {
      try {
        const setupToken = await signPasswordSetupToken({
          userId: result.user.id,
          email: result.user.email,
          institutionId,
          passwordHash: result.user.passwordHash || null,
        });

        const appUrl = getAppBaseUrl();
        const setupUrl = `${appUrl}/auth/setup-password?token=${encodeURIComponent(setupToken)}`;
        const inst = await db.institution.findUnique({
          where: { id: institutionId },
          select: { name: true },
        });

        const emailRes = await sendRoleCredentialInvitation(
          { email: result.user.email, name: result.student?.fullName || undefined },
          {
            setupUrl,
            institutionName: inst?.name || "Campus Administration",
            expiresIn: "24 hours",
            role: "STUDENT",
            loginUrl: `${appUrl}/login`,
            username: result.user.email,
          }
        );
        invitationSent = emailRes.success;
        if (!emailRes.success) {
          invitationError = (emailRes as any).error || "Failed to dispatch email";
        }
      } catch (emailErr: any) {
        invitationError = emailErr.message;
        console.warn("Welcome email non-blocking dispatch note:", emailErr.message);
      }
    }

    // In-App Welcome Notification for newly admitted student
    if (result.user?.id && !result.isExisting) {
      try {
        await sendNotification({
          institutionId,
          title: "Welcome to SST-ERP Student Portal",
          message: `Welcome, ${result.student?.fullName || "Student"}! Your admission has been approved and your student portal account is ready.`,
          category: "ACADEMIC",
          audienceRole: "STUDENT",
          recipientUserIds: [result.user.id],
        });
      } catch (notifErr: any) {
        console.warn("[processApprovalRequest] Welcome notification warning:", notifErr?.message || notifErr);
      }
    }

    return {
      ...result.application,
      requestType: "STUDENT_ADMISSION",
      isAdmissionApplication: true,
      student: result.student,
      guardianAccount: result.guardianAccount,
      guardianLink: result.guardianLink,
      invitationSent,
      invitationError,
    };
  }

  // 2. Standard approval_requests table processing (atomic transaction for PROFILE_CORRECTION)
  const existingReq = await db.approvalRequest.findFirst({
    where: { id: requestId, institutionId },
  });
  if (!existingReq) {
    throw new Error("Approval request not found or does not belong to this institution.");
  }
  if (existingReq.status !== "PENDING") {
    throw new Error(
      `Cannot decide request ${requestId}: status is already ${existingReq.status}. Only PENDING requests can be adjudicated.`
    );
  }

  const reviewedAt = new Date();
  const updatedReq = await db.$transaction(
    async (tx) => {
      const claim = await tx.approvalRequest.updateMany({
        where: { id: requestId, institutionId, status: "PENDING" },
        data: {
          status,
          adminRemarks,
          reviewedByUserId: reviewerUserId,
          reviewedAt,
        },
      });
      if (claim.count === 0) {
        throw new Error(
          `Cannot decide request ${requestId}: status is already processed.`
        );
      }

      if (existingReq.requestType === "RESOURCE_BOOKING") {
        try {
          const payload = JSON.parse(existingReq.requestedDataJson || "{}");
          if (payload.bookingId) {
            await tx.resourceBooking.updateMany({
              where: { id: payload.bookingId, institutionId },
              data: { status },
            });
          }
        } catch {}
      }

      if (status === "APPROVED" && existingReq.requestType === "PROFILE_CORRECTION") {
        await applyProfileCorrectionInTransaction(tx, {
          institutionId,
          requestUserId: existingReq.userId,
          requestedDataJson: existingReq.requestedDataJson,
        });
      }

      return {
        ...existingReq,
        status,
        adminRemarks: adminRemarks ?? existingReq.adminRemarks,
        reviewedByUserId: reviewerUserId ?? existingReq.reviewedByUserId,
        reviewedAt,
      };
    },
    { maxWait: 5000, timeout: 15000 }
  );

  if (updatedReq?.userId) {
    try {
      await sendNotification({
        institutionId,
        title: `Request ${status}: ${updatedReq.title}`,
        message: `Your request (${updatedReq.title}) has been ${status.toLowerCase()} by administration.${adminRemarks ? ` Remarks: ${adminRemarks}` : ""}`,
        category: "SYSTEM",
        audienceRole: "STUDENT",
        recipientUserIds: [updatedReq.userId],
      });
    } catch (notifErr: any) {
      console.warn("[processApprovalRequest] Decision notification warning:", notifErr?.message || notifErr);
    }
  }
  return updatedReq;
}

export async function archiveOrDeleteStudent(
  institutionId: string,
  studentId: string,
  mode: "ARCHIVE" | "DELETE" = "ARCHIVE"
) {
  const student = await db.student.findFirst({
    where: { id: studentId, institutionId },
  });

  if (!student) {
    throw new Error("Student not found or access denied.");
  }

  // Check for tenant-scoped dependent records without swallowing errors
  const dependentChecks: Array<{ label: string; check: () => Promise<number> }> = [
    { label: "attendance records", check: () => db.attendanceRecord.count({ where: { studentId, institutionId } }) },
    { label: "fee payment records", check: () => db.feePayment.count({ where: { studentId, institutionId } }) },
    { label: "fee invoice records", check: () => db.feeInvoice.count({ where: { studentId, institutionId } }) },
    { label: "examination results", check: () => db.examResult.count({ where: { studentId, institutionId } }) },
    { label: "enrollment records", check: () => db.enrollment.count({ where: { studentId, institutionId } }) },
    { label: "assessment records", check: () => db.assessmentRecord.count({ where: { studentId, institutionId } }) },
  ];

  let hasHistoricalRecords = false;
  let dependentReason = "";

  for (const dep of dependentChecks) {
    const count = await dep.check();
    if (count > 0) {
      hasHistoricalRecords = true;
      dependentReason = dep.label;
      break;
    }
  }

  if (hasHistoricalRecords && mode === "DELETE") {
    throw new Error(
      `Cannot permanently delete student ${student.fullName}: dependent ${dependentReason} exist. Student must be ARCHIVED to preserve historical academic and financial integrity.`
    );
  }

  const settingKey = `archived_students:${institutionId}`;
  const nowIso = new Date().toISOString();

  // Soft-delete / Archive using valid StudentStatus enum ("INACTIVE") + PlatformSetting registry
  const updated = await db.$transaction(async (tx) => {
    const setting = await tx.platformSetting
      .findUnique({ where: { key: settingKey } })
      .catch(() => null);
    const archivedList: any[] = Array.isArray(setting?.value)
      ? (setting?.value as any[])
      : [];

    const newArchivedRecord = {
      id: student.id,
      userId: student.userId || null,
      rollNumber: student.rollNumber,
      fullName: student.fullName,
      archivedAt: nowIso,
      mode,
    };

    const nextList = [
      ...archivedList.filter(
        (a: any) => a.id !== student.id && (!student.userId || a.id !== student.userId)
      ),
      newArchivedRecord,
    ];

    await tx.platformSetting.upsert({
      where: { key: settingKey },
      create: {
        key: settingKey,
        value: nextList,
        description: `Archived students for institution ${institutionId}`,
      },
      update: {
        value: nextList,
      },
    });

    await tx.student.updateMany({
      where: { id: studentId, institutionId },
      data: {
        status: "INACTIVE",
      },
    });

    if (student.userId) {
      await tx.user.updateMany({
        where: { id: student.userId, institutionId },
        data: { isActive: false, status: "INACTIVE" },
      });
    }

    await recordAuditLog(tx, {
      institutionId,
      userId: student.userId || null,
      actorUserId: null,
      action: "STUDENT_ARCHIVED",
      entityType: "STUDENT",
      entityId: studentId,
      newValuesJson: JSON.stringify({ status: "INACTIVE", isArchived: true, mode }),
    });

    const refreshed = await tx.student.findFirst({
      where: { id: studentId, institutionId },
    });
    return {
      ...(refreshed || { ...student, status: "INACTIVE" }),
      isArchived: true,
    };
  });

  return updated;
}

export async function restoreStudent(
  institutionId: string,
  studentId: string,
  actorUserId?: string
) {
  const student = await db.student.findFirst({
    where: { id: studentId, institutionId },
  });

  if (!student) {
    throw new Error("Student not found or access denied.");
  }

  const settingKey = `archived_students:${institutionId}`;
  const setting = await db.platformSetting
    .findUnique({ where: { key: settingKey } })
    .catch(() => null);
  const archivedList: any[] = Array.isArray(setting?.value)
    ? (setting?.value as any[])
    : [];

  const isInArchiveList = archivedList.some(
    (a: any) => a.id === student.id || (student.userId && a.id === student.userId)
  );
  const isInactiveStatus =
    (student.status as string) === "INACTIVE" ||
    (student.status as string) === "ARCHIVED" ||
    (student.status as string) === "Archived";

  if (!isInArchiveList && !isInactiveStatus) {
    return {
      success: true,
      message: "Student is not archived.",
      alreadyActive: true,
      data: student,
    };
  }

  const updated = await db.$transaction(async (tx) => {
    if (isInArchiveList) {
      const nextList = archivedList.filter(
        (a: any) => a.id !== student.id && (!student.userId || a.id !== student.userId)
      );
      await tx.platformSetting.upsert({
        where: { key: settingKey },
        create: {
          key: settingKey,
          value: nextList,
          description: `Archived students for institution ${institutionId}`,
        },
        update: {
          value: nextList,
        },
      });
    }

    await tx.student.updateMany({
      where: { id: studentId, institutionId },
      data: {
        status: "ACTIVE",
      },
    });

    if (student.userId) {
      await tx.user.updateMany({
        where: { id: student.userId, institutionId },
        data: { isActive: true, status: "ACTIVE" },
      });
    }

    await recordAuditLog(tx, {
      institutionId,
      userId: student.userId || null,
      actorUserId: actorUserId || null,
      action: "STUDENT_RESTORED",
      entityType: "STUDENT",
      entityId: studentId,
      newValuesJson: JSON.stringify({
        status: "ACTIVE",
        restoredAt: new Date().toISOString(),
        portalAccessRequiresSetup: true,
      }),
    });

    return await tx.student.findFirst({
      where: { id: studentId, institutionId },
    });
  });

  return {
    success: true,
    message: `Student ${student.fullName} successfully restored to active directory.`,
    data: updated,
  };
}

// ----------------------------------------------------------------------------
// 23b. TEACHER ARCHIVE & RESTORE
// ----------------------------------------------------------------------------

export async function getTeacherDependencies(institutionId: string, staffId: string) {
  const user = await db.user.findFirst({
    where: {
      id: staffId,
      institutionId,
    },
    include: {
      teacherProfile: true,
    },
  });

  if (!user) {
    throw new Error("Staff member not found or access denied.");
  }

  const teacherProfileId = user.teacherProfile?.id;
  // Omit `status: "ACTIVE"` from Prisma `where` to avoid casting to non-existent public.TimetableSlotStatus enum
  const allSlots = await db.timetableSlot.findMany({
    where: {
      institutionId,
      OR: [
        ...(teacherProfileId ? [{ teacherId: teacherProfileId }] : []),
        { staffId: user.id },
      ],
    },
    include: {
      subject: true,
      course: true,
    },
  });
  const activeSlots = allSlots.filter(
    (s) => !s.status || String(s.status).toUpperCase() === "ACTIVE"
  );

  return {
    user,
    teacherProfile: user.teacherProfile,
    activeSlots: activeSlots.map((s) => ({
      id: s.id,
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime,
      endTime: s.endTime,
      roomNumber: s.roomNumber,
      subjectName: s.subject?.name || "Subject",
      courseName: s.course?.name || "Course",
      section: s.section,
    })),
    hasActiveAssignments: activeSlots.length > 0,
  };
}

export async function archiveTeacher(
  institutionId: string,
  staffId: string,
  actorUserId?: string,
  forceWithAssignments: boolean = false
) {
  const { user, teacherProfile, activeSlots, hasActiveAssignments } =
    await getTeacherDependencies(institutionId, staffId);

  // If teacher has active teaching assignments, require explicit force/reassignment
  if (hasActiveAssignments && !forceWithAssignments) {
    const conflictErr = new Error(
      `Cannot archive teacher "${user.fullName}": ${activeSlots.length} active teaching assignment(s) exist. Reassign timetable slots before completing archival.`
    );
    (conflictErr as any).statusCode = 409;
    (conflictErr as any).hasActiveAssignments = true;
    (conflictErr as any).activeSlots = activeSlots;
    throw conflictErr;
  }

  const settingKey = `archived_staff:${institutionId}`;
  const setting = await db.platformSetting
    .findUnique({ where: { key: settingKey } })
    .catch(() => null);

  const archivedList: any[] = Array.isArray(setting?.value)
    ? (setting?.value as any[])
    : [];

  const isAlreadyArchived = archivedList.some(
    (a: any) =>
      a.id === user.id || (teacherProfile && a.id === teacherProfile.id)
  );

  if (isAlreadyArchived) {
    return {
      success: true,
      message: `Teacher "${user.fullName}" is already archived.`,
      alreadyArchived: true,
    };
  }

  const nowIso = new Date().toISOString();
  const newArchivedRecord = {
    id: user.id,
    teacherId: teacherProfile?.id || null,
    employeeId: teacherProfile?.employeeId || null,
    fullName: user.fullName,
    email: user.email,
    archivedAt: nowIso,
    archivedBy: actorUserId || "INSTITUTION_ADMIN",
    activeSlotCount: activeSlots.length,
  };

  const nextList = [
    ...archivedList.filter(
      (a: any) => a.id !== user.id && (!teacherProfile || a.id !== teacherProfile.id)
    ),
    newArchivedRecord,
  ];

  await db.$transaction(async (tx) => {
    // 1. Revoke portal login access safely
    await tx.user.updateMany({
      where: { id: user.id, institutionId },
      data: {
        isActive: false,
        status: "INACTIVE",
      },
    });

    // 2. Persist in tenant-isolated PlatformSetting
    await tx.platformSetting.upsert({
      where: { key: settingKey },
      create: {
        key: settingKey,
        value: nextList,
        description: `Archived staff for institution ${institutionId}`,
      },
      update: {
        value: nextList,
      },
    });

    // 3. Record audit log
    await recordAuditLog(tx, {
      institutionId,
      userId: user.id,
      actorUserId: actorUserId || null,
      action: "TEACHER_ARCHIVED",
      entityType: "TEACHER",
      entityId: teacherProfile?.id || user.id,
      newValuesJson: JSON.stringify({
        status: "ARCHIVED",
        isActive: false,
        archivedAt: nowIso,
        activeSlotCount: activeSlots.length,
      }),
    });
  });

  return {
    success: true,
    message: `Teacher "${user.fullName}" archived safely. Historical academic, attendance, and exam records remain permanently preserved.`,
    data: newArchivedRecord,
  };
}

export async function restoreTeacher(
  institutionId: string,
  staffId: string,
  actorUserId?: string
) {
  const user = await db.user.findFirst({
    where: {
      id: staffId,
      institutionId,
    },
    include: {
      teacherProfile: true,
    },
  });

  if (!user) {
    throw new Error("Staff member not found or access denied.");
  }

  const settingKey = `archived_staff:${institutionId}`;
  const setting = await db.platformSetting
    .findUnique({ where: { key: settingKey } })
    .catch(() => null);

  const archivedList: any[] = Array.isArray(setting?.value)
    ? (setting?.value as any[])
    : [];

  const isArchived = archivedList.some(
    (a: any) =>
      a.id === user.id || (user.teacherProfile && a.id === user.teacherProfile.id)
  );

  if (!isArchived) {
    return {
      success: true,
      message: `Teacher "${user.fullName}" is not archived.`,
      notArchived: true,
    };
  }

  const nextList = archivedList.filter(
    (a: any) =>
      a.id !== user.id && (!user.teacherProfile || a.id !== user.teacherProfile.id)
  );

  await db.$transaction(async (tx) => {
    // 1. Remove from archived set
    await tx.platformSetting.upsert({
      where: { key: settingKey },
      create: {
        key: settingKey,
        value: nextList,
        description: `Archived staff for institution ${institutionId}`,
      },
      update: {
        value: nextList,
      },
    });

    // 2. Security: Portal access is NOT automatically re-enabled

    // 3. Record audit log
    await recordAuditLog(tx, {
      institutionId,
      userId: user.id,
      actorUserId: actorUserId || null,
      action: "TEACHER_RESTORED",
      entityType: "TEACHER",
      entityId: user.teacherProfile?.id || user.id,
      newValuesJson: JSON.stringify({
        status: "RESTORED",
        restoredAt: new Date().toISOString(),
        portalAccessRequiresAuthorization: true,
      }),
    });
  });

  return {
    success: true,
    message: `Teacher "${user.fullName}" restored successfully. Portal access requires fresh credential activation.`,
  };
}

// ----------------------------------------------------------------------------
// 23c. PARENT / GUARDIAN ARCHIVE & RESTORE
// ----------------------------------------------------------------------------

export async function getGuardianDependencies(institutionId: string, guardianId: string) {
  const guardianAccount = await db.guardianAccount.findFirst({
    where: {
      institutionId,
      OR: [{ id: guardianId }, { userId: guardianId }],
    },
    include: {
      guardianLinks: {
        include: { student: true },
      },
      user: true,
    },
  });

  if (!guardianAccount) {
    throw new Error("Guardian not found or access denied.");
  }

  const linkedStudents = guardianAccount.guardianLinks.map((gl) => ({
    studentId: gl.studentId,
    fullName: gl.student?.fullName || "Student",
    rollNumber: gl.student?.rollNumber || "N/A",
    admissionNumber: gl.student?.admissionNumber || "N/A",
    relationship: gl.relationship,
    status: gl.student?.status || "ACTIVE",
    canAccessPortal: gl.canAccessPortal,
  }));

  const activeStudents = linkedStudents.filter(
    (s) => (s.status as string) === "ACTIVE" || (s.status as string) === "Active"
  );

  return {
    guardianAccount,
    linkedStudents,
    activeStudents,
    hasActiveStudents: activeStudents.length > 0,
  };
}

export async function unlinkGuardianFromStudent(
  institutionId: string,
  guardianId: string,
  studentId: string,
  actorUserId?: string
) {
  return db.$transaction(async (tx: any) => {
    let guardianAccount = isValidUuid(guardianId)
      ? await tx.guardianAccount.findFirst({
          where: {
            institutionId,
            OR: [{ id: guardianId }, { userId: guardianId }],
          },
          select: { id: true, userId: true, fullName: true },
        })
      : null;

    if (!guardianAccount && guardianId.startsWith("GRD-")) {
      const suffix = guardianId.slice(4).toLowerCase();
      const candidates = await tx.guardianAccount.findMany({
        where: { institutionId },
        select: { id: true, userId: true, fullName: true },
      });
      guardianAccount = candidates.find((candidate: any) => candidate.id.toLowerCase().endsWith(suffix)) || null;
    }
    let legacyGuardian = guardianAccount?.userId
      ? await tx.guardian.findFirst({
          where: { institutionId, userId: guardianAccount.userId },
          select: { id: true, userId: true, fullName: true },
        })
      : isValidUuid(guardianId)
        ? await tx.guardian.findFirst({ where: { institutionId, id: guardianId }, select: { id: true, userId: true, fullName: true } })
        : null;
    if (!legacyGuardian && !guardianAccount && guardianId.startsWith("GRD-")) {
      const suffix = guardianId.slice(4).toLowerCase();
      const candidates = await tx.guardian.findMany({ where: { institutionId }, select: { id: true, userId: true, fullName: true } });
      legacyGuardian = candidates.find((candidate: any) => candidate.id.toLowerCase().endsWith(suffix)) || null;
    }
    if (!guardianAccount && !legacyGuardian) throw new Error("Guardian not found or access denied.");

    const student = await tx.student.findFirst({
      where: { id: studentId, institutionId },
      select: { id: true, fullName: true },
    });
    if (!student) throw new Error("Student not found or access denied.");

    const [accountLink, legacyLink] = await Promise.all([
      guardianAccount
        ? tx.guardianLink.deleteMany({ where: { institutionId, guardianAccountId: guardianAccount.id, studentId: student.id } })
        : Promise.resolve({ count: 0 }),
      legacyGuardian
        ? tx.studentGuardian.deleteMany({ where: { institutionId, guardianId: legacyGuardian.id, studentId: student.id } })
        : Promise.resolve({ count: 0 }),
    ]);
    const removedCount = accountLink.count + legacyLink.count;

    if (removedCount > 0) {
      await recordAuditLog(tx, {
        institutionId,
        actorUserId: actorUserId || null,
        userId: guardianAccount?.userId || legacyGuardian?.userId,
        action: "GUARDIAN_STUDENT_UNLINKED",
        entityType: "GUARDIAN_LINK",
        entityId: guardianAccount?.id || legacyGuardian?.id,
        newValuesJson: JSON.stringify({ studentId: student.id }),
      });
    }

    return { removedCount, guardianName: guardianAccount?.fullName || legacyGuardian?.fullName, studentName: student.fullName };
  });
}

export async function archiveGuardian(
  institutionId: string,
  guardianId: string,
  actorUserId?: string,
  forceWithActiveStudents: boolean = false
) {
  const { guardianAccount, linkedStudents, activeStudents, hasActiveStudents } =
    await getGuardianDependencies(institutionId, guardianId);

  // If guardian has active linked students and not explicitly confirmed, return detailed conflict
  if (hasActiveStudents && !forceWithActiveStudents) {
    const conflictErr = new Error(
      `Cannot archive guardian "${guardianAccount.fullName}": Guardian is linked to ${activeStudents.length} active student(s) (${activeStudents.map((s) => s.fullName).join(", ")}). Administrator confirmation required.`
    );
    (conflictErr as any).statusCode = 409;
    (conflictErr as any).hasActiveStudents = true;
    (conflictErr as any).linkedStudents = linkedStudents;
    throw conflictErr;
  }

  const settingKey = `archived_guardians:${institutionId}`;
  const setting = await db.platformSetting
    .findUnique({ where: { key: settingKey } })
    .catch(() => null);

  const archivedList: any[] = Array.isArray(setting?.value)
    ? (setting?.value as any[])
    : [];

  const isAlreadyArchived = archivedList.some(
    (a: any) => a.id === guardianAccount.id || a.id === guardianAccount.userId
  );

  if (isAlreadyArchived) {
    return {
      success: true,
      message: `Guardian "${guardianAccount.fullName}" is already archived.`,
      alreadyArchived: true,
    };
  }

  const nowIso = new Date().toISOString();
  const newArchivedRecord = {
    id: guardianAccount.id,
    userId: guardianAccount.userId,
    fullName: guardianAccount.fullName,
    phone: guardianAccount.phone,
    archivedAt: nowIso,
    archivedBy: actorUserId || "INSTITUTION_ADMIN",
    linkedStudentCount: linkedStudents.length,
    activeStudentCount: activeStudents.length,
  };

  const nextList = [
    ...archivedList.filter(
      (a: any) => a.id !== guardianAccount.id && a.id !== guardianAccount.userId
    ),
    newArchivedRecord,
  ];

  await db.$transaction(async (tx) => {
    // 1. Deactivate guardian portal login
    if (guardianAccount.userId) {
      await tx.user.updateMany({
        where: { id: guardianAccount.userId, institutionId },
        data: {
          isActive: false,
          status: "INACTIVE",
        },
      });
    }

    // 2. Revoke portal access permission to student records, preserving relationships
    await tx.guardianLink.updateMany({
      where: {
        guardianAccountId: guardianAccount.id,
        institutionId,
      },
      data: {
        canAccessPortal: false,
      },
    });

    // 3. Persist in tenant-isolated PlatformSetting
    await tx.platformSetting.upsert({
      where: { key: settingKey },
      create: {
        key: settingKey,
        value: nextList,
        description: `Archived guardians for institution ${institutionId}`,
      },
      update: {
        value: nextList,
      },
    });

    // 4. Record audit log
    await recordAuditLog(tx, {
      institutionId,
      userId: guardianAccount.userId || null,
      actorUserId: actorUserId || null,
      action: "GUARDIAN_ARCHIVED",
      entityType: "GUARDIAN",
      entityId: guardianAccount.id,
      newValuesJson: JSON.stringify({
        status: "ARCHIVED",
        archivedAt: nowIso,
        linkedStudentIds: linkedStudents.map((s) => s.studentId),
      }),
    });
  });

  return {
    success: true,
    message: `Guardian "${guardianAccount.fullName}" archived safely. Linked student records and historical relationships remain preserved.`,
    data: newArchivedRecord,
  };
}

export async function restoreGuardian(
  institutionId: string,
  guardianId: string,
  actorUserId?: string
) {
  const guardianAccount = await db.guardianAccount.findFirst({
    where: {
      institutionId,
      OR: [{ id: guardianId }, { userId: guardianId }],
    },
    include: {
      guardianLinks: true,
    },
  });

  if (!guardianAccount) {
    throw new Error("Guardian not found or access denied.");
  }

  const settingKey = `archived_guardians:${institutionId}`;
  const setting = await db.platformSetting
    .findUnique({ where: { key: settingKey } })
    .catch(() => null);

  const archivedList: any[] = Array.isArray(setting?.value)
    ? (setting?.value as any[])
    : [];

  const isArchived = archivedList.some(
    (a: any) => a.id === guardianAccount.id || a.id === guardianAccount.userId
  );

  if (!isArchived) {
    return {
      success: true,
      message: `Guardian "${guardianAccount.fullName}" is not archived.`,
      notArchived: true,
    };
  }

  const nextList = archivedList.filter(
    (a: any) => a.id !== guardianAccount.id && a.id !== guardianAccount.userId
  );

  await db.$transaction(async (tx) => {
    // 1. Remove from archived set
    await tx.platformSetting.upsert({
      where: { key: settingKey },
      create: {
        key: settingKey,
        value: nextList,
        description: `Archived guardians for institution ${institutionId}`,
      },
      update: {
        value: nextList,
      },
    });

    // 2. Restore portal access permissions ONLY on verified links (Requirement 12: Never grant access to every linked student automatically)
    await tx.guardianLink.updateMany({
      where: {
        guardianAccountId: guardianAccount.id,
        institutionId,
        isVerified: true,
      },
      data: {
        canAccessPortal: true,
      },
    });

    // 3. Security: User login account remains inactive until explicitly enabled/credential issued

    // 4. Record audit log
    await recordAuditLog(tx, {
      institutionId,
      userId: guardianAccount.userId || null,
      actorUserId: actorUserId || null,
      action: "GUARDIAN_RESTORED",
      entityType: "GUARDIAN",
      entityId: guardianAccount.id,
      newValuesJson: JSON.stringify({
        status: "RESTORED",
        restoredAt: new Date().toISOString(),
        portalAccessRequiresAuthorization: true,
      }),
    });
  });

  return {
    success: true,
    message: `Guardian "${guardianAccount.fullName}" restored successfully.`,
  };
}

export async function getCampusServicesOverview(institutionId: string) {
  const caps = await detectTransportSchemaCapabilities();
  const [
    hostelAllocations,
    totalHostelAllocations,
    transportAllocations,
    totalTransportAllocations,
    resourceBookings,
    totalResourceBookings,
    serviceRequests,
  ] = await Promise.all([
    db.hostelAllocation.findMany({
      where: { institutionId },
      include: { student: { select: { fullName: true, rollNumber: true } } },
      orderBy: { allocatedDate: "desc" },
      take: 100,
    }),
    db.hostelAllocation.count({ where: { institutionId } }),
    db.transportAllocation.findMany({
      where: { institutionId },
      select: buildTransportAllocationSelect(caps, { fullName: true, rollNumber: true }),
      orderBy: { routeNumber: "asc" },
      take: 100,
    }),
    db.transportAllocation.count({ where: { institutionId } }),
    db.resourceBooking.findMany({
      where: { institutionId },
      include: { student: { select: { fullName: true, rollNumber: true } } },
      orderBy: { bookingDate: "desc" },
      take: 100,
    }),
    db.resourceBooking.count({ where: { institutionId } }),
    db.approvalRequest.findMany({
      where: {
        institutionId,
        requestType: { in: ["RESOURCE_BOOKING", "STUDENT_QUERY", "HOSTEL_REQUEST", "TRANSPORT_REQUEST"] },
      },
      include: { user: { select: { fullName: true, name: true, email: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  return {
    hostel: {
      totalAllocations: totalHostelAllocations,
      allocations: hostelAllocations,
    },
    transport: {
      totalAllocations: totalTransportAllocations,
      allocations: transportAllocations,
    },
    bookings: {
      totalBookings: totalResourceBookings,
      totalAllocations: resourceBookings.length,
      allocations: resourceBookings,
    },
    resourceBookings: {
      totalBookings: resourceBookings.length,
      pending: resourceBookings.filter((b) => b.status === "PENDING").length,
      approved: resourceBookings.filter((b) => b.status === "APPROVED").length,
      bookings: resourceBookings,
    },
    serviceRequests,
  };
}

// ----------------------------------------------------------------------------
// 24. ROLES, PERMISSIONS & AUDIT LOGS
// ----------------------------------------------------------------------------

export async function getAuditLogsCount(institutionId: string): Promise<number> {
  try {
    const rows: Array<{ total: number }> = await db.$queryRaw`
      SELECT (
        (SELECT COUNT(*)::int FROM audit_logs WHERE "institutionId"::text = ${institutionId}) +
        (SELECT COUNT(*)::int FROM "AuditLog" WHERE "institutionId"::text = ${institutionId})
      )::int AS total;
    `;
    return rows?.[0]?.total ?? 0;
  } catch {
    return 0;
  }
}

export async function getAuditLogs(institutionId: string, take = 50, page = 1) {
  const safeTake = clampLimit(take, 50, 100);
  const safePage = clampPage(page, 1);
  const offset = (safePage - 1) * safeTake;
  try {
    const rawList: any = await db.$queryRaw`
      SELECT
        id::text as id,
        action,
        "entityType" as "tableName",
        "entityId" as "recordId",
        "actorUserId"::text as "actorUserId",
        "userId"::text as "userId",
        "oldValuesJson",
        "newValuesJson",
        "ipAddress",
        "createdAt"
      FROM audit_logs
      WHERE "institutionId"::text = ${institutionId}
      UNION ALL
      SELECT
        id::text as id,
        action,
        entity as "tableName",
        "entityId" as "recordId",
        NULL::text as "actorUserId",
        NULL::text as "userId",
        NULL::text as "oldValuesJson",
        NULL::text as "newValuesJson",
        NULL::text as "ipAddress",
        "createdAt"
      FROM "AuditLog"
      WHERE "institutionId"::text = ${institutionId}
      ORDER BY "createdAt" DESC, id DESC
      LIMIT ${safeTake}
      OFFSET ${offset};
    `;

    if (rawList && Array.isArray(rawList)) {
      const actorIds = Array.from(
        new Set(
          rawList
            .flatMap((r: any) => [r.actorUserId, r.userId])
            .filter((v: unknown): v is string => typeof v === "string" && v.length > 0)
        )
      );
      const users =
        actorIds.length > 0
          ? await db.user
              .findMany({
                where: { id: { in: actorIds }, institutionId },
                select: { id: true, fullName: true, name: true, email: true, role: true },
              })
              .catch(() => [])
          : [];
      const userMap = new Map(users.map((u) => [u.id, u]));

      return rawList.map((r: any) => {
        const effectiveUserId = r.actorUserId || r.userId || null;
        const matchedUser = effectiveUserId ? userMap.get(effectiveUserId) : undefined;
        return {
          id: r.id,
          action: r.action,
          tableName: r.tableName || "general",
          recordId: r.recordId || r.id,
          entity: r.tableName,
          entityType: r.tableName,
          entityId: r.recordId,
          userId: effectiveUserId,
          ipAddress: r.ipAddress || null,
          oldValuesJson: r.oldValuesJson || null,
          newValuesJson: r.newValuesJson || null,
          createdAt: r.createdAt,
          user: matchedUser
            ? {
                fullName: matchedUser.fullName || matchedUser.name || matchedUser.email || "Staff User",
                role: matchedUser.role || "USER",
                email: matchedUser.email || "",
              }
            : effectiveUserId
            ? { fullName: `User ${effectiveUserId.slice(0, 8)}`, role: "USER", email: "" }
            : { fullName: "System", role: "SYSTEM", email: "" },
        };
      });
    }
    return [];
  } catch (err: any) {
    console.error("Audit logs database query error:", err.message);
    throw new Error(`Failed to load audit logs from database: ${err.message}`);
  }
}

export async function createAuditLog(data: {
  institutionId: string;
  userId?: string;
  action: string;
  tableName: string;
  recordId: string;
  oldValues?: any;
  newValues?: any;
}) {
  try {
    const newId = crypto.randomUUID();
    await db.$executeRaw`
      INSERT INTO audit_logs (id, "institutionId", "actorUserId", action, "entityType", "entityId", "oldValuesJson", "newValuesJson", "createdAt")
      VALUES (${newId}, ${data.institutionId}::uuid, ${data.userId || null}::uuid, ${data.action}, ${data.tableName}, ${data.recordId}, ${JSON.stringify(data.oldValues || null)}, ${JSON.stringify(data.newValues || null)}, NOW())
    `;
    return { id: newId, ...data, createdAt: new Date() };
  } catch (err: any) {
    console.error("Audit log insertion failed:", err.message);
    return null;
  }
}

// ----------------------------------------------------------------------------
// 25. GATE MANAGEMENT & CAMPUS SECURITY
// ----------------------------------------------------------------------------
export async function getCampusInOutLogsCount(institutionId: string): Promise<number> {
  try {
    return await db.campusInOutLog.count({ where: { institutionId } });
  } catch {
    return 0;
  }
}

export async function getCampusInOutLogs(institutionId: string, take = 50, skip = 0, wardenUserId?: string) {
  const safeTake = clampLimit(take, 50, 100);
  const safeSkip = typeof skip === "number" && Number.isFinite(skip) && skip >= 0 ? Math.floor(skip) : 0;
  try {
    let where: any = { institutionId };
    if (wardenUserId) {
      const caps = await detectHostelSchemaCapabilities();
      if (!caps.hostelAllocationExtended || !caps.hostelInfrastructureTables) {
        return [];
      }
      where = {
        institutionId,
        student: {
          hostelAllocation: {
            status: "ACTIVE",
            bed: { room: { block: { wardenUserId } } },
          },
        },
      };
    }
    return await db.campusInOutLog.findMany({
      where,
      include: {
        student: {
          select: { id: true, fullName: true, rollNumber: true },
        },
      },
      orderBy: [{ timestamp: "desc" }, { id: "desc" }],
      skip: safeSkip,
      take: safeTake,
    });
  } catch (err: any) {
    console.warn("Campus in-out log query fallback:", err.message);
    return [];
  }
}

export async function createCampusInOutLog(
  institutionId: string,
  data: {
    studentId: string;
    logType: "ENTRY" | "EXIT";
    gateName?: string;
    verifiedBy?: string;
  }
) {
  const student = await db.student.findFirst({
    where: { id: data.studentId, institutionId },
    select: { id: true },
  });
  if (!student) {
    throw new Error("Student not found in your institution.");
  }

  return await db.campusInOutLog.create({
    data: {
      institutionId,
      studentId: data.studentId,
      logType: data.logType,
      gateName: data.gateName || "Main Gate",
      verifiedBy: data.verifiedBy || "Security Desk",
    },
    include: { student: true },
  });
}

// (visitor registry migrated to Prisma VisitorPass)

export async function getVisitorPassesCount(institutionId: string): Promise<number> {
  try {
    return await db.visitorPass.count({ where: { institutionId } });
  } catch {
    return 0;
  }
}

export async function getVisitorPasses(institutionId: string, take = 50, skip = 0) {
  const safeTake = clampLimit(take, 50, 100);
  const safeSkip = typeof skip === "number" && Number.isFinite(skip) && skip >= 0 ? Math.floor(skip) : 0;
  try {
    return await db.visitorPass.findMany({
      where: { institutionId },
      orderBy: [{ checkInTime: "desc" }, { id: "desc" }],
      skip: safeSkip,
      take: safeTake,
    });
  } catch (err: any) {
    console.warn("Visitor pass query fallback:", err.message);
    return [];
  }
}

export async function createVisitorPass(
  institutionId: string,
  data: {
    visitorName: string;
    phoneNumber: string;
    idProofType?: string;
    idProofNumber?: string;
    organization?: string;
    purpose: string;
    hostName: string;
    hostDepartment?: string;
    gateName?: string;
    vehicleNumber?: string;
    issuedBy?: string;
    issuedByUserId?: string;
  }
) {
  const year = new Date().getFullYear();
  for (let attempt = 0; attempt < 5; attempt++) {
    const count = await db.visitorPass.count({ where: { institutionId } });
    const seq = count + 1 + attempt;
    const passNumber = `VP-${year}-${String(seq).padStart(4, "0")}`;
    try {
      return await db.visitorPass.create({
        data: {
          institutionId,
          passNumber,
          visitorName: data.visitorName,
          phoneNumber: data.phoneNumber,
          idProofType: data.idProofType || "Government ID",
          idProofNumber: data.idProofNumber,
          organization: data.organization || "Independent Visitor",
          purpose: data.purpose,
          hostName: data.hostName,
          hostDepartment: data.hostDepartment || "General Administration",
          gateName: data.gateName || "Main Gate",
          vehicleNumber: data.vehicleNumber || "None",
          issuedBy: data.issuedByUserId || data.issuedBy || "Security Desk",
        },
      });
    } catch (err: any) {
      if (err?.code === "P2002") continue;
      throw err;
    }
  }
  throw new Error("Failed to generate unique visitor pass number.");
}

export async function checkoutVisitorPass(institutionId: string, passId: string, checkedOutByUserId?: string) {
  const target = await db.visitorPass.findFirst({
    where: { institutionId, OR: [{ id: passId }, { passNumber: passId }] },
  });
  if (!target) {
    throw new Error("Visitor pass not found or access denied.");
  }
  if (target.status === "CHECKED_OUT") {
    throw new Error(`Visitor pass (${target.passNumber || passId}) is already checked out at ${target.checkOutTime}.`);
  }
  return await db.visitorPass.update({
    where: { id: target.id },
    data: {
      status: "CHECKED_OUT",
      checkOutTime: new Date(),
      checkedOutBy: checkedOutByUserId || target.checkedOutBy,
    },
  });
}

// ----------------------------------------------------------------------------
// 26. STUDENT GRIEVANCES & INSTITUTIONAL FEEDBACK
// ----------------------------------------------------------------------------
export const globalFeedbacksRegistry: Map<string, any[]> = new Map();

export async function getStudentFeedbacks(institutionId: string, status?: string) {
  let dbList: any[] = [];
  try {
    const list = await db.feedback.findMany({
      where: {
        ...(institutionId ? { institutionId } : {}),
        ...(status && status !== "ALL" ? { status } : {}),
      },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            fullName: true,
            rollNumber: true,
            admissionNumber: true,
            email: true,
            phone: true,
            currentDepartment: { select: { name: true, code: true } },
            currentCourse: { select: { name: true, code: true } },
            currentClass: { select: { name: true } },
            user: {
              select: {
                name: true,
                email: true,
                phone: true,
              },
            },
          },
        },
      },
      orderBy: { submittedAt: "desc" },
    });
    if (list) dbList = list;
  } catch (err: any) {
    console.warn("Feedback database query error:", err.message);
  }

  // Load from persistent disk storage (ensures feedbacks survive server restarts)
  const persistedList = loadAllPersistedFeedbacks();
  const memList = globalFeedbacksRegistry.get(institutionId) || [];

  const merged: any[] = [...dbList];

  const upsertItem = (item: any) => {
    // Strict tenant isolation: verify institution match
    if (institutionId && item.institutionId && item.institutionId !== institutionId) {
      return;
    }

    const idx = merged.findIndex((m) => m.id === item.id);
    if (idx >= 0) {
      if (item.status !== "PENDING" || item.response || !merged[idx].response) {
        merged[idx] = {
          ...merged[idx],
          ...item,
          status: item.status || merged[idx].status,
          response: item.response !== undefined ? item.response : merged[idx].response,
          respondedAt: item.respondedAt || merged[idx].respondedAt,
        };
      }
    } else {
      merged.push(item);
    }
  };

  for (const item of persistedList) {
    upsertItem(item);
  }
  for (const item of memList) {
    upsertItem(item);
  }

  merged.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

  // Keep in-memory cache synchronized for this institution
  globalFeedbacksRegistry.set(institutionId, merged);

  if (status && status !== "ALL") {
    return merged.filter((item) => item.status === status);
  }
  return merged;
}

export async function updateStudentFeedback(
  institutionId: string,
  feedbackId: string,
  data: {
    status?: string;
    response?: string;
  },
  adminUserId?: string
) {
  const updatedStatus = data.status || "RESOLVED";
  const updatedResponse = data.response !== undefined ? data.response : null;
  const respondedAt =
    data.response !== undefined && data.response.trim().length > 0
      ? new Date().toISOString()
      : null;

  // Tenant Isolation Guard: Verify target feedback does not belong to another institution in DB
  try {
    const checkDb = await db.feedback.findUnique({
      where: { id: feedbackId },
      select: { id: true, institutionId: true },
    });
    if (checkDb && institutionId && checkDb.institutionId !== institutionId) {
      throw new Error("Unauthorized: Access denied to feedback belonging to another institution.");
    }
  } catch (err: any) {
    if (err.message.includes("Unauthorized")) {
      throw err;
    }
  }

  // Tenant Isolation Guard: Verify target feedback does not belong to another institution on disk
  const persistedCheck = loadAllPersistedFeedbacks().find((f) => f.id === feedbackId);
  if (persistedCheck && institutionId && persistedCheck.institutionId !== institutionId) {
    throw new Error("Unauthorized: Access denied to feedback belonging to another institution.");
  }

  let updatedRecord: any = null;

  try {
    const existing = await db.feedback.findFirst({
      where: {
        id: feedbackId,
        ...(institutionId ? { institutionId } : {}),
      },
      include: {
        student: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            fullName: true,
            rollNumber: true,
            admissionNumber: true,
          },
        },
      },
    });

    if (existing) {
      const dbUpdatedStatus = data.status || existing.status;
      const dbUpdatedResponse = data.response !== undefined ? data.response : existing.response;
      const dbRespondedAt =
        data.response !== undefined && data.response.trim().length > 0
          ? new Date()
          : existing.respondedAt;

      updatedRecord = await db.feedback.update({
        where: { id: feedbackId },
        data: {
          status: dbUpdatedStatus,
          response: dbUpdatedResponse,
          respondedAt: dbRespondedAt,
        },
        include: {
          student: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              fullName: true,
              rollNumber: true,
              admissionNumber: true,
            },
          },
        },
      });

      // Safely write to audit log
      try {
        await createAuditLog({
          institutionId,
          userId: adminUserId,
          action: "UPDATE_FEEDBACK",
          tableName: "feedback",
          recordId: feedbackId,
          oldValues: { status: existing.status, response: existing.response },
          newValues: { status: dbUpdatedStatus, response: dbUpdatedResponse },
        });
      } catch (auditErr: any) {
        console.warn("Audit logging for feedback update skipped:", auditErr.message);
      }

      // Synchronize matching approval_requests so student/parent portal query tracking reflects resolution
      try {
        const studentId = existing.studentId;
        const matchingRequests = await db.approvalRequest.findMany({
          where: {
            institutionId,
            requestType: "STUDENT_QUERY",
            title: existing.subject,
          },
        });

        for (const req of matchingRequests) {
          let payload: any = {};
          try {
            payload = JSON.parse(req.requestedDataJson || "{}");
          } catch {
            payload = {};
          }
          if (!studentId || payload.studentId === studentId) {
            payload.history = payload.history || [];
            payload.history.push({
              action: "RESPONDED",
              actor: "Administration",
              status: dbUpdatedStatus,
              remarks: dbUpdatedResponse || "",
              timestamp: new Date().toISOString(),
            });
            await db.approvalRequest.update({
              where: { id: req.id },
              data: {
                status: dbUpdatedStatus,
                adminRemarks: dbUpdatedResponse,
                reviewedByUserId: adminUserId || null,
                reviewedAt: dbRespondedAt || new Date(),
                requestedDataJson: JSON.stringify(payload),
              },
            });
          }
        }
      } catch (syncErr: any) {
        console.warn("ApprovalRequest sync note:", syncErr.message);
      }
    }
  } catch (err: any) {
    if (err.message.includes("Unauthorized")) {
      throw err;
    }
    console.warn("Feedback database update bypassed to persistent storage:", err.message);
  }

  // ALWAYS persist resolution to disk so it survives all server restarts
  const diskUpdated = updatePersistedFeedbackStatus(
    feedbackId,
    updatedStatus,
    updatedResponse !== null ? updatedResponse : undefined,
    respondedAt,
    institutionId
  );

  if (!updatedRecord && diskUpdated) {
    updatedRecord = diskUpdated;
  }

  if (!updatedRecord) {
    throw new Error("Feedback record not found.");
  }

  // Mirror across in-memory registry for this institution
  const current = globalFeedbacksRegistry.get(institutionId) || [];
  const updatedList = current.map((f: any) =>
    f.id === feedbackId ? { ...f, status: updatedStatus, response: updatedResponse, respondedAt } : f
  );
  if (!updatedList.some((f: any) => f.id === feedbackId)) {
    updatedList.unshift(updatedRecord);
  }
  globalFeedbacksRegistry.set(institutionId, updatedList);

  if (updatedRecord?.studentId) {
    await notifyStudentAndParents({
      institutionId,
      studentIds: [updatedRecord.studentId],
      includeParents: false,
      title: `Feedback Update: ${updatedRecord.subject || "Student Inquiry"}`,
      message: `Your feedback/inquiry status is now ${updatedStatus}.${updatedResponse ? ` Response: ${updatedResponse}` : ""}`,
      category: "SYSTEM",
    });
  }

  return updatedRecord;
}

// ----------------------------------------------------------------------------
// 25. ASSIGNMENTS OVERSIGHT (ADMIN)
// ----------------------------------------------------------------------------
export async function getAdminAssignments(institutionId: string) {
  try {
    const [list, activeStudentsCount] = await Promise.all([
      db.assignment.findMany({
        where: { institutionId },
        include: {
          subject: { include: { course: true } },
          submissions: {
            select: {
              id: true,
              studentId: true,
              submittedAt: true,
              score: true,
              feedback: true,
              status: true,
              fileUrl: true,
              textContent: true,
              student: {
                select: {
                  rollNumber: true,
                  firstName: true,
                  lastName: true,
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      db.student
        .count({
          where: {
            institutionId,
            status: "ACTIVE",
          },
        })
        .catch(() => 0),
    ]);

    return list.map((a) => {
      const submissions = a.submissions || [];
      const submittedCount = submissions.filter((s) => s.status !== "PENDING").length;
      const gradedCount = submissions.filter((s) => s.status === "GRADED" || s.score !== null).length;
      const isPastDue = new Date() > new Date(a.dueDate);

      return {
        id: a.id,
        institutionId: a.institutionId,
        title: a.title,
        description: a.description,
        subjectId: a.subjectId,
        subjectCode: a.subject?.code || "",
        subjectName: a.subject?.name || "Subject",
        courseName: a.subject?.course?.name || "Class",
        dueDate: a.dueDate,
        totalPoints: a.totalPoints,
        attachmentUrl: a.attachmentUrl,
        totalStudents: activeStudentsCount > 0 ? activeStudentsCount : submissions.length,
        submittedCount,
        gradedCount,
        pendingReviewCount: submittedCount - gradedCount,
        submissionRate: activeStudentsCount > 0 ? Math.round((submittedCount / activeStudentsCount) * 100) : 0,
        status: isPastDue ? "CLOSED" : "ACTIVE",
        createdAt: a.createdAt,
        submissions: submissions.map((s) => ({
          id: s.id,
          studentId: s.studentId,
          rollNumber: s.student?.rollNumber || "01",
          studentName: s.student ? `${s.student.firstName} ${s.student.lastName}`.trim() : "Student",
          submittedAt: s.submittedAt,
          score: s.score,
          feedback: s.feedback,
          status: s.status,
          fileUrl: s.fileUrl,
          textContent: s.textContent,
        })),
      };
    });
  } catch (err: any) {
    console.warn("getAdminAssignments query error:", err.message);
    return [];
  }
}

// ============================================================================
// BACKWARD COMPATIBILITY ALIASES
// These aliases maintain compatibility with existing page imports
// ============================================================================

/** @deprecated Use getHostelAttendanceLogs instead */
export const getHostelAttendance = getHostelAttendanceLogs;

/** @deprecated Use getMaintenanceTickets instead */
export const getHostelMaintenanceTickets = getMaintenanceTickets;
