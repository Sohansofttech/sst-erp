import { NextRequest, NextResponse } from "next/server";
import { isValidUuid, resolveDivisionContext } from "@/lib/security/division-context";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { ForbiddenError } from "@/lib/auth/session";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import {
  getHostelAllocations,
  getTransportAllocations,
  getDashboardMetrics,
  getDailyFeeCollectionSummary,
} from "@/lib/services/institution-admin.service";
import {
  getLibraryCirculationReport,
  getLegacyLibraryCirculationReport,
} from "@/lib/services/library.service";
import { getExecutiveAnalytics } from "@/lib/services/executive-analytics.service";
import {
  getConsolidatedInstitutionReport,
  getDivisionSpecificReport,
} from "@/lib/services/division-reporting.service";
import db from "@/lib/db";
import { requireReadReq } from "@/lib/security/support-access";

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseReportDateBound(
  raw: string | null,
  bound: "start" | "end",
): { date?: Date; valid: boolean } {
  if (!raw || !raw.trim()) return { valid: true };
  const value = raw.trim();
  const dateOnly = DATE_ONLY_REGEX.exec(value);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const parsed = new Date(
      bound === "start"
        ? Date.UTC(year, month - 1, day, 0, 0, 0, 0)
        : Date.UTC(year, month - 1, day, 23, 59, 59, 999),
    );
    const valid =
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day;
    return valid ? { date: parsed, valid: true } : { valid: false };
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return { valid: false };
  }
  return { date: parsed, valid: true };
}

function readPositiveInt(raw: string | null, fallback: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), max);
}

function roundCurrency(value: unknown): number {
  return Math.round(Number(value || 0) * 100) / 100;
}


export async function GET(req: NextRequest) {
  try {
    const reportType = (req.nextUrl.searchParams.get("type") || "overview").toLowerCase();
    const isFinanceReport = reportType === "finance";
    const isLibraryReport = reportType === "library";
    const isAcademicReport =
      reportType === "academics" || reportType === "executive" || reportType === "at-risk";
    const context = await resolveDivisionContext(req, undefined, {
      allowUnscoped: true,
      ...(isFinanceReport
        ? {
            requiredPermission: PERMISSIONS.REPORTS_FINANCE,
            allowInstitutionWideAccountant: true,
          }
        : isLibraryReport
          ? {
              allowInstitutionWideDepartmental: true,
            }
          : {}),
    });
    await requireReadReq(req, context.institutionId);
    const institutionId = context.institutionId;
    const isSchool =
      context.institutionType !== undefined
        ? isSchoolInstitution(context.institutionType)
        : await isSchoolInstitutionId(institutionId);

    if (!isSchool && (reportType === "executive" || reportType === "at-risk")) {
      return NextResponse.json(
        {
          success: false,
          error: "Executive and at-risk analytics reports are only available for School institutions.",
        },
        { status: 403 },
      );
    }

    if (isSchool && context.permissions !== undefined && typeof hasPermission === "function") {
      if (isLibraryReport && !hasPermission(context.permissions, PERMISSIONS?.LIBRARY_READ || "library:read", context.userRole)) {
        throw new ForbiddenError("Forbidden: Missing library:read permission.");
      }
      if (isAcademicReport && !hasPermission(context.permissions, PERMISSIONS?.REPORTS_ACADEMIC || "reports:academic", context.userRole)) {
        throw new ForbiddenError("Forbidden: Missing reports:academic permission.");
      }
      if (!isFinanceReport && !isLibraryReport && !isAcademicReport && !hasPermission(context.permissions, PERMISSIONS.REPORTS_FINANCE, context.userRole)) {
        throw new ForbiddenError("Forbidden: Missing reports:finance permission.");
      }
    } else if (!isSchool && !isFinanceReport && !isLibraryReport && !isAcademicReport && context.permissions !== undefined && typeof hasPermission === "function") {
      // Pre-School-ERP default/overview reports also allowed non-finance portal reports
      if (!hasPermission(context.permissions, PERMISSIONS.REPORTS_FINANCE, context.userRole)) {
        throw new ForbiddenError("Forbidden: Missing reports:finance permission.");
      }
    }
    const divisionIdParam = req.nextUrl.searchParams.get("divisionId");
    const academicYearId = req.nextUrl.searchParams.get("academicYearId") || undefined;
    const gradeLevel = req.nextUrl.searchParams.get("gradeLevel") || undefined;
    const stream = req.nextUrl.searchParams.get("stream") || undefined;
    const classId = req.nextUrl.searchParams.get("classId") || undefined;
    const semesterStr = req.nextUrl.searchParams.get("semester");
    const semester = semesterStr ? parseInt(semesterStr, 10) : undefined;
    const startDateStr = req.nextUrl.searchParams.get("startDate");
    const endDateStr = req.nextUrl.searchParams.get("endDate");
    const parsedStart = parseReportDateBound(startDateStr, "start");
    const parsedEnd = parseReportDateBound(endDateStr, "end");
    if (!parsedStart.valid || !parsedEnd.valid) {
      return NextResponse.json(
        { success: false, error: "Invalid startDate or endDate parameter." },
        { status: 400 },
      );
    }
    const startDate = parsedStart.date;
    const endDate = parsedEnd.date;
    if (startDate && endDate && startDate.getTime() > endDate.getTime()) {
      return NextResponse.json(
        { success: false, error: "startDate cannot be later than endDate." },
        { status: 400 },
      );
    }

    const isUnscopedAccountant =
      isFinanceReport &&
      !context.isInstitutionWideAdmin &&
      (context.userRole || "").toUpperCase() === "ACCOUNTANT" &&
      context.permittedDivisionIds.length === 0;

    // Resolve target division ID
    let targetDivisionId: string | undefined = undefined;
    if (divisionIdParam === "__ALL__") {
      if (!context.isInstitutionWideAdmin && !isUnscopedAccountant) {
        return NextResponse.json(
          { success: false, error: "Security Violation: Institution-wide reporting requires institution-wide admin access." },
          { status: 403 }
        );
      }
    } else if (divisionIdParam) {
      targetDivisionId = divisionIdParam;
    } else if (!context.isInstitutionWideAdmin && !isUnscopedAccountant) {
      targetDivisionId = context.activeDivisionId || context.permittedDivisionIds[0];
      if (!targetDivisionId) {
        return NextResponse.json(
          { success: false, error: "Security Violation: No authorized division context available for reporting." },
          { status: 403 }
        );
      }
    }

    // Verify division access if targeting a specific division
    if (targetDivisionId) {
      if (!isValidUuid(targetDivisionId)) {
        return NextResponse.json(
          { success: false, error: "Invalid educational division identifier." },
          { status: 400 }
        );
      }
      if (!context.isInstitutionWideAdmin && !isUnscopedAccountant && !context.permittedDivisionIds.includes(targetDivisionId)) {
        return NextResponse.json(
          { success: false, error: "Security Violation: You are not authorized to view reports for this division." },
          { status: 403 }
        );
      }
    }

    // 1. Consolidated Report across all divisions
    if (reportType === "consolidated" || (!targetDivisionId && reportType === "overview" && context.isInstitutionWideAdmin)) {
      if (!context.isInstitutionWideAdmin) {
        return NextResponse.json(
          { success: false, error: "Security Violation: Consolidated cross-division reports require institution-wide admin access." },
          { status: 403 }
        );
      }
      const consolidated = await getConsolidatedInstitutionReport(institutionId, {
        academicYearId,
        startDate,
        endDate,
      });
      return NextResponse.json({
        success: true,
        reportType: "CONSOLIDATED",
        data: consolidated,
      });
    }

    // 2. Division-Specific Report
    if (reportType === "division" || (targetDivisionId && reportType === "overview")) {
      if (!targetDivisionId) {
        return NextResponse.json(
          { success: false, error: "Division ID is required for division-specific reports." },
          { status: 400 }
        );
      }
      const divisionReport = await getDivisionSpecificReport(institutionId, targetDivisionId, {
        academicYearId,
        classId,
        gradeLevel,
        stream,
        semester,
        startDate,
        endDate,
      });
      return NextResponse.json({
        success: true,
        reportType: "DIVISION_SPECIFIC",
        data: divisionReport,
      });
    }

    // 3. Finance Report (with division, academic year, status, and date filtering)
    if (reportType === "finance") {
      if (academicYearId) {
        if (!isValidUuid(academicYearId)) {
          return NextResponse.json(
            { success: false, error: "Invalid academicYearId parameter." },
            { status: 400 },
          );
        }
        if (typeof (db as { academicYear?: { findFirst?: unknown } }).academicYear?.findFirst === "function") {
          const validYear = await db.academicYear.findFirst({
            where: { id: academicYearId, institutionId },
            select: { id: true },
          });
          if (!validYear) {
            return NextResponse.json(
              { success: false, error: "Academic year not found in this institution." },
              { status: 404 },
            );
          }
        }
      }

      const includeAll = req.nextUrl.searchParams.get("all") === "1";
      const page = readPositiveInt(req.nextUrl.searchParams.get("page"), 1, 10000);
      const pageSize = readPositiveInt(req.nextUrl.searchParams.get("pageSize"), 100, 500);

      const financeWhere = {
        institutionId,
        status: { notIn: ["CANCELLED", "VOID"] },
        ...(targetDivisionId ? { divisionId: targetDivisionId } : {}),
        ...(academicYearId
          ? {
              OR: [
                { enrollment: { academicYearId } },
                {
                  enrollmentId: null,
                  student: { currentAcademicYearId: academicYearId },
                },
              ],
            }
          : {}),
        ...(startDate || endDate
          ? {
              createdAt: {
                ...(startDate ? { gte: startDate } : {}),
                ...(endDate ? { lte: endDate } : {}),
              },
            }
          : {}),
      };
      const now = new Date();

      const [totalsAgg, overdueAgg, invoices, dailyCollection] = await Promise.all([
        db.feeInvoice.aggregate({
          where: financeWhere,
          _count: { _all: true },
          _sum: { totalAmount: true, paidAmount: true, outstandingAmount: true },
        }),
        db.feeInvoice.aggregate({
          where: {
            ...financeWhere,
            status: { notIn: ["PAID", "CANCELLED", "VOID"] },
            outstandingAmount: { gt: 0 },
            dueDate: { lt: now },
          },
          _sum: { outstandingAmount: true },
        }),
        db.feeInvoice.findMany({
          where: financeWhere,
          select: {
            invoiceNumber: true,
            totalAmount: true,
            paidAmount: true,
            outstandingAmount: true,
            status: true,
            dueDate: true,
            student: { select: { fullName: true, rollNumber: true } },
            division: { select: { id: true, name: true, code: true, type: true } },
          },
          orderBy: { createdAt: "desc" },
          ...(includeAll
            ? {}
            : {
                skip: (page - 1) * pageSize,
                take: pageSize,
              }),
        }),
        getDailyFeeCollectionSummary(
          institutionId,
          req.nextUrl.searchParams.get("date") || startDateStr || undefined,
          targetDivisionId
        ),
      ]);

      const totalInvoices = totalsAgg._count._all;
      const totalBilled = roundCurrency(totalsAgg._sum.totalAmount);
      const totalCollected = roundCurrency(totalsAgg._sum.paidAmount);
      const totalOutstanding = roundCurrency(totalsAgg._sum.outstandingAmount);
      const totalOverdue = roundCurrency(overdueAgg._sum.outstandingAmount);
      const totalPages = includeAll
        ? 1
        : Math.max(1, Math.ceil(totalInvoices / pageSize));
      const showingFrom =
        invoices.length === 0 ? 0 : includeAll ? 1 : (page - 1) * pageSize + 1;
      const showingTo =
        invoices.length === 0 ? 0 : showingFrom + invoices.length - 1;

      return NextResponse.json({
        success: true,
        reportType: "FINANCE",
        divisionId: targetDivisionId || "ALL_DIVISIONS",
        data: {
          summary: {
            totalInvoices,
            totalBilled,
            totalCollected,
            totalOutstanding,
            totalOverdue,
            collectionRate: totalBilled > 0 ? Number(((totalCollected / totalBilled) * 100).toFixed(1)) : 0,
          },
          pagination: {
            page: includeAll ? 1 : page,
            pageSize: includeAll ? Math.max(invoices.length, 1) : pageSize,
            total: totalInvoices,
            totalPages,
            showingFrom,
            showingTo,
            isTruncated: !includeAll && invoices.length < totalInvoices,
          },
          dailyCollection,
          invoices: invoices.map((inv) => ({
            invoiceNumber: inv.invoiceNumber,
            divisionName: inv.division?.name || "Standard",
            studentName: inv.student?.fullName || "Student",
            rollNumber: inv.student?.rollNumber || "N/A",
            totalAmount: roundCurrency(inv.totalAmount),
            paidAmount: roundCurrency(inv.paidAmount),
            outstandingAmount: roundCurrency(inv.outstandingAmount),
            status: inv.status,
            dueDate: inv.dueDate,
          })),
        },
      });
    }

    // 4. Academic Exams & Results (with division filtering)
    if (reportType === "academics") {
      const examResultDivisionWhere = targetDivisionId
        ? { student: { currentDivisionId: targetDivisionId } }
        : {};
      const [schedules, totalResults, passedResults] = await Promise.all([
        db.examSchedule.findMany({
          where: {
            institutionId,
            ...(academicYearId ? { academicYearId } : {}),
            ...(semester ? { semester } : {}),
            ...(targetDivisionId ? { results: { some: { student: { currentDivisionId: targetDivisionId } } } } : {}),
          },
          include: { slots: true },
          take: 100,
        }),
        db.examResult.count({ where: { institutionId, ...examResultDivisionWhere } }),
        db.examResult.count({ where: { institutionId, isPassed: true, ...examResultDivisionWhere } }),
      ]);

      const totalExams = schedules.length;
      const publishedExams = schedules.filter((s) => s.isPublished).length;
      const overallPassRate = totalResults > 0 ? Number(((passedResults / totalResults) * 100).toFixed(1)) : 0;
      const executiveAnalytics = isSchool
        ? await getExecutiveAnalytics({
            institutionId,
            divisionId: targetDivisionId,
          }).catch(() => null)
        : undefined;

      return NextResponse.json({
        success: true,
        reportType: "ACADEMICS",
        divisionId: targetDivisionId || "ALL_DIVISIONS",
        data: {
          totalExams,
          publishedExams,
          totalResults,
          passedResults,
          overallPassRate,
          schedules,
          ...(isSchool ? { executiveAnalytics } : {}),
        },
      });
    }

    // 4b. Principal/VP Executive Analytics & At-Risk Snapshot
    if (reportType === "executive" || reportType === "at-risk") {
      const executiveAnalytics = await getExecutiveAnalytics({
        institutionId,
        divisionId: targetDivisionId,
      });
      return NextResponse.json({
        success: true,
        reportType: "EXECUTIVE",
        divisionId: targetDivisionId || "ALL_DIVISIONS",
        data: executiveAnalytics,
      });
    }

    // 5. Library Circulation
    if (reportType === "library") {
      const libReport =
        !isSchool && typeof getLegacyLibraryCirculationReport === "function"
          ? await getLegacyLibraryCirculationReport(institutionId, targetDivisionId)
          : await getLibraryCirculationReport(institutionId, targetDivisionId, {
              startDate,
              endDate,
            });
      return NextResponse.json({
        success: true,
        reportType: "LIBRARY",
        divisionId: targetDivisionId || "ALL_DIVISIONS",
        data: libReport,
      });
    }

    // 6. Campus & Facilities
    if (reportType === "campus") {
      const [hostel, transport] = await Promise.all([
        getHostelAllocations(institutionId, targetDivisionId),
        getTransportAllocations(institutionId, targetDivisionId),
      ]);

      return NextResponse.json({
        success: true,
        reportType: "CAMPUS",
        divisionId: targetDivisionId || "ALL_DIVISIONS",
        data: {
          hostel: {
            totalOccupiedBeds: hostel.length,
            allocations: hostel,
          },
          transport: {
            totalAllocatedStudents: transport.length,
            allocations: transport,
          },
        },
      });
    }

    // Default Fallback: Dashboard metrics
    const metrics = await getDashboardMetrics(institutionId);
    return NextResponse.json({
      success: true,
      reportType: "OVERVIEW",
      data: metrics,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
