import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { PERMISSIONS } from "@/lib/security/rbac";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import { recordAuditLog } from "@/lib/services/institution-admin.service";
import { sendNotification } from "@/lib/services/notification.service";

function parseDateOnly(value?: string | null): Date {
  const iso =
    value && /^\d{4}-\d{2}-\d{2}/.test(value.trim())
      ? value.trim().slice(0, 10)
      : new Date().toISOString().slice(0, 10);
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function combineDateAndTime(dateOnly: Date, timeStr?: string | null): Date | null {
  if (!timeStr || typeof timeStr !== "string") return null;
  if (timeStr.includes("T")) {
    const d = new Date(timeStr);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number.parseInt(match[1], 10);
  const m = Number.parseInt(match[2], 10);
  return new Date(
    Date.UTC(dateOnly.getUTCFullYear(), dateOnly.getUTCMonth(), dateOnly.getUTCDate(), h, m, 0)
  );
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ATTENDANCE_READ,
    });
    await requireSchoolInstitution(institutionId, "Faculty Attendance");
    await requireReadReq(req, institutionId);

    const dateOnly = parseDateOnly(req.nextUrl.searchParams.get("date"));

    const [staffList, records, regularisations] = await Promise.all([
      db.staff.findMany({
        where: { institutionId, status: "ACTIVE" },
        select: {
          id: true,
          staffEmployeeId: true,
          fullName: true,
          firstName: true,
          lastName: true,
          designation: true,
          email: true,
          userId: true,
          department: { select: { name: true } },
        },
        orderBy: [{ fullName: "asc" }, { staffEmployeeId: "asc" }],
      }),
      db.facultyAttendance.findMany({
        where: { institutionId, date: dateOnly },
        include: {
          staff: {
            select: {
              id: true,
              staffEmployeeId: true,
              fullName: true,
              firstName: true,
              lastName: true,
              designation: true,
            },
          },
          verifiedByUser: { select: { name: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      db.approvalRequest.findMany({
        where: {
          institutionId,
          requestType: "FACULTY_ATTENDANCE",
        },
        include: {
          user: { select: { id: true, name: true, email: true } },
          reviewedByUser: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        date: dateOnly.toISOString().slice(0, 10),
        staff: staffList,
        records,
        regularisations,
      },
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ATTENDANCE_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Faculty Attendance");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const staffId = typeof body.staffId === "string" ? body.staffId.trim() : "";
    if (!staffId) {
      return NextResponse.json({ success: false, error: "Staff ID is required." }, { status: 400 });
    }

    const staff = await db.staff.findFirst({
      where: { id: staffId, institutionId },
      select: { id: true, fullName: true, firstName: true, lastName: true, userId: true },
    });
    if (!staff) {
      return NextResponse.json(
        { success: false, error: "Staff member not found in this institution." },
        { status: 404 }
      );
    }

    const dateOnly = parseDateOnly(body.date);
    const existing = await db.facultyAttendance.findFirst({
      where: { institutionId, staffId: staff.id, date: dateOnly },
    });

    const allowedStatuses = new Set(["PRESENT", "ABSENT", "LATE", "HALF_DAY", "ON_LEAVE", "ON_DUTY"]);
    const status =
      typeof body.status === "string" && allowedStatuses.has(body.status.toUpperCase())
        ? body.status.toUpperCase()
        : existing?.status || "PRESENT";

    const action = typeof body.action === "string" ? body.action.toUpperCase() : "MARK";
    const now = new Date();
    let checkInTime =
      combineDateAndTime(dateOnly, body.checkInTime) ?? existing?.checkInTime ?? null;
    let checkOutTime =
      combineDateAndTime(dateOnly, body.checkOutTime) ?? existing?.checkOutTime ?? null;

    if (action === "CHECK_IN") {
      checkInTime = now;
    } else if (action === "CHECK_OUT") {
      checkOutTime = now;
      if (!checkInTime) checkInTime = now;
    }

    const workingMinutes =
      checkInTime && checkOutTime
        ? Math.max(0, Math.round((checkOutTime.getTime() - checkInTime.getTime()) / 60000))
        : existing?.workingMinutes ?? null;

    const saved = existing
      ? await db.facultyAttendance.update({
          where: { id: existing.id },
          data: {
            status: status as any,
            checkInTime,
            checkOutTime,
            workingMinutes,
            remarks: typeof body.remarks === "string" ? body.remarks.trim() : existing.remarks,
            verifiedByUserId: userId,
          },
        })
      : await db.facultyAttendance.create({
          data: {
            institutionId,
            staffId: staff.id,
            date: dateOnly,
            status: status as any,
            checkInTime,
            checkOutTime,
            workingMinutes,
            remarks: typeof body.remarks === "string" ? body.remarks.trim() : null,
            verifiedByUserId: userId,
          },
        });

    await recordAuditLog(db, {
      institutionId,
      userId,
      action: `FACULTY_ATTENDANCE_${action}`,
      entityType: "FACULTY_ATTENDANCE",
      entityId: saved.id,
      newValuesJson: JSON.stringify({
        staffId: staff.id,
        date: dateOnly.toISOString().slice(0, 10),
        status: saved.status,
        checkInTime,
        checkOutTime,
        workingMinutes,
      }),
    });

    return NextResponse.json({
      success: true,
      message: "Staff attendance updated.",
      data: saved,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ATTENDANCE_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Faculty Attendance");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const requestId = typeof body.requestId === "string" ? body.requestId.trim() : "";
    const decision = String(body.decision || "").toUpperCase();
    if (!requestId || !["APPROVED", "REJECTED"].includes(decision)) {
      return NextResponse.json(
        { success: false, error: "Request ID and valid decision (APPROVED/REJECTED) are required." },
        { status: 400 }
      );
    }

    const requestRow = await db.approvalRequest.findFirst({
      where: { id: requestId, institutionId, requestType: "FACULTY_ATTENDANCE" },
    });
    if (!requestRow) {
      return NextResponse.json(
        { success: false, error: "Regularisation request not found in this institution." },
        { status: 404 }
      );
    }

    let parsed: any = {};
    try {
      parsed = JSON.parse(requestRow.requestedDataJson || "{}");
    } catch {}

    const remarks = typeof body.remarks === "string" ? body.remarks.trim() : null;

    const updatedRequest = await db.$transaction(async (tx) => {
      const reqUpdated = await tx.approvalRequest.update({
        where: { id: requestRow.id },
        data: {
          status: decision,
          adminRemarks: remarks,
          reviewedByUserId: userId,
          reviewedAt: new Date(),
        },
      });

      if (decision === "APPROVED") {
        let staff = parsed.staffId
          ? await tx.staff.findFirst({ where: { id: parsed.staffId, institutionId }, select: { id: true } })
          : null;
        if (!staff) {
          staff = await tx.staff.findFirst({
            where: { userId: requestRow.userId, institutionId },
            select: { id: true },
          });
        }
        if (staff) {
          const dateOnly = parseDateOnly(parsed.date);
          const checkIn = combineDateAndTime(dateOnly, parsed.checkInTime);
          const checkOut = combineDateAndTime(dateOnly, parsed.checkOutTime);
          const workingMinutes =
            checkIn && checkOut
              ? Math.max(0, Math.round((checkOut.getTime() - checkIn.getTime()) / 60000))
              : null;
          const nextStatus = ["PRESENT", "ABSENT", "LATE", "HALF_DAY", "ON_LEAVE", "ON_DUTY"].includes(
            String(parsed.status || "").toUpperCase()
          )
            ? String(parsed.status).toUpperCase()
            : "PRESENT";

          await tx.facultyAttendance.upsert({
            where: { staffId_date: { staffId: staff.id, date: dateOnly } },
            update: {
              status: nextStatus as any,
              ...(checkIn ? { checkInTime: checkIn } : {}),
              ...(checkOut ? { checkOutTime: checkOut } : {}),
              ...(workingMinutes !== null ? { workingMinutes } : {}),
              remarks: parsed.reason || requestRow.title,
              verifiedByUserId: userId,
              verificationNotes: remarks || "Regularisation approved",
            },
            create: {
              institutionId,
              staffId: staff.id,
              date: dateOnly,
              status: nextStatus as any,
              checkInTime: checkIn,
              checkOutTime: checkOut,
              workingMinutes,
              remarks: parsed.reason || requestRow.title,
              verifiedByUserId: userId,
              verificationNotes: remarks || "Regularisation approved",
            },
          });
        }
      }

      await recordAuditLog(tx, {
        institutionId,
        userId,
        action: `FACULTY_ATTENDANCE_REGULARISATION_${decision}`,
        entityType: "APPROVAL_REQUEST",
        entityId: requestRow.id,
        newValuesJson: JSON.stringify({ decision, remarks }),
      });

      return reqUpdated;
    });

    try {
      await sendNotification({
        institutionId,
        title: `Attendance Regularisation ${decision === "APPROVED" ? "Approved" : "Rejected"}`,
        message: `Your attendance regularisation request ("${requestRow.title}") was ${decision.toLowerCase()}.${remarks ? ` Remarks: ${remarks}` : ""}`,
        category: "ACADEMIC",
        audienceRole: "TEACHER",
        recipientUserIds: [requestRow.userId],
      });
    } catch {}

    return NextResponse.json({
      success: true,
      message: `Regularisation request ${decision.toLowerCase()}.`,
      data: updatedRequest,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
