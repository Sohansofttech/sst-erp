import { NextRequest, NextResponse } from "next/server";
import {
  resolveAdminContext,
  requireActiveSubscription,
  handleAdminApiError,
} from "@/lib/security/admin-auth";
import { resolveAuthorizedDivisionFilter } from "@/lib/security/division-context";
import { createTimetableSlot, recordAuditLog } from "@/lib/services/institution-admin.service";
import db from "@/lib/db";
import { requireReadReq, requireWriteReq } from "@/lib/security/support-access";
import { PERMISSIONS } from "@/lib/security/rbac";
import { parseTimeToMinutes, timeRangesOverlap } from "@/lib/academics/timetable-conflicts";

export async function GET(req: NextRequest) {
  try {
    const {
      context: { institutionId },
      divisionId,
    } = await resolveAuthorizedDivisionFilter(req, {
      requiredPermission: PERMISSIONS.ACADEMICS_READ,
    });
    await requireReadReq(req, institutionId);
    const sectionId = req.nextUrl.searchParams.get("sectionId") || undefined;
    const dayOfWeek = req.nextUrl.searchParams.get("dayOfWeek") || undefined;
    const courseId =
      req.nextUrl.searchParams.get("courseId") || req.nextUrl.searchParams.get("classId") || undefined;
    const rawPage = Number.parseInt(req.nextUrl.searchParams.get("page") || "1", 10);
    const rawLimit = Number.parseInt(req.nextUrl.searchParams.get("limit") || "500", 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 1000) : 500;
    const skip = (page - 1) * limit;

    const isUuid = (val?: string | null) =>
      typeof val === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

    const where: any = {
      institutionId,
      ...(courseId ? { courseId } : {}),
      ...(divisionId
        ? { OR: [{ course: { divisionId } }, { subject: { course: { divisionId } } }] }
        : {}),
    };

    if (sectionId) {
      if (isUuid(sectionId)) {
        where.sectionId = sectionId;
      } else {
        where.section = sectionId;
      }
    }

    if (dayOfWeek) {
      where.dayOfWeek = dayOfWeek.toUpperCase() as any;
    }

    const [slots, total] = await Promise.all([
      db.timetableSlot.findMany({
        where,
        include: {
          subject: true,
          teacher: {
            include: {
              user: true,
            },
          },
          course: true,
          sectionRel: {
            select: {
              id: true,
              name: true,
              classId: true,
              class: { select: { id: true, name: true, courseId: true } },
            },
          },
        },
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
        skip,
        take: limit,
      }),
      db.timetableSlot.count({ where }),
    ]);

    return NextResponse.json({
      success: true,
      institutionId,
      data: slots,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        hasMore: skip + slots.length < total,
      },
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
    await requireWriteReq(req, institutionId);
    const body = await req.json();

    if (!body.subjectId || !body.dayOfWeek || !body.startTime || !body.endTime) {
      return NextResponse.json(
        { success: false, error: "Subject, day, start and end time are required." },
        { status: 400 }
      );
    }

    const startMin = parseTimeToMinutes(body.startTime);
    const endMin = parseTimeToMinutes(body.endTime);
    if (startMin !== null && endMin !== null && endMin <= startMin) {
      return NextResponse.json(
        { success: false, error: "Period end time must be after start time." },
        { status: 400 }
      );
    }

    const normDay = body.dayOfWeek.toUpperCase().trim();

    // 1. Validate subject ownership
    const subject = await db.subject.findFirst({
      where: { id: body.subjectId, institutionId },
    });
    if (!subject) {
      return NextResponse.json(
        { success: false, error: "Subject not found in this institution." },
        { status: 400 }
      );
    }

    const replaceSlotId =
      typeof body.replaceSlotId === "string" && body.replaceSlotId.trim()
        ? body.replaceSlotId.trim()
        : null;

    // Fetch existing active slots on this day once for conflict detection (teacher, class/section, room)
    const daySlots = await db.timetableSlot.findMany({
      where: {
        institutionId,
        dayOfWeek: normDay as any,
        status: "ACTIVE",
        ...(replaceSlotId ? { id: { not: replaceSlotId } } : {}),
      },
      include: {
        subject: { select: { name: true, code: true } },
        sectionRel: { select: { name: true } },
      },
    });

    // 2. Resolve and validate teacher ownership & overlap
    let resolvedTeacherId: string | null = null;
    if (body.teacherId) {
      let teacher = await db.teacher.findFirst({
        where: { id: body.teacherId, institutionId },
      });
      if (!teacher) {
        teacher = await db.teacher.findFirst({
          where: { userId: body.teacherId, institutionId },
        });
      }
      if (!teacher) {
        return NextResponse.json(
          { success: false, error: "Teacher not found in this institution." },
          { status: 400 }
        );
      }
      resolvedTeacherId = teacher.id;

      const teacherConflict = daySlots.find(
        (existing) =>
          existing.teacherId === resolvedTeacherId &&
          timeRangesOverlap(body.startTime, body.endTime, existing.startTime, existing.endTime)
      );

      if (teacherConflict) {
        return NextResponse.json(
          {
            success: false,
            error: `Scheduling conflict: Faculty is already assigned to ${teacherConflict.subject?.name || "another class"} on ${normDay} (${teacherConflict.startTime}–${teacherConflict.endTime}).`,
          },
          { status: 409 }
        );
      }
    }

    // 3. Class/Section double-booking validation
    const isUuid = (val?: string | null) =>
      typeof val === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
    const targetSectionId = isUuid(body.sectionId) ? String(body.sectionId) : null;
    const targetCourseId = body.courseId || subject.courseId || null;
    const targetSemester = body.semester || subject.semester || 1;
    const targetSectionCode = String(body.section || "A").trim().toUpperCase();

    const sectionConflict = daySlots.find((existing) => {
      if (!timeRangesOverlap(body.startTime, body.endTime, existing.startTime, existing.endTime)) {
        return false;
      }
      if (targetSectionId && existing.sectionId) {
        return existing.sectionId === targetSectionId;
      }
      if (targetSectionId && !existing.sectionId && existing.section === targetSectionId) {
        return true;
      }
      return (
        Boolean(targetCourseId) &&
        existing.courseId === targetCourseId &&
        Number(existing.semester || 1) === Number(targetSemester) &&
        String(existing.section || "A").trim().toUpperCase() === targetSectionCode
      );
    });

    if (sectionConflict) {
      return NextResponse.json(
        {
          success: false,
          error: `Class/Section conflict: ${sectionConflict.sectionRel?.name || sectionConflict.section || "This section"} already has ${sectionConflict.subject?.name || "another period"} scheduled on ${normDay} (${sectionConflict.startTime}–${sectionConflict.endTime}).`,
        },
        { status: 409 }
      );
    }

    // 4. Room double-booking validation
    if (body.roomNumber && body.roomNumber !== "Main Hall") {
      const normalizedRoom = String(body.roomNumber).trim().toLowerCase();
      const roomConflict = daySlots.find(
        (existing) =>
          existing.roomNumber &&
          existing.roomNumber.trim().toLowerCase() === normalizedRoom &&
          timeRangesOverlap(body.startTime, body.endTime, existing.startTime, existing.endTime)
      );

      if (roomConflict) {
        return NextResponse.json(
          {
            success: false,
            error: `Room conflict: Room ${body.roomNumber} is already occupied (${roomConflict.subject?.name || "scheduled class"}) on ${normDay} (${roomConflict.startTime}–${roomConflict.endTime}).`,
          },
          { status: 409 }
        );
      }
    }

    const slot = await createTimetableSlot(institutionId, {
      sectionId: body.sectionId || undefined,
      section: body.section || body.sectionId || "A",
      subjectId: body.subjectId,
      teacherId: resolvedTeacherId || undefined,
      dayOfWeek: normDay as any,
      startTime: body.startTime,
      endTime: body.endTime,
      roomNumber: body.roomNumber || "Main Hall",
      courseId: body.courseId || subject.courseId || undefined,
      semester: body.semester || subject.semester || 1,
    });

    if (replaceSlotId) {
      await db.timetableSlot.deleteMany({
        where: { id: replaceSlotId, institutionId },
      });
    }

    await recordAuditLog(db, {
      institutionId,
      userId,
      action: "CREATE_TIMETABLE_SLOT",
      entityType: "TIMETABLE_SLOT",
      entityId: slot?.id || body.subjectId,
      newValuesJson: JSON.stringify({
        dayOfWeek: normDay,
        startTime: body.startTime,
        endTime: body.endTime,
        subjectName: subject.name,
        sectionId: targetSectionId,
        teacherId: resolvedTeacherId,
        roomNumber: body.roomNumber || "Main Hall",
      }),
    });

    return NextResponse.json({
      success: true,
      message: "Timetable slot configured successfully.",
      data: slot,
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
    await requireWriteReq(req, institutionId);
    const id = req.nextUrl.searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, error: "Slot ID required." }, { status: 400 });
    }

    const result = await db.timetableSlot.deleteMany({
      where: { id, institutionId },
    });

    if (result.count === 0) {
      return NextResponse.json(
        { success: false, error: "Timetable slot not found or access denied." },
        { status: 404 }
      );
    }

    await recordAuditLog(db, {
      institutionId,
      userId,
      action: "DELETE_TIMETABLE_SLOT",
      entityType: "TIMETABLE_SLOT",
      entityId: id,
    });

    return NextResponse.json({ success: true, message: "Timetable slot removed." });
  } catch (error) {
    return handleAdminApiError(error);
  }
}
