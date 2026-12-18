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
  parseTimeToMinutes,
  timeRangesOverlap,
} from "@/lib/academics/timetable-conflicts";

function parseDateOnly(value?: string | null): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value.trim())) return null;
  const [y, m, d] = value.trim().slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export async function GET(req: NextRequest) {
  try {
    const { institutionId } = await resolveAdminContext(req, {
      requiredPermission: PERMISSIONS.ACADEMICS_READ,
    });
    await requireSchoolInstitution(institutionId, "Parent-Teacher Meetings");
    await requireReadReq(req, institutionId);

    const includeMeta = req.nextUrl.searchParams.get("includeMeta") === "true";
    const statusFilter = req.nextUrl.searchParams.get("status");

    const [meetings, teachers, students] = await Promise.all([
      db.parentTeacherMeeting.findMany({
        where: {
          institutionId,
          ...(statusFilter && statusFilter !== "ALL"
            ? { status: statusFilter.toUpperCase() }
            : {}),
        },
        include: {
          teacher: {
            select: {
              id: true,
              employeeId: true,
              department: true,
              user: { select: { id: true, name: true, email: true } },
            },
          },
          student: {
            select: {
              id: true,
              fullName: true,
              firstName: true,
              lastName: true,
              admissionNumber: true,
              rollNumber: true,
            },
          },
          guardian: {
            select: {
              id: true,
              fullName: true,
              phone: true,
              relationship: true,
              user: { select: { email: true } },
            },
          },
        },
        orderBy: [{ meetingDate: "asc" }, { startTime: "asc" }],
        take: 200,
      }),
      includeMeta
        ? db.teacher.findMany({
            where: { institutionId },
            select: {
              id: true,
              employeeId: true,
              department: true,
              user: { select: { id: true, name: true, email: true } },
            },
            orderBy: { employeeId: "asc" },
          })
        : Promise.resolve(undefined),
      includeMeta
        ? db.student.findMany({
            where: { institutionId, status: "ACTIVE" },
            select: {
              id: true,
              fullName: true,
              firstName: true,
              lastName: true,
              admissionNumber: true,
              rollNumber: true,
            },
            orderBy: [{ fullName: "asc" }, { rollNumber: "asc" }],
            take: 500,
          })
        : Promise.resolve(undefined),
    ]);

    return NextResponse.json({
      success: true,
      data: meetings,
      ...(includeMeta ? { teachers, students } : {}),
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ACADEMICS_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Parent-Teacher Meetings");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const title = typeof body.title === "string" ? body.title.trim() : "";
    const meetingDate = parseDateOnly(body.meetingDate);
    const startTime = typeof body.startTime === "string" ? body.startTime.trim() : "";
    const endTime = typeof body.endTime === "string" ? body.endTime.trim() : "";
    const studentId = typeof body.studentId === "string" ? body.studentId.trim() : "";
    const teacherId =
      typeof body.teacherId === "string" && body.teacherId.trim()
        ? body.teacherId.trim()
        : null;

    if (!title || !meetingDate || !startTime || !endTime || !studentId) {
      return NextResponse.json(
        {
          success: false,
          error: "Meeting title, date, start/end time, and student are required.",
        },
        { status: 400 }
      );
    }

    const startMin = parseTimeToMinutes(startTime);
    const endMin = parseTimeToMinutes(endTime);
    if (startMin === null || endMin === null || endMin <= startMin) {
      return NextResponse.json(
        { success: false, error: "Valid PTM start and end times (end > start) are required." },
        { status: 400 }
      );
    }

    const [student, teacher, primaryGuardianLink] = await Promise.all([
      db.student.findFirst({
        where: { id: studentId, institutionId },
        select: { id: true, fullName: true, firstName: true, lastName: true, userId: true },
      }),
      teacherId
        ? db.teacher.findFirst({
            where: { id: teacherId, institutionId },
            select: { id: true, userId: true, user: { select: { name: true } } },
          })
        : Promise.resolve(null),
      db.guardianLink.findFirst({
        where: { institutionId, studentId, isVerified: true },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        include: {
          guardianAccount: {
            select: { id: true, userId: true, fullName: true },
          },
        },
      }),
    ]);

    if (!student) {
      return NextResponse.json(
        { success: false, error: "Student not found in this institution." },
        { status: 404 }
      );
    }
    if (teacherId && !teacher) {
      return NextResponse.json(
        { success: false, error: "Teacher not found in this institution." },
        { status: 404 }
      );
    }

    // Slot conflict check for Teacher and Student on the same meetingDate
    const sameDayMeetings = await db.parentTeacherMeeting.findMany({
      where: {
        institutionId,
        meetingDate,
        status: { not: "CANCELLED" },
        OR: [
          ...(teacher ? [{ teacherId: teacher.id }] : []),
          { studentId: student.id },
        ],
      },
      include: {
        student: { select: { fullName: true, firstName: true } },
      },
    });

    for (const m of sameDayMeetings) {
      if (!timeRangesOverlap(startTime, endTime, m.startTime, m.endTime)) continue;
      if (teacher && m.teacherId === teacher.id) {
        return NextResponse.json(
          {
            success: false,
            error: `Slot conflict: ${teacher.user?.name || "Teacher"} already has a PTM scheduled from ${m.startTime} to ${m.endTime} on ${String(body.meetingDate).slice(0, 10)}.`,
          },
          { status: 409 }
        );
      }
      if (m.studentId === student.id) {
        return NextResponse.json(
          {
            success: false,
            error: `Slot conflict: Student already has a PTM scheduled from ${m.startTime} to ${m.endTime} on ${String(body.meetingDate).slice(0, 10)}.`,
          },
          { status: 409 }
        );
      }
    }

    const mode = ["IN_PERSON", "ONLINE", "PHONE"].includes(String(body.mode || "").toUpperCase())
      ? String(body.mode).toUpperCase()
      : "IN_PERSON";

    const created = await db.parentTeacherMeeting.create({
      data: {
        institutionId,
        title,
        meetingDate,
        startTime,
        endTime,
        mode,
        locationOrLink:
          typeof body.locationOrLink === "string" ? body.locationOrLink.trim() : null,
        teacherId: teacher?.id || null,
        studentId: student.id,
        guardianId: primaryGuardianLink?.guardianAccount?.id || null,
        parentUserId: primaryGuardianLink?.guardianAccount?.userId || null,
        status: "SCHEDULED",
        agenda: typeof body.agenda === "string" ? body.agenda.trim() : null,
        createdByUserId: userId,
      },
      include: {
        teacher: { include: { user: { select: { id: true, name: true, email: true } } } },
        student: { select: { id: true, fullName: true, admissionNumber: true, rollNumber: true } },
        guardian: { select: { id: true, fullName: true, phone: true } },
      },
    });

    const recipientUserIds = Array.from(
      new Set(
        [
          teacher?.userId,
          primaryGuardianLink?.guardianAccount?.userId,
        ].filter((id): id is string => Boolean(id))
      )
    );

    if (recipientUserIds.length > 0) {
      const studentDisplay =
        student.fullName || `${student.firstName} ${student.lastName}`.trim();
      try {
        await sendNotification({
          institutionId,
          title: `PTM Scheduled: ${title}`,
          message: `Parent-Teacher Meeting for ${studentDisplay} on ${String(body.meetingDate).slice(0, 10)} (${startTime}–${endTime}, ${mode.replace("_", " ")}).${body.locationOrLink ? ` Location/Link: ${body.locationOrLink}` : ""}`,
          category: "ACADEMIC",
          audienceRole: "PARENT",
          recipientUserIds,
          mandatory: true,
        });
      } catch (notifyErr) {
        console.warn("[POST /api/admin/communication/ptm] Notification warning:", notifyErr);
      }
    }

    await recordAuditLog(db, {
      institutionId,
      userId,
      action: "SCHEDULE_PTM",
      entityType: "PARENT_TEACHER_MEETING",
      entityId: created.id,
      newValuesJson: JSON.stringify({
        title,
        meetingDate: String(body.meetingDate).slice(0, 10),
        startTime,
        endTime,
        studentId: student.id,
        teacherId: teacher?.id || null,
      }),
    });

    return NextResponse.json({
      success: true,
      message: "Parent-Teacher Meeting scheduled successfully.",
      data: created,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ACADEMICS_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Parent-Teacher Meetings");
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) {
      return NextResponse.json({ success: false, error: "Meeting ID is required." }, { status: 400 });
    }

    const existing = await db.parentTeacherMeeting.findFirst({
      where: { id, institutionId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "PTM record not found." }, { status: 404 });
    }

    const allowed = new Set(["SCHEDULED", "CONFIRMED", "COMPLETED", "CANCELLED"]);
    const status =
      typeof body.status === "string" && allowed.has(body.status.toUpperCase())
        ? body.status.toUpperCase()
        : existing.status;

    const updated = await db.parentTeacherMeeting.update({
      where: { id: existing.id },
      data: {
        status,
        notes: typeof body.notes === "string" ? body.notes.trim() : existing.notes,
      },
    });

    await recordAuditLog(db, {
      institutionId,
      userId,
      action: "UPDATE_PTM",
      entityType: "PARENT_TEACHER_MEETING",
      entityId: updated.id,
      newValuesJson: JSON.stringify({ status: updated.status, notes: updated.notes }),
    });

    return NextResponse.json({
      success: true,
      message: "PTM status updated.",
      data: updated,
    });
  } catch (error) {
    return handleAdminApiError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { institutionId, userId } = await requireActiveSubscription(req, {
      requiredPermission: PERMISSIONS.ACADEMICS_WRITE,
    });
    await requireSchoolInstitution(institutionId, "Parent-Teacher Meetings");
    await requireWriteReq(req, institutionId);
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Meeting ID is required." }, { status: 400 });
    }

    const deleted = await db.parentTeacherMeeting.deleteMany({
      where: { id, institutionId },
    });
    if (deleted.count === 0) {
      return NextResponse.json({ success: false, error: "PTM record not found." }, { status: 404 });
    }

    await recordAuditLog(db, {
      institutionId,
      userId,
      action: "DELETE_PTM",
      entityType: "PARENT_TEACHER_MEETING",
      entityId: id,
    });

    return NextResponse.json({ success: true, message: "PTM deleted." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
