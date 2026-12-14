import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import { getHostelAttendance } from "@/lib/services/institution-admin.service";
import { requireReadReq } from "@/lib/security/support-access";
import { parsePaginationParams, buildPaginationMeta, PaginationValidationError } from "@/lib/pagination";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";

function parseAttendanceDate(value: string | null): Date | null {
  if (!value) {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_READ,
    });
    await requireReadReq(req, institutionId);

    const day = parseAttendanceDate(req.nextUrl.searchParams.get("date"));
    if (!day) {
      return NextResponse.json(
        { success: false, error: "Invalid attendance date. Expected YYYY-MM-DD." },
        { status: 400 }
      );
    }

    const { page, take, skip } = parsePaginationParams(req.nextUrl.searchParams, {
      defaultTake: 200,
      maxTake: 500,
    });

    const blockParam = req.nextUrl.searchParams.get("blockId");
    const blockId = blockParam && blockParam !== "all" ? blockParam : undefined;
    const wardenUserId = getScopedWardenUserId(userRole, userId);

    const { logs, total } = await getHostelAttendance(institutionId, {
      startDate: day,
      endDate: day,
      blockId,
      wardenUserId,
      take,
      skip,
    });

    const data = logs.map((log: any) => ({
      id: log.id,
      studentId: log.studentId,
      student: {
        id: log.student?.id || log.studentId,
        fullName: log.student?.fullName || "Unknown Student",
        studentId: log.student?.rollNumber || log.student?.admissionNumber || log.studentId,
      },
      status: log.status,
      markedBy: log.markedBy || null,
      markedAt: log.updatedAt || log.createdAt || log.date,
      notes: log.notes || null,
    }));

    return NextResponse.json({
      success: true,
      data,
      pagination: buildPaginationMeta(page, take, total),
    });
  } catch (error) {
    if (error instanceof PaginationValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    return handleAdminApiError(error);
  }
}
