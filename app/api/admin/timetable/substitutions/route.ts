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
import {
  getDayOfWeekFromDate,
  timeRangesOverlap,
} from "@/lib/academics/timetable-conflicts";

function parseDateOnly(value: string): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value.trim())) return null;
  const [y, m, d] = value.trim().slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.TIMETABLE_READ,
    });
    await requireSchoolInstitution(institutionId, "Timetable Substitutions");
    await requireReadReq(req, institutionId);

    const dateStr = req.nextUrl.searchParams.get("date");
    const statusFilter = req.nextUrl.searchParams.get("status");
    const includeMeta = req.nextUrl.searchParams.get("includeMeta") === "true";
    const parsedDate = dateStr ? parseDateOnly(dateStr) : null;

    const [substitutions, metaTeachers, metaSlots] = await Promise.all([
      db.timetableSubstitution.findMany({
        where: {
          institutionId,
          ...(parsedDate ? { date: parsedDate } : {}),
          ...(statusFilter && statusFilter !== "ALL" ? { status: statusFilter.toUpperCase() } : {}),
        },
        include: {
          timetableSlot: {
            include: {
              subject: { select: { id: true, name: true, code: true } },
              course: { select: { id: true, name: true, code: true } },
              sectionRel: { select: { id: true, name: true } },
            },
          },
          originalTeacher: {
            select: { id: true, employeeId: true, user: { select: { id: true, name: true, email: true } } },
          },
          substituteTeacher: {
            select: { id: true, employeeId: true, user: { select: { id: true, name: true, email: true } } },
          },
        },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        take: 200,
      }),
      includeMeta
        ? db.teacher.findMany({
            where: { institutionId },
            select: {
              id: true,
              employeeId: true,
              department: true,
              designation: true,
              user: { select: { id: true, name: true, email: true } },
            },
            orderBy: { employeeId: "asc" },
          })
        : Promise.resolve(undefined),
      includeMeta
        ? db.timetableSlot.findMany({
            where: { institutionId, status: "ACTIVE" },
            include: {
              subject: { select: { id: true, code: true, name: true } },
              course: { select: { id: true, name: true } },
              sectionRel: { select: { id: true, name: true } },
              teacher: { select: { id: true, user: { select: { name: true } } } },
            },
            orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
          })
        : Promise.resolve(undefined),
    ]);

    return NextResponse.json({
      success: true,
      data: substitutions,
      ...(includeMeta ? { teachers: metaTeachers, slots: metaSlots } : {}),
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TIMETABLE_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Timetable Substitutions");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const dateObj = parseDateOnly(String(body.date || ""));
    const timetableSlotId = typeof body.timetableSlotId === "string" ? body.timetableSlotId.trim() : "";
    const substituteTeacherId =
      typeof body.substituteTeacherId === "string" ? body.substituteTeacherId.trim() : "";

    if (!dateObj || !timetableSlotId || !substituteTeacherId) {
      return NextResponse.json(
        {
          success: false,
          error: "Substitution date, timetable slot, and substitute faculty member are required.",
        },
        { status: 400 }
      );
    }

    const [slot, substituteTeacher] = await Promise.all([
      db.timetableSlot.findFirst({
        where: { id: timetableSlotId, institutionId },
        include: {
          subject: { select: { id: true, name: true, code: true } },
          course: { select: { id: true, name: true } },
          sectionRel: { select: { id: true, name: true } },
          teacher: {
            select: { id: true, user: { select: { name: true } } },
          },
        },
      }),
      db.teacher.findFirst({
        where: { id: substituteTeacherId, institutionId },
        include: {
          user: { select: { id: true, name: true, email: true } },
        },
      }),
    ]);

    if (!slot) {
      return NextResponse.json(
        { success: false, error: "Timetable slot not found in this institution." },
        { status: 404 }
      );
    }

    if (!substituteTeacher) {
      return NextResponse.json(
        { success: false, error: "Substitute faculty member not found in this institution." },
        { status: 404 }
      );
    }

    if (slot.teacherId && slot.teacherId === substituteTeacher.id) {
      return NextResponse.json(
        { success: false, error: "Substitute faculty cannot be the same as the regularly assigned faculty." },
        { status: 400 }
      );
    }

    const targetDayOfWeek = getDayOfWeekFromDate(dateObj);
    if (String(slot.dayOfWeek).toUpperCase() !== targetDayOfWeek) {
      return NextResponse.json(
        {
          success: false,
          error: `Selected date (${String(body.date).slice(0, 10)}) is ${targetDayOfWeek}, but the chosen slot runs on ${slot.dayOfWeek}.`,
        },
        { status: 400 }
      );
    }

    // Conflict Check 1: Substitute already teaching a regular period at the same time
    const regularSlots = await db.timetableSlot.findMany({
      where: {
        institutionId,
        teacherId: substituteTeacher.id,
        dayOfWeek: slot.dayOfWeek,
        status: "ACTIVE",
        id: { not: slot.id },
      },
      include: { subject: { select: { name: true } } },
    });

    const regularConflict = regularSlots.find((other) =>
      timeRangesOverlap(slot.startTime, slot.endTime, other.startTime, other.endTime)
    );
    if (regularConflict) {
      return NextResponse.json(
        {
          success: false,
          error: `Substitute conflict: ${substituteTeacher.user?.name || "Faculty"} already teaches ${regularConflict.subject?.name || "another subject"} (${regularConflict.startTime}-${regularConflict.endTime}) on ${slot.dayOfWeek}.`,
        },
        { status: 409 }
      );
    }

    // Conflict Check 2: Substitute already assigned another substitution on this date & overlapping time
    const sameDaySubs = await db.timetableSubstitution.findMany({
      where: {
        institutionId,
        date: dateObj,
        substituteTeacherId: substituteTeacher.id,
        status: { not: "CANCELLED" },
      },
      include: {
        timetableSlot: { select: { id: true, startTime: true, endTime: true, subject: { select: { name: true } } } },
      },
    });

    const subConflict = sameDaySubs.find(
      (s) =>
        s.timetableSlotId !== slot.id &&
        timeRangesOverlap(slot.startTime, slot.endTime, s.timetableSlot.startTime, s.timetableSlot.endTime)
    );
    if (subConflict) {
      return NextResponse.json(
        {
          success: false,
          error: `Substitute conflict: ${substituteTeacher.user?.name || "Faculty"} is already substituting for ${subConflict.timetableSlot.subject?.name || "another period"} at this time on ${String(body.date).slice(0, 10)}.`,
        },
        { status: 409 }
      );
    }

    const existingForSlotDate = await db.timetableSubstitution.findFirst({
      where: { institutionId, date: dateObj, timetableSlotId: slot.id },
    });

    const shouldNotify = body.notifySubstitute !== false;
    const saved = existingForSlotDate
      ? await db.timetableSubstitution.update({
          where: { id: existingForSlotDate.id },
          data: {
            originalTeacherId: slot.teacherId,
            substituteTeacherId: substituteTeacher.id,
            reason: typeof body.reason === "string" ? body.reason.trim() : existingForSlotDate.reason,
            notes: typeof body.notes === "string" ? body.notes.trim() : existingForSlotDate.notes,
            status: shouldNotify ? "NOTIFIED" : "ASSIGNED",
            notifiedAt: shouldNotify ? new Date() : existingForSlotDate.notifiedAt,
          },
          include: {
            timetableSlot: { include: { subject: true, course: true, sectionRel: true } },
            originalTeacher: { include: { user: { select: { id: true, name: true, email: true } } } },
            substituteTeacher: { include: { user: { select: { id: true, name: true, email: true } } } },
          },
        })
      : await db.timetableSubstitution.create({
          data: {
            institutionId,
            date: dateObj,
            timetableSlotId: slot.id,
            originalTeacherId: slot.teacherId,
            substituteTeacherId: substituteTeacher.id,
            reason: typeof body.reason === "string" ? body.reason.trim() : null,
            notes: typeof body.notes === "string" ? body.notes.trim() : null,
            status: shouldNotify ? "NOTIFIED" : "ASSIGNED",
            notifiedAt: shouldNotify ? new Date() : null,
            createdByUserId: userId,
          },
          include: {
            timetableSlot: { include: { subject: true, course: true, sectionRel: true } },
            originalTeacher: { include: { user: { select: { id: true, name: true, email: true } } } },
            substituteTeacher: { include: { user: { select: { id: true, name: true, email: true } } } },
          },
        });

    if (shouldNotify && substituteTeacher.user?.id) {
      const classLabel = slot.course?.name
        ? `${slot.course.name} (${slot.sectionRel?.name || slot.section || "A"})`
        : `Section ${slot.section || "A"}`;
      try {
        await sendNotification({
          institutionId,
          title: `Substitution Duty Assigned (${String(body.date).slice(0, 10)})`,
          message: `You have been assigned to cover ${slot.subject?.name || "class"} for ${classLabel} from ${slot.startTime || ""} to ${slot.endTime || ""}${slot.roomNumber ? ` in ${slot.roomNumber}` : ""}.${body.reason ? ` Reason: ${body.reason}` : ""}`,
          category: "ACADEMIC",
          audienceRole: "TEACHER",
          recipientUserIds: [substituteTeacher.user.id],
          mandatory: true,
        });
      } catch (notifyErr) {
        console.warn("[POST /api/admin/timetable/substitutions] Notification warning:", notifyErr);
      }
    }

    await recordAuditLog(db, {
      institutionId,
      userId,
      action: "ASSIGN_TIMETABLE_SUBSTITUTION",
      entityType: "TIMETABLE_SUBSTITUTION",
      entityId: saved.id,
      newValuesJson: JSON.stringify({
        date: String(body.date).slice(0, 10),
        timetableSlotId: slot.id,
        substituteTeacherId: substituteTeacher.id,
        substituteTeacherName: substituteTeacher.user?.name,
        subjectName: slot.subject?.name,
        notified: shouldNotify,
      }),
    });

    return NextResponse.json({
      success: true,
      message: shouldNotify
        ? "Substitution assigned and faculty member notified."
        : "Substitution assigned successfully.",
      data: saved,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TIMETABLE_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Timetable Substitutions");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json({ success: false, error: "Substitution ID is required." }, { status: 400 });
    }

    const existing = await db.timetableSubstitution.findFirst({
      where: { id, institutionId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Substitution not found." }, { status: 404 });
    }

    const allowedStatuses = new Set(["ASSIGNED", "NOTIFIED", "COMPLETED", "CANCELLED"]);
    const nextStatus =
      typeof body.status === "string" && allowedStatuses.has(body.status.toUpperCase())
        ? body.status.toUpperCase()
        : existing.status;

    const updated = await db.timetableSubstitution.update({
      where: { id: existing.id },
      data: {
        status: nextStatus,
        notes: typeof body.notes === "string" ? body.notes.trim() : existing.notes,
      },
    });

    await recordAuditLog(db, {
      institutionId,
      userId,
      action: "UPDATE_TIMETABLE_SUBSTITUTION",
      entityType: "TIMETABLE_SUBSTITUTION",
      entityId: updated.id,
      newValuesJson: JSON.stringify({ status: updated.status, notes: updated.notes }),
    });

    return NextResponse.json({
      success: true,
      message: "Substitution updated.",
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.TIMETABLE_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Timetable Substitutions");
    await requireWriteReq(req, institutionId);
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Substitution ID is required." }, { status: 400 });
    }

    const deleted = await db.timetableSubstitution.deleteMany({
      where: { id, institutionId },
    });
    if (deleted.count === 0) {
      return NextResponse.json({ success: false, error: "Substitution not found." }, { status: 404 });
    }

    await recordAuditLog(db, {
      institutionId,
      userId,
      action: "DELETE_TIMETABLE_SUBSTITUTION",
      entityType: "TIMETABLE_SUBSTITUTION",
      entityId: id,
    });

    return NextResponse.json({ success: true, message: "Substitution deleted." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
