import { NextRequest, NextResponse } from "next/server";
import { resolveAdminContext, handleAdminApiError } from "@/lib/security/admin-auth";
import { PERMISSIONS } from "@/lib/security/rbac";
import {
  detectHostelSchemaCapabilities,
  getHostelAttendance,
  recordHostelAttendance,
  recordHostelAttendanceBatch,
} from "@/lib/services/institution-admin.service";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { parsePaginationParams, buildPaginationMeta, PaginationValidationError } from "@/lib/pagination";
import { getScopedWardenUserId } from "@/lib/hostel/warden-scope";

const VALID_STATUSES = ["PRESENT", "ABSENT", "ON_LEAVE", "OUT_PASS", "LATE"] as const;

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

    const schema = await detectHostelSchemaCapabilities();
    if (!schema.hostelAttendanceTables) {
      return NextResponse.json(
        { success: false, error: "Hostel attendance data is unavailable because the required database tables are not installed." },
        { status: 503 }
      );
    }

    const day = parseAttendanceDate(req.nextUrl.searchParams.get("date"));
    if (!day) {
      return NextResponse.json(
        { success: false, error: "Invalid attendance date. Expected YYYY-MM-DD." },
        { status: 400 }
      );
    }
    const dayEnd = new Date(
      Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 23, 59, 59, 999),
    );

    const { page, take, skip } = parsePaginationParams(req.nextUrl.searchParams, {
      defaultTake: 200,
      maxTake: 500,
    });

    const blockParam = req.nextUrl.searchParams.get("blockId");
    const blockId = blockParam && blockParam !== "all" ? blockParam : undefined;
    const wardenUserId = getScopedWardenUserId(userRole, userId);

    const { logs, total } = await getHostelAttendance(institutionId, {
      startDate: day,
      endDate: dayEnd,
      blockId,
      wardenUserId,
      take,
      skip,
    });

    const data = logs.map((log: any) => {
      const allocationBed = log.student?.hostelAllocation?.bed;
      const allocationRoom = allocationBed?.room;
      const allocationBlock = allocationRoom?.block;
      return {
        id: log.id,
        studentId: log.studentId,
        student: {
          id: log.student?.id || log.studentId,
          fullName: log.student?.fullName || "Unknown Student",
          studentId: log.student?.rollNumber || log.student?.admissionNumber || log.studentId,
        },
        blockId: allocationBlock?.id || null,
        block: allocationBlock ? { name: allocationBlock.name, type: allocationBlock.type } : null,
        roomId: allocationRoom?.id || null,
        room: allocationRoom ? { roomNumber: allocationRoom.roomNumber, floor: allocationRoom.floor ?? null } : null,
        bedId: allocationBed?.id || null,
        bed: allocationBed ? { bedNumber: allocationBed.bedNumber } : null,
        status: log.status,
        markedBy: log.markedBy || null,
        markedAt: log.updatedAt || log.createdAt || log.date,
        notes: log.notes || null,
      };
    });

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

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId, userRole } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.HOSTEL_WRITE,
    });
    if (!userId) {
      return NextResponse.json(
        { success: false, error: "Authenticated user identity is required." },
        { status: 401 }
      );
    }
    await requireWriteReq(req, institutionId);

    const schema = await detectHostelSchemaCapabilities();
    if (!schema.hostelAttendanceTables) {
      return NextResponse.json(
        { success: false, error: "Hostel attendance is unavailable because the required database tables are not installed." },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ success: false, error: "A valid attendance payload is required." }, { status: 400 });
    }

    const day = parseAttendanceDate(typeof body.date === "string" ? body.date : null);
    if (!day) {
      return NextResponse.json(
        { success: false, error: "Invalid attendance date. Expected YYYY-MM-DD." },
        { status: 400 }
      );
    }

    const wardenUserId = getScopedWardenUserId(userRole, userId);

    if (Array.isArray(body.records)) {
      const records = body.records.filter(
        (item: any) =>
          item &&
          typeof item.studentId === "string" &&
          item.studentId &&
          typeof item.status === "string" &&
          (VALID_STATUSES as readonly string[]).includes(item.status),
      );
      if (records.length === 0 || records.length !== body.records.length) {
        return NextResponse.json(
          { success: false, error: "All attendance batch rows must include a valid studentId and status." },
          { status: 400 }
        );
      }
      const results = await recordHostelAttendanceBatch(institutionId, {
        date: day,
        records,
        markedById: userId,
        wardenUserId,
      });
      return NextResponse.json({
        success: true,
        message: "Hostel attendance recorded successfully.",
        data: results,
      });
    }

    const studentId = typeof body.studentId === "string" ? body.studentId : "";
    const status = typeof body.status === "string" ? body.status : "";
    if (!studentId || !(VALID_STATUSES as readonly string[]).includes(status)) {
      return NextResponse.json(
        { success: false, error: "Student ID and valid status are required." },
        { status: 400 }
      );
    }

    const record = await recordHostelAttendance(institutionId, {
      studentId,
      date: day,
      status: status as (typeof VALID_STATUSES)[number],
      markedById: userId,
      notes: typeof body.notes === "string" ? body.notes.trim() || undefined : undefined,
      wardenUserId,
    });

    return NextResponse.json({
      success: true,
      message: "Hostel attendance recorded successfully.",
      data: record,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
