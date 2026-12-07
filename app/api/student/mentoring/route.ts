import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { assertStudentPasswordChanged, authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import { sendNotification } from "@/lib/services/notification.service";
import db from "@/lib/db";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const requestedStudentId = url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId, isParent } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    // CRITICAL SECURITY RULE:
    // "Private mentoring notes must NOT be visible to parents."
    // If the requester is a parent, strictly exclude records with isPrivateNote = true!
    const [records, ackRecords] = await Promise.all([
      db.mentoringRecord.findMany({
        where: {
          studentId,
          institutionId: session.institutionId,
          ...(isParent ? { isPrivateNote: false } : {}),
        },
        include: {
          mentorTeacher: {
            include: {
              user: { select: { fullName: true, email: true, phone: true } },
            },
          },
        },
        orderBy: { sessionDate: "desc" },
        take: 100,
      }),
      db.approvalRequest.findMany({
        where: {
          institutionId: session.institutionId,
          requestType: "MENTORING_ACK",
        },
        select: { requestedDataJson: true, createdAt: true },
      }),
    ]);

    const ackMap = new Map<string, { acknowledgedAt?: string; studentReflection?: string }>();
    for (const ack of ackRecords) {
      try {
        const meta = ack.requestedDataJson ? JSON.parse(ack.requestedDataJson) : null;
        if (meta?.mentoringRecordId && meta?.studentId === studentId) {
          ackMap.set(meta.mentoringRecordId, {
            acknowledgedAt: meta.acknowledgedAt || ack.createdAt?.toISOString(),
            studentReflection: meta.studentReflection || undefined,
          });
        }
      } catch {}
    }

    return NextResponse.json({
      success: true,
      data: records.map((r) => {
        const ack = ackMap.get(r.id);
        let parsedActionItems: string[] = [];
        if (r.studentActionItems) {
          try {
            const parsed = JSON.parse(r.studentActionItems);
            parsedActionItems = Array.isArray(parsed) ? parsed : [r.studentActionItems];
          } catch {
            parsedActionItems = [r.studentActionItems];
          }
        }
        return {
          id: r.id,
          sessionDate: r.sessionDate,
          mentorName: r.mentorTeacher.user.fullName,
          mentorDesignation: r.mentorTeacher.designation,
          mentorDepartment: r.mentorTeacher.department,
          mentorEmail: r.mentorTeacher.user.email,
          topicsDiscussed: r.topicsDiscussed,
          studentActionItems: r.studentActionItems,
          actionItemsList: parsedActionItems,
          followUpDate: r.followUpDate,
          isPrivateNote: r.isPrivateNote,
          // Double security guard: If isParent is true, mentorNotes must never leak
          mentorNotes: isParent && r.isPrivateNote ? null : r.mentorNotes,
          isAcknowledged: Boolean(ack),
          acknowledgedAt: ack?.acknowledgedAt || null,
          studentReflection: ack?.studentReflection || null,
        };
      }),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message },
      { status: err.name === "ForbiddenError" ? 403 : 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    assertStudentPasswordChanged(session);

    if (session.role !== "STUDENT" || !session.studentId) {
      return NextResponse.json(
        { success: false, error: "Only students may acknowledge mentoring sessions" },
        { status: 403 }
      );
    }

    const body = await req.json();
    const mentoringRecordId = String(body?.mentoringRecordId || "").trim();
    const studentReflection = String(body?.studentReflection || "").trim();

    if (!mentoringRecordId) {
      return NextResponse.json({ success: false, error: "Mentoring record ID is required" }, { status: 400 });
    }

    const record = await db.mentoringRecord.findFirst({
      where: {
        id: mentoringRecordId,
        studentId: session.studentId,
        institutionId: session.institutionId,
        isPrivateNote: false,
      },
      include: {
        mentorTeacher: { select: { userId: true } },
        student: { select: { firstName: true, lastName: true } },
      },
    });

    if (!record) {
      return NextResponse.json({ success: false, error: "Mentoring session not found" }, { status: 404 });
    }

    const acknowledgedAt = new Date().toISOString();
    await db.approvalRequest.upsert({
      where: { id: `apr-ment-ack-${mentoringRecordId}` },
      update: {
        status: "APPROVED",
        reviewedAt: new Date(),
        requestedDataJson: JSON.stringify({
          mentoringRecordId,
          studentId: session.studentId,
          acknowledgedAt,
          studentReflection: studentReflection || undefined,
        }),
      },
      create: {
        id: `apr-ment-ack-${mentoringRecordId}`,
        institutionId: session.institutionId,
        userId: session.userId,
        requestType: "MENTORING_ACK",
        title: `Mentoring Acknowledged: ${record.topicsDiscussed.slice(0, 60)}`,
        status: "APPROVED",
        reviewedAt: new Date(),
        requestedDataJson: JSON.stringify({
          mentoringRecordId,
          studentId: session.studentId,
          acknowledgedAt,
          studentReflection: studentReflection || undefined,
        }),
      },
    });

    if (record.mentorTeacher?.userId) {
      const studentName = `${record.student?.firstName || ""} ${record.student?.lastName || ""}`.trim() || "Student";
      await sendNotification({
        institutionId: session.institutionId,
        title: `Mentoring Acknowledged by ${studentName}`,
        message: `${studentName} acknowledged your mentoring session "${record.topicsDiscussed}".${studentReflection ? ` Reflection: "${studentReflection}"` : ""}`,
        category: "ACADEMIC",
        audienceRole: "TEACHER",
        recipientUserIds: [record.mentorTeacher.userId],
      }).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      data: { mentoringRecordId, isAcknowledged: true, acknowledgedAt, studentReflection: studentReflection || null },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to acknowledge mentoring session" },
      { status: err.name === "ForbiddenError" ? 403 : 500 }
    );
  }
}
