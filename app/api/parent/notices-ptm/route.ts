import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { requireAuth, UnauthorizedError, ForbiddenError } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import { requireSchoolInstitution } from "@/lib/security/school-gate";
import { sendNotification } from "@/lib/services/notification.service";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    await requireSchoolInstitution(session.institutionId, "Parent Notices & PTM");
    const url = new URL(req.url);
    const requestedStudentId =
      url.searchParams.get("studentId") || session.activeChildId || session.studentId;

    let authorizedStudentId: string | null = null;
    if (requestedStudentId) {
      const auth = await authorizeStudentOrParentAccess(session, requestedStudentId);
      authorizedStudentId = auth.studentId;
    } else if (session.role !== "PARENT") {
      return NextResponse.json(
        { success: false, error: "Forbidden: Parent or authorized student access required." },
        { status: 403 }
      );
    }

    const [recipientRows, meetings] = await Promise.all([
      db.notificationRecipient.findMany({
        where: {
          userId: session.userId,
          notification: { institutionId: session.institutionId },
        },
        include: {
          notification: true,
        },
        orderBy: { notification: { createdAt: "desc" } },
        take: 100,
      }),
      authorizedStudentId
        ? db.parentTeacherMeeting.findMany({
            where: {
              institutionId: session.institutionId,
              studentId: authorizedStudentId,
            },
            include: {
              teacher: {
                select: {
                  id: true,
                  department: true,
                  designation: true,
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
                },
              },
            },
            orderBy: [{ meetingDate: "asc" }, { startTime: "asc" }],
            take: 100,
          })
        : Promise.resolve([]),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        notices: recipientRows.map((r) => ({
          id: r.id,
          notificationId: r.notificationId,
          title: r.notification?.title || "",
          message: r.notification?.message || "",
          category: r.notification?.category || "ANNOUNCEMENT",
          isEmergency: Boolean(r.notification?.isEmergency),
          requiresAcknowledgement: Boolean(r.notification?.requiresAcknowledgement),
          isRead: r.isRead,
          readAt: r.readAt,
          acknowledgedAt: r.acknowledgedAt,
          acknowledgementNote: r.acknowledgementNote,
          createdAt: r.notification?.createdAt,
        })),
        meetings,
      },
    });
  } catch (err: any) {
    if (err instanceof UnauthorizedError || err?.name === "UnauthorizedError") {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (err instanceof ForbiddenError || err?.name === "ForbiddenError") {
      return NextResponse.json({ success: false, error: err.message }, { status: 403 });
    }
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to load notices and PTMs." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    await requireSchoolInstitution(session.institutionId, "Parent Notices & PTM");
    const body = await req.json();
    const action = String(body.action || "").toUpperCase();

    if (action === "ACKNOWLEDGE_NOTICE") {
      const recipientId = typeof body.notificationRecipientId === "string" ? body.notificationRecipientId : "";
      if (!recipientId) {
        return NextResponse.json({ success: false, error: "Notification ID is required." }, { status: 400 });
      }
      const now = new Date();
      const updated = await db.notificationRecipient.updateMany({
        where: {
          id: recipientId,
          userId: session.userId,
          notification: { institutionId: session.institutionId },
        },
        data: {
          isRead: true,
          readAt: now,
          acknowledgedAt: now,
          acknowledgementNote:
            typeof body.acknowledgementNote === "string" ? body.acknowledgementNote.trim() : null,
        },
      });
      if (updated.count === 0) {
        return NextResponse.json({ success: false, error: "Notice not found." }, { status: 404 });
      }
      return NextResponse.json({ success: true, message: "Notice acknowledged." });
    }

    if (action === "CONFIRM_PTM") {
      const meetingId = typeof body.meetingId === "string" ? body.meetingId : "";
      if (!meetingId) {
        return NextResponse.json({ success: false, error: "Meeting ID is required." }, { status: 400 });
      }

      const meeting = await db.parentTeacherMeeting.findFirst({
        where: { id: meetingId, institutionId: session.institutionId },
        include: {
          teacher: { select: { userId: true } },
          student: { select: { firstName: true, lastName: true, fullName: true } },
        },
      });
      if (!meeting) {
        return NextResponse.json({ success: false, error: "PTM not found." }, { status: 404 });
      }

      // Strictly enforce verified GuardianLink ownership of this child
      await authorizeStudentOrParentAccess(session, meeting.studentId);

      const updated = await db.parentTeacherMeeting.update({
        where: { id: meeting.id },
        data: { status: "CONFIRMED" },
      });

      if (meeting.teacher?.userId) {
        const studentName =
          meeting.student.fullName ||
          `${meeting.student.firstName} ${meeting.student.lastName}`.trim();
        try {
          await sendNotification({
            institutionId: session.institutionId,
            title: `PTM Confirmed — ${studentName}`,
            message: `Parent confirmed attendance for "${meeting.title}" on ${new Date(meeting.meetingDate).toISOString().slice(0, 10)} (${meeting.startTime}–${meeting.endTime}).`,
            category: "ACADEMIC",
            audienceRole: "TEACHER",
            recipientUserIds: [meeting.teacher.userId],
          });
        } catch {}
      }

      return NextResponse.json({
        success: true,
        message: "PTM attendance confirmed.",
        data: updated,
      });
    }

    if (action === "REQUEST_PTM") {
      const studentId = typeof body.studentId === "string" ? body.studentId.trim() : "";
      const meetingDateRaw = typeof body.meetingDate === "string" ? body.meetingDate.trim() : "";
      const startTime = typeof body.startTime === "string" ? body.startTime.trim() : "";
      const endTime = typeof body.endTime === "string" ? body.endTime.trim() : "";
      const title = typeof body.title === "string" && body.title.trim() ? body.title.trim() : "Parent-Teacher Meeting Request";
      const notes = typeof body.notes === "string" ? body.notes.trim() : null;

      if (!studentId || !meetingDateRaw || !startTime || !endTime) {
        return NextResponse.json(
          { success: false, error: "Child, meeting date, and start/end time are required." },
          { status: 400 }
        );
      }

      await authorizeStudentOrParentAccess(session, studentId);
      const parsedDate = new Date(`${meetingDateRaw.slice(0, 10)}T00:00:00.000Z`);
      if (Number.isNaN(parsedDate.getTime())) {
        return NextResponse.json({ success: false, error: "Invalid meeting date." }, { status: 400 });
      }

      const [guardianLink, overlapping] = await Promise.all([
        db.guardianLink.findFirst({
          where: {
            institutionId: session.institutionId,
            studentId,
            isVerified: true,
            canAccessPortal: true,
            guardianAccount: { userId: session.userId },
          },
          select: { guardianAccountId: true },
        }),
        db.parentTeacherMeeting.findFirst({
          where: {
            institutionId: session.institutionId,
            studentId,
            meetingDate: parsedDate,
            startTime,
            status: { not: "CANCELLED" },
          },
          select: { id: true },
        }),
      ]);

      if (overlapping) {
        return NextResponse.json(
          { success: false, error: "A PTM is already scheduled for this student at that date and time." },
          { status: 409 }
        );
      }

      const created = await db.parentTeacherMeeting.create({
        data: {
          institutionId: session.institutionId,
          studentId,
          guardianId: guardianLink?.guardianAccountId || null,
          parentUserId: session.userId,
          title,
          meetingDate: parsedDate,
          startTime,
          endTime,
          mode: body.mode === "ONLINE" ? "ONLINE" : "IN_PERSON",
          locationOrLink: body.mode === "ONLINE" ? "Online Meeting" : "School Campus",
          notes,
          status: "CONFIRMED",
          createdByUserId: session.userId,
        },
      });

      return NextResponse.json({
        success: true,
        message: "PTM slot booked successfully.",
        data: created,
      });
    }

    return NextResponse.json({ success: false, error: "Unsupported action." }, { status: 400 });
  } catch (err: any) {
    if (err instanceof UnauthorizedError || err?.name === "UnauthorizedError") {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (err instanceof ForbiddenError || err?.name === "ForbiddenError") {
      return NextResponse.json({ success: false, error: err.message }, { status: 403 });
    }
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to update parent record." },
      { status: 500 }
    );
  }
}
