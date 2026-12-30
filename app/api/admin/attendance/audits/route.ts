import { NextRequest, NextResponse } from "next/server";
import { handleAdminApiError } from "@/lib/security/admin-auth";
import { resolveAuthorizedDivisionFilter } from "@/lib/security/division-context";
import { requireReadReq } from "@/lib/security/support-access";
import { ForbiddenError } from "@/lib/auth/session";
import { hasPermission, PERMISSIONS } from "@/lib/security/rbac";
import { isSchoolInstitution } from "@/lib/institution-type-config";
import { isSchoolInstitutionId } from "@/lib/security/school-gate";
import { PaginationValidationError, parsePaginationParams } from "@/lib/pagination";
import {
  defaultAttendanceAuditsDeps,
  parseAuditDateBoundary,
  queryAttendanceCorrectionAuditsWithDeps,
} from "@/lib/services/attendance-correction-audit.service";

export async function GET(req: NextRequest) {
  try {
    const { context, divisionId } = await resolveAuthorizedDivisionFilter(req, {
      requiredPermission: PERMISSIONS.ATTENDANCE_READ,
    });
    const institutionId = context.institutionId;
    await requireReadReq(req, institutionId);

    const isSchool =
      context.institutionType !== undefined
        ? isSchoolInstitution(context.institutionType)
        : await isSchoolInstitutionId(institutionId);
    if (!isSchool && !hasPermission(context.permissions, PERMISSIONS.ADMIN_ALL, context.userRole)) {
      throw new ForbiddenError("Forbidden: Attendance access requires administrator privileges.");
    }

    const { page, take, skip } = parsePaginationParams(req.nextUrl.searchParams, {
      defaultTake: 25,
      maxTake: 100,
    });

    const startDate = parseAuditDateBoundary(req.nextUrl.searchParams.get("startDate"), "start", "startDate");
    const endDate = parseAuditDateBoundary(req.nextUrl.searchParams.get("endDate"), "end", "endDate");
    const studentId = req.nextUrl.searchParams.get("studentId") || undefined;
    const search = req.nextUrl.searchParams.get("search") || undefined;

    const result = await queryAttendanceCorrectionAuditsWithDeps(
      {
        institutionId,
        divisionId,
        page,
        take,
        skip,
        startDate,
        endDate,
        studentId,
        search,
      },
      defaultAttendanceAuditsDeps
    );

    return NextResponse.json({
      success: true,
      institutionId,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    if (error instanceof PaginationValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return handleAdminApiError(error);
  }
}
