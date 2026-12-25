import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/session";
import { authorizeStudentOrParentAccess } from "@/lib/security/authorize";
import db from "@/lib/db";
import { buildStudentTimetableSlotWhere } from "@/lib/student/timetable-view";
import {
  buildStudentTimetableSubstitutionIndex,
  getStudentTimetableWeekDates,
  resolveStudentTimetableSubstitution,
} from "@/lib/student/timetable-substitution";

export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth(req);
    const url = new URL(req.url);
    const requestedStudentId = url.searchParams.get("studentId") || session.studentId || session.activeChildId;

    if (!requestedStudentId) {
      return NextResponse.json({ success: false, error: "Missing student ID" }, { status: 400 });
    }

    const { studentId } = await authorizeStudentOrParentAccess(session, requestedStudentId);

    const student = await db.student.findFirst({
      where: { id: studentId, institutionId: session.institutionId },
      select: {
        institutionId: true,
        currentAcademicYearId: true,
        currentCourseId: true,
        currentSemester: true,
        currentSectionId: true,
        currentSection: true,
      },
    });

    if (!student) {
      return NextResponse.json({ success: false, error: "Student not found" }, { status: 404 });
    }

    if (!student.currentAcademicYearId || !student.currentCourseId || !student.currentSection.trim()) {
      return NextResponse.json(
        { success: false, error: "Student academic year, course, or section is not configured." },
        { status: 409 }
      );
    }

    const { weekStart, weekEnd, dateByDay, todayDay } = getStudentTimetableWeekDates();
    const days = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
    const slotWhere = buildStudentTimetableSlotWhere({
      institutionId: student.institutionId,
      academicYearId: student.currentAcademicYearId,
      courseId: student.currentCourseId,
      semester: student.currentSemester,
      sectionId: student.currentSectionId,
      section: student.currentSection,
    });
    const [slots, substitutions, periodConfigs] = await Promise.all([
      db.timetableSlot.findMany({
        where: slotWhere,
        include: {
          subject: true,
          teacher: { include: { user: { select: { fullName: true } } } },
        },
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
        take: 100,
      }),
      db.timetableSubstitution.findMany({
        where: {
          institutionId: student.institutionId,
          date: { gte: weekStart, lte: weekEnd },
          status: { not: "CANCELLED" },
        },
        include: {
          substituteTeacher: {
            select: {
              user: { select: { fullName: true, name: true } },
            },
          },
        },
      }),
      db.periodConfig.findMany({
        where: {
          institutionId: student.institutionId,
          academicYearId: student.currentAcademicYearId,
          isActive: true,
        },
        orderBy: [{ periodNumber: "asc" }, { startTime: "asc" }],
        select: {
          id: true,
          periodNumber: true,
          name: true,
          startTime: true,
          endTime: true,
          type: true,
          isBreak: true,
          isActive: true,
        },
      }),
    ]);

    const substitutionBySlotDate = buildStudentTimetableSubstitutionIndex(substitutions);

    const weeklySchedule: Record<string, any[]> = {};
    const seenSlots = new Set<string>();
    days.forEach((d) => (weeklySchedule[d] = []));

    slots.forEach((slot) => {
      if (weeklySchedule[slot.dayOfWeek]) {
        const dedupeKey = `${slot.dayOfWeek}|${slot.startTime}|${slot.endTime}|${slot.subject.code}|${slot.roomNumber || ""}`;
        if (seenSlots.has(dedupeKey)) return;
        seenSlots.add(dedupeKey);
        const slotDate = dateByDay.get(slot.dayOfWeek);
        const subInfo = slotDate
          ? resolveStudentTimetableSubstitution(slot.id, slotDate, substitutionBySlotDate)
          : undefined;
        const originalTeacherName = slot.teacher?.user.fullName || "Faculty";
        weeklySchedule[slot.dayOfWeek].push({
          id: slot.id,
          periodConfigId: slot.periodConfigId,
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

    const dailySchedule = weeklySchedule[todayDay] || [];

    return NextResponse.json({
      success: true,
      data: {
        institutionId: student.institutionId,
        academicYearId: student.currentAcademicYearId,
        courseId: student.currentCourseId,
        semester: student.currentSemester,
        section: student.currentSection,
        sectionId: student.currentSectionId,
        periodConfigs: periodConfigs.map((period) => ({
          id: period.id,
          periodNumber: period.periodNumber,
          label: period.name,
          startTime: period.startTime,
          endTime: period.endTime,
          type: period.type,
          isBreak: period.isBreak,
          isActive: period.isActive,
        })),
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
