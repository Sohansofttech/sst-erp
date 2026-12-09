import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const requestedStudentId = url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    const student = await db.student.findUnique({
      where: { id: studentId },
      select: { currentSemester: true, currentSection: true },
    });

    if (!student) {
      return NextResponse.json({ success: false, error: "Student not found" }, { status: 404 });
    }

    const todayIso = new Date().toLocaleDateString("en-CA");
    const [slots, activeSubstitutions] = await Promise.all([
      db.timetableSlot.findMany({
        where: {
          institutionId: session.institutionId,
          semester: student.currentSemester,
          section: student.currentSection,
        },
        include: {
          subject: true,
          teacher: { include: { user: { select: { fullName: true } } } },
        },
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
        take: 100,
      }),
      db.approvalRequest.findMany({
        where: {
          institutionId: session.institutionId,
          requestType: "TIMETABLE_SUBSTITUTION",
          status: "ACTIVE",
        },
        select: {
          requestedDataJson: true,
        },
      }),
    ]);

    const substituteByAbsentTeacher = new Map<
      string,
      { substituteTeacherName: string; handoverNotes?: string; fromDate?: string; toDate?: string }
    >();
    for (const req of activeSubstitutions) {
      try {
        const meta = req.requestedDataJson ? JSON.parse(req.requestedDataJson) : null;
        if (!meta?.absentTeacherId || !meta?.substituteTeacherName) continue;
        if (meta.fromDate && todayIso < meta.fromDate) continue;
        if (meta.toDate && todayIso > meta.toDate) continue;
        substituteByAbsentTeacher.set(meta.absentTeacherId, {
          substituteTeacherName: meta.substituteTeacherName,
          handoverNotes: meta.handoverNotes || undefined,
          fromDate: meta.fromDate,
          toDate: meta.toDate,
        });
      } catch {
        // Ignore malformed metadata
      }
    }

    const days = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
    const weeklySchedule: Record<string, any[]> = {};
    const seenSlots = new Set<string>();
    days.forEach((d) => (weeklySchedule[d] = []));

    slots.forEach((slot) => {
      if (weeklySchedule[slot.dayOfWeek]) {
        const dedupeKey = `${slot.dayOfWeek}|${slot.startTime}|${slot.endTime}|${slot.subject.code}|${slot.roomNumber || ""}`;
        if (seenSlots.has(dedupeKey)) return;
        seenSlots.add(dedupeKey);
        const subInfo = slot.teacherId ? substituteByAbsentTeacher.get(slot.teacherId) : undefined;
        const originalTeacherName = slot.teacher?.user.fullName || "Faculty";
        weeklySchedule[slot.dayOfWeek].push({
          id: slot.id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          roomNumber: slot.roomNumber,
          subjectCode: slot.subject.code,
          subjectName: slot.subject.name,
          isElective: slot.subject.isElective,
          teacherName: subInfo ? subInfo.substituteTeacherName : originalTeacherName,
          originalTeacherName,
          isSubstituted: Boolean(subInfo),
          substituteTeacherName: subInfo?.substituteTeacherName ?? null,
          handoverNotes: subInfo?.handoverNotes ?? null,
        });
      }
    });

    const todayDayName = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date().getDay()];
    const dailySchedule = weeklySchedule[todayDayName] || [];

    return NextResponse.json({
      success: true,
      data: {
        semester: student.currentSemester,
        section: student.currentSection,
        dailySchedule,
        weeklySchedule,
      },
    }, {
      headers: {
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch timetable" },
      { status: err.name === "ForbiddenError" ? 403 : 500 }
    );
  }
}
